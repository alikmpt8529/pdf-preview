'use strict';

/**
 * modal.js — プレビューモーダル
 *
 * クラス:
 *   PdfPreviewModal … プレビュー UI と PDF 生成フローを担当する Modal サブクラス
 *
 * 一時 PDF は OS の temp に書き、モーダルを閉じたときに削除する。
 * 印刷と「Save this layout」は、面付け後の表示用 PDF を使う。
 * 印刷は、その一時ファイルを OS の PDF ビューアで開いて行う。
 *
 * タイトルは Modal.setTitle() を使い、閉じる操作は標準の閉じるボタンに任せる。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { Modal, MarkdownRenderer, Component, Notice } = require('obsidian');

const { t } = require('./i18n.js');
const { EXPORT_COMMAND_IDS, PAGES_PER_SHEET_CHOICES, PRINT_SOURCE_CLASS, PRINT_SETTLE_MS } = require('./constants.js');
const {
  getElectron,
  sleep,
  estimatePdfPageCount,
  buildPrintToPdfPayload,
  printToPdfViaObsidian,
  executeObsidianExportPdf,
} = require('./print-to-pdf.js');
const { waitForImages, renderMermaid } = require('./render.js');
const {
  imposePdf,
  normalizePagesPerSheet,
  countPhysicalPages,
  countPdfPages,
} = require('./nup.js');
const { normalizeNupSettings } = require('./settings.js');

/** Electron の保存ダイアログを返す。使えない環境では null */
function getSaveDialog() {
  const electron = getElectron();
  if (!electron) {
    return null;
  }
  if (electron.remote && electron.remote.dialog) {
    return electron.remote.dialog;
  }
  try {
    const remote = require('@electron/remote');
    if (remote && remote.dialog) {
      return remote.dialog;
    }
  } catch (_error) {
    // Obsidian が remote を出さない版では次の候補へ進む
  }
  if (electron.dialog && typeof electron.dialog.showSaveDialog === 'function') {
    return electron.dialog;
  }
  return null;
}

/**
 * PdfPreviewModal — プレビュー UI（Obsidian `Modal` のサブクラス）
 *
 * 責務:
 *   - メタ情報と再生成 / 保存 / 書き出し / 印刷
 *   - body 直下に `.print > .markdown-preview-view` を構築（標準 print と同じ骨格）
 *   - MarkdownRenderer → Mermaid/画像待ち → printToPDF → 必要なら N-up → iframe 表示
 *   - 一時 PDF / object URL のライフサイクル（onClose で破棄）
 *
 * 依存:
 *   - print-to-pdf.js … IPC と payload 組み立て
 *   - render.js … Mermaid / 画像
 *   - nup.js … 2-up / 4-up の面付け
 */
class PdfPreviewModal extends Modal {
  /**
   * @param {import('obsidian').App} app
   * @param {object} plugin PdfPreviewPlugin インスタンス
   * @param {import('obsidian').TFile} file プレビュー対象の Markdown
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
    this.actionButtons = [];
    this.tempPdfPath = null;
    this.sourcePdfPath = null;
    this.objectUrl = null;
    this.logicalPageCount = null;
    this.nupFailed = false;
    this.savedBodyClassName = null;
    this.printRootEl = null;
    this.generating = false;
    this.nupSelectEl = null;
    this.sourceBytes = null;
    this.closed = false;
  }

  /** ヘッダーを描き、すぐにプレビュー生成を始める */
  onOpen() {
    const { contentEl, modalEl } = this;
    modalEl.addClass('pdf-preview-preview-modal');
    this.setTitle(t('title'));
    contentEl.empty();
    this.renderChrome(contentEl);
    this.renderPreview(contentEl);
  }

  /** メタ行と、再生成 / 保存 / 書き出し / 印刷を描く */
  renderChrome(containerEl) {
    const toolbar = containerEl.createDiv({ cls: 'pdf-preview-preview-toolbar' });
    this.metaEl = toolbar.createDiv({
      cls: 'pdf-preview-preview-meta',
      text: this.buildMetaText(null),
    });

    const actions = toolbar.createDiv({ cls: 'pdf-preview-preview-actions' });
    this.actionButtons = [];

    const nupLabel = actions.createEl('label', { cls: 'pdf-preview-nup-control' });
    nupLabel.createSpan({ text: t('pagesPerSheet') });
    this.nupSelectEl = nupLabel.createEl('select', { cls: 'dropdown' });
    for (const n of PAGES_PER_SHEET_CHOICES) {
      this.nupSelectEl.createEl('option', { value: String(n), text: t('pageOption', n) });
    }
    this.nupSelectEl.value = String(normalizePagesPerSheet(this.settings.pagesPerSheet));
    this.nupSelectEl.addEventListener('change', () =>
      this.changePagesPerSheet(this.nupSelectEl.value, containerEl)
    );
    this.actionButtons.push(this.nupSelectEl);

    const regenerateBtn = actions.createEl('button', { text: t('regenerate') });
    regenerateBtn.addEventListener('click', () => this.renderPreview(containerEl));
    this.actionButtons.push(regenerateBtn);

    const saveBtn = actions.createEl('button', { text: t('saveLayout') });
    saveBtn.addEventListener('click', () => this.saveImposedPdf());
    this.actionButtons.push(saveBtn);

    const exportBtn = actions.createEl('button', {
      text: t('commandExport'),
      cls: 'mod-cta',
    });
    exportBtn.addEventListener('click', () => this.exportPdf());
    this.actionButtons.push(exportBtn);

    const printBtn = actions.createEl('button', { text: t('print') });
    printBtn.addEventListener('click', () => this.printPreview());
    this.actionButtons.push(printBtn);
  }

  /** 生成中は操作ボタンを押せなくする */
  setActionsEnabled(enabled) {
    for (const button of this.actionButtons) {
      button.disabled = !enabled;
    }
  }

  /** 再生成時に、現在の N-up 設定を読み直す */
  refreshNupSettings() {
    Object.assign(this.settings, normalizeNupSettings(this.plugin.settings));
    if (this.nupSelectEl) {
      this.nupSelectEl.value = String(this.settings.pagesPerSheet);
    }
  }

  /**
   * プレビュー画面で選んだページ数を設定として保存し、表示を切り替える。
   * ソース PDF があれば面付けだけやり直し、無ければ最初から生成する。
   */
  async changePagesPerSheet(value, containerEl) {
    if (this.generating) {
      return;
    }
    this.plugin.settings.pagesPerSheet = normalizePagesPerSheet(value);
    this.refreshNupSettings();
    const saving = this.plugin.saveSettings();

    if (!this.sourceBytes || !this.canvasEl || !fs.existsSync(this.sourcePdfPath)) {
      await Promise.all([saving, this.renderPreview(containerEl)]);
      return;
    }

    this.generating = true;
    this.setActionsEnabled(false);
    this.revokeObjectUrl();
    if (this.tempPdfPath !== this.sourcePdfPath) {
      this.unlinkTempFile(this.tempPdfPath);
    }
    this.tempPdfPath = null;
    this.nupFailed = false;
    this.updatePageMeta(null);

    try {
      await this.displayPdf(this.canvasEl);
    } catch (error) {
      this.showPreviewError(this.canvasEl, error);
    } finally {
      this.generating = false;
      this.setActionsEnabled(true);
    }
    await saving;
  }

  /** ヘッダーのメタ行（ノート名 / 用紙 / 向き / N-up / 枚数）を組み立てる */
  buildMetaText(pageCount) {
    const nup = normalizePagesPerSheet(this.settings.pagesPerSheet);
    const orientation = this.settings.landscape ? t('landscape') : t('portrait');
    if (typeof pageCount !== 'number') {
      return `${this.file.basename} / ${this.settings.pageSize} / ${orientation} / ${t('generating')}`;
    }

    const nupLabel = this.nupFailed ? t('impositionFailedLabel') : `${nup}-up`;
    const physicalOrientation =
      !this.nupFailed && nup === 2
        ? this.settings.landscape
          ? ` / ${t('sheetPortrait')}`
          : ` / ${t('sheetLandscape')}`
        : '';
    const logical =
      typeof this.logicalPageCount === 'number' && nup !== 1 && !this.nupFailed
        ? t('logicalPages', this.logicalPageCount)
        : '';
    return `${this.file.basename} / ${this.settings.pageSize} / ${orientation} / ${nupLabel}${physicalOrientation} / ${t('sheets', pageCount)}${logical}`;
  }

  /** 生成後の物理ページ数をメタ行へ反映する */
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

  /** 一時 `.print` を外し、body のクラスを生成前に戻す */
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

  /** iframe 用の blob URL を破棄する */
  revokeObjectUrl() {
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
  }

  /** 指定パスの一時ファイルを削除する。失敗は無視する */
  unlinkTempFile(filePath) {
    if (!filePath) {
      return;
    }
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch (_error) {
      // 一時ファイル削除失敗は無視
    }
  }

  /** blob URL と OS temp のソース PDF / 表示用 PDF を削除する */
  cleanupTempPdf() {
    this.sourceBytes = null;
    this.revokeObjectUrl();
    this.unlinkTempFile(this.tempPdfPath);
    if (this.sourcePdfPath && this.sourcePdfPath !== this.tempPdfPath) {
      this.unlinkTempFile(this.sourcePdfPath);
    }
    this.tempPdfPath = null;
    this.sourcePdfPath = null;
  }

  /** 一時 PDF 用のパスを作る */
  makeTempPdfPath(kind) {
    return path.join(
      os.tmpdir(),
      `obsidian-pdf-preview-${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.pdf`
    );
  }

  /**
   * Markdown を Obsidian 標準と同じ `.print` に描画し、printToPDF で PDF 化して表示する。
   */
  async renderPreview(containerEl) {
    if (this.generating) {
      return;
    }
    this.generating = true;
    this.setActionsEnabled(false);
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
      text: t('generatingLong'),
    });
    this.updatePageMeta(null);
    this.refreshNupSettings();
    this.nupFailed = false;
    this.logicalPageCount = null;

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
      await renderMermaid(bodyWrapper);
      await waitForImages(bodyWrapper);
      // レイアウト確定（画面外でも寸法は計算される）
      void bodyWrapper.offsetHeight;
      await sleep(PRINT_SETTLE_MS);

      if (!bodyWrapper.textContent || !bodyWrapper.textContent.trim()) {
        throw new Error(t('emptySource'));
      }

      const sourcePath = this.makeTempPdfPath('src');
      const payload = buildPrintToPdfPayload(this.settings, sourcePath);
      await printToPdfViaObsidian(payload);
      this.sourcePdfPath = sourcePath;

      // print DOM は PDF 生成後に外す（画面に残さない）
      this.detachPrintSource();

      if (!fs.existsSync(sourcePath)) {
        throw new Error(t('pdfNotCreated'));
      }
      const sourceBytes = fs.readFileSync(sourcePath);
      this.logicalPageCount =
        estimatePdfPageCount(sourceBytes) || (await countPdfPages(sourceBytes));

      this.sourceBytes = sourceBytes;
      await this.displayPdf(canvas);
    } catch (error) {
      this.showPreviewError(canvas, error);
    } finally {
      this.generating = false;
      this.setActionsEnabled(true);
    }
  }

  /** ソース PDF を必要に応じて面付けし、iframe に表示する */
  async displayPdf(canvas) {
    const sourceBytes = this.sourceBytes;
    let displayBytes = sourceBytes;
    const pagesPerSheet = normalizePagesPerSheet(this.settings.pagesPerSheet);
    if (pagesPerSheet !== 1) {
      try {
        displayBytes = await imposePdf(sourceBytes, this.settings);
      } catch (imposeError) {
        this.nupFailed = true;
        displayBytes = sourceBytes;
        new Notice(t('impositionFailed', imposeError.message));
      }
    }

    if (this.closed) {
      return;
    }

    let displayPath = this.sourcePdfPath;
    if (displayBytes !== sourceBytes) {
      displayPath = this.makeTempPdfPath('nup');
      fs.writeFileSync(displayPath, displayBytes);
    }

    this.tempPdfPath = displayPath;
    const pageCount =
      estimatePdfPageCount(displayBytes) ||
      (await countPdfPages(displayBytes)) ||
      countPhysicalPages(this.logicalPageCount, this.nupFailed ? 1 : pagesPerSheet);
    if (this.closed) {
      return;
    }

    this.objectUrl = URL.createObjectURL(
      new Blob([displayBytes], { type: 'application/pdf' })
    );

    canvas.empty();
    const frame = canvas.createEl('iframe', {
      cls: 'pdf-preview-pdf-frame',
      attr: {
        title: t('title'),
        src: this.objectUrl,
      },
    });
    frame.setAttr('type', 'application/pdf');

    this.updatePageMeta(pageCount);
  }

  /** 一時ファイルを片付け、生成失敗を表示する */
  showPreviewError(canvas, error) {
    if (!canvas) {
      return;
    }
    this.detachPrintSource();
    this.cleanupTempPdf();
    canvas.empty();
    canvas.createDiv({
      cls: 'pdf-preview-preview-empty',
      text: t('previewError', error.message),
    });
    this.updatePageMeta(null);
    if (this.metaEl) {
      this.metaEl.setText(`${this.file.basename} / ${t('previewFailed')}`);
    }
  }

  /** 表示中の PDF（面付け後）を利用者が選んだ場所へ保存する */
  async saveImposedPdf() {
    if (!this.tempPdfPath || !fs.existsSync(this.tempPdfPath)) {
      new Notice(t('nothingToSave'));
      return;
    }

    const defaultName = `${this.file.basename}.pdf`;
    const dialog = getSaveDialog();

    try {
      if (dialog && typeof dialog.showSaveDialog === 'function') {
        const result = await dialog.showSaveDialog({
          title: t('saveLayout'),
          defaultPath: defaultName,
          filters: [{ name: 'PDF', extensions: ['pdf'] }],
        });
        if (!result || result.canceled || !result.filePath) {
          return;
        }
        fs.copyFileSync(this.tempPdfPath, result.filePath);
        new Notice(t('saved'));
        return;
      }
    } catch (error) {
      new Notice(t('saveError', error.message));
      return;
    }

    if (this.objectUrl) {
      const link = document.body.createEl('a', {
        attr: {
          href: this.objectUrl,
          download: defaultName,
        },
      });
      link.click();
      link.remove();
      new Notice(t('downloadStarted'));
      return;
    }

    new Notice(t('saveDialogError'));
  }

  /** Obsidian 標準の PDF 書き出しコマンドを実行 */
  async exportPdf() {
    const found = EXPORT_COMMAND_IDS.some((id) => this.app.commands.findCommand(id));
    if (!found) {
      new Notice(
        t('exportNotFoundModal')
      );
      return;
    }
    this.close();
    await executeObsidianExportPdf(this.app, {
      noticeOnSuccess: t('exportOpenedModal'),
    });
  }

  /**
   * Electron では iframe 内 PDF の印刷が制限されることがあるため、
   * 一時ファイルを OS 既定アプリで開く。
   */
  printPreview() {
    if (!this.tempPdfPath || !fs.existsSync(this.tempPdfPath)) {
      new Notice(t('nothingToPrint'));
      return;
    }

    const electron = getElectron();
    try {
      if (electron && electron.shell && typeof electron.shell.openPath === 'function') {
        electron.shell.openPath(this.tempPdfPath);
        new Notice(t('printOpened'));
        return;
      }
    } catch (_error) {
      // fall through
    }

    if (this.objectUrl) {
      window.open(this.objectUrl, '_blank');
      return;
    }

    new Notice(t('printError'));
  }

  /** 印刷ソース、一時 PDF、MarkdownRenderer 用 Component を破棄する */
  onClose() {
    this.closed = true;
    this.detachPrintSource();
    this.cleanupTempPdf();
    this.component.unload();
    this.contentEl.empty();
    this.canvasEl = null;
    this.actionButtons = [];
    if (this.plugin && this.plugin.previewModal === this) {
      this.plugin.previewModal = null;
    }
  }
}

module.exports = { PdfPreviewModal };
