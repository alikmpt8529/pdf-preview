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
- N-up preview: 1, 2, or 4 pages per sheet
- Save the imposed preview PDF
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

GitHub のソース ZIP や、vault と同じ階層に置いたリポジトリフォルダでは動きません。Release の 3 ファイルを、vault 内のプラグインフォルダへ入れてください。

1. Download `main.js`, `manifest.json`, and `styles.css` from the [latest release](https://github.com/alikmpt8529/pdf-preview/releases). `pdf-preview.zip` contains the same three files. Do not use the repository source ZIP.
2. Create the folder `<vault>/.obsidian/plugins/pdf-preview/`. This is inside the vault, not beside it.
3. Copy the three files into that folder. If you downloaded the zip, extract it so that `manifest.json` sits directly inside `pdf-preview/`.
4. Reload Obsidian and enable **PDF Preview** under **Settings → Community plugins**.

Desktop Obsidian is required.

### From this repository

```bash
node scripts/build-plugin.js
./scripts/install-pdf-preview.sh --bundle /path/to/vault
```

Local development can also copy the source modules without bundling. Community releases must use the bundled `main.js`.

## Usage

1. Open a Markdown note.
2. Select the file ribbon icon, or run **PDF Preview: Open preview** from the command palette.
3. Check the layout in the preview. Select **Regenerate** if you need to rebuild the PDF.
4. To place several pages on one sheet, change **Pages per sheet** in the preview. Your choice is saved to the settings.
5. Select **Save this layout** to save the preview PDF, including 2-up or 4-up layout.
6. Select **Export PDF** to open Obsidian's 1-up export dialog.

This README uses the English labels. The plugin shows Japanese when Obsidian is in Japanese. You can change this under **Settings → PDF Preview → Language**.

## Settings

Open **Settings → PDF Preview**.

The first group has no heading. **Page imposition** is a separate section.

| Setting | Description |
|---------|-------------|
| Language | Same as Obsidian (default) / English / 日本語 |
| Sync with Obsidian | Use `pdfExportSettings` from the vault config folder |
| Paper size | A3 / A4 / A5 / Legal / Letter / Tabloid |
| Landscape | Preview in landscape |
| Margin | Default / Minimal / None |
| Show file name | Show the note name as a heading on the first page |
| Scale | 10–100%, same as Obsidian's downscale percent |
| Pages per sheet | 1 / 2 / 4. Available even when sync is on |
| Show borders | Draw a thin line around each imposed page |
| Outer margin | Sheet margin in mm for N-up. Default `5` |
| Page gap | Gap between imposed pages in mm. Default `3` |

When sync is on, paper size and the other layout fields follow Obsidian's PDF export settings. N-up settings stay under this plugin.

## Commands

Obsidian prefixes command names with the plugin name.

- `Open preview` — open the preview for the active note
- `Export PDF` — run Obsidian's PDF export command

## Disclosures

Required by the [Obsidian developer policies](https://docs.obsidian.md/community-directory/developer-policies).

- **Network** — This plugin does not make network requests.
- **Account / payment** — No account or payment is required.
- **Telemetry** — This plugin does not collect telemetry.
- **Files outside the vault** — The plugin writes temporary preview PDFs to the operating system temp folder (`os.tmpdir()`), reads them back for display, and deletes them when the preview closes. Printing may open the display PDF in the system PDF viewer. **Save this layout** writes the preview PDF to a path you choose, which may be outside the vault.
- **Vault files** — The plugin reads the active Markdown note and, when sync is on, `app.json` in the vault config folder.
- **Node.js / Electron** — The plugin uses `fs`, `os`, `path`, and Electron `ipcRenderer` / `shell` / save dialog. That is why `isDesktopOnly` is `true`.
- **Bundled library** — N-up uses [pdf-lib](https://pdf-lib.js.org/) (MIT, Copyright 2019 Andrew Dillon). The library is vendored as `vendor/pdf-lib.min.js` and bundled into release `main.js`. The pdf-lib license is in `extensions/pdf-preview/vendor/LICENSE`.

## Privacy

Preview generation stays on your device. The plugin does not upload notes or PDFs.

## License

This plugin is [MIT](LICENSE) licensed.

pdf-lib is MIT licensed. See `extensions/pdf-preview/vendor/LICENSE`.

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
