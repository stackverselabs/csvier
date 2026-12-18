# Changelog

Newest first. Every update gets an entry with its version and date.

## 0.7.0 — 2026-12-18

### Added
- **Paste as plain text** (**Ctrl+Shift+V**, also in the right-click and Edit menus) puts the copied text into the selected cell exactly as copied: nothing split, line breaks kept. It replaces *Paste into one cell*.
- **Paste special** (right-click or Edit menu): split the copied text at tabs, commas, semicolons or pipes (quoted values stay whole), or put one line per row.
- **Alt+↓** in a cell jumps to that column's filter (or opens the filter popup when the filter row is hidden). **Enter** or **Esc** in the filter goes back to the selected cell.
- **Column lines:** thin lines between grid columns, on by default. Turn them off per file in View → Column lines, or for every file with the `csvier.columnLines` setting.
- `.csv` files open in VS Code's text editor with the **CSV** language mode, and `.tsv` / `.tab` files with **TSV**, instead of Plain Text. VS Code can now suggest CSVier when you open one of these files without a CSV extension installed.

### Fixed
- **Ctrl+V after typing in a column filter** pasted into the filter box (sometimes into the cell as well) instead of only the selected cell, even after clicking a cell. Ctrl+C could copy text left selected in the filter. Ctrl+V, Ctrl+C and Ctrl+X now act on the selected cell unless a text box has the focus.
- The **selected cell keeps its outline** when the focus moves elsewhere (the Inspector, a filter, another app). Before, a single selected cell lost its outline.
- **↑ on the first row** no longer moves the keyboard focus into the filter row and column headers while the first row still looked selected. It now stays on the first row, as in a spreadsheet. Use Alt+↓ to reach a filter.
- After filtering or sorting, the selection outline could sit on the wrong cell, or not show at all, until you clicked again.
- **Toolbar on narrow editors:** with a search active, the match count and the ↑/↓ buttons overlapped the View and Edit buttons. The search box now shrinks first, and the toolbar wraps onto a second line when it runs out of room.

## 0.6.1 — 2026-12-11

### Changed
- The grid and panels now run on React 19 (from React 18). Nothing should look or behave differently; if anything does, please open an issue.
- Updated DOMPurify, which cleans the HTML shown in the Inspector, to 3.5.1.

## 0.6.0 — 2026-12-09

First public release, as a preview.

### Added
- CSVier is now open source under the MIT licence, and available on the **VS Code Marketplace** and **Open VSX** (for Cursor, VSCodium, Windsurf and other VS Code-based editors) as `stackverselabs.csvier`.
- **CSVier in your browser** at [csvier.stackverselabs.com/app](https://csvier.stackverselabs.com/app/): open a CSV or TSV file and edit it with the same grid, without installing anything. The file stays on your device; the page cannot send it anywhere. In Chrome and Edge, Save writes back to the opened file; other browsers download the edited copy.
- Website with the changelog, terms and privacy.

### Changed
- **New extension ID `stackverselabs.csvier`.** If you installed an earlier `.vsix` build (publisher `internal`), uninstall it before installing this one; both register the same editor. Per-file view settings (column widths, filters, header row) from the earlier build don't carry over.

## 0.5.3 — 2026-12-08

### Fixed
- **Ctrl+Z / Ctrl+Y** while typing in the Inspector editor, a cell editor or a search box now undo and redo your typing in that box. Before, they undid the last change to the file (for example the previous cell edit). Outside a text box they still undo and redo changes to the file.

## 0.5.2 — 2026-12-08

### Added
- **Shift+Enter** or **Alt+Enter** while editing a cell starts a new line in it. A short cell switches to the larger editor and keeps what you typed. Listed in the keyboard shortcuts (**?**).

## 0.5.1 — 2026-12-08

### Removed
- Compare panel and the *CSVier: Compare with…* command.

### Changed
- Column profile is switched off (the Profile tab, "Profile column" in the header menu, and opening a profile from the Overview). It froze the grid for 2.5–3 s on large files with many distinct values.

## 0.5.0 — 2026-12-07

### Added
- Export dialog and *Copy as* (selection, shown rows or all; CSV, TSV, Markdown, JSON).
- Checks panel (empty rows, duplicate rows and keys, extra spaces, Excel risks…), with fix buttons that open Clean up.
- Search reaches into the Inspector: matches in long cells are highlighted and can be stepped through.
- Read-only lock per file, and the `csvier.readOnlyByDefault` setting.
- Move a column in the file.
- Pasting CSV text splits it into cells.
- Status bar shows encoding, BOM, delimiter and line endings.
- Guardrails for files over 50 MB and for diff views.
- Color by value (color scale or data bars) for number columns.
- Clean up dialog: trim, change case, fill blanks, split/merge columns, numbered column, remove duplicate or empty rows, delete/keep shown rows.

### Fixed
- Large-file performance: checks no longer block the grid, faster number sort, incremental re-parse after edits, faster column auto-fit.

## 0.4.1 — 2026-11-30

### Added
- Responsive side panel (drawer under 900 px wide).
- Table | File view switch (Ctrl+Alt+M), keeping the cursor position both ways.
- Column colors in the grid and the File view (`csvier.columnColors`), and "Color rows by this column".

## 0.4.0 — 2026-11-30

First packaged version recorded here. Earlier versions were not tracked.
