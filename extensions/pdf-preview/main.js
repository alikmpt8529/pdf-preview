'use strict';

/**
 * PDF Preview — Obsidian プラグイン（エントリポイント）
 *
 * Obsidian 標準の「PDF にエクスポート」と同じ経路でプレビューする:
 *   1. body 直下に `.print > .markdown-preview-view` を構築
 *   2. Electron `print-to-pdf`（printToPDF）で PDF を生成
 *   3. 生成 PDF をモーダル内に表示
 *
 * モジュール構成:
 *   - constants.js … 既定値・ラベル・定数
 *   - print-to-pdf.js … Electron IPC / 書き出しコマンド
 *   - settings.js … 設定タブ・実効設定
 *   - render.js … Mermaid / 画像待ち
 *   - modal.js … プレビュー UI
 *   - main.js … 本ファイル（Plugin）
 *
 * Community 配布時は scripts/build-plugin.js がこれらを 1 つの main.js にまとめる。
 * 開発中の vault へは scripts/install-pdf-preview.sh が分割ファイルのままコピーする。
 */

const { Plugin, Notice } = require('obsidian');

const { DEFAULT_SETTINGS } = require('./constants.js');
const { getElectron, executeObsidianExportPdf } = require('./print-to-pdf.js');
const { getEffectiveSettings, PdfPreviewSettingTab } = require('./settings.js');
const { PdfPreviewModal } = require('./modal.js');

/**
 * PdfPreviewPlugin — プラグイン本体（Obsidian `Plugin` のサブクラス）
 *
 * 責務:
 *   - 設定の load/save
 *   - 設定タブ・リボン・コマンドの登録
 *   - プレビュー起動（デスクトップ判定 → 実効設定 → Modal）
 *   - 本体の「PDF にエクスポート」コマンドのショートカット
 *
 * UI や printToPDF 本体は持たず、`PdfPreviewModal` / `print-to-pdf.js` に委譲する。
 */
module.exports = class PdfPreviewPlugin extends Plugin {
  /** 設定・設定タブ・リボン・コマンドを登録する */
  async onload() {
    await this.loadSettings();
    this.addSettingTab(new PdfPreviewSettingTab(this.app, this));

    this.addRibbonIcon('file-text', 'PDF プレビュー', () => {
      this.openPreview();
    });

    this.addCommand({
      id: 'open-pdf-preview',
      name: 'PDF 出力プレビューを開く',
      checkCallback: (checking) => {
        const file = this.getActiveMarkdownFile();
        if (!file) {
          return false;
        }
        if (!checking) {
          this.openPreview();
        }
        return true;
      },
    });

    this.addCommand({
      id: 'export-pdf-from-preview',
      name: 'PDF を書き出し（現在のノート）',
      checkCallback: (checking) => {
        const file = this.getActiveMarkdownFile();
        if (!file) {
          return false;
        }
        if (!checking) {
          this.exportCurrentPdf();
        }
        return true;
      },
    });
  }

  /** 開いているプレビューを閉じてから終了する */
  onunload() {
    if (this.previewModal) {
      this.previewModal.close();
      this.previewModal = null;
    }
  }

  /** アクティブな Markdown ファイル。対象外なら null */
  getActiveMarkdownFile() {
    const file = this.app.workspace.getActiveFile();
    if (!file || file.extension !== 'md') {
      return null;
    }
    return file;
  }

  /** data.json を既定値とマージして this.settings に載せる */
  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  /** this.settings を data.json へ保存する */
  async saveSettings() {
    await this.saveData(this.settings);
  }

  /** デスクトップ判定と対象ノート確認のあと、実効設定でプレビューを開く */
  async openPreview() {
    if (!getElectron()) {
      new Notice('PDF Preview はデスクトップ版 Obsidian でのみ利用できます');
      return;
    }

    const file = this.getActiveMarkdownFile();
    if (!file) {
      new Notice('Markdown ノートを開いてから実行してください');
      return;
    }

    const settings = await getEffectiveSettings(this.app, this.settings);
    this.previewModal = new PdfPreviewModal(this.app, this, file, settings);
    this.previewModal.open();
  }

  /** Obsidian 本体の PDF 書き出しコマンドを実行する */
  async exportCurrentPdf() {
    await executeObsidianExportPdf(this.app, {
      noticeOnSuccess: 'PDF 書き出しを実行しました',
      noticeOnFail: 'PDF 書き出しコマンドが見つかりません',
    });
  }
};
