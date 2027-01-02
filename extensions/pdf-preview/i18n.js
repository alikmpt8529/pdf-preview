'use strict';

/**
 * i18n.js — 画面に出す文言の多言語化
 *
 * 設定 `language` は 'auto' / 'en' / 'ja'。
 * 'auto' は Obsidian の表示言語に合わせ、未対応の言語なら英語にする。
 * 文言を足すときは en と ja の両方に同じキーを足す。
 * 値は文字列、または引数を受け取って文字列を返す関数。
 */

const obsidian = require('obsidian');

const MESSAGES = {
  en: {
    ribbonOpen: 'Open PDF preview',
    commandOpen: 'Open preview',
    commandExport: 'Export PDF',
    desktopOnly: 'PDF Preview is available in the desktop app only.',
    noActiveNote: 'Open a Markdown note, then try again.',
    exportOpened: 'Opened the PDF export dialog.',
    exportNotFound: 'Could not find the PDF export command.',
    exportNotFoundModal:
      'Could not find the PDF export command. Use Export to PDF from Obsidian instead.',
    exportOpenedModal: 'Opened the Obsidian PDF export dialog.',

    language: 'Language',
    languageDesc: 'Choose the display language of this plugin.',
    languageAuto: 'Same as Obsidian',
    sync: 'Sync with Obsidian',
    syncOnDesc: 'Paper size and the other layout options follow Obsidian PDF export settings.',
    syncOffDesc: 'Use PDF export settings from this vault. Recommended.',
    paperSize: 'Paper size',
    sameChoices: 'Same choices as Obsidian PDF export.',
    landscape: 'Landscape',
    landscapeDesc: 'Preview in landscape orientation.',
    margin: 'Margin',
    marginDefault: 'Default',
    marginMinimal: 'Minimal',
    marginNone: 'None',
    showFileName: 'Show file name',
    showFileNameDesc: 'Show the note name as a heading on the first page.',
    scale: 'Scale',
    scaleDesc: 'Same downscale percent as Obsidian PDF export, from 10 to 100.',
    imposition: 'Page imposition',
    pagesPerSheet: 'Pages per sheet',
    pagesPerSheetDesc: 'Place 1, 2, or 4 pages on one sheet. Available even when sync is on.',
    pageOption: (n) => (n === 1 ? '1 page' : `${n} pages`),
    showBorders: 'Show borders',
    showBordersDesc: 'Draw a thin line around each imposed page.',
    outerMargin: 'Outer margin',
    outerMarginDesc: 'Sheet margin in millimeters. Default is 5.',
    pageGap: 'Page gap',
    pageGapDesc: 'Gap between imposed pages in millimeters. Default is 3.',

    title: 'PDF preview',
    regenerate: 'Regenerate',
    saveLayout: 'Save this layout',
    exportPdf: 'Export PDF',
    print: 'Print',
    portrait: 'Portrait',
    generating: 'Generating…',
    impositionFailedLabel: '1-up (imposition failed)',
    sheetPortrait: 'sheet is portrait',
    sheetLandscape: 'sheet is landscape',
    sheets: (n) => `${n} ${n === 1 ? 'sheet' : 'sheets'}`,
    logicalPages: (n) => ` (${n} logical ${n === 1 ? 'page' : 'pages'})`,
    generatingLong: 'Generating a PDF with the same print-to-PDF path as Obsidian…',
    emptySource: 'The print source is empty. Markdown rendering may have failed.',
    pdfNotCreated: 'The PDF file was not created.',
    impositionFailed: (msg) => `Imposition failed, so the preview is 1-up: ${msg}`,
    previewError: (msg) => `Could not generate the preview: ${msg}`,
    previewFailed: 'Preview failed',
    nothingToSave: 'No PDF is ready to save. Generate the preview first.',
    saved: 'Saved the PDF.',
    saveError: (msg) => `Could not save the PDF: ${msg}`,
    downloadStarted: 'Started downloading the PDF.',
    saveDialogError: 'Could not open the save dialog.',
    nothingToPrint: 'No PDF is ready to print. Generate the preview first.',
    printOpened: 'Opened the generated PDF. Print it from that viewer.',
    printError: 'Could not open the PDF for printing.',

    electronUnavailable: 'Electron is unavailable. Use the desktop app.',
    timeout: 'PDF generation timed out.',
    noPages: 'There are no pages to impose.',
  },
  ja: {
    ribbonOpen: 'PDF プレビューを開く',
    commandOpen: 'プレビューを開く',
    commandExport: 'PDF を書き出し',
    desktopOnly: 'PDF Preview はデスクトップ版でのみ利用できます。',
    noActiveNote: 'Markdown ノートを開いてから実行してください。',
    exportOpened: 'PDF 書き出しダイアログを開きました。',
    exportNotFound: 'PDF 書き出しコマンドが見つかりません。',
    exportNotFoundModal:
      'PDF 書き出しコマンドが見つかりません。Obsidian 標準の「PDF にエクスポート」を使ってください。',
    exportOpenedModal: 'Obsidian の PDF 書き出しダイアログを開きました。',

    language: '言語',
    languageDesc: 'このプラグインの表示言語を選びます。',
    languageAuto: 'Obsidian と同じ',
    sync: 'Obsidian と同期',
    syncOnDesc: '用紙サイズなどのレイアウトは、Obsidian の PDF 書き出し設定に従います。',
    syncOffDesc: 'この vault の PDF 書き出し設定を使います（推奨）。',
    paperSize: '用紙サイズ',
    sameChoices: 'Obsidian の PDF 書き出しと同じ選択肢です。',
    landscape: '横向き',
    landscapeDesc: '横向きでプレビューします。',
    margin: '余白',
    marginDefault: '標準',
    marginMinimal: '最小',
    marginNone: 'なし',
    showFileName: 'ファイル名を表示',
    showFileNameDesc: '1 ページ目の先頭にノート名を見出しとして表示します。',
    scale: '縮小率',
    scaleDesc: 'Obsidian の PDF 書き出しと同じ縮小率です（10〜100%）。',
    imposition: 'ページ分割',
    pagesPerSheet: '1 枚あたりのページ数',
    pagesPerSheetDesc: '1 枚の用紙に 1、2、4 ページを配置します。同期中でも変更できます。',
    pageOption: (n) => `${n} ページ`,
    showBorders: '境界線を表示',
    showBordersDesc: '配置した各ページの周りに細い線を引きます。',
    outerMargin: '外周余白',
    outerMarginDesc: '用紙の外周の余白（mm）です。既定は 5 です。',
    pageGap: 'ページ間隔',
    pageGapDesc: '配置したページ同士の間隔（mm）です。既定は 3 です。',

    title: 'PDF プレビュー',
    regenerate: '再生成',
    saveLayout: 'この配置で保存',
    exportPdf: 'PDF を書き出し',
    print: '印刷',
    portrait: '縦向き',
    generating: '生成中…',
    impositionFailedLabel: '1-up（面付け失敗）',
    sheetPortrait: '用紙は縦向き',
    sheetLandscape: '用紙は横向き',
    sheets: (n) => `${n} 枚`,
    logicalPages: (n) => `（元のページ数: ${n}）`,
    generatingLong: 'Obsidian と同じ方法で PDF を生成しています…',
    emptySource: '印刷する内容が空です。Markdown の描画に失敗した可能性があります。',
    pdfNotCreated: 'PDF ファイルが生成されませんでした。',
    impositionFailed: (msg) => `面付けに失敗したため、1-up で表示します: ${msg}`,
    previewError: (msg) => `プレビューを生成できませんでした: ${msg}`,
    previewFailed: 'プレビュー失敗',
    nothingToSave: '保存できる PDF がありません。先にプレビューを生成してください。',
    saved: 'PDF を保存しました。',
    saveError: (msg) => `PDF を保存できませんでした: ${msg}`,
    downloadStarted: 'PDF のダウンロードを開始しました。',
    saveDialogError: '保存ダイアログを開けませんでした。',
    nothingToPrint: '印刷できる PDF がありません。先にプレビューを生成してください。',
    printOpened: '生成した PDF を開きました。そのビューアから印刷してください。',
    printError: '印刷用の PDF を開けませんでした。',

    electronUnavailable: 'Electron を利用できません。デスクトップ版を使ってください。',
    timeout: 'PDF の生成がタイムアウトしました。',
    noPages: '面付けするページがありません。',
  },
};

let currentLanguage = 'en';

/** 'auto' / 'en' / 'ja' 以外は 'auto' として扱う */
function normalizeLanguage(value) {
  return value === 'en' || value === 'ja' ? value : 'auto';
}

/** Obsidian の表示言語。getLanguage() は 1.8.7 以降なので、古い版では同じ規則で求める */
function getAppLanguage() {
  try {
    if (typeof obsidian.getLanguage === 'function') {
      return obsidian.getLanguage();
    }
    return window.localStorage.getItem('language') || window.navigator.language || 'en';
  } catch (_error) {
    return 'en';
  }
}

/** 設定値から実際に使う言語を決める */
function setLanguage(value) {
  const setting = normalizeLanguage(value);
  const lang = setting === 'auto' ? String(getAppLanguage()).split('-')[0] : setting;
  currentLanguage = lang === 'ja' ? 'ja' : 'en';
  return currentLanguage;
}

/** 現在の言語の文言を返す。無ければ英語を使う */
function t(key, ...args) {
  const message = MESSAGES[currentLanguage][key] ?? MESSAGES.en[key] ?? key;
  return typeof message === 'function' ? message(...args) : message;
}

/** 言語ドロップダウンの選択肢。各言語名はその言語で書く */
function getLanguageOptions() {
  return {
    auto: t('languageAuto'),
    en: 'English',
    ja: '日本語',
  };
}

module.exports = {
  MESSAGES,
  normalizeLanguage,
  setLanguage,
  t,
  getLanguageOptions,
};
