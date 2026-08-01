'use strict';

/** 画像の読み込み完了を待つ（失敗しても続行） */
async function waitForImages(containerEl) {
  const images = Array.from(containerEl.querySelectorAll('img'));
  if (!images.length) {
    return;
  }
  await Promise.all(
    images.map(
      (img) =>
        new Promise((resolve) => {
          if (img.complete) {
            resolve();
            return;
          }
          const done = () => resolve();
          img.addEventListener('load', done, { once: true });
          img.addEventListener('error', done, { once: true });
        })
    )
  );
}

/** Obsidian 本体が未描画の `.mermaid` を補完 */
async function renderMermaid(containerEl) {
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

module.exports = {
  waitForImages,
  renderMermaid,
};
