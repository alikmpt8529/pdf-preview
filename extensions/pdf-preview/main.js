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
 *   - constants.js … 既定値・定数
 *   - i18n.js … 表示言語と文言
 *   - print-to-pdf.js … Electron IPC / 書き出しコマンド
 *   - settings.js … 設定タブ・実効設定
 *   - render.js … Mermaid / 画像待ち
 *   - modal.js … プレビュー UI
 *   - nup.js … 2-up / 4-up の面付け
 *   - vendor/pdf-lib.min.js … 面付け用ライブラリ
 *   - main.js … 本ファイル（Plugin）
 *
 * Community 配布時は scripts/build-plugin.js がこれらを 1 つの main.js にまとめる。
 * 開発中の vault へは scripts/install-pdf-preview.sh が分割ファイルのままコピーする。
 *
 * コマンド ID と表示名にプラグイン ID / プラグイン名は含めない。
 * Obsidian が `pdf-preview:` と `PDF Preview:` を前置する。
 */

const { Plugin, Notice, MarkdownView, TFile, setTooltip } = require('obsidian');

const { DEFAULT_SETTINGS } = require('./constants.js');
const { MESSAGES, setLanguage, t } = require('./i18n.js');
const { getElectron, executeObsidianExportPdf } = require('./print-to-pdf.js');
const { getEffectiveSettings, PdfPreviewSettingTab } = require('./settings.js');
const { PdfPreviewModal } = require('./modal.js');

/**
 * PdfPreviewPlugin — プラグイン本体（Obsidian `Plugin` のサブクラス）
 *
 * 責務:
 *   - 設定の load/save
 *   - 設定タブ・リボン・コマンドの登録
 *   - プレビュー起動（デスクトップ判定 → 既存モーダルを閉じる → 実効設定 → Modal）
 *   - 本体の「PDF にエクスポート」コマンドのショートカット
 *
 * UI や printToPDF 本体は持たず、`PdfPreviewModal` / `print-to-pdf.js` に委譲する。
 */
module.exports = class PdfPreviewPlugin extends Plugin {
  /** 設定・設定タブ・リボン・コマンドを登録する */
  async onload() {
    await this.loadSettings();
    this.addSettingTab(new PdfPreviewSettingTab(this.app, this));

    // Obsidian は登録時の文言でリボンの並び順を覚えるため、固定の英語で登録してから訳す
    this.ribbonEl = this.addRibbonIcon('file-text', MESSAGES.en.ribbonOpen, () => {
      this.openPreview();
    });
    this.localizedCommands = [];

    this.addLocalizedCommand('commandOpen', {
      id: 'open-preview',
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

    this.addLocalizedCommand('commandExport', {
      id: 'export-current',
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

    this.applyLanguage();
  }

  /** 表示名を言語に合わせて差し替えられるコマンドを登録する */
  addLocalizedCommand(key, command) {
    const registered = this.addCommand({ ...command, name: t(key) });
    this.localizedCommands.push({ key, command: registered });
  }

  /** 設定の言語を反映し、登録済みのリボンとコマンドの表示名を更新する */
  applyLanguage() {
    setLanguage(this.settings.language);
    if (this.ribbonEl) {
      setTooltip(this.ribbonEl, t('ribbonOpen'));
    }
    for (const { key, command } of this.localizedCommands) {
      command.name = `${this.manifest.name}: ${t(key)}`;
    }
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
    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (view && view.file instanceof TFile && view.file.extension === 'md') {
      return view.file;
    }

    const file = this.app.workspace.getActiveFile();
    if (file instanceof TFile && file.extension === 'md') {
      return file;
    }
    return null;
  }

  /** data.json を既定値とマージして this.settings に載せる */
  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
    setLanguage(this.settings.language);
  }

  /** this.settings を data.json へ保存する */
  async saveSettings() {
    await this.saveData(this.settings);
  }

  /** デスクトップ判定と対象ノート確認のあと、実効設定でプレビューを開く */
  async openPreview() {
    if (!getElectron()) {
      new Notice(t('desktopOnly'));
      return;
    }

    const file = this.getActiveMarkdownFile();
    if (!file) {
      new Notice(t('noActiveNote'));
      return;
    }

    // 実効設定の読み込み中に再実行されると、複数モーダルが残る
    if (this.openingPreview) {
      return;
    }
    this.openingPreview = true;

    try {
      // 既存モーダルを閉じてから参照を差し替え、一時 PDF を onClose で破棄する
      if (this.previewModal) {
        this.previewModal.close();
      }

      const settings = await getEffectiveSettings(this.app, this.settings);
      this.previewModal = new PdfPreviewModal(this.app, this, file, settings);
      this.previewModal.open();
    } finally {
      this.openingPreview = false;
    }
  }

  /** Obsidian 本体の PDF 書き出しコマンドを実行する */
  async exportCurrentPdf() {
    await executeObsidianExportPdf(this.app, {
      noticeOnSuccess: t('exportOpened'),
      noticeOnFail: t('exportNotFound'),
    });
  }
};
