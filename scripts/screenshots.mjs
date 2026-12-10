// Renders the README / website screenshots into media/screenshots/ from the webview dev harness
// (the grid with VS Code's Dark Modern / Light Modern colors and a mocked host), using synthetic files only.
//   npm run screenshots          (needs Chrome or Edge; see scripts/cdp.mjs)
import { mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { launch } from './cdp.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'media/screenshots');
mkdirSync(out, { recursive: true });

const server = await createServer({ configFile: join(root, 'webview/vite.config.mts'), server: { port: 0, open: false }, logLevel: 'silent' });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const browser = await launch();
const cell = (row, col) => `.ag-row[row-index="${row}"] .ag-cell[col-id="${col}"]`;

async function open(query, { width = 1280, height = 800 } = {}) {
  const page = await browser.newPage({ width, height });
  await page.goto(`${base}/?${query}&fresh=1`);
  await page.waitFor(`document.querySelector('${cell(0, 0)}')`);
  await page.sleep(600);
  return page;
}

const clickTab = (page, label) => page.eval(`[...document.querySelectorAll('.side-tab')].find((b) => b.textContent.trim() === ${JSON.stringify(label)})?.click()`);

try {
  // The hero: column colors, and a Markdown cell rendered in the Inspector.
  // Wide enough that all eight columns and the panel fit without scrolling.
  for (const theme of ['dark', 'light']) {
    const page = await open(`f=support-tickets.csv&colors=1${theme === 'light' ? '&theme=light' : ''}`, { width: 1680, height: 900 });
    await page.click(cell(1, 6)); // T-1002 details: a Markdown list
    await page.hover(840, 880); // off the grid, so no hover preview
    await page.sleep(800);
    await page.screenshot(join(out, `editor-${theme}.png`));
    await page.close();
    console.log(`wrote media/screenshots/editor-${theme}.png`);
  }

  // Checks: problems found in a file of orders.
  {
    const page = await open('f=checks.csv');
    await clickTab(page, 'Checks');
    await page.sleep(1200);
    await page.screenshot(join(out, 'checks-dark.png'));
    await page.close();
    console.log('wrote media/screenshots/checks-dark.png');
  }

  // Search that hides other rows, with its filter chip.
  {
    const page = await open('f=support-tickets.csv');
    await page.click(cell(0, 1));
    await page.press('f', { ctrl: true });
    await page.type('Meridian');
    await page.press('Enter');
    await page.sleep(1000);
    await page.screenshot(join(out, 'search-dark.png'));
    await page.close();
    console.log('wrote media/screenshots/search-dark.png');
  }
} finally {
  await browser.close();
  await server.close();
}
