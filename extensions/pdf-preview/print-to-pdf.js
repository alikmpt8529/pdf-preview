'use strict';

const { Notice } = require('obsidian');
const {
  EXPORT_COMMAND_IDS,
  PDF_READY_TIMEOUT_MS,
} = require('./constants.js');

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
