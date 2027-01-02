# PDF Preview

Preview the current Markdown note as PDF before export, using the same print-to-PDF path as Obsidian.

利用者向けの説明、インストール、開示事項はリポジトリルートの [README.md](../../README.md) を正とする。このファイルはソース配置のメモである。

## Source layout

| File | Role |
|------|------|
| `main.js` | プラグイン本体。設定・リボン・コマンドを登録し、プレビューを開く |
| `constants.js` | 既定値、用紙・余白ラベル、コマンド ID、タイムアウト |
| `i18n.js` | 表示言語の切り替えと、英語・日本語の文言 |
| `print-to-pdf.js` | Electron の print-to-pdf IPC と、本体の PDF 書き出しコマンド |
| `settings.js` | 設定画面と、Obsidian の pdfExportSettings を反映した実効設定。設定フォルダは `Vault.configDir` |
| `render.js` | printToPDF 前の画像待ちと Mermaid 補完 |
| `modal.js` | プレビュー画面。印刷ソース構築、PDF 生成、N-up、iframe 表示、保存、一時ファイル削除 |
| `nup.js` | ソース PDF を 2-up / 4-up に面付けする |
| `vendor/pdf-lib.min.js` | 面付け用の pdf-lib。開発インストール時にコピーし、公開ビルドでは `main.js` に含める |
| `styles.css` | モーダル、iframe、生成中だけ置く印刷ソース |
| `manifest.json` | プラグイン ID と版。ルートの `manifest.json` と一致させる。JSON なのでコメントは書けない |

Community releases ship a bundled `main.js`. Build it with:

```bash
node scripts/build-plugin.js
```

## Local install

```bash
./scripts/install-pdf-preview.sh /path/to/vault
```

開発中は分割 JS をそのままコピーする。公開と同じ 3 ファイルで試す場合は先に `node scripts/build-plugin.js` を実行し、`--bundle` を付ける。

`scripts/build-plugin.js` は結合、`scripts/verify-release.js` は提出前チェック、`scripts/obsidian-pdf-preview.sh` は旧名の互換ラッパー。

Desktop only. Design notes: [docs/README.md](../../docs/README.md).
