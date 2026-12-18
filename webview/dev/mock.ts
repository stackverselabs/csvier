/**
 * Dev harness: stands in for the VS Code extension host so the webview can be
 * run and tested in a normal browser (`npm run dev:webview`).
 *
 *   ?f=basic.csv       load a fixture from test/fixtures
 *   ?rows=500000       generate a large synthetic file instead
 *   ?theme=light       light theme variables
 *   ?colors=1          start with column colors on
 *   ?at=123            open focused on the cell at this text offset (as when coming from File view)
 */
import type { FromWebview, ToWebview, ViewState } from '../../src/shared/messages';

const fixtures = import.meta.glob('../../test/fixtures/*.{csv,tsv}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

function generate(rows: number): string {
  const cities = ['Singapore', 'Kuala Lumpur', 'Jakarta', 'Bangkok', 'Manila', 'Hanoi'];
  const parts = ['id,name,city,amount,date,status,comment'];
  for (let i = 1; i <= rows; i++) {
    const d = new Date(2020, 0, 1 + (i % 2000)).toISOString().slice(0, 10);
    parts.push(`${i},User ${i},${cities[i % cities.length]},${((i * 7919) % 100000) / 100},${d},${i % 3 ? 'open' : 'closed'},"note ${i}, lorem ipsum dolor"`);
  }
  return parts.join('\n') + '\n';
}

const params = new URLSearchParams(location.search);
if (params.get('theme') === 'light') document.documentElement.classList.add('light');
const rows = Number(params.get('rows') ?? 0);
const fname = rows > 0 ? `generated-${rows}.csv` : (params.get('f') ?? 'longtext.csv');
if (params.has('fresh')) sessionStorage.clear();
let text = rows > 0 ? generate(rows) : (fixtures[`../../test/fixtures/${fname}`] ?? 'a,b\n1,2\n');
const hadBom = text.charCodeAt(0) === 0xfeff;
if (hadBom) text = text.slice(1); // VS Code strips the BOM
// ?enc=windows1252 pretends VS Code read the file with another encoding.
const encId = params.get('enc') ?? (hadBom ? 'utf8bom' : 'utf8');
const encLabels: Record<string, string> = { utf8: 'UTF-8', utf8bom: 'UTF-8 with BOM', windows1252: 'Windows 1252' };
const encoding = { id: encId, label: encLabels[encId] ?? encId, bom: encId === 'utf8bom', exact: true, guessed: false };
let version = 1;
let state: ViewState = JSON.parse(sessionStorage.getItem('csvier-state:' + fname) ?? '{}');
const log: FromWebview[] = [];
/** Export messages (open in new tab / save to file), newest last. */
const exports: FromWebview[] = [];
/** Stand-in for the system clipboard (what VS Code's clipboard API would hold). */
let clipboard = '';
let settings = { allowRemoteImages: false, wrapLongText: false, columnColors: params.get('colors') === '1', columnLines: params.get('lines') !== '0', readOnlyByDefault: params.get('lockAll') === '1' };
// ?ro=1 opens the file as VS Code read-only (files.readonlyInclude).
const readOnly = params.get('ro') === '1' ? 'Marked read-only by the files.readonlyInclude setting.' : null;

const send = (msg: ToWebview) => window.postMessage(msg, '*');
const undoStack: string[] = [];
const redoStack: string[] = [];

function apply(edits: { start: number; end: number; text: string }[]) {
  // One pass, like VS Code's text model (slicing the whole text once per edit is O(edits × size)).
  const sorted = [...edits].sort((a, b) => a.start - b.start);
  const parts: string[] = [];
  let pos = 0;
  for (const e of sorted) {
    parts.push(text.slice(pos, e.start), e.text);
    pos = e.end;
  }
  parts.push(text.slice(pos));
  text = parts.join('');
}

window.acquireVsCodeApi = () => ({
  postMessage(msg: unknown) {
    const m = msg as FromWebview;
    log.push(m);
    switch (m.type) {
      case 'ready':
        send({ type: 'init', text, version, fileName: fname, state, settings, focusOffset: params.has('at') ? Number(params.get('at')) : undefined, readOnly, encoding });
        break;
      case 'edit':
        if (readOnly) {
          send({ type: 'reject', id: m.id, text, version, reason: `Read-only: ${readOnly}` });
          break;
        }
        if (m.baseVersion !== version) {
          send({ type: 'reject', id: m.id, text, version, reason: 'stale' });
          break;
        }
        undoStack.push(text);
        redoStack.length = 0;
        apply(m.edits);
        version++;
        setTimeout(() => send({ type: 'ack', id: m.id, version }), 5);
        break;
      // Like VS Code's undo/redo on the document: the grid gets the text back as an update.
      case 'undo':
      case 'redo': {
        const [from, to] = m.type === 'undo' ? [undoStack, redoStack] : [redoStack, undoStack];
        const prev = from.pop();
        if (prev === undefined) break;
        to.push(text);
        text = prev;
        version++;
        setTimeout(() => send({ type: 'update', text, version }), 5);
        break;
      }
      case 'copy':
        clipboard = m.text;
        break;
      case 'readClipboard':
        setTimeout(() => send({ type: 'clipboard', id: m.id, text: clipboard }), 5);
        break;
      case 'setColumnColors':
        settings = { ...settings, columnColors: m.on };
        setTimeout(() => send({ type: 'settings', settings }), 5);
        break;
      case 'switchMode':
        console.info('[mock host] switch to File view at offset', m.offset);
        break;
      case 'changeEncoding':
        exports.push(m);
        console.info('[mock host] File view + Change Encoding picker at offset', m.offset);
        break;
      case 'setEol':
        undoStack.push(text);
        redoStack.length = 0;
        text = text.replace(/\r\n|\n|\r/g, m.eol);
        version++;
        setTimeout(() => send({ type: 'update', text, version }), 5);
        break;
      case 'openDocument':
      case 'saveFile':
        exports.push(m);
        console.info('[mock host]', m.type, m.type === 'saveFile' ? m.fileName : m.language, m.content.length, 'chars');
        break;
      case 'saveState':
        state = m.state;
        sessionStorage.setItem('csvier-state:' + fname, JSON.stringify(state));
        break;
      default:
        console.info('[mock host]', m);
    }
  },
  getState: () => undefined,
  setState: () => {},
});

// Exposed for automated checks (Playwright).
(window as unknown as { __mock: unknown }).__mock = {
  get text() {
    return text;
  },
  get version() {
    return version;
  },
  log,
  exports,
  get clipboard() {
    return clipboard;
  },
  set clipboard(v: string) {
    clipboard = v;
  },
  /** Simulate VS Code's "Switch to File View" command (title bar / Ctrl+Alt+M). */
  requestSwitch() {
    send({ type: 'requestSwitch' });
  },
  /** Simulate an external change (e.g. undo in VS Code). */
  externalUpdate(next: string) {
    text = next;
    version++;
    send({ type: 'update', text, version });
  },
};
