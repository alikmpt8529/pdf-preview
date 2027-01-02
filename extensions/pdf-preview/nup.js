'use strict';

/**
 * nup.js — PDF の面付け（N-up）
 *
 * printToPDF が作った 1-up のソース PDF を読み、
 * 1 枚の用紙へ 2 ページまたは 4 ページをベクトルのまま配置する。
 * 1-up のときは入力バイト列をそのまま返す。
 *
 * ライブラリは vendor/pdf-lib.min.js を使う。
 * Community 配布では scripts/build-plugin.js がこのファイルも main.js に含める。
 */

const { t } = require('./i18n.js');

const MM_TO_PT = 72 / 25.4;
const DEFAULT_MARGIN_MM = 5;
const DEFAULT_GAP_MM = 3;
const BORDER_MM = 0.2;

/** 1 / 2 / 4 以外は 1-up として扱う */
function normalizePagesPerSheet(value) {
  const n = Number(value);
  return n === 2 || n === 4 ? n : 1;
}

/** mm を PDF ポイントへ変換する */
function mmToPt(mm) {
  return Number(mm) * MM_TO_PT;
}

/** 同梱の pdf-lib を読み込む */
function loadPdfLib() {
  return require('./vendor/pdf-lib.min.js');
}

/**
 * ソースページ数と N から、面付け後の物理ページ数を返す。
 * @param {number} sourcePageCount
 * @param {number} pagesPerSheet
 * @returns {number}
 */
function countPhysicalPages(sourcePageCount, pagesPerSheet) {
  const count = Number(sourcePageCount) || 0;
  const n = normalizePagesPerSheet(pagesPerSheet);
  if (count <= 0) {
    return 0;
  }
  return n === 1 ? count : Math.ceil(count / n);
}

/**
 * 2-up では物理ページの向きをソースと逆にする。
 * 4-up と 1-up はソースと同じ向きを使う。
 */
function sheetSizeForNup(sourceSize, pagesPerSheet) {
  const n = normalizePagesPerSheet(pagesPerSheet);
  if (n === 2) {
    return { width: sourceSize.height, height: sourceSize.width };
  }
  return { width: sourceSize.width, height: sourceSize.height };
}

/**
 * 物理ページ上の各枠（左下原点）を返す。
 * 読み順は左→右、上→下。
 *
 * @param {{ width: number, height: number }} sheetSize
 * @param {number} pagesPerSheet
 * @param {number} marginMm
 * @param {number} gapMm
 * @returns {Array<{ x: number, y: number, width: number, height: number }>}
 */
function computeSlots(sheetSize, pagesPerSheet, marginMm, gapMm) {
  const n = normalizePagesPerSheet(pagesPerSheet);
  const margin = mmToPt(marginMm == null ? DEFAULT_MARGIN_MM : marginMm);
  const gap = mmToPt(gapMm == null ? DEFAULT_GAP_MM : gapMm);
  const cols = n === 1 ? 1 : 2;
  const rows = n === 4 ? 2 : 1;
  const innerWidth = sheetSize.width - margin * 2;
  const innerHeight = sheetSize.height - margin * 2;
  const slotWidth = (innerWidth - gap * (cols - 1)) / cols;
  const slotHeight = (innerHeight - gap * (rows - 1)) / rows;
  const slots = [];

  for (let index = 0; index < n; index += 1) {
    const col = index % cols;
    const rowFromTop = Math.floor(index / cols);
    slots.push({
      x: margin + col * (slotWidth + gap),
      y: margin + (rows - 1 - rowFromTop) * (slotHeight + gap),
      width: slotWidth,
      height: slotHeight,
    });
  }

  return slots;
}

/**
 * 枠内へ等比縮小し、中央寄せした描画矩形を返す。
 */
function fitPageInSlot(pageSize, slot) {
  const scale = Math.min(slot.width / pageSize.width, slot.height / pageSize.height);
  const width = pageSize.width * scale;
  const height = pageSize.height * scale;
  return {
    x: slot.x + (slot.width - width) / 2,
    y: slot.y + (slot.height - height) / 2,
    width,
    height,
    scale,
  };
}

/**
 * PDF のページ数を返す。pdf-lib のオブジェクトストリームでも数えられる。
 * 読めないときは null。
 */
async function countPdfPages(pdfBytes) {
  try {
    const { PDFDocument } = loadPdfLib();
    const doc = await PDFDocument.load(pdfBytes);
    return doc.getPageCount();
  } catch (_error) {
    return null;
  }
}

/**
 * ソース PDF を N-up したバイト列を返す。
 * `pagesPerSheet === 1` のときは入力をそのまま返す。
 *
 * @param {Uint8Array|Buffer} sourceBytes
 * @param {{ pagesPerSheet?: number, nupMarginMm?: number, nupGapMm?: number, nupBorder?: boolean }} options
 * @returns {Promise<Uint8Array|Buffer>}
 */
async function imposePdf(sourceBytes, options = {}) {
  const pagesPerSheet = normalizePagesPerSheet(options.pagesPerSheet);
  if (pagesPerSheet === 1) {
    return sourceBytes;
  }

  const { PDFDocument, rgb } = loadPdfLib();
  const sourceDoc = await PDFDocument.load(sourceBytes);
  const sourcePages = sourceDoc.getPages();
  if (!sourcePages.length) {
    throw new Error(t('noPages'));
  }

  const outputDoc = await PDFDocument.create();
  const sheet = sheetSizeForNup(sourcePages[0].getSize(), pagesPerSheet);
  const slots = computeSlots(
    sheet,
    pagesPerSheet,
    options.nupMarginMm,
    options.nupGapMm
  );
  const drawBorder = options.nupBorder !== false;
  const borderWidth = mmToPt(BORDER_MM);
  const embeddedPages = await outputDoc.embedPages(sourcePages);

  for (let start = 0; start < sourcePages.length; start += pagesPerSheet) {
    const sheetPage = outputDoc.addPage([sheet.width, sheet.height]);

    for (let slotIndex = 0; slotIndex < pagesPerSheet; slotIndex += 1) {
      const sourceIndex = start + slotIndex;
      if (sourceIndex >= sourcePages.length) {
        break;
      }

      const fitted = fitPageInSlot(sourcePages[sourceIndex].getSize(), slots[slotIndex]);
      sheetPage.drawPage(embeddedPages[sourceIndex], {
        x: fitted.x,
        y: fitted.y,
        width: fitted.width,
        height: fitted.height,
      });

      if (drawBorder) {
        sheetPage.drawRectangle({
          x: fitted.x,
          y: fitted.y,
          width: fitted.width,
          height: fitted.height,
          borderColor: rgb(0.55, 0.55, 0.55),
          borderWidth,
        });
      }
    }
  }

  return outputDoc.save();
}

module.exports = {
  MM_TO_PT,
  normalizePagesPerSheet,
  mmToPt,
  countPhysicalPages,
  countPdfPages,
  sheetSizeForNup,
  computeSlots,
  fitPageInSlot,
  imposePdf,
};
