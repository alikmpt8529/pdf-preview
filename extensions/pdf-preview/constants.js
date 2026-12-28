'use strict';

/**
 * constants.js — プラグイン全体で使う定数
 *
 * 設定の既定値、用紙・余白の選択肢、本体コマンド ID、
 * 印刷ソースの CSS クラス、タイムアウトをここに集める。
 * 値を変えるときは settings.js / print-to-pdf.js / インストールスクリプトの
 * default_data も揃える。
 *
 * UI 文言は Obsidian の sentence case に合わせる。
 * コマンド ID にプラグイン ID `pdf-preview` は含めない。
 */

/** プラグイン未設定時の既定値。data.json に無いキーを埋める */

const DEFAULT_SETTINGS = {
  pageSize: 'A4',
  landscape: false,
  margin: '0',
  includeName: false,
  downscalePercent: 100,
  syncFromObsidian: true,
  pagesPerSheet: 1,
  nupMarginMm: 5,
  nupGapMm: 3,
  nupBorder: true,
};

/** 1 枚の用紙に載せる論理ページ数 */
const PAGES_PER_SHEET_OPTIONS = {
  1: '1 page',
  2: '2 pages',
  4: '4 pages',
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
 * 表示は内部番号を出さず、Obsidian 本体と同じ語にする。
 */
const MARGIN_LABELS = {
  '0': 'Default',
  '2': 'Minimal',
  '1': 'None',
};

/** Obsidian 本体の PDF 書き出しコマンド ID（バージョン差を吸収） */
const EXPORT_COMMAND_IDS = [
  'export-pdf',
  'workspace:export-pdf',
  'app:export-pdf',
  'app:export-to-pdf',
];

/** body 直下の一時印刷ソースに付与する識別クラス */
const PRINT_SOURCE_CLASS = 'pdf-preview-print-source';

/** print-to-pdf の完了待ち上限。超えたらプレビュー生成を失敗にする */
const PDF_READY_TIMEOUT_MS = 60000;

/** Markdown 描画後、printToPDF する前にレイアウト確定を待つ時間 */
const PRINT_SETTLE_MS = 200;

module.exports = {
  DEFAULT_SETTINGS,
  PAGE_SIZE_OPTIONS,
  PAGES_PER_SHEET_OPTIONS,
  MARGIN_LABELS,
  EXPORT_COMMAND_IDS,
  PRINT_SOURCE_CLASS,
  PDF_READY_TIMEOUT_MS,
  PRINT_SETTLE_MS,
};
