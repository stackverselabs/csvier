// A minimal browser driver for project scripts (screenshots, website checks), with no npm dependency:
// it starts an installed Chrome or Edge headless and talks to it over the DevTools protocol, using the
// WebSocket built into Node 22+. Set CHROME_PATH to use a specific browser.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/microsoft-edge',
];

function findBrowser() {
  const exe = CANDIDATES.find((p) => p && existsSync(p));
  if (!exe) throw new Error('No Chrome or Edge found. Install one, or set CHROME_PATH to its executable.');
  return exe;
}

class Connection {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Set();
    ws.addEventListener('message', (e) => {
      const msg = JSON.parse(e.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject, method } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${method}: ${msg.error.message}`));
        else resolve(msg.result);
      } else {
        for (const fn of this.listeners) fn(msg);
      }
    });
  }

  send(method, params = {}, sessionId) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }

  /** Waits for an event (optionally from one page session) matching `test`. */
  waitForEvent(method, sessionId, test = () => true, timeout = 30000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.listeners.delete(fn);
        reject(new Error(`Timed out waiting for ${method}`));
      }, timeout);
      const fn = (msg) => {
        if (msg.method === method && (!sessionId || msg.sessionId === sessionId) && test(msg.params)) {
          clearTimeout(timer);
          this.listeners.delete(fn);
          resolve(msg.params);
        }
      };
      this.listeners.add(fn);
    });
  }
}

const KEYS = {
  Enter: { code: 'Enter', keyCode: 13, text: '\r' },
  Escape: { code: 'Escape', keyCode: 27 },
  Delete: { code: 'Delete', keyCode: 46 },
  ArrowUp: { code: 'ArrowUp', keyCode: 38 },
  ArrowDown: { code: 'ArrowDown', keyCode: 40 },
  ArrowLeft: { code: 'ArrowLeft', keyCode: 37 },
  Tab: { code: 'Tab', keyCode: 9 },
  ArrowRight: { code: 'ArrowRight', keyCode: 39 },
  F2: { code: 'F2', keyCode: 113 },
};

/** Starts a headless browser. Returns { newPage(options), downloadsTo(dir), close() }. */
export async function launch() {
  const exe = findBrowser();
  const profile = mkdtempSync(join(tmpdir(), 'csvier-cdp-'));
  const args = ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--hide-scrollbars'];
  // Ubuntu 24.04 CI runners block the user namespaces Chrome's sandbox needs; the pages under test are our own.
  if (process.env.CI) args.push('--no-sandbox');
  const proc = spawn(exe, [...args, 'about:blank'], { stdio: 'ignore' });
  // The browser writes its debugging port and path to DevToolsActivePort in the profile folder. (Reading it is
  // more reliable than its stderr, which some Windows shells don't pass through.)
  const portFile = join(profile, 'DevToolsActivePort');
  const wsUrl = await new Promise((resolve, reject) => {
    const end = Date.now() + 30000;
    const poll = () => {
      if (existsSync(portFile)) {
        const [port, path] = readFileSync(portFile, 'utf8').split(/\r?\n/);
        if (port && path) return resolve(`ws://127.0.0.1:${port}${path}`);
      }
      if (Date.now() > end) return reject(new Error(`${exe} did not start its DevTools endpoint within 30 s.`));
      setTimeout(poll, 100);
    };
    poll();
  });
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  const cdp = new Connection(ws);

  return {
    browserName: exe.replace(/.*[\\/]/, ''),
    newPage: (options) => newPage(cdp, options),
    /** Saves downloads into `dir`, each named by its download GUID (no "(1)" renaming). */
    downloadsTo: (dir) => cdp.send('Browser.setDownloadBehavior', { behavior: 'allowAndName', downloadPath: dir, eventsEnabled: true }),
    /** Resolves to { guid, suggestedFilename } when the next download completes. */
    async waitForDownload(timeout) {
      const begin = cdp.waitForEvent('Browser.downloadWillBegin', undefined, () => true, timeout);
      const { guid, suggestedFilename } = await begin;
      await cdp.waitForEvent('Browser.downloadProgress', undefined, (p) => p.guid === guid && p.state === 'completed', timeout);
      return { guid, suggestedFilename };
    },
    async close() {
      ws.close();
      proc.kill();
      await new Promise((r) => setTimeout(r, 300));
      try {
        rmSync(profile, { recursive: true, force: true });
      } catch {
        // The browser may still hold files for a moment; the OS cleans its temp folder.
      }
    },
  };
}

async function newPage(cdp, { width = 1280, height = 800, colorScheme, initScript } = {}) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const s = (method, params) => cdp.send(method, params, sessionId);
  await s('Page.enable');
  await s('Runtime.enable');
  await s('Network.enable');
  await s('Performance.enable');
  await s('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  if (colorScheme) await s('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: colorScheme }] });
  if (initScript) await s('Page.addScriptToEvaluateOnNewDocument', { source: initScript });

  const requests = [];
  const consoleErrors = [];
  cdp.listeners.add((msg) => {
    if (msg.sessionId !== sessionId) return;
    if (msg.method === 'Network.requestWillBeSent') requests.push(msg.params.request.url);
    if (msg.method === 'Runtime.exceptionThrown') consoleErrors.push(msg.params.exceptionDetails?.exception?.description ?? msg.params.exceptionDetails?.text);
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') consoleErrors.push(msg.params.args.map((a) => a.value ?? a.description).join(' '));
  });

  const page = {
    requests,
    consoleErrors,
    async goto(url) {
      const loaded = cdp.waitForEvent('Page.loadEventFired', sessionId);
      await s('Page.navigate', { url });
      await loaded;
    },
    async eval(expression) {
      const r = await s('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(`eval failed: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}\n${expression}`);
      return r.result.value;
    },
    async waitFor(expression, timeout = 30000) {
      const end = Date.now() + timeout;
      for (;;) {
        if (await page.eval(`!!(${expression})`)) return;
        if (Date.now() > end) throw new Error(`Timed out waiting for: ${expression}`);
        await new Promise((r) => setTimeout(r, 100));
      }
    },
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    /** Center of the first element matching the selector, scrolled into view. */
    async center(selector) {
      const box = await page.eval(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      if (!box) throw new Error(`No element matches ${selector}`);
      return box;
    },
    async click(selector, { clickCount = 1 } = {}) {
      const { x, y } = await page.center(selector);
      await s('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
      for (let i = 1; i <= clickCount; i++) {
        await s('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: i });
        await s('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: i });
      }
    },
    /** A trusted key press, e.g. press('z', { ctrl: true }) or press('Enter'). */
    async press(key, { ctrl = false, shift = false, alt = false } = {}) {
      const named = KEYS[key];
      const letter = key.length === 1 ? key : null;
      const base = named ?? { code: `Key${letter.toUpperCase()}`, keyCode: letter.toUpperCase().charCodeAt(0) };
      const modifiers = (alt ? 1 : 0) | (ctrl ? 2 : 0) | (shift ? 8 : 0);
      const common = { key, code: base.code, windowsVirtualKeyCode: base.keyCode, nativeVirtualKeyCode: base.keyCode, modifiers };
      const text = !ctrl && !alt && (base.text ?? letter ?? undefined);
      await s('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...common, ...(text ? { text } : {}) });
      await s('Input.dispatchKeyEvent', { type: 'keyUp', ...common });
    },
    type: (text) => s('Input.insertText', { text }),
    /** Moves the mouse (e.g. away from a cell, so no hover preview shows in a screenshot). */
    hover: (x, y) => s('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }),
    /** Puts files in an <input type="file"> as if chosen in the file dialog. */
    async setFiles(selector, files) {
      const { root } = await s('DOM.getDocument', { depth: 0 });
      const { nodeId } = await s('DOM.querySelector', { nodeId: root.nodeId, selector });
      await s('DOM.setFileInputFiles', { nodeId, files });
    },
    async heapMB() {
      await s('HeapProfiler.enable');
      await s('HeapProfiler.collectGarbage');
      const { metrics } = await s('Performance.getMetrics');
      return metrics.find((m) => m.name === 'JSHeapUsedSize').value / 1024 / 1024;
    },
    async screenshot(path, { fullPage = false } = {}) {
      let clip;
      if (fullPage) {
        const { cssContentSize } = await s('Page.getLayoutMetrics');
        clip = { x: 0, y: 0, width: width, height: Math.ceil(cssContentSize.height), scale: 1 };
      }
      const { data } = await s('Page.captureScreenshot', { format: 'png', ...(clip ? { clip, captureBeyondViewport: true } : {}) });
      writeFileSync(path, Buffer.from(data, 'base64'));
    },
    close: () => cdp.send('Target.closeTarget', { targetId }),
  };
  return page;
}
