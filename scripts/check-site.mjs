// End-to-end checks of the built website (dist-site/) in a real headless browser (Chrome or Edge, see cdp.mjs):
//   npm run build:site && npm run check:site [-- --shots <folder>]
//
// 1. No page sends a request anywhere else, and the CSP blocks fetch() from page scripts.
// 2. The browser editor opens a file, edits a cell, undoes and redoes, and saves bytes that differ only in that cell.
// 3. Saving an unchanged file gives back the exact bytes: BOM, CRLF line endings, Windows 1252.
// 4. A ~32 MB file opens, and edits don't add a copy of the file per undo step.
// With --shots, also saves full-page screenshots of the pages (light and dark) for a visual review.
import { mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { launch } from './cdp.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const fixtures = join(root, 'test/fixtures');
if (!existsSync(join(root, 'dist-site/app/index.html'))) {
  console.error('dist-site/ is missing: run `npm run build:site` first.');
  process.exit(1);
}
const shotsArg = process.argv.indexOf('--shots');
const shots = shotsArg > 0 ? resolve(process.argv[shotsArg + 1]) : null;
if (shots) mkdirSync(shots, { recursive: true });

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

const server = await preview({ configFile: join(root, 'site/vite.config.mts'), preview: { port: 0, strictPort: false, open: false }, logLevel: 'silent' });
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await launch();
const work = mkdtempSync(join(tmpdir(), 'csvier-site-check-'));
await browser.downloadsTo(work);
console.log(`Site ${base}, browser ${browser.browserName}\n`);

// In headless mode the native Open/Save dialogs can't be answered, so the checks use the file input and downloads.
const noPickers = `Object.defineProperty(window, 'showSaveFilePicker', { value: undefined }); Object.defineProperty(window, 'showOpenFilePicker', { value: undefined });`;
const cell = (row, col) => `.ag-row[row-index="${row}"] .ag-cell[col-id="${col}"]`;
const cellText = (page, row, col) => page.eval(`document.querySelector('${cell(row, col)}')?.textContent ?? null`);

/** Presses Ctrl+S and returns the downloaded bytes (checking the file keeps its name). */
async function saveAndRead(page, name) {
  const done = browser.waitForDownload(30000);
  await page.press('s', { ctrl: true });
  const { guid, suggestedFilename } = await done;
  if (suggestedFilename !== name) check(`download keeps the name ${name}`, false, `got ${suggestedFilename}`);
  await page.sleep(200);
  return readFileSync(join(work, guid));
}

try {
  // ---------- 1. Pages load nothing from elsewhere ----------
  for (const path of ['/', '/app/', '/terms/', '/changelog/']) {
    const page = await browser.newPage();
    await page.goto(base + path);
    await page.sleep(500);
    const foreign = page.requests.filter((u) => !u.startsWith(base) && !u.startsWith('data:') && !u.startsWith('blob:'));
    check(`${path} loads only its own files`, foreign.length === 0, foreign.join(', '));
    const blocked = await page.eval(`fetch('https://example.com/upload', { method: 'POST', body: 'x' }).then(() => 'sent', () => 'blocked')`);
    check(`${path} CSP blocks fetch()`, blocked === 'blocked');
    check(`${path} has no script errors`, page.consoleErrors.length === 0, page.consoleErrors.join(' | '));
    await page.close();
  }

  // ---------- 2. Edit, undo, redo, save ----------
  {
    const page = await browser.newPage({ initScript: noPickers });
    await page.goto(base + '/app/');
    await page.setFiles('#file-input', [join(fixtures, 'basic.csv')]);
    await page.waitFor(`document.querySelector('${cell(0, 1)}')`);
    check('opens a file from the file input', (await cellText(page, 0, 1)) === 'Alice Tan');
    check('hides the File view switch in the browser', await page.eval(`![...document.querySelectorAll('.seg-btn')].some((b) => b.textContent.includes('File'))`));

    await page.click(cell(0, 1), { clickCount: 2 });
    await page.waitFor(`document.activeElement && document.activeElement.tagName === 'INPUT'`);
    await page.eval(`document.activeElement.select()`);
    await page.type('Alicia Tan');
    await page.press('Enter');
    await page.waitFor(`document.querySelector('${cell(0, 1)}')?.textContent === 'Alicia Tan'`);
    await page.waitFor(`!document.getElementById('dirty').hidden`);
    check('edits a cell and shows unsaved changes', true);

    await page.click(cell(2, 2));
    await page.press('z', { ctrl: true });
    await page.waitFor(`document.querySelector('${cell(0, 1)}')?.textContent === 'Alice Tan'`, 5000).catch(() => {});
    check('Ctrl+Z undoes the edit', (await cellText(page, 0, 1)) === 'Alice Tan');
    check('undoing back to the opened text clears the unsaved dot', await page.eval(`document.getElementById('dirty').hidden`));
    await page.press('y', { ctrl: true });
    await page.waitFor(`document.querySelector('${cell(0, 1)}')?.textContent === 'Alicia Tan'`, 5000).catch(() => {});
    check('Ctrl+Y redoes it', (await cellText(page, 0, 1)) === 'Alicia Tan');

    const saved = await saveAndRead(page, 'basic.csv');
    const expected = readFileSync(join(fixtures, 'basic.csv'), 'utf8').replace('Alice Tan', 'Alicia Tan');
    check('Ctrl+S saves exactly the edited text', saved.toString('utf8') === expected, `${saved.length} bytes`);
    check('saving clears the unsaved dot', await page.eval(`document.getElementById('dirty').hidden`));
    await page.close();
  }

  // ---------- 3. Exact bytes for BOM, CRLF and Windows 1252 ----------
  const latin1 = join(work, 'latin1.csv');
  writeFileSync(latin1, Buffer.from('name,city\r\nZoë,Málaga\r\nJosé,Köln\r\n', 'latin1'));
  for (const [file, label] of [
    [join(fixtures, 'bom.csv'), 'UTF-8 with BOM'],
    [join(fixtures, 'crlf.csv'), 'CRLF line endings'],
    [latin1, 'Windows 1252'],
  ]) {
    const page = await browser.newPage({ initScript: noPickers });
    await page.goto(base + '/app/');
    await page.setFiles('#file-input', [file]);
    await page.waitFor(`document.querySelector('${cell(0, 0)}')`);
    const name = file.replace(/.*[\\/]/, '');
    const enc = await page.eval(`document.getElementById('encoding-btn').textContent`);
    const before = readFileSync(file);
    const after = await saveAndRead(page, name);
    check(`round-trips ${label} byte for byte`, Buffer.compare(before, after) === 0, `read as ${enc}`);
    await page.close();
  }

  // ---------- 4. A large file ----------
  {
    const big = join(work, 'big.csv');
    const lines = ['id,name,city,amount,date,status,comment'];
    for (let i = 1; i <= 450_000; i++) lines.push(`${i},User ${i},City ${i % 97},${(i * 7919) % 100000},2024-01-${String((i % 28) + 1).padStart(2, '0')},${i % 3 ? 'open' : 'closed'},"note ${i}, lorem ipsum"`);
    writeFileSync(big, lines.join('\n') + '\n');
    const mb = readFileSync(big).length / 1024 / 1024;
    const page = await browser.newPage({ initScript: noPickers });
    await page.goto(base + '/app/');
    const t0 = Date.now();
    await page.setFiles('#file-input', [big]);
    await page.waitFor(`document.querySelector('${cell(0, 1)}')`, 120000);
    const openMs = Date.now() - t0;
    check(`opens a ${mb.toFixed(0)} MB file`, true, `${(openMs / 1000).toFixed(1)} s to first rows`);
    const editCells = async (count) => {
      for (let i = 0; i < count; i++) {
        await page.click(cell(i % 12, 2), { clickCount: 2 });
        await page.waitFor(`document.activeElement && document.activeElement.tagName === 'INPUT'`);
        await page.type('X');
        await page.press('Enter');
        await page.sleep(120);
      }
      await page.sleep(2500);
    };
    // The first edits build indexes and caches once (about 4× the file size); after that, memory must stay flat.
    await editCells(5);
    const heap0 = await page.heapMB();
    await editCells(20);
    const heap1 = await page.heapMB();
    // Keeping a copy of the file per undo step would add 20 × the file size here.
    check('20 more edits on a large file keep memory flat', heap1 - heap0 < mb, `heap after warm-up ${heap0.toFixed(0)} MB → ${heap1.toFixed(0)} MB`);
    await page.close();
  }

  // ---------- Screenshots for review ----------
  if (shots) {
    for (const scheme of ['light', 'dark']) {
      for (const [path, name] of [['/', 'landing'], ['/terms/', 'terms'], ['/changelog/', 'changelog'], ['/app/', 'app-welcome']]) {
        const page = await browser.newPage({ colorScheme: scheme, initScript: `localStorage.setItem('csvier-web:theme', '${scheme}')` });
        await page.goto(base + path);
        await page.sleep(2800); // let the hero edit finish
        await page.screenshot(join(shots, `${name}-${scheme}.png`), { fullPage: path !== '/app/' });
        await page.close();
      }
      const mobile = await browser.newPage({ width: 390, height: 844, colorScheme: scheme });
      await mobile.goto(base + '/');
      await mobile.sleep(2800);
      await mobile.screenshot(join(shots, `landing-mobile-${scheme}.png`), { fullPage: true });
      await mobile.close();
    }
    const page = await browser.newPage({ initScript: noPickers + `localStorage.setItem('csvier-web:theme', 'dark')` });
    await page.goto(base + '/app/');
    await page.click('[data-sample="support-tickets.csv"]');
    await page.waitFor(`document.querySelector('${cell(0, 1)}')`);
    await page.sleep(800);
    await page.screenshot(join(shots, 'app-sample-dark.png'));
    await page.close();
    console.log(`\nScreenshots in ${shots}`);
  }
} finally {
  await browser.close();
  await server.close();
  rmSync(work, { recursive: true, force: true });
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
process.exit(failed.length ? 1 : 0);
