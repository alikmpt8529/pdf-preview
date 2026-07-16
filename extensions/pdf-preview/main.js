'use strict';

/**
 * PDF Preview — Obsidian プラグイン
 *
 * Markdown ノートを用紙サイズでページ分割し、PDF 書き出し前にレイアウトを確認する。
 * ページ分割は「ステージング領域で Markdown を描画 → ブロック単位で実ページへ詰め込む」方式。
 *
 * 構成:
 *   - 設定・定数 / ヘルパー
 *   - PdfPreviewModal … プレビュー UI・ページネーション・印刷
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

/**
 * Obsidian `pdfExportSettings.margin`（文字列キー）→ CSS padding。
 * Electron printToPDF の marginsType と対応: 0=Default / 1=None / 2=Minimal。
 */
const MARGIN_MAP = {
  '0': '12.7mm', // Default
  '1': '0mm', // None
  '2': '6.35mm', // Minimal (printableArea)
};

/** Obsidian 本体の PDF 書き出しコマンド ID（バージョン差を吸収するため複数候補） */
const EXPORT_COMMAND_IDS = [
  'export-pdf',
  'workspace:export-pdf',
  'app:export-pdf',
  'app:export-to-pdf',
];

// ---------------------------------------------------------------------------
// ヘルパー
// ---------------------------------------------------------------------------

function marginToCss(marginKey) {
  return MARGIN_MAP[marginKey] ?? MARGIN_MAP['0'];
}

/** `@page` 相当の用紙クラス名（例: `is-a4 is-portrait`）を返す */
function pageClass(pageSize, landscape) {
  const size = pageSize === 'Letter' ? 'letter' : 'a4';
  const orient = landscape ? 'landscape' : 'portrait';
  return `is-${size} is-${orient}`;
}

/**
 * 縮小率（%）→ CSS transform scale。
 * Obsidian 設定は 10〜100% だが、異常値でもプレビューが壊れないよう 0.1〜2 にクランプする。
 */
function clampScale(downscalePercent) {
  return Math.max(0.1, Math.min(2, downscalePercent / 100));
}

/** vault の `.obsidian/app.json` から `pdfExportSettings` を読む。失敗時は空オブジェクト */
async function readObsidianPdfSettings(app) {
  try {
    const raw = await app.vault.adapter.read('.obsidian/app.json');
    const config = JSON.parse(raw);
    return config.pdfExportSettings || {};
  } catch (_error) {
    return {};
  }
}

// ---------------------------------------------------------------------------
// PdfPreviewModal — プレビュー UI
// ---------------------------------------------------------------------------

class PdfPreviewModal extends Modal {
  /**
   * @param {import('obsidian').App} app
   * @param {PdfPreviewPlugin} plugin
   * @param {import('obsidian').TFile} file プレビュー対象の Markdown
   * @param {object} settings `getEffectiveSettings()` の結果
   */
  constructor(app, plugin, file, settings) {
    super(app);
    this.plugin = plugin;
    this.file = file;
    this.settings = settings;
    // MarkdownRenderer のライフサイクル管理（onClose で unload）
    this.component = new Component();
    this.metaEl = null;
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
      text: this.buildMetaText(1),
    });

    const actions = header.createDiv({ cls: 'pdf-preview-preview-actions' });
    actions
      .createEl('button', { text: 'PDF を書き出し' })
      .addEventListener('click', () => this.exportPdf());
    actions
      .createEl('button', { text: '印刷' })
      .addEventListener('click', () => this.printPreview());
    actions.createEl('button', { text: '閉じる' }).addEventListener('click', () => this.close());
  }

  buildMetaText(pageCount) {
    return `${this.file.basename} / ${this.settings.pageSize} / ${
      this.settings.landscape ? '横向き' : '縦向き'
    } / ${pageCount}ページ`;
  }

  updatePageMeta(pageCount) {
    if (this.metaEl) {
      this.metaEl.setText(this.buildMetaText(pageCount));
    }
  }

  /**
   * Obsidian 標準印刷と同じ DOM 骨格を作る。
   * `.print > .markdown-preview-view.markdown-rendered`（縮小時は間に scale-wrap）
   *
   * @returns {{ printRoot: HTMLElement, bodyWrapper: HTMLElement, contentHost: HTMLElement }}
   */
  createPrintView(parentEl, opts) {
    const { scale, includeName, fileName, pageNum } = opts;
    const printRoot = parentEl.createDiv({ cls: 'print' });
    const bodyWrapper = printRoot.createDiv({
      cls: 'markdown-preview-view markdown-rendered',
    });

    bodyWrapper.toggleClass('rtl', !!this.app.vault.getConfig('rightToLeft'));
    bodyWrapper.toggleClass(
      'show-properties',
      this.app.vault.getConfig('propertiesInDocument') !== 'hidden'
    );

    // Obsidian PDF と同様、ファイル名は 1 ページ目のみ
    if (includeName && pageNum === 1) {
      bodyWrapper.createEl('h1', { text: fileName });
    }

    let contentHost = bodyWrapper;
    if (scale !== 1) {
      // transform: scale はレイアウト高さを縮めないため、幅を逆補正して見た目を合わせる
      contentHost = bodyWrapper.createDiv({ cls: 'pdf-preview-scale-wrap' });
      contentHost.style.transform = `scale(${scale})`;
      contentHost.style.transformOrigin = 'top left';
      contentHost.style.width = `${100 / scale}%`;
    }

    return { printRoot, bodyWrapper, contentHost };
  }

  /**
   * 1. 画面外ステージングで全文レンダリング
   * 2. Mermaid / 図のフィット
   * 3. ブロック単位で実ページへページネーション
   */
  async renderPreview(containerEl) {
    const canvas = containerEl.createDiv({ cls: 'pdf-preview-preview-canvas' });
    const pageMargin = marginToCss(this.settings.margin);
    const pageCls = pageClass(this.settings.pageSize, this.settings.landscape);
    const scale = clampScale(this.settings.downscalePercent);

    // 測定用の不可視ページ（styles.css で画面外へ退避）
    const staging = canvas.createDiv({
      cls: `pdf-preview-preview-page pdf-preview-preview-staging theme-light ${pageCls}`,
    });
    staging.style.padding = pageMargin;

    const { bodyWrapper: stagingBody } = this.createPrintView(staging, {
      scale,
      includeName: this.settings.includeName,
      fileName: this.file.basename,
      pageNum: 1,
    });

    try {
      const markdown = await this.app.vault.read(this.file);
      await MarkdownRenderer.render(
        this.app,
        markdown,
        stagingBody,
        this.file.path,
        this.component
      );
      await this.renderMermaid(stagingBody);
      this.fitDiagramsToWidth(stagingBody);

      const pageCount = this.paginateContent(canvas, staging, stagingBody, {
        pageMargin,
        pageCls,
        scale,
        includeName: this.settings.includeName,
        fileName: this.file.basename,
      });

      this.updatePageMeta(pageCount);

      // ページ分割後の実ページでも図幅を再調整（クローンではなく移動のため再実行が必要）
      canvas
        .querySelectorAll(
          '.pdf-preview-preview-page:not(.pdf-preview-preview-staging) .markdown-preview-view'
        )
        .forEach((body) => {
          this.fitDiagramsToWidth(body);
        });
    } catch (error) {
      canvas.empty();
      canvas.createDiv({
        cls: 'pdf-preview-preview-empty',
        text: `プレビュー生成に失敗しました: ${error.message}`,
      });
    } finally {
      staging.remove();
    }
  }

  /** 可視ページ 1 枚分の DOM を生成し、本文挿入先を返す */
  createPage(canvas, opts) {
    const { pageCls, pageMargin, scale, pageNum, includeName, fileName } = opts;
    const page = canvas.createDiv({
      cls: `pdf-preview-preview-page theme-light ${pageCls}`,
    });
    page.style.padding = pageMargin;
    page.createDiv({ cls: 'pdf-preview-page-label', text: String(pageNum) });

    const { bodyWrapper, contentHost } = this.createPrintView(page, {
      scale,
      includeName,
      fileName,
      pageNum,
    });
    const body = contentHost.createDiv({ cls: 'markdown-preview-section' });

    return { page, body, bodyWrapper, contentHost };
  }

  getPreviewView(pageEl) {
    return pageEl.querySelector('.markdown-preview-view');
  }

  /** レイアウト再計算を強制（offsetHeight 読み取りで reflow） */
  forceLayout(el) {
    if (el) {
      void el.offsetHeight;
    }
  }

  getTitleHeight(bodyWrapper) {
    const title = bodyWrapper?.querySelector(':scope > h1');
    if (!title) {
      return 0;
    }
    const style = getComputedStyle(title);
    return (
      title.offsetHeight +
      parseFloat(style.marginTop) +
      parseFloat(style.marginBottom)
    );
  }

  /**
   * ページに収められるコンテンツ高さ（スケール前の論理 px）。
   * scale-wrap がある場合、タイトルは wrap 外なので容量計算から分離する。
   */
  getMaxContentHeight(pageEntry, scale) {
    const view = pageEntry.bodyWrapper;
    if (!view) {
      return 0;
    }
    const viewHeight = view.clientHeight;
    const titleHeight = this.getTitleHeight(view);
    const factor = scale || 1;

    if (pageEntry.contentHost !== pageEntry.bodyWrapper) {
      return titleHeight + Math.max(0, viewHeight - titleHeight) / factor;
    }
    return viewHeight / factor;
  }

  /** 現在ページに載っているコンテンツの実高さ（タイトル分を含む） */
  getBodyContentHeight(pageEntry) {
    const host = pageEntry.contentHost || pageEntry.body;
    this.forceLayout(pageEntry.page);
    let height = host.scrollHeight;
    const title = pageEntry.bodyWrapper?.querySelector(':scope > h1');
    if (title && !host.contains(title)) {
      height += this.getTitleHeight(pageEntry.bodyWrapper);
    }
    return height;
  }

  pageOverflows(pageEntry, scale) {
    const capacity = this.getMaxContentHeight(pageEntry, scale);
    const used = this.getBodyContentHeight(pageEntry);
    // サブピクセル誤差で無限分割しないよう 0.5px の余裕
    return used > capacity + 0.5;
  }

  /**
   * ステージング上のブロックを、はみ出さないよう順に実ページへ移動する。
   * 1 ブロックがページ高さを超える場合はそのまま載せ、以降の分割を続行する。
   *
   * @returns {number} 生成ページ数
   */
  paginateContent(canvas, staging, sourceBody, opts) {
    const { pageMargin, pageCls, scale, includeName, fileName } = opts;
    const section =
      sourceBody.querySelector('.markdown-preview-section') ||
      sourceBody.querySelector('.markdown-preview-sizer');
    const blocks = section
      ? Array.from(section.children)
      : Array.from(sourceBody.children);

    const pages = [];
    let current = this.createPage(canvas, {
      pageCls,
      pageMargin,
      scale,
      pageNum: 1,
      includeName,
      fileName,
    });
    pages.push(current);

    if (blocks.length === 0) {
      this.updatePageLabels(pages);
      return 1;
    }

    for (const block of blocks) {
      current.body.appendChild(block);
      this.forceLayout(current.page);

      while (this.pageOverflows(current, scale)) {
        const overflowBlock = current.body.lastElementChild;
        if (!overflowBlock) {
          break;
        }

        current.body.removeChild(overflowBlock);

        // 空ページに戻せない巨大ブロック → 強制配置して次へ
        if (current.body.childElementCount === 0) {
          current.body.appendChild(overflowBlock);
          break;
        }

        current = this.createPage(canvas, {
          pageCls,
          pageMargin,
          scale,
          pageNum: pages.length + 1,
          includeName: false,
          fileName,
        });
        pages.push(current);
        current.body.appendChild(overflowBlock);
        this.forceLayout(current.page);
      }
    }

    this.updatePageLabels(pages);
    return pages.length;
  }

  updatePageLabels(pages) {
    const total = pages.length;
    pages.forEach((entry, index) => {
      const label = entry.page.querySelector('.pdf-preview-page-label');
      if (label) {
        label.setText(`${index + 1} / ${total}`);
      }
    });
  }

  /**
   * MarkdownRenderer 後も SVG 未生成の `.mermaid` を、グローバル mermaid で補完描画する。
   * Obsidian 本体が既に描画済みなら何もしない。
   */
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

  /** Mermaid SVG がページ幅を超えないよう max-width を計算して適用 */
  fitDiagramsToWidth(containerEl) {
    const view = containerEl.closest('.markdown-preview-view') || containerEl;
    const page = containerEl.closest('.pdf-preview-preview-page');
    if (!page) {
      return;
    }

    const pageStyle = getComputedStyle(page);
    const viewStyle = getComputedStyle(view);
    const maxWidth =
      page.clientWidth -
      parseFloat(pageStyle.paddingLeft) -
      parseFloat(pageStyle.paddingRight) -
      parseFloat(viewStyle.paddingLeft) -
      parseFloat(viewStyle.paddingRight);

    containerEl.querySelectorAll('.mermaid').forEach((node) => {
      node.style.overflow = 'hidden';
      node.style.maxWidth = '100%';

      const svg = node.querySelector('svg');
      if (!svg) {
        return;
      }

      svg.style.display = 'block';
      svg.style.maxWidth = `${maxWidth}px`;
      svg.style.width = '100%';
      svg.style.height = 'auto';
      svg.style.transform = '';
      node.style.height = '';
    });
  }

  /** Obsidian 標準の PDF 書き出しコマンドを探して実行する */
  async exportPdf() {
    for (const commandId of EXPORT_COMMAND_IDS) {
      if (this.app.commands.findCommand(commandId)) {
        this.close();
        await this.app.commands.executeCommandById(commandId);
        new Notice('Obsidian の PDF 書き出しを実行しました');
        return;
      }
    }
    new Notice('PDF 書き出しコマンドが見つかりません。Obsidian 標準の「PDF にエクスポート」を使ってください。');
  }

  /**
   * プレビューページを一時 DOM にクローンし、`body.pdf-preview-is-printing` 付きで window.print()。
   * 印刷 CSS は当該クラスがあるときのみ他要素を隠す（標準 PDF 出力を壊さない）。
   */
  printPreview() {
    const pages = this.contentEl.querySelectorAll(
      '.pdf-preview-preview-page:not(.pdf-preview-preview-staging)'
    );
    if (!pages.length) {
      new Notice('印刷対象のプレビューがありません');
      return;
    }

    const printRoot = document.createElement('div');
    printRoot.className = 'pdf-preview-print-root';
    pages.forEach((page) => {
      printRoot.appendChild(page.cloneNode(true));
    });
    document.body.appendChild(printRoot);
    document.body.addClass('pdf-preview-is-printing');
    window.print();
    document.body.removeClass('pdf-preview-is-printing');
    printRoot.remove();
  }

  onClose() {
    this.component.unload();
    this.contentEl.empty();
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

    new Setting(containerEl)
      .setName('Obsidian 設定を同期')
      .setDesc('vault の pdfExportSettings をプレビューに反映する')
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
        text: '同期 ON のときは Obsidian の「PDF にエクスポート」設定が優先されます。未指定時は A4 縦です。',
      });
    }

    new Setting(containerEl)
      .setName('用紙サイズ')
      .setDesc('プレビュー用紙サイズ（既定: A4）')
      .addDropdown((dropdown) =>
        dropdown
          .addOptions({ A4: 'A4', Letter: 'Letter' })
          .setValue(this.plugin.settings.pageSize)
          .setDisabled(this.plugin.settings.syncFromObsidian)
          .onChange(async (value) => {
            this.plugin.settings.pageSize = value;
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('横向き')
      .setDesc('横向きレイアウトでプレビューする')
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
      .setDesc('Obsidian 標準: 0=標準 / 1=なし / 2=最小')
      .addDropdown((dropdown) =>
        dropdown
          .addOptions({
            '0': '0（標準）',
            '1': '1（なし）',
            '2': '2（最小）',
          })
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
      .setDesc('Obsidian 標準の縮小率（10〜100%）')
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
