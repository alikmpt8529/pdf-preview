# PDF Preview

Obsidian 用 PDF 出力プレビュープラグイン。現在開いている Markdown ノートを、PDF 書き出し前に用紙レイアウトで確認できます。

## 機能

- A4 / Letter、縦向き / 横向きのプレビュー
- Obsidian 標準の `pdfExportSettings` との同期
- Mermaid 図のプレビュー表示
- PDF 書き出しコマンドへのショートカット
- 印刷プレビュー

## インストール

リポジトリルートから:

```bash
./scripts/install-pdf-preview.sh
./scripts/install-pdf-preview.sh /path/to/vault
```

手動の場合は、本ディレクトリの `manifest.json` / `main.js` / `styles.css` を  
`<vault>/.obsidian/plugins/pdf-preview/` にコピーし、コミュニティプラグインで有効化します。

## 使い方

1. Markdown ノートを開く
2. リボンアイコン（ファイル）をクリック、またはコマンドパレットで `PDF 出力プレビューを開く`
3. プレビューでレイアウトを確認
4. 問題なければ `PDF を書き出し` をクリック

## 設定

**設定 → PDF Preview**

| 設定 | 説明 |
|------|------|
| Obsidian 設定を同期 | `.obsidian/app.json` の `pdfExportSettings` を使う |
| 用紙サイズ | A4 / Letter |
| 横向き | 横向きプレビュー |
| 余白 | `0`=標準 / `1`=なし / `2`=最小（Obsidian と同じ） |
| ファイル名を表示 | 1 ページ目先頭にノート名 |
| 縮小率 | 10〜100% |

同期 ON のとき、用紙・余白などの個別項目は無効化され、Obsidian 側の値が優先されます。

## コマンド

- `PDF 出力プレビューを開く`
- `PDF を書き出し（現在のノート）`

## アーキテクチャ（メンテナンス用）

```
openPreview()
  → getEffectiveSettings()   # 同期 ON なら app.json をマージ
  → PdfPreviewModal
       renderPreview()
         1. 画面外 staging で MarkdownRenderer.render
         2. Mermaid 補完描画 + 図幅フィット
         3. paginateContent() でブロック単位ページ分割
       exportPdf() / printPreview()
```

### 主要ファイル

| ファイル | 役割 |
|----------|------|
| `main.js` | 設定、モーダル、ページネーション、コマンド |
| `styles.css` | 用紙サイズ、印刷 DOM、`@media print` |
| `manifest.json` | プラグイン ID / バージョン / 対応 Obsidian |

### ページ分割の要点

- Obsidian 印刷と同じ DOM（`.print > .markdown-preview-view`）を再現する
- 縮小は `transform: scale` + 幅の逆補正（`.pdf-preview-scale-wrap`）
- 高さ超過判定は `scrollHeight` と `clientHeight` の比較（0.5px 余裕）
- 1 ブロックがページ高さを超える場合は強制配置し、無限ループを避ける

### 印刷時の注意

`printPreview()` は `body.pdf-preview-is-printing` を付けてから `window.print()` する。  
印刷用 CSS はこのクラスがあるときだけ他要素を隠すので、Obsidian 標準の PDF 出力スタイルには影響しない。

### 既知の制約

- プレビューは近似であり、Electron `printToPDF` の結果と 1px 単位では一致しない場合がある
- ページ分割はブロック単位（段落・見出し・リスト等）。ブロック途中での分割は行わない
- Mermaid は `window.mermaid` が無い環境ではプレビューできない

## 開発メモ

- 変更後は `./scripts/install-pdf-preview.sh <vault>` で反映し、Obsidian をリロード
- CSS クラスは `pdf-preview-` プレフィックスで他プラグインと衝突しにくくしている
- PDF 書き出しは Obsidian 本体コマンドを呼ぶだけ（自前で PDF は生成しない）
