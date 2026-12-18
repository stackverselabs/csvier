# CSVier: a git-friendly CSV editor for VS Code

![The CSVier grid: support tickets with column colors, and the Inspector showing a Markdown cell](media/screenshots/editor-dark.png)

CSVier opens `.csv`, `.tsv`, `.tab` and `.psv` files as a fast, editable grid inside VS Code. **Edit a cell and only that row changes in the file**, so your git diffs show exactly what you did. Save, undo/redo, git and the raw-text **File view** all work as normal, because the file stays the source of truth.

It focuses on what the usual CSV extensions do poorly: **filtering and searching**, **working with headers**, **finding problems** before Excel mangles the file, and **reading long text** in a cell.

**[Try it in your browser](https://csvier.stackverselabs.com/app/)**: open a file and edit it without installing anything. The file never leaves your device.

> CSVier is in **preview** (0.x), so expect some rough edges. Please [report problems on GitHub](https://github.com/stackverselabs/csvier/issues).

## Install

- **VS Code:** search for **CSVier** in the Extensions view, or install from the [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=stackverselabs.csvier).
- **Cursor, VSCodium, Windsurf and other VS Code-based editors:** install from [Open VSX](https://open-vsx.org/extension/stackverselabs/csvier).
- **From a terminal:** `code --install-extension stackverselabs.csvier`
- **Offline:** download `csvier-<version>.vsix` from [GitHub Releases](https://github.com/stackverselabs/csvier/releases), then Extensions view → `…` menu → **Install from VSIX…**.

## Open a file

**Edit with CSVier** is the first item when you right-click a CSV/TSV file:

- in the **Explorer** (the file list),
- on the file's **editor tab** (the file name at the top of the editor),
- **inside the text** of a CSV file open in the text editor.

It is also the table icon in the editor title bar, and **CSVier: Edit with CSVier** in the Command Palette.

In VS Code's text editor, `.csv` files get the **CSV** language mode and `.tsv` / `.tab` files **TSV** (instead of Plain Text), so language-specific settings such as `"[csv]": { … }` apply to them.

- **Table | File switch** (top right of the grid, or **Ctrl+Alt+M** in either view): **File** reopens the same tab in VS Code's own text editor with the cursor on the cell you were on; **Table** (the table icon in the text editor's title bar) brings the grid back focused on the cell under the cursor. Unsaved changes and undo history carry over; filters, sort and column layout are remembered.
- To always open CSV/TSV files in CSVier, run **CSVier: Make CSVier the default editor for CSV/TSV** from the Command Palette (**CSVier: Stop using CSVier as the default editor** reverts it). Git diffs still open as text diffs.

## Features

**Where things are**
- **Toolbar:** search (with replace), **Header** (how the file is read), **View** (row height, text wrapping, filter row, column lines, column layout), **Edit** (insert/delete rows and columns, find & replace, clean up, go to row, copy as), **Export**, undo/redo, and **?** for keyboard shortcuts. On a narrow editor the buttons collapse to icons, then wrap onto a second line rather than overlap.
- **Column header ▾** (or right-click a header): sort, filter by condition or by values, wrap text, long-text view, color rows by it, color numbers by value, auto-fit, pin, hide, rename, clean up, move in file, insert/delete column. Headers show the column type (`#` number, calendar date, toggle yes/no, `T` text, `¶` long text), a filter mark and sort arrows.
- **Right-click a cell:** copy cell/rows, copy as CSV / Markdown / JSON / SQL list, show only or hide rows with this value, inspect, show as record, insert/delete rows.
- **Filter chips** under the toolbar list every active filter (column conditions, values, exclusions, search, a check). Click ✕ to remove one or "Clear all".
- **Side panel:** Overview · Inspector · Record · Columns · Checks. It opens on the **Overview** (rows, columns, delimiter, header, irregular rows, per-column blanks/distinct) and switches to the Inspector when you select a cell. Collapse it to a thin icon rail with the `>|` button.
- **Narrow editors** (split view, small window, under ~900 px): the panel turns into the icon rail automatically and opens as a drawer *over* the grid, so the grid keeps its width. Click the icon again (or Esc) to close it; widen the editor and the docked panel comes back as you left it.
- **Status bar:** the file's **encoding** (e.g. UTF-8, UTF-8 with BOM; click to reopen or save with another encoding: this opens the File view with VS Code's encoding picker), the **delimiter** (click to read the file with another one) and **line endings** (click to convert LF ↔ CRLF, one undo step); then rows shown, irregular rows (click to jump), and for a number or date column a quick summary — sum, average, min, max — over the selected rows or all shown rows. Click the row/column position to go to a row.

**Filter, sort, search**
- A filter row under the headers. Text columns offer contains / equals / starts with / ends with / **regex** / blank; number and date columns get range filters. Up to 4 conditions per column. **Alt+↓** in a cell jumps to its column's filter; **Enter** or **Esc** goes back to the cell. (↑ on the first row stays on the first row.)
- **Values filter** (header ▾ → Filter by values, or the Columns panel): an Excel-style checklist of distinct values with counts.
- Click a header to sort; **Shift+click** to add more sort columns. Numbers, dates and "natural" text (item2 before item10) sort correctly.
- Global search (**Ctrl+F**) with match case, whole word and regex. It either hides non-matching rows or only highlights matches (funnel toggle). **Enter / F3** jumps to the next match. With the **Inspector** open, matches are highlighted inside the cell in every view (Raw, Markdown, HTML, JSON; collapsed JSON opens to show them) with a "2 of 7 in this cell" line, and Enter / F3 steps through them before moving to the next cell. If a match is only in hidden source text (a link address, markup), the line says so and offers **Show Raw**.
- **Find & Replace** (**Ctrl+H**): regex with `$1` groups, limited to one column or to the rows currently shown. Applies as a single undo step.

![Search for "Meridian" shows 3 of 20 rows, with the match highlighted in the grid and in the Inspector](media/screenshots/search-dark.png)

**Headers**
- Header row and delimiter are detected automatically, including title/preamble lines above the header (for example a report name on line 1).
- **Header** menu: turn the header row on/off, choose which row is the header, and override the delimiter (comma, semicolon, tab, pipe) or quote character. These settings change how the file is *read*, never its contents.
- Columns panel: show/hide, pin left/right, rename (writes the header row), auto-fit widths, reset layout. Hover a header to see its inferred type, blanks and distinct values.
- Column widths, order, pinning, sorting and filters are remembered per file.
- Dragging a header only changes the view. To change the **file**: header ▾ → **Move in file** (left, right, first, last), or drag the headers into the order you want and choose View → **Save column order to file**. Each is one undo step, and the column keeps its width, filters, sort and other settings (also when you insert or delete columns).

**Long text**
- **Inspector** panel: the selected cell's full content, with **Raw / Markdown / HTML / JSON** views. The view is picked automatically from the content (a dot marks the detected one), and you can set a default view per column.
- Pop-out button: opens the rendered cell in a separate tab beside the grid.
- **Record** panel: the current row as a vertical form, handy for wide files. **Ctrl+↑ / Ctrl+↓** moves between rows.
- Cells holding Markdown, HTML or JSON show a small **MD / HTML / JSON** badge; long cells show an **⤢** button on hover that opens them in the Inspector.
- **View → Wrap text:** none, long-text columns only, or all columns; override per column from the header ▾. **View → Row height:** compact, normal, comfortable. Hovering a truncated cell shows a preview.

**Colors**
- **Column colors** (palette button in the toolbar, View → Colors, or **CSVier: Toggle Column Colors**): each column gets its own color — a soft tint in the grid, colored text in the File view — so you can follow a column across a wide sheet or raw text. A column has the same color in both views. Colors follow your VS Code theme. If you also use another CSV coloring extension (e.g. Rainbow CSV), turn one of them off.
- **Color rows by a column** (header ▾ or right-click a cell → Color rows by …): the 8 most common values of a column such as *status* or *role* each get a row color, with a legend in the chips bar. Click a value in the legend to show only those rows; ✕ stops coloring. Saved per file.
- **Color numbers by value** (header ▾ of a number column → Color by value): a **color scale** (light for small values, strong for large) or **data bars** (a bar from zero to the value). Negative values are red, so a column with both signs splits at zero. The column's range shows in the chips bar; ✕ turns it off. Display only, never written to the file; off until you pick it, saved per file.

**Selecting, copy & paste (like Excel)**
- The selected cell keeps its outline while you work elsewhere (the Inspector, a filter, another app), and **Ctrl+V** pastes into it unless a text box has the focus.
- **Drag** across cells, or click then **Shift+click**, to select a block. **Shift+arrows** extend it, **Ctrl+Shift+arrows** extend to the edge, **Ctrl+A** selects everything, **Esc** goes back to one cell.
- Click the **#** column to select whole rows; Shift+click or drag down the # column to select several. Header ▾ → **Select column** selects a column.
- **Ctrl+C / Ctrl+X / Ctrl+V** copy, cut and paste as tab-separated text, so blocks move between CSVier, Excel and Google Sheets in both directions. **Ctrl+Shift+C** copies with the header row.
- Text copied from a CSV file, an email or a web page (commas, semicolons or pipes instead of tabs) is **split into columns** when it is clearly a table (several lines with the same number of fields). The status bar then offers **Paste without splitting**; a single line such as `Lim, Wei` is pasted as one value with an offer to **Split at commas**. **Ctrl+Shift+V** (**Paste as plain text**) puts the copied text into the selected cell exactly as copied: nothing split, line breaks kept. Right-click → **Paste special** splits at the separator you choose (tabs, commas, semicolons, pipes) or puts one line per row.
- Paste behaves like Excel: one copied value fills the whole selection; a block is repeated if the selection is a multiple of its size; a paste that runs past the last row adds new rows. Every paste, cut or clear is a single **Ctrl+Z**.
- **Delete** clears the selected cells. Right-click a selection for Cut / Copy / Paste / Clear / Delete rows.
- The status bar shows the selection size and **Count · Sum · Avg · Min · Max** of the selected cells.
- One rectangular selection at a time (no Ctrl+click of separate areas). Sorting, filtering or moving columns resets it.

**Export and copy as**
- **Export** (toolbar): save or copy the **selection**, the **rows shown** (after filters, sort and hidden columns) or the **whole file** as CSV, TSV, Markdown or JSON. For CSV choose the delimiter, quoting and line endings, and tick **UTF-8 BOM** so Excel opens accented and non-Latin text correctly. A preview shows the first rows. **Copy**, **Open in new tab** (an unsaved editor) or **Save as…** (never over the open file). Your choices are remembered per file.
- **Copy as** (right-click a selection, or Edit menu): the selection with its header as CSV, a Markdown table, JSON objects, or a SQL `IN (…)` list of the distinct values (numbers unquoted, text quoted).

**Checks** (side panel → Checks)
- One list of problems found in the file, updated as you edit: rows with a different number of fields, empty rows, duplicate rows, **duplicate keys** (pick one or two key columns; an id-like column is suggested), blanks in mostly-filled columns, text in a number or date column (`N/A`, `TBC`), leading/trailing spaces, values **Excel will change** when it opens the file (leading zeros, long numbers, codes such as `1E5`, values like `SEPT2` or `3-1` turned into dates) and cells Excel would treat as **formulas** (`=`, `+`, `-`, `@`).
- Click a check to highlight its cells in the grid. The funnel shows only those rows (a chip appears; ✕ removes it); the arrow jumps to the next one. Expand a check to see each column separately.
- Checks never change the file. Empty rows, duplicate rows, duplicate keys and spaces have a **broom** button that opens Clean up with the fix chosen, so you see the preview first.

![The Checks panel listing rows with a different number of fields, empty and duplicate rows, duplicate keys, blanks and values that don't match the column type](media/screenshots/checks-dark.png)

**Editing**
- Double-click or **Enter** to edit a cell (long values open a larger editor).
- **Shift+Enter** or **Alt+Enter** while editing starts a new line in the cell (a short cell switches to the larger editor, keeping what you typed). **Enter** saves, **Esc** cancels.
- **Lock** (padlock in the toolbar): makes the file view-only in CSVier, so a stray keypress or paste cannot change it. Copy, export, search, filters and checks still work. The lock is remembered per file; set `csvier.readOnlyByDefault` to open every file locked. Files VS Code treats as read-only (`files.readonlyInclude`, `files.readonlyFromPermissions` with a read-only file, an older version from git) are always locked, with the reason in the tooltip.
- **Edit** menu, header ▾ and right-click menus: insert/delete rows and columns. **Ctrl+G** goes to a row number.
- **Clean up** (Edit → Clean up…, or header ▾ → Clean up… for that column): **trim spaces**, **change case**, **fill blank cells** (from the row above or with a value), **split a column** at a separator or regex into new columns, **merge columns** with a separator, **add a numbered column**, **remove duplicate rows** (whole row or chosen columns, optionally ignoring case and spaces), **remove empty rows**, **delete the shown rows** or **keep only the shown rows**. Value changes can be limited to the shown rows. The dialog shows how many cells, rows or columns change and a before → after preview; **Apply** makes it one undo step. Column settings (widths, filters, colors) move with their columns.

**Safety**
- Markdown and HTML are sanitized before display: scripts, event handlers, iframes, forms and `javascript:` links are removed.
- Remote images are blocked unless you enable `csvier.allowRemoteImages`.
- Links open in your browser only for `http`, `https` and `mailto`.

## Settings

| Setting | Default | |
|---|---|---|
| `csvier.allowRemoteImages` | `false` | Show `https` images inside Markdown/HTML cells. |
| `csvier.wrapLongText` | `false` | Wrap long-text columns by default (per file: View → Wrap text). |
| `csvier.readOnlyByDefault` | `false` | Open files locked (view-only). Unlock per file with the padlock. |
| `csvier.columnLines` | `true` | Thin lines between grid columns (per file: View → Column lines). |
| `csvier.columnColors` | `false` | Column colors in the grid and the File view (toggle with the palette button). Off for files over 50 MB and lines over 20,000 characters in the File view. |

## Good to know

- Rows with too few or too many fields are marked with ⚠ in the `#` column; the status bar shows how many.
- The `#` column numbers the data rows 1, 2, 3… (hover a number to see its record in the file). Sort by it to get back to file order.
- Sorting and filtering only change the view; they never reorder the file.
- **Files over 50 MB:** VS Code does not give extensions documents that large, so CSVier opens them in the text editor and says why (also when CSVier is the default editor).
- **Default editor:** *CSVier: Make CSVier the default editor for CSV/TSV* applies to local and remote files only, so git's "Open Changes" and other diffs stay normal text diffs. If you ran it with an earlier version, run it again to update the setting. *CSVier: Stop using CSVier as the default editor* undoes it.
- Memory (production build, Chrome, JS heap of the grid): about 7× the file size: 8 MB for a tiny file, ≈70 MB for 8 MB (100k rows), ≈150 MB for 20 MB, ≈290 MB for 40 MB (500k rows). The first rows show in ≈0.9 s (8 MB) to ≈2.6 s (40 MB). `scripts/bench-webview.cjs` measures it.
- Performance (production build, 500k rows / 42 MB): opens in ≈2 s, filters in ≈0.3–0.4 s, sorts text/dates in ≈0.5–1 s. Sorting a large, randomly ordered **number** column takes ≈2 s. Files of a few MB feel instant.
- Encoding is whatever VS Code uses to open the file. Newer VS Code versions report it; on older ones CSVier shows the BOM if there is one, otherwise `files.encoding` (with a `?` when `files.autoGuessEncoding` is on). A UTF-8 BOM is preserved on save, and Export ticks "UTF-8 BOM" by default for files that have one.

## Privacy

CSVier collects **no telemetry** and makes **no network requests**. It reads and writes only the files you open, through VS Code. Remote images inside Markdown/HTML cells stay blocked unless you turn on `csvier.allowRemoteImages`. The [browser version](https://csvier.stackverselabs.com/app/) reads your file inside the page, and its security policy forbids network requests. See [Terms and privacy](https://csvier.stackverselabs.com/terms/).

## Contributing and support

- Bugs and ideas: [GitHub Issues](https://github.com/stackverselabs/csvier/issues). Please use small made-up samples, never real data.
- Security problems: report them privately, see [SECURITY.md](SECURITY.md).
- Building from source and pull requests: [CONTRIBUTING.md](CONTRIBUTING.md).
- What changed in each version: [CHANGELOG.md](CHANGELOG.md).
- If CSVier saves you time, you can [buy me a coffee](https://buymeacoffee.com/stackverselabs).

CSVier is made by [StackVerse Labs](https://stackverselabs.com) and released under the [MIT licence](LICENSE). It is built on [AG Grid Community](https://www.ag-grid.com/), React, markdown-it and DOMPurify; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
