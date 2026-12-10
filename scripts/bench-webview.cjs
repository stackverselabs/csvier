// First render and memory of the production webview bundle (dev/prod.html) for generated files.
//
// Needs Chrome and playwright-core (not a project dependency): npm i --no-save playwright-core
// Then: npm run build:webview && npm run dev:webview, and in another shell:
//   node scripts/bench-webview.cjs [http://localhost:5173] [rows,rows,...]
// heapMinusHostCopyMB leaves out the mock host's copy of the file (in VS Code it lives in the extension host).
const { chromium } = require('playwright-core');
const base = process.argv[2] || 'http://localhost:5173';
const sizes = (process.argv[3] || '0,100000,250000,500000').split(',').map(Number);

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--js-flags=--expose-gc'] });
  const rows = [];
  for (const n of sizes) {
    const page = await browser.newPage({ viewport: { width: 1400, height: 820 } });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    const url = n ? `${base}/dev/prod.html?rows=${n}&fresh=1` : `${base}/dev/prod.html?f=basic.csv&fresh=1`;
    const t0 = Date.now();
    await page.goto(url);
    await page.waitForSelector('.ag-row[row-index="0"]', { timeout: 120000 });
    const firstRow = Date.now() - t0;
    // The mock reports when it sent the text; time from there to the first painted row is the grid's work.
    await page.waitForTimeout(1500);
    await cdp.send('HeapProfiler.collectGarbage');
    await page.waitForTimeout(300);
    const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
    const textLen = await page.evaluate(() => window.__mock.text.length);
    // The mock keeps its own copy of the file (in VS Code that copy lives in the extension host, not the webview).
    const heapMB = m.JSHeapUsedSize / 1024 / 1024;
    rows.push({
      rows: n || 'basic.csv',
      fileMB: +(textLen / 1024 / 1024).toFixed(1),
      firstRowMs: firstRow,
      heapMB: +heapMB.toFixed(0),
      heapMinusHostCopyMB: +(heapMB - textLen / 1024 / 1024).toFixed(0),
      domNodes: m.Nodes,
    });
    await page.close();
  }
  console.table(rows);
  await browser.close();
})().catch((e) => {
  console.error('FAILED:', e.message);
  process.exit(1);
});
