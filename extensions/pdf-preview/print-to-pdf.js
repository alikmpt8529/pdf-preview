'use strict';

/**
 * print-to-pdf.js — PDF 生成と本体書き出し
 *
 * Obsidian デスクトップの Electron IPC `print-to-pdf` を呼び、
 * 標準の「PDF にエクスポート」と同じ printToPDF 経路でファイルを作る。
 * 本書き出しは自前保存せず、本体コマンドへ委譲する。
 *
 * デスクトップ専用。`getElectron()` が null ならモバイル等で使えない。
 */

const { Notice } = require('obsidian');
const {
  EXPORT_COMMAND_IDS,
  PDF_READY_TIMEOUT_MS,
} = require('./constants.js');

/** Electron モジュールを返す。使えない環境では null */
function getElectron() {
  try {
    return require('electron');
  } catch (_error) {
    return null;
  }
}

/** 縮小率（%）を printToPDF の scale に変換し、0.1〜2 に収める */
function clampScale(downscalePercent) {
  return Math.max(0.1, Math.min(2, downscalePercent / 100));
}

/** 指定ミリ秒だけ待つ */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** PDF バイト列からページ数を概算（/Type /Page を数える。失敗時は null） */
function estimatePdfPageCount(pdfBuffer) {
  try {
    const bytes = Buffer.isBuffer(pdfBuffer) ? pdfBuffer : Buffer.from(pdfBuffer);
    const text = bytes.toString('latin1');
    const matches = text.match(/\/Type\s*\/Page\b/g);
    return matches && matches.length > 0 ? matches.length : null;
  } catch (_error) {
    return null;
  }
}

/**
 * 実効設定から print-to-pdf IPC の payload を組み立てる。
 * marginsType が 1（なし）または 2（最小）のときは margins を明示的に 0 にする。
 */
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
      new Error('Electron is unavailable. Use the desktop app.')
    );
  }

  const { ipcRenderer } = electron;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('PDF generation timed out.'));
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

/**
 * Obsidian 標準の PDF 書き出しコマンドを探して実行する。
 * @returns {Promise<boolean>} 実行できたとき true
 */
async function executeObsidianExportPdf(app, { noticeOnSuccess, noticeOnFail } = {}) {
  for (const commandId of EXPORT_COMMAND_IDS) {
    if (app.commands.findCommand(commandId)) {
      await app.commands.executeCommandById(commandId);
      if (noticeOnSuccess) {
        new Notice(noticeOnSuccess);
      }
      return true;
    }
  }
  if (noticeOnFail) {
    new Notice(noticeOnFail);
  }
  return false;
}

module.exports = {
  getElectron,
  clampScale,
  sleep,
  estimatePdfPageCount,
  buildPrintToPdfPayload,
  printToPdfViaObsidian,
  executeObsidianExportPdf,
};
