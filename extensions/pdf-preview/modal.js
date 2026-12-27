'use strict';

/**
 * modal.js — プレビューモーダル
 *
 * クラス:
 *   PdfPreviewModal … プレビュー UI と PDF 生成フローを担当する Modal サブクラス
 *
 * 一時 PDF は OS の temp に書き、モーダルを閉じたときに削除する。
 * 印刷は、その一時ファイルを OS の PDF ビューアで開いて行う。
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { Modal, MarkdownRenderer, Component, Notice } = require('obsidian');

const { EXPORT_COMMAND_IDS, PRINT_SOURCE_CLASS, PRINT_SETTLE_MS } = require('./constants.js');
const {
  getElectron,
  sleep,
  estimatePdfPageCount,
  buildPrintToPdfPayload,
  printToPdfViaObsidian,
  executeObsidianExportPdf,
} = require('./print-to-pdf.js');
const { waitForImages, renderMermaid } = require('./render.js');

/**
 * PdfPreviewModal — プレビュー UI（Obsidian `Modal` のサブクラス）
 *
 * 責務:
 *   - ヘッダー（メタ情報・再生成 / 書き出し / 印刷 / 閉じる）
 *   - body 直下に `.print > .markdown-preview-view` を構築（標準 print と同じ骨格）
 *   - MarkdownRenderer → Mermaid/画像待ち → printToPDF → iframe 表示
 *   - 一時 PDF / object URL のライフサイクル（onClose で破棄）
 *
 * 依存:
 *   - print-to-pdf.js … IPC と payload 組み立て
 *   - render.js … Mermaid / 画像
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
    this.tempPdfPath = null;
    this.objectUrl = null;
    this.savedBodyClassName = null;
    this.printRootEl = null;
  }

  /** ヘッダーを描き、すぐにプレビュー生成を始める */
  onOpen() {
    const { contentEl, modalEl } = this;
    modalEl.addClass('pdf-preview-preview-modal');
    contentEl.empty();
    this.renderChrome(contentEl);
    this.renderPreview(contentEl);
  }

  /** タイトル、メタ、再生成 / 書き出し / 印刷 / 閉じるを描く */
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

  /** ヘッダーのメタ行（ノート名 / 用紙 / 向き / ページ数）を組み立てる */
  buildMetaText(pageCount) {
    const pages =
      typeof pageCount === 'number' ? `${pageCount}ページ` : '生成中…';
    return `${this.file.basename} / ${this.settings.pageSize} / ${
      this.settings.landscape ? '横向き' : '縦向き'
    } / ${pages}（printToPDF）`;
  }

  /** 生成後のページ数をメタ行へ反映する */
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

  /** blob URL と OS temp のプレビュー PDF を削除する */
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
      await renderMermaid(bodyWrapper);
      await waitForImages(bodyWrapper);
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

  /** Obsidian 標準の PDF 書き出しコマンドを実行 */
  async exportPdf() {
    const found = EXPORT_COMMAND_IDS.some((id) => this.app.commands.findCommand(id));
    if (!found) {
      new Notice(
        'PDF 書き出しコマンドが見つかりません。Obsidian 標準の「PDF にエクスポート」を使ってください。'
      );
      return;
    }
    this.close();
    await executeObsidianExportPdf(this.app, {
      noticeOnSuccess: 'Obsidian の PDF 書き出しを実行しました',
    });
  }

  /**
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

    if (this.objectUrl) {
      window.open(this.objectUrl, '_blank');
      return;
    }

    new Notice('印刷用の PDF を開けませんでした');
  }

  /** 印刷ソース、一時 PDF、MarkdownRenderer 用 Component を破棄する */
  onClose() {
    this.detachPrintSource();
    this.cleanupTempPdf();
    this.component.unload();
    this.contentEl.empty();
    this.canvasEl = null;
    if (this.plugin && this.plugin.previewModal === this) {
      this.plugin.previewModal = null;
    }
  }
}

module.exports = { PdfPreviewModal };
