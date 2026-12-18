# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

CSVier is a VS Code custom editor for CSV/TSV files (grid view, filter/sort/search, long-text Inspector with Markdown/HTML/JSON rendering, checks, clean-up, export). It is open source (MIT, by StackVerse Labs) and published as `stackverselabs.csvier` on the VS Code Marketplace and Open VSX, currently as a preview (`"preview": true`, 0.x). The website csvier.stackverselabs.com (`site/`) has the landing page, terms, changelog and a browser version of the editor. It targets files under 50 MB. It collects no telemetry and makes no network requests; keep it that way.

## Release rule (always)

Every update, however small, must:

1. **Bump the version** in `package.json` (semver: patch for fixes, minor for features). Keep `package-lock.json` in step (`npm version <x.y.z> --no-git-tag-version` does both).
2. **Add a release note** at the top of [CHANGELOG.md](CHANGELOG.md) under a `## <version> — <YYYY-MM-DD>` heading: what changed, from the user's point of view (Added / Changed / Fixed / Removed). It is the Marketplace changelog, the GitHub release notes and the website's /changelog/ page.
3. **Update README.md** (the Marketplace page) if behaviour or settings changed, and `site/index.html` if a headline feature changed. Neither names the version; the site reads it from `package.json`. Re-run `npm run screenshots` if the UI in them changed.
4. **Update this CLAUDE.md** when the change affects anything described here (commands, architecture, feature switches, gotchas).

CI (`.github/workflows/build.yml`) runs on pull requests and on pushes to `master`: it fails on leftover placeholder text, on a `package-lock.json` with non-public registry URLs, and when CHANGELOG.md has no `## <version>` entry; then typecheck, tests and `npm run package`. On `master`, if no GitHub release `v<version>` exists yet, it creates one with the `.vsix` and that CHANGELOG entry, and the `publish` job (GitHub environment `release`, needs a maintainer's approval) publishes the same `.vsix` to the Marketplace (`vsce publish --oidc`) and Open VSX (`ovsx publish`, trusted publishing; an `OVSX_PAT` secret is used only if present, for the first release). No store tokens are stored. A push that keeps the same version only builds. `.github/workflows/pages.yml` builds the site, runs `npm run check:site`, and deploys to GitHub Pages.

## Commands

```bash
npm install
npm run build          # extension (esbuild → dist/extension.js) + webview (Vite → dist/webview/)
npm test               # vitest, all tests in test/**/*.test.ts
npx vitest run test/checks.test.ts        # one test file
npx vitest run -t "duplicate"             # tests whose name matches
npm run typecheck      # tsc for the extension, the webview and the site (tsconfig.json, webview/, site/)
npm run package        # build + THIRD_PARTY_NOTICES.md + vsce → csvier-<version>.vsix
npm run dev:webview    # grid in a browser against a mocked VS Code host (webview/dev/mock.ts)
npm run gen:big        # writes a 50 MB test/fixtures/big.csv
npm run dev:site       # website dev server (landing, /app/, /terms/, /changelog/)
npm run build:site     # website → dist-site/
npm run check:site     # after build:site: end-to-end checks in headless Chrome/Edge (no outside requests, edit/undo/save, byte round-trips, memory)
npm run screenshots    # re-renders media/screenshots/*.png from the dev harness
npm run notices        # regenerates THIRD_PARTY_NOTICES.md from the production dependency tree
node scripts/lockfile-registry.mjs   # point package-lock.json back at registry.npmjs.org (--check: CI's test)
```

- **Windows:** run vitest from a shell whose cwd has an upper-case drive letter (`D:\…`, not `d:\…`), otherwise vitest loads twice and fails with "Cannot read properties of undefined (reading 'config')".
- **F5** launches an Extension Development Host with `test/fixtures` open (`.vscode/launch.json`, pre-task `npm: build`).
- Dev harness URLs: `http://localhost:5173/?f=longtext.csv` (any file in `test/fixtures`), `?rows=500000` for a generated large file, `&theme=light`, `&fresh=1` to forget saved view state. `webview/dev/prod.html` runs the production bundle the same way. If `dev:webview` refuses because another Vite dev process is running, reuse that one.
- `scripts/bench-webview.cjs` measures open time and memory of the production grid.
- Only `dist/`, the icon PNGs, `package.json`, `README.md`, `CHANGELOG.md`, `LICENSE` and `THIRD_PARTY_NOTICES.md` ship in the `.vsix` (`.vscodeignore` is an allowlist).
- Kept out of the public repo by `.gitignore`: `reports/` and `research_notes/` (private user-demand research), `media/icon-options/`, `media/screenshots/` (rendered locally by `npm run screenshots`), `test/fixtures/products-10000.csv`, `.playwright-mcp/`. Don't move anything from these into tracked files.
- README images must be PNG (no SVG) and use relative paths; vsce rewrites them to GitHub URLs from `repository` in `package.json`.

## Architecture

Two separately bundled halves that talk only through messages:

- **Extension host** (`src/`, Node, esbuild, CJS). `csvEditorProvider.ts` is a `CustomTextEditorProvider`: the VS Code `TextDocument` is the single source of truth, so save, dirty state, undo/redo and git all come from VS Code. Also: `extension.ts` (commands, Table↔File view switching, default-editor commands), `rainbow.ts` (column-color decorations in the text editor for File view), `encoding.ts` (encoding/BOM detection), `popout.ts` (rendered long text in a separate panel).
- **Webview** (`webview/src/`, React + AG Grid, Vite library build to a single `main.js` + `main.css`). `App.tsx` is the large hub that owns the model, grid, panels and toolbar state.
- **Protocol:** `src/shared/messages.ts` defines `ToWebview` / `FromWebview` and is imported by both sides; change it there first. The webview never holds an authoritative copy of the file: it sends text edits as offset ranges (`WireEdit`) with the document `version` they were computed against (`DocSync` in `webview/src/bridge.ts`, one edit in flight at a time). The host applies them in order as a `WorkspaceEdit` and replies `ack`, or `reject` with the fresh text if the version moved or the file is read-only. External changes arrive as a debounced `update` with the full text.
- **CSV model** (`webview/src/csv/`): `parser.ts` parses and keeps each record's byte offsets, so a cell edit becomes a minimal text edit (`fields.ts`, `serialize.ts`); `dialect.ts` detects delimiter/quote/header; `model.ts` `CsvModel.fromNewText` reparses incrementally (only the changed span) for large files. Sorting and filtering change only the view, never the file.
- **View state** per file (header row, filters, column state, panel, lock…) is the `ViewState` type, saved by the host in `workspaceState`.
- **Keys VS Code takes:** VS Code's webview host listens for keydown on the webview window and turns Ctrl+Z/Y, Ctrl+F, Ctrl+S, Ctrl+P (and copy/paste) into VS Code commands. Undo/redo inside text fields is kept local by `webview/src/textUndo.ts`, which stops the event at the document before it reaches the window.
- **Copy/paste focus:** VS Code delivers Ctrl+C/X/V as `execCommand` on the webview document a moment after the keydown. The command acts at the document's **text cursor**, not the focused element, and a click on the grid (`user-select: none`) leaves that cursor in the filter box the user typed in, so the paste landed there. When focus is on `<body>` VS Code also re-focuses the last focused element first. So: `.grid-wrap` is focusable (`tabIndex=-1`); who handles these keys is decided in `webview/src/gridKeys.ts` (`clipboardKeyOwner`; `refocus-grid` moves focus to the selected cell), and `dropTextCursor` clears the leftover cursor on those keys and whenever the grid gets focus. Route new clipboard shortcuts through it. Browser harnesses don't reproduce this; test it in VS Code itself.
- **Feature switches** live in `webview/src/features.ts` (e.g. `PROFILE_ENABLED = false`); every use is marked `FEATURE: <name>`, so `grep -rn "FEATURE: profile" webview/src` finds them. Switched-off code is kept and its tests still run.
- **Website** (`site/`, Vite multi-page build, `site/vite.config.mts`): `index.html` (landing), `app/` (browser editor), `terms/`, `changelog/` (CHANGELOG.md rendered at build time). Shared header/footer are `site/partials/*.html`, injected at `<!--SITE-HEADER-->` / `<!--SITE-FOOTER-->`; `%TOKENS%` (version, repo and store URLs, `%ROOT%`, `%MEDIA%`) are filled from `package.json` per page. A build-time CSP (`connect-src 'none'`) goes on every page, so no page may load or send anything from elsewhere: no CDNs, fonts, analytics or fetch().
- **Browser host** (`site/web/`): `host.ts` (`WebHost`) plays the extension host's part over the same protocol: `textDoc.ts` keeps the text with inverse-edit undo (no full-text copies), `encoding.ts` reads/writes UTF-8 (±BOM), UTF-16 and Windows 1252 byte for byte, Save uses the File System Access API where available, else a download. `install.ts` must be imported first (it sets `acquireVsCodeApi` before `bridge.ts` reads it). `init` carries `host: 'web'`; the webview then hides the File view switch and routes the encoding menu to the page (marked `FEATURE: web-host`). Opening another file remounts `<App key>`.

### Performance notes (large files, ~44 MB / 550k rows)

- AG Grid comparators are no-ops; sorting is done in `postSortRows` (App.tsx) with the project's own sort.
- AG Grid is registered without `ColumnAutoSizeModule`; column auto-fit is `webview/src/grid/autoFit.ts`.
- Checks run in slices (`runChecksSliced` in `webview/src/checks.ts`) and use fingerprints for duplicates, so they don't block the grid.
- Avoid anything that rebuilds every grid row or reparses the whole text on each edit.

## Editing gotchas

- Bash heredocs mangle backslashes (e.g. `\\.` in `package.json` when-clauses, `\u0000`); Python text-mode writes CRLF on Windows. Prefer the Edit tool, or write with `newline='\n'`.
- Playwright MCP times out in this environment. Browser checks use `scripts/cdp.mjs`: a dependency-free driver that starts an installed Chrome or Edge headless (or `CHROME_PATH`) and talks DevTools protocol over Node's built-in WebSocket. It reads the port from `DevToolsActivePort` because some Windows shells drop the browser's stderr. (`scripts/bench-webview.cjs` still expects `playwright-core`, installed with `--no-save`.)
- This machine's npm may point at a private registry; `npm install` then writes its URLs into `package-lock.json`. Run `node scripts/lockfile-registry.mjs` before committing (CI rejects it otherwise).
- AG Grid cells: `.ag-row[row-index="N"] .ag-cell[col-id="C"]`, where data columns have ids `"0"`, `"1"`…
