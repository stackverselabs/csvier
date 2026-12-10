# Contributing to CSVier

Thanks for helping. Bug reports, ideas and pull requests are all welcome.

- **Bugs and ideas:** open an [issue](https://github.com/stackverselabs/csvier/issues/new/choose). For a bug, a few lines of CSV that show the problem help most. **Never attach real or confidential data**: make a small made-up sample instead.
- **Security problems:** please don't open a public issue; see [SECURITY.md](SECURITY.md).
- **Pull requests:** for anything bigger than a small fix, open an issue first so we can agree on the approach.

## Setup

You need Node.js 20 or newer (CI uses Node 24) and VS Code.

```bash
npm install
npm run build        # extension (esbuild → dist/extension.js) + webview (Vite → dist/webview/)
npm test             # unit tests (vitest)
npm run typecheck    # extension, webview and website
npm run package      # builds csvier-<version>.vsix
```

- **F5** in VS Code starts an Extension Development Host with `test/fixtures` open.
- `npm run dev:webview` runs the grid in a normal browser against a mocked VS Code host: `http://localhost:5173/?f=longtext.csv` (any file in `test/fixtures`), `?rows=500000` for a generated large file, `&theme=light`, `&fresh=1` to forget saved view state. `webview/dev/prod.html` runs the production bundle the same way.
- `npm run dev:site` runs the website (landing page, the browser version of the editor at `/app/`, terms) and `npm run build:site` builds it into `dist-site/`.
- `npm run gen:big` writes a 50 MB `test/fixtures/big.csv` for performance work.
- Run one test file with `npx vitest run test/checks.test.ts`, or tests by name with `npx vitest run -t "duplicate"`.

**Windows:** run the tests from a shell whose current directory uses an upper-case drive letter (`C:\…`, not `c:\…`); vitest otherwise loads itself twice and fails with "Cannot read properties of undefined (reading 'config')".

**Private npm mirror:** if your npm is configured for a company registry, `npm install` writes that registry's URLs into `package-lock.json`. Run `node scripts/lockfile-registry.mjs` before committing; CI rejects a lockfile with non-public URLs.

## How the code is organised

CSVier is two separately bundled halves that talk only through messages:

- **Extension host** (`src/`, Node): `csvEditorProvider.ts` is a `CustomTextEditorProvider`. The VS Code `TextDocument` is the single source of truth, so save, dirty state, undo/redo and git all come from VS Code.
- **Webview** (`webview/src/`, React + AG Grid Community): the grid, panels and toolbar. It never holds an authoritative copy of the file: a cell edit becomes a minimal text edit (byte offsets) that the host applies.
- **Protocol:** `src/shared/messages.ts`, imported by both sides. Change it there first.
- **Website** (`site/`): the landing page, terms, and the browser version of the editor. `site/web/host.ts` plays the extension host's part in the browser (open, edit, undo, save, all local).

```
src/                 extension host: custom editor provider, pop-out panel, commands
src/shared/          message types shared with the webview
webview/src/csv/     parser (with row offsets), dialect/header detection, model, serializer, type inference
webview/src/grid/    AG Grid column definitions, theme, cell renderers, filters
webview/src/panels/  Inspector, Record, Columns, Checks panels; Markdown/HTML/JSON renderers and sanitizer
webview/src/toolbar/ search & replace, header settings, export dialog
webview/src/checks.ts  data checks (duplicates, blanks, Excel risks…)
webview/dev/         browser harness with a mocked VS Code API
site/                website: landing, /app (browser editor), /terms
test/                vitest unit tests and fixtures
```

Guidelines:

- **Large files matter.** CSVier targets files up to 50 MB (~500k rows). Avoid anything that rebuilds every grid row or reparses the whole text on each edit.
- **Edits stay minimal.** Changing a cell must rewrite only that record, so git diffs stay clean.
- **Sorting and filtering change the view, never the file.**
- **No telemetry, no network calls.** Remote images in rendered cells stay opt-in.
- Feature switches live in `webview/src/features.ts`; each use is marked `FEATURE: <name>`.

## Pull request checklist

Every change that reaches `master`, however small:

1. **Bump the version** in `package.json` (patch for fixes, minor for features): `npm version <x.y.z> --no-git-tag-version` keeps `package-lock.json` in step.
2. **Add a release note** at the top of [CHANGELOG.md](CHANGELOG.md) under `## <version> — <YYYY-MM-DD>`, written from the user's point of view (Added / Changed / Fixed / Removed). CI fails without it.
3. **Update README.md** if behaviour or settings changed.
4. `npm run typecheck` and `npm test` pass; add tests for parser, model or check changes.

## Releases

Pushing a new version to `master` makes CI build `csvier-<version>.vsix`, create the GitHub release `v<version>` with the CHANGELOG entry as notes, and, after a maintainer approves the `release` environment, publish to the VS Code Marketplace and Open VSX. The website redeploys on its own.

By contributing you agree that your contributions are licensed under the [MIT License](LICENSE).
