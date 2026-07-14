# PDF Preview

Obsidian 用 PDF 出力プレビュープラグイン。現在開いている Markdown ノートを、PDF 書き出し前に用紙レイアウトで確認できます。

## 機能

- A4 / Letter、縦向き / 横向きのプレビュー
- Obsidian 標準の `pdfExportSettings` との同期
- Mermaid 図のプレビュー表示
- PDF 書き出しコマンドへのショートカット
- 印刷プレビュー

## インストール

```bash
./scripts/install-pdf-preview.sh
./scripts/install-pdf-preview.sh ../self-study
```

## 使い方

1. Markdown ノートを開く
2. リボンアイコン（ファイル）をクリック、またはコマンドパレットで `PDF 出力プレビューを開く`
3. プレビューでレイアウトを確認
4. 問題なければ `PDF を書き出し` をクリック

## 設定

**設定 → PDF Preview**

| 設定 | 説明 |
|------|------|
| Obsidian 設定を同期 | `.obsidian/app.json` の PDF 設定を使う |
| 用紙サイズ | A4 / Letter |
| 横向き | 横向きプレビュー |
| 余白 | 0〜2 |
| ファイル名を表示 | 先頭にノート名 |
| 縮小率 | 50〜100% |

## コマンド

- `PDF 出力プレビューを開く`
- `PDF を書き出し（現在のノート）`
