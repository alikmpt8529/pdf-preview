# PDF Preview

Preview the current Markdown note as PDF before export, using the same print-to-PDF path as Obsidian.

現在の Markdown ノートを、Obsidian 標準の「PDF にエクスポート」と同じ `printToPDF` 経路で PDF 化し、書き出し前に確認します。

This is a third-party community plugin. It is not made by Obsidian.

## Features

- Generate a preview PDF with the same Electron `print-to-PDF` path as Obsidian
- Paper size: A3, A4, A5, Legal, Letter, Tabloid
- Portrait or landscape
- Optional sync with Obsidian `pdfExportSettings`
- Mermaid diagrams in the preview
- Shortcut to Obsidian's PDF export command
- Open the generated PDF in the system viewer for printing

## Requirements

- Obsidian 1.4.0 or later
- Desktop app only (Windows, macOS, Linux)

Mobile is not supported because the plugin uses Electron and Node.js APIs.

## Installation

### Community plugins

After the plugin is listed in the community directory:

1. Open **Settings → Community plugins**.
2. Select **Browse** and search for **PDF Preview**.
3. Install and enable the plugin.

### Manual installation

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/alikmpt8529/pdf-preview/releases).
2. Create the folder `<vault>/.obsidian/plugins/pdf-preview/`.
3. Copy the three files into that folder.
4. Reload Obsidian and enable **PDF Preview** under **Settings → Community plugins**.

### From this repository

```bash
node scripts/build-plugin.js
./scripts/install-pdf-preview.sh --bundle /path/to/vault
```

Local development can also copy the source modules without bundling. Community releases must use the bundled `main.js`.

## Usage

1. Open a Markdown note.
2. Select the file ribbon icon, or run **PDF 出力プレビューを開く** from the command palette.
3. Check the layout in the preview. Select **再生成** if you need to rebuild the PDF.
4. Select **PDF を書き出し** to open Obsidian's export dialog.

## Settings

Open **Settings → PDF Preview**.

| Setting | Description |
|---------|-------------|
| Sync with Obsidian | Use `pdfExportSettings` from `.obsidian/app.json` |
| Paper size | A3 / A4 / A5 / Legal / Letter / Tabloid |
| Landscape | Preview in landscape |
| Margin | `0` default / `2` minimal / `1` none |
| Show file name | Show the note name as a heading on the first page |
| Scale | 10–100%, same as Obsidian's downscale percent |

When sync is on, paper size and the other layout fields follow Obsidian's PDF export settings.

## Commands

- `PDF 出力プレビューを開く` — open the preview for the active note
- `PDF を書き出し（現在のノート）` — run Obsidian's PDF export command

## Disclosures

Required by the [Obsidian developer policies](https://docs.obsidian.md/community-directory/developer-policies).

- **Network** — This plugin does not make network requests.
- **Account / payment** — No account or payment is required.
- **Telemetry** — This plugin does not collect telemetry.
- **Files outside the vault** — The plugin writes a temporary preview PDF to the operating system temp folder (`os.tmpdir()`), reads it back for display, and deletes it when the preview closes. Printing may open that temporary file in the system PDF viewer.
- **Vault files** — The plugin reads the active Markdown note and, when sync is on, `.obsidian/app.json`.
- **Node.js / Electron** — The plugin uses `fs`, `os`, `path`, and Electron `ipcRenderer` / `shell`. That is why `isDesktopOnly` is `true`.

## Privacy

Preview generation stays on your device. The plugin does not upload notes or PDFs.

## License

[MIT](LICENSE)

## Development

Design notes are in [docs/README.md](docs/README.md). Publishing steps are in [docs/07-コミュニティ公開.md](docs/07-コミュニティ公開.md).

| Script | Role |
|--------|------|
| `scripts/build-plugin.js` | Bundle split modules into `dist/main.js` for Community releases |
| `scripts/verify-release.js` | Check publishing files, manifest rules, disclosures, and the bundle |
| `scripts/install-pdf-preview.sh` | Copy the plugin into a vault and enable it. Use `--bundle` after a build |
| `scripts/obsidian-pdf-preview.sh` | Compatibility wrapper around `install-pdf-preview.sh` |

```bash
node scripts/build-plugin.js
node scripts/verify-release.js
```

The community directory installs `main.js`, `manifest.json`, and `styles.css` from the GitHub release whose tag matches `manifest.json` `version`. The tag must be `x.y.z` with no `v` prefix.
