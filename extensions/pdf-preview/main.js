'use strict';

/**
 * PDF Preview — Obsidian プラグイン
 *
 * Obsidian 標準の「PDF にエクスポート」と同じ経路でプレビューする:
 *   1. body 直下に `.print > .markdown-preview-view` を構築
 *   2. Electron `print-to-pdf`（printToPDF）で PDF を生成
 *   3. 生成 PDF をモーダル内に表示
 *
 * 構成:
 *   - 設定・定数 / ヘルパー
 *   - PdfPreviewModal … プレビュー UI・printToPDF・表示
 *   - PdfPreviewSettingTab … 設定画面
 *   - PdfPreviewPlugin … エントリポイント
 */

const {
  Plugin,
  PluginSettingTab,
  Setting,
  Notice,
  Modal,
  MarkdownRenderer,
  Component,
} = require('obsidian');

const fs = require('fs');
const os = require('os');
const path = require('path');

// ---------------------------------------------------------------------------
// 設定・定数
// ---------------------------------------------------------------------------

const DEFAULT_SETTINGS = {
  pageSize: 'A4',
  landscape: false,
  margin: '0',
  includeName: false,
  downscalePercent: 100,
  syncFromObsidian: true,
};

/** Obsidian 本体と同じ用紙サイズ候補 */
const PAGE_SIZE_OPTIONS = {
  A3: 'A3',
  A4: 'A4',
  A5: 'A5',
  Legal: 'Legal',
  Letter: 'Letter',
  Tabloid: 'Tabloid',
};

/**
 * Obsidian `pdfExportSettings.margin`（文字列キー）。
 * Electron printToPDF の marginsType: 0=Default / 1=None / 2=Minimal。
 */
const MARGIN_LABELS = {
  '0': '0（標準）',
  '2': '2（最小）',
  '1': '1（なし）',
};

/** Obsidian 本体の PDF 書き出しコマンド ID（バージョン差を吸収） */
const EXPORT_COMMAND_IDS = [
  'export-pdf',
  'workspace:export-pdf',
  'app:export-pdf',
  'app:export-to-pdf',
];

const PRINT_SOURCE_CLASS = 'pdf-preview-print-source';
const PDF_READY_TIMEOUT_MS = 60000;
const PRINT_SETTLE_MS = 200;

// ---------------------------------------------------------------------------
// ヘルパー
// ---------------------------------------------------------------------------

function getElectron() {
  try {
    return require('electron');
  } catch (_error) {
    return null;
  }
}

function clampScale(downscalePercent) {
  return Math.max(0.1, Math.min(2, downscalePercent / 100));
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** vault の `.obsidian/app.json` から `pdfExportSettings` を読む */
async function readObsidianPdfSettings(app) {
  try {
    const raw = await app.vault.adapter.read('.obsidian/app.json');
    const config = JSON.parse(raw);
    return config.pdfExportSettings || {};
  } catch (_error) {
    return {};
  }
}

/** PDF バイト列からページ数を概算（/Type /Page を数える。失敗時は null） */
function estimatePdfPageCount(pdfBuffer) {
  try {
    const text = pdfBuffer.toString('latin1');
    const matches = text.match(/\/Type\s*\/Page\b/g);
    return matches && matches.length > 0 ? matches.length : null;
  } catch (_error) {
    return null;
  }
}

function buildPrintToPdfPayload(settings, filepath) {
  const marginsType = parseInt(settings.margin, 10);
  const scaleFactor = settings.downscalePercent;
  const payload = {
    filepath,
    pageSize: settings.pageSize,
    landscape: !!settings.landscape,
    marginsType: Number.isFinite(marginsType) ? marginsType : 0,
    scaleFactor,
    scale: clampScale(scaleFactor),
    open: false,
  };

  // Obsidian 本体と同じ: None / Minimal のとき margins を明示ゼロ
  if (payload.marginsType === 1 || payload.marginsType === 2) {
    payload.margins = { top: 0, left: 0, bottom: 0, right: 0 };
  }

  return payload;
}

/**
 * Obsidian 標準と同じ IPC: print-to-pdf → main が webContents.printToPDF
 * @returns {Promise<string>} 書き出した filepath
 */
function printToPdfViaObsidian(payload) {
  const electron = getElectron();
  if (!electron || !electron.ipcRenderer) {
    return Promise.reject(
      new Error('Electron が利用できません。デスクトップ版 Obsidian で実行してください。')
    );
  }

  const { ipcRenderer } = electron;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('PDF 生成がタイムアウトしました'));
    }, PDF_READY_TIMEOUT_MS);

    const onDone = () => {
      cleanup();
      resolve(payload.filepath);
    };

    const cleanup = () => {
      clearTimeout(timer);
      ipcRenderer.removeListener('print-to-pdf', onDone);
    };

    ipcRenderer.once('print-to-pdf', onDone);
    try {
      ipcRenderer.send('print-to-pdf', payload);
    } catch (error) {
      cleanup();
      reject(error);
    }
  });
}

// ---------------------------------------------------------------------------
// PdfPreviewModal — プレビュー UI
// ---------------------------------------------------------------------------

class PdfPreviewModal extends Modal {
  /**
   * @param {import('obsidian').App} app
   * @param {PdfPreviewPlugin} plugin
   * @param {import('obsidian').TFile} file
   * @param {object} settings `getEffectiveSettings()` の結果
   */
  constructor(app, plugin, file, settings) {
    super(app);
    this.plugin = plugin;
    this.file = file;
    this.settings = settings;
    this.component = new Component();
    this.metaEl = null;
    this.canvasEl = null;
    this.tempPdfPath = null;
    this.objectUrl = null;
    this.savedBodyClassName = null;
    this.printRootEl = null;
  }

  onOpen() {
    const { contentEl, modalEl } = this;
    modalEl.addClass('pdf-preview-preview-modal');
    contentEl.empty();
    this.renderChrome(contentEl);
    this.renderPreview(contentEl);
  }

  renderChrome(containerEl) {
    const header = containerEl.createDiv({ cls: 'pdf-preview-preview-header' });
    const left = header.createDiv();
    left.createDiv({
      cls: 'pdf-preview-preview-title',
      text: 'PDF 出力プレビュー',
    });
    this.metaEl = left.createDiv({
      cls: 'pdf-preview-preview-meta',
      text: this.buildMetaText(null),
    });

    const actions = header.createDiv({ cls: 'pdf-preview-preview-actions' });
    actions
      .createEl('button', { text: '再生成' })
      .addEventListener('click', () => this.renderPreview(containerEl));
    actions
      .createEl('button', { text: 'PDF を書き出し' })
      .addEventListener('click', () => this.exportPdf());
    actions
      .createEl('button', { text: '印刷' })
      .addEventListener('click', () => this.printPreview());
    actions.createEl('button', { text: '閉じる' }).addEventListener('click', () => this.close());
  }

  buildMetaText(pageCount) {
    const pages =
      typeof pageCount === 'number' ? `${pageCount}ページ` : '生成中…';
    return `${this.file.basename} / ${this.settings.pageSize} / ${
      this.settings.landscape ? '横向き' : '縦向き'
    } / ${pages}（printToPDF）`;
  }

  updatePageMeta(pageCount) {
    if (this.metaEl) {
      this.metaEl.setText(this.buildMetaText(pageCount));
    }
  }

  /**
   * Obsidian 標準 print() と同じ DOM 骨格を body 直下に作る。
   * `body > :not(.print)` が @media print で隠れるため、class に `print` が必須。
   */
  createPrintSource() {
    this.savedBodyClassName = document.body.className;
    document.body.addClass('theme-light');
    document.body.removeClass('theme-dark');

    const printRoot = document.body.createDiv({
      cls: `print ${PRINT_SOURCE_CLASS}`,
    });
    this.printRootEl = printRoot;

    const bodyWrapper = printRoot.createDiv({
      cls: 'markdown-preview-view markdown-rendered',
    });
    bodyWrapper.toggleClass('rtl', !!this.app.vault.getConfig('rightToLeft'));
    bodyWrapper.toggleClass(
      'show-properties',
      this.app.vault.getConfig('propertiesInDocument') !== 'hidden'
    );

    if (this.settings.includeName) {
      bodyWrapper.createEl('h1', { text: this.file.basename });
    }

    return { printRoot, bodyWrapper };
  }

  detachPrintSource() {
    if (this.printRootEl) {
      this.printRootEl.remove();
      this.printRootEl = null;
    }
    if (this.savedBodyClassName !== null) {
      document.body.className = this.savedBodyClassName;
      this.savedBodyClassName = null;
    }
  }

  revokeObjectUrl() {
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
  }

  cleanupTempPdf() {
    this.revokeObjectUrl();
    if (this.tempPdfPath) {
      try {
        if (fs.existsSync(this.tempPdfPath)) {
          fs.unlinkSync(this.tempPdfPath);
        }
      } catch (_error) {
        // 一時ファイル削除失敗は無視
      }
      this.tempPdfPath = null;
    }
  }

  /**
   * Markdown を Obsidian 標準と同じ `.print` に描画し、printToPDF で PDF 化して表示する。
   */
  async renderPreview(containerEl) {
    this.cleanupTempPdf();
    this.detachPrintSource();

    if (this.canvasEl) {
      this.canvasEl.remove();
      this.canvasEl = null;
    }

    const canvas = containerEl.createDiv({ cls: 'pdf-preview-preview-canvas' });
    this.canvasEl = canvas;
    canvas.createDiv({
      cls: 'pdf-preview-preview-empty',
      text: 'Obsidian 標準と同じ printToPDF で生成しています…',
    });
    this.updatePageMeta(null);

    try {
      const { bodyWrapper } = this.createPrintSource();
      const markdown = await this.app.vault.cachedRead(this.file);
      await MarkdownRenderer.render(
        this.app,
        markdown,
        bodyWrapper,
        this.file.path,
        this.component
      );
      await this.renderMermaid(bodyWrapper);
      await this.waitForImages(bodyWrapper);
      // レイアウト確定（画面外でも寸法は計算される）
      void bodyWrapper.offsetHeight;
      await sleep(PRINT_SETTLE_MS);

      if (!bodyWrapper.textContent || !bodyWrapper.textContent.trim()) {
        throw new Error('印刷用コンテンツが空です（Markdown の描画に失敗した可能性）');
      }

      const tmpPath = path.join(
        os.tmpdir(),
        `obsidian-pdf-preview-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.pdf`
      );
      const payload = buildPrintToPdfPayload(this.settings, tmpPath);
      await printToPdfViaObsidian(payload);

      // print DOM は PDF 生成後に外す（画面に残さない）
      this.detachPrintSource();

      if (!fs.existsSync(tmpPath)) {
        throw new Error('PDF ファイルが生成されませんでした');
      }

      this.tempPdfPath = tmpPath;
      const pdfBuffer = fs.readFileSync(tmpPath);
      const pageCount = estimatePdfPageCount(pdfBuffer);
      this.objectUrl = URL.createObjectURL(
        new Blob([pdfBuffer], { type: 'application/pdf' })
      );

      canvas.empty();
      const frame = canvas.createEl('iframe', {
        cls: 'pdf-preview-pdf-frame',
        attr: {
          title: 'PDF Preview',
          src: this.objectUrl,
        },
      });
      frame.setAttr('type', 'application/pdf');

      this.updatePageMeta(pageCount);
    } catch (error) {
      this.detachPrintSource();
      canvas.empty();
      canvas.createDiv({
        cls: 'pdf-preview-preview-empty',
        text: `プレビュー生成に失敗しました: ${error.message}`,
      });
      this.updatePageMeta(null);
      if (this.metaEl) {
        this.metaEl.setText(
          `${this.file.basename} / エラー（デスクトップ版 Obsidian が必要です）`
        );
      }
    }
  }

  /** 画像の読み込み完了を待つ（失敗しても続行） */
  async waitForImages(containerEl) {
    const images = Array.from(containerEl.querySelectorAll('img'));
    if (!images.length) {
      return;
    }
    await Promise.all(
      images.map(
        (img) =>
          new Promise((resolve) => {
            if (img.complete) {
              resolve();
              return;
            }
            const done = () => resolve();
            img.addEventListener('load', done, { once: true });
            img.addEventListener('error', done, { once: true });
          })
      )
    );
  }

  /** Obsidian 本体が未描画の `.mermaid` を補完 */
  async renderMermaid(containerEl) {
    const nodes = Array.from(containerEl.querySelectorAll('.mermaid')).filter(
      (node) => !node.querySelector('svg')
    );
    if (!nodes.length) {
      return;
    }

    const mermaid = window.mermaid;
    if (!mermaid) {
      return;
    }

    try {
      if (typeof mermaid.run === 'function') {
        await mermaid.run({ nodes });
        return;
      }
      if (typeof mermaid.init === 'function') {
        mermaid.init(undefined, nodes);
      }
    } catch (error) {
      console.warn('PDF Preview: Mermaid の追加レンダリングをスキップしました', error);
    }
  }

  /** Obsidian 標準の PDF 書き出しコマンドを実行 */
  async exportPdf() {
    for (const commandId of EXPORT_COMMAND_IDS) {
      if (this.app.commands.findCommand(commandId)) {
        this.close();
        await this.app.commands.executeCommandById(commandId);
        new Notice('Obsidian の PDF 書き出しを実行しました');
        return;
      }
    }
    new Notice(
      'PDF 書き出しコマンドが見つかりません。Obsidian 標準の「PDF にエクスポート」を使ってください。'
    );
  }

  /**
   * 生成済み PDF を一時的に `.print` 相当ではなく、
   * システム標準の PDF 表示（blob URL）を新しいタブ相当で開いて印刷しやすくする。
   * Electron では iframe 内 PDF の印刷が制限されることがあるため、
   * 一時ファイルを OS 既定アプリで開く。
   */
  printPreview() {
    if (!this.tempPdfPath || !fs.existsSync(this.tempPdfPath)) {
      new Notice('印刷できる PDF がありません。先にプレビューを生成してください。');
      return;
    }

    const electron = getElectron();
    try {
      if (electron && electron.shell && typeof electron.shell.openPath === 'function') {
        electron.shell.openPath(this.tempPdfPath);
        new Notice('生成 PDF を開きました。そこから印刷できます。');
        return;
      }
    } catch (_error) {
      // fall through
    }

    // フォールバック: blob URL を別ウィンドウで開く
    if (this.objectUrl) {
      window.open(this.objectUrl, '_blank');
      return;
    }

    new Notice('印刷用の PDF を開けませんでした');
  }

  onClose() {
    this.detachPrintSource();
    this.cleanupTempPdf();
    this.component.unload();
    this.contentEl.empty();
    this.canvasEl = null;
  }
}

// ---------------------------------------------------------------------------
// PdfPreviewSettingTab
// ---------------------------------------------------------------------------

class PdfPreviewSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();

    containerEl.createEl('h3', { text: 'PDF プレビュー設定' });
    containerEl.createEl('p', {
      cls: 'setting-item-description',
      text: 'プレビューは Obsidian 標準の printToPDF と同じ経路で生成します。',
    });

    new Setting(containerEl)
      .setName('Obsidian 設定を同期')
      .setDesc('vault の pdfExportSettings をプレビューに反映する（推奨）')
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.syncFromObsidian).onChange(async (value) => {
          this.plugin.settings.syncFromObsidian = value;
          await this.plugin.saveSettings();
          this.display();
        })
      );

    if (this.plugin.settings.syncFromObsidian) {
      containerEl.createEl('p', {
        cls: 'setting-item-description',
        text: '同期 ON のときは Obsidian の「PDF にエクスポート」設定が優先されます。',
      });
    }

    new Setting(containerEl)
      .setName('用紙サイズ')
      .setDesc('Obsidian 標準と同じ候補')
      .addDropdown((dropdown) =>
        dropdown
          .addOptions(PAGE_SIZE_OPTIONS)
          .setValue(this.plugin.settings.pageSize)
          .setDisabled(this.plugin.settings.syncFromObsidian)
          .onChange(async (value) => {
            this.plugin.settings.pageSize = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('横向き')
      .setDesc('横向きレイアウト')
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.landscape)
          .setDisabled(this.plugin.settings.syncFromObsidian)
          .onChange(async (value) => {
            this.plugin.settings.landscape = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('余白')
      .setDesc('Obsidian 標準: 0=標準 / 2=最小 / 1=なし（printToPDF marginsType）')
      .addDropdown((dropdown) =>
        dropdown
          .addOptions(MARGIN_LABELS)
          .setValue(this.plugin.settings.margin)
          .setDisabled(this.plugin.settings.syncFromObsidian)
          .onChange(async (value) => {
            this.plugin.settings.margin = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('ファイル名を表示')
      .setDesc('1ページ目の先頭にノート名を h1 で表示する')
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.includeName)
          .setDisabled(this.plugin.settings.syncFromObsidian)
          .onChange(async (value) => {
            this.plugin.settings.includeName = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('縮小率')
      .setDesc('Obsidian 標準の縮小率（10〜100%、printToPDF の scale）')
      .addSlider((slider) =>
        slider
          .setLimits(10, 100, 1)
          .setValue(this.plugin.settings.downscalePercent)
          .setDynamicTooltip()
          .setDisabled(this.plugin.settings.syncFromObsidian)
          .onChange(async (value) => {
            this.plugin.settings.downscalePercent = value;
            await this.plugin.saveSettings();
          })
      );
  }
}

// ---------------------------------------------------------------------------
// Plugin エントリポイント
// ---------------------------------------------------------------------------

module.exports = class PdfPreviewPlugin extends Plugin {
  async onload() {
    await this.loadSettings();
    this.addSettingTab(new PdfPreviewSettingTab(this.app, this));

    this.addRibbonIcon('file-text', 'PDF プレビュー', () => {
      this.openPreview();
    });

    this.addCommand({
      id: 'open-pdf-preview',
      name: 'PDF 出力プレビューを開く',
      callback: () => this.openPreview(),
    });

    this.addCommand({
      id: 'export-pdf-from-preview',
      name: 'PDF を書き出し（現在のノート）',
      callback: () => this.exportCurrentPdf(),
    });
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings() {
    await this.saveData(this.settings);
  }

  /**
   * プレビューに使う実効設定。
   * `syncFromObsidian` が true のとき、app.json の pdfExportSettings で上書きする。
   */
  async getEffectiveSettings() {
    if (!this.settings.syncFromObsidian) {
      return { ...this.settings };
    }

    const obsidianSettings = await readObsidianPdfSettings(this.app);
    return {
      ...this.settings,
      pageSize: obsidianSettings.pageSize || this.settings.pageSize,
      landscape: obsidianSettings.landscape ?? this.settings.landscape,
      margin: obsidianSettings.margin ?? this.settings.margin,
      includeName: obsidianSettings.includeName ?? this.settings.includeName,
      downscalePercent:
        obsidianSettings.downscalePercent ?? this.settings.downscalePercent,
    };
  }

  async openPreview() {
    if (!getElectron()) {
      new Notice('PDF Preview はデスクトップ版 Obsidian でのみ利用できます');
      return;
    }

    const file = this.app.workspace.getActiveFile();
    if (!file || file.extension !== 'md') {
      new Notice('Markdown ノートを開いてから実行してください');
      return;
    }

    const settings = await this.getEffectiveSettings();
    new PdfPreviewModal(this.app, this, file, settings).open();
  }

  async exportCurrentPdf() {
    for (const commandId of EXPORT_COMMAND_IDS) {
      if (this.app.commands.findCommand(commandId)) {
        await this.app.commands.executeCommandById(commandId);
        new Notice('PDF 書き出しを実行しました');
        return;
      }
    }
    new Notice('PDF 書き出しコマンドが見つかりません');
  }
};
