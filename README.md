# pdf-preview

Obsidian 用 **PDF 出力プレビュー** プラグインと、vault へのインストールスクリプトをまとめたリポジトリです。

現在開いている Markdown ノートを、**Obsidian 標準と同じ `printToPDF` 経路**で PDF 化し、本書き出し前にレイアウトを確認できます。

## 構成

```
pdf-preview/
├── extensions/pdf-preview/   # Obsidian プラグイン本体
│   ├── main.js               # PdfPreviewPlugin（エントリ）
│   ├── constants.js          # 既定値・定数
│   ├── print-to-pdf.js       # Electron IPC / 書き出し
│   ├── settings.js           # PdfPreviewSettingTab・実効設定
│   ├── render.js             # Mermaid / 画像待ち
│   ├── modal.js              # PdfPreviewModal（プレビュー UI）
│   ├── styles.css
│   ├── manifest.json
│   └── README.md
└── scripts/
    ├── install-pdf-preview.sh      # vault へコピー＆有効化
    └── obsidian-pdf-preview.sh     # 上記の薄いラッパー
```

## クイックスタート

```bash
# このリポジトリ直下を vault としてインストールする場合
./scripts/install-pdf-preview.sh

# 別 vault を指定する場合
./scripts/install-pdf-preview.sh /path/to/vault
```

反映後、Obsidian で Markdown を開き、コマンドパレットから「PDF 出力プレビューを開く」を実行します。

詳細な機能・設定・開発時の注意点は [extensions/pdf-preview/README.md](extensions/pdf-preview/README.md) を参照してください。

## ライセンス

リポジトリ内の記述に従います（未指定の場合は作者の方針に合わせて追加してください）。
