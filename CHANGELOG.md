# Changelog

## 1.4.0

- Add N-up preview: place 1, 2, or 4 logical pages on one sheet.
- Save the imposed PDF with **Save this layout**. Obsidian's own export stays 1-up.
- Vendor `pdf-lib` for vector imposition. Community builds bundle it into `main.js`.
- Align the UI with Obsidian community plugin guidelines: sentence case, `setHeading()`, command IDs without the plugin ID, and native modal styling.

## 1.3.2

- Prepare the repository for the Obsidian Community directory.
- Add root `manifest.json`, `versions.json`, `LICENSE`, and disclosure text in the README.
- Bundle split source modules into a single release `main.js`.
- Preview Markdown notes with the same print-to-PDF path as Obsidian.
