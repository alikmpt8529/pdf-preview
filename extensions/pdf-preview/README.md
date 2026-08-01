# PDF Preview

Obsidian 用 PDF 出力プレビュープラグイン。現在開いている Markdown ノートを、**Obsidian 標準の「PDF にエクスポート」と同じ `printToPDF` 経路**で生成し、書き出し前に確認できます。

## 機能

- Obsidian 標準と同じ Electron `print-to-pdf`（`printToPDF`）でプレビュー生成
- A3 / A4 / A5 / Legal / Letter / Tabloid、縦向き / 横向き
- Obsidian 標準の `pdfExportSettings` との同期（推奨）
- Mermaid 図のプレビュー表示
- PDF 書き出しコマンドへのショートカット
- 生成 PDF を OS 既定アプリで開いて印刷

## インストール

リポジトリルートから:

```bash
./scripts/install-pdf-preview.sh
./scripts/install-pdf-preview.sh /path/to/vault
```

手動の場合は、本ディレクトリの `manifest.json` / `styles.css` / すべての `*.js` を  
`<vault>/.obsidian/plugins/pdf-preview/` にコピーし、コミュニティプラグインで有効化します。

**デスクトップ版 Obsidian 専用**です（`printToPDF` を使うため）。

## 使い方

1. Markdown ノートを開く
2. リボンアイコン（ファイル）をクリック、またはコマンドパレットで `PDF 出力プレビューを開く`
3. プレビューでレイアウトを確認（必要なら「再生成」）
4. 問題なければ `PDF を書き出し` をクリック

## 設定

**設定 → PDF Preview**

| 設定 | 説明 |
|------|------|
| Obsidian 設定を同期 | `.obsidian/app.json` の `pdfExportSettings` を使う（推奨） |
| 用紙サイズ | A3 / A4 / A5 / Legal / Letter / Tabloid |
| 横向き | 横向きプレビュー |
| 余白 | `0`=標準 / `2`=最小 / `1`=なし（Obsidian と同じ marginsType） |
| ファイル名を表示 | 1 ページ目先頭にノート名 |
| 縮小率 | 10〜100%（printToPDF の scale） |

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
         1. body 直下に `.print > .markdown-preview-view` を構築
            （Obsidian 標準 print() と同じ骨格・theme-light）
         2. MarkdownRenderer + Mermaid 補完
         3. ipcRenderer.send('print-to-pdf', options)
            （本体と同じ marginsType / scale / pageSize）
         4. 生成 PDF を blob URL で iframe 表示
       exportPdf()  … 本体のエクスポートコマンド
       printPreview() … 一時 PDF を OS で開く
```

### 主要ファイル

| ファイル | 役割 |
|----------|------|
| `main.js` | エントリポイント（Plugin・コマンド） |
| `constants.js` | 既定値・用紙/余白ラベル・定数 |
| `print-to-pdf.js` | Electron IPC・printToPDF・本体書き出し |
| `settings.js` | 設定タブ・`getEffectiveSettings` |
| `render.js` | Mermaid 補完・画像読み込み待ち |
| `modal.js` | プレビュー UI・生成フロー |
| `styles.css` | モーダル・iframe・一時 `.print` ソース |
| `manifest.json` | プラグイン ID / バージョン / Desktop only |

### クラス

| クラス | ファイル | 親クラス | 説明 |
|--------|----------|----------|------|
| `PdfPreviewPlugin` | `main.js` | `Plugin` | プラグイン本体。設定の永続化、リボン/コマンド登録、プレビュー起動。UI や PDF 生成は他モジュールへ委譲 |
| `PdfPreviewModal` | `modal.js` | `Modal` | プレビューモーダル。`.print` DOM 構築 → printToPDF → iframe 表示。一時 PDF の寿命管理 |
| `PdfPreviewSettingTab` | `settings.js` | `PluginSettingTab` | 設定画面。同期トグルと用紙/余白などの UI。同期 ON 時は個別項目を無効化 |

関係の概略:

```
PdfPreviewPlugin
  ├─ PdfPreviewSettingTab   # 設定 → コミュニティプラグイン設定に表示
  └─ openPreview()
       └─ PdfPreviewModal   # モーダル内で printToPDF まで完結
```

### Obsidian 標準との対応

| 項目 | 本体 | 本プラグイン |
|------|------|--------------|
| DOM | `body > .print > .markdown-preview-view` | 同じ |
| テーマ | 一時的に `theme-light` | 同じ |
| 生成 | `ipcRenderer.send('print-to-pdf', …)` | 同じ |
| 余白 | `marginsType` + None/Minimal 時は margins=0 | 同じ |
| 縮小 | `scale = downscalePercent/100` | 同じ |
| 改ページ | Chromium printToPDF | 同じ（自前分割なし） |

### 既知の制約

- デスクトップ版専用（モバイルでは起動時に通知して終了）
- Markdown 描画は公開 API の `MarkdownRenderer` を使う（本体内部の print 後処理と完全同一ではない場合がある）
- プレビュー用一時 PDF は OS の temp に書き、モーダル閉じ時に削除する
- 画面上の退避スタイルは `@media screen` 限定。print メディアに適用すると空 PDF になる

## 開発メモ

- 変更後は `./scripts/install-pdf-preview.sh <vault>` で反映し、Obsidian をリロード
- CSS クラスは `pdf-preview-` プレフィックスで他プラグインと衝突しにくくしている
- 「PDF を書き出し」は Obsidian 本体コマンドを呼ぶだけ（設定ダイアログ付きの本書き出し）
