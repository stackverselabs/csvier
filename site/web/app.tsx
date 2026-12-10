/**
 * Entry of the browser version (/app/): the page around the grid. Opening files (picker, drag and drop, samples),
 * Save, the encoding dialog, notifications and the theme. The grid itself is the same React app as in VS Code.
 */
import { framed, host } from './install'; // must stay first: installs acquireVsCodeApi for the bridge
import { createRoot, type Root } from 'react-dom/client';
import { App } from '../../webview/src/App';
import { keepUndoInTextFields } from '../../webview/src/textUndo';
import { ENCODINGS, type WebEncodingId } from './encoding';
import type { WritableHandle } from './host';
import '../../webview/dev/vscode-theme.css';
import '../../webview/src/styles.css';
import '../../webview/src/ui.css';
import './app.css';

const MAX_COMFORTABLE_MB = 50;

/** Small synthetic files, bundled so "Open a sample" needs no network (connect-src 'none'). Keyed by file name. */
const samples = Object.fromEntries(
  Object.entries(
    import.meta.glob('../../test/fixtures/{support-tickets,checks,basic}.csv', { query: '?raw', import: 'default', eager: true }) as Record<string, string>,
  ).map(([path, text]) => [path.slice(path.lastIndexOf('/') + 1), text]),
);

interface OpenPickerWindow {
  showOpenFilePicker?(o: {
    types?: { description: string; accept: Record<string, string[]> }[];
    multiple?: boolean;
  }): Promise<WritableHandle[]>;
}

interface DropItem extends DataTransferItem {
  getAsFileSystemHandle?(): Promise<(WritableHandle & { kind: 'file' | 'directory' }) | null>;
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const el = {
  root: $('root'),
  welcome: $('welcome'),
  docInfo: $('doc-info'),
  fileName: $('file-name'),
  dirty: $('dirty'),
  encodingBtn: $<HTMLButtonElement>('encoding-btn'),
  openBtns: document.querySelectorAll<HTMLButtonElement>('[data-action="open"]'),
  saveBtn: $<HTMLButtonElement>('save-btn'),
  themeBtn: $<HTMLButtonElement>('theme-btn'),
  fileInput: $<HTMLInputElement>('file-input'),
  dropOverlay: $('drop-overlay'),
  toasts: $('toasts'),
  encDialog: $<HTMLDialogElement>('encoding-dialog'),
  encSelect: $<HTMLSelectElement>('enc-select'),
  encCurrent: $('enc-current'),
};

// ---------- Notifications ----------

function notify(level: 'info' | 'warn' | 'error', message: string): void {
  const t = document.createElement('div');
  t.className = `toast ${level}`;
  t.setAttribute('role', level === 'error' ? 'alert' : 'status');
  const text = document.createElement('span');
  text.textContent = message;
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'toast-close';
  close.setAttribute('aria-label', 'Dismiss');
  close.textContent = '×';
  close.onclick = () => t.remove();
  t.append(text, close);
  el.toasts.append(t);
  setTimeout(() => t.remove(), level === 'info' ? 4000 : 10000);
}

// ---------- The grid ----------

let root: Root | null = null;
let mounts = 0;

/** (Re)mounts the grid for the file the host holds; the new grid sends 'ready' and receives it in 'init'. */
function mountGrid(): void {
  el.welcome.hidden = true;
  el.root.hidden = false;
  root ??= createRoot(el.root);
  root.render(<App key={++mounts} />);
}

function refresh(): void {
  const { file, dirty } = host;
  el.docInfo.hidden = !file;
  el.saveBtn.disabled = !file;
  if (!file) return;
  el.fileName.textContent = file.name;
  el.dirty.hidden = !dirty;
  el.encodingBtn.textContent = host.encodingLabel;
  document.title = `${dirty ? '● ' : ''}${file.name} · CSVier`;
}

host.ui = { notify, changed: refresh, pickEncoding: openEncodingDialog };

// ---------- Opening files ----------

function confirmDiscard(): boolean {
  return !host.dirty || confirm(`${host.file?.name} has unsaved changes. Discard them?`);
}

async function openFile(file: File, handle?: WritableHandle): Promise<void> {
  const mb = file.size / 1024 / 1024;
  if (mb > MAX_COMFORTABLE_MB && !confirm(`${file.name} is ${mb.toFixed(0)} MB. CSVier is built for files up to ${MAX_COMFORTABLE_MB} MB; larger files can be slow or run out of memory in a browser tab. Open it anyway?`)) return;
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    notify('error', `${file.name} is a zip file (an Excel workbook?), not CSV. In Excel, choose File → Save As → CSV UTF-8, then open that file.`);
    return;
  }
  host.open({ name: file.name, bytes, handle });
  mountGrid();
}

async function pickFile(): Promise<void> {
  if (!confirmDiscard()) return;
  const picker = (window as OpenPickerWindow).showOpenFilePicker;
  if (picker) {
    try {
      const [h] = await picker.call(window, {
        types: [{ description: 'CSV and TSV files', accept: { 'text/csv': ['.csv', '.tsv', '.tab', '.psv', '.txt'] } }],
        multiple: false,
      });
      await openFile(await h.getFile(), h);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) notify('error', `Could not open the file: ${(e as Error).message}`);
    }
    return;
  }
  el.fileInput.value = '';
  el.fileInput.click();
}

el.fileInput.addEventListener('change', () => {
  const f = el.fileInput.files?.[0];
  if (f) void openFile(f);
});
el.openBtns.forEach((b) => b.addEventListener('click', () => void pickFile()));

document.querySelectorAll<HTMLButtonElement>('[data-sample]').forEach((b) =>
  b.addEventListener('click', () => {
    if (!confirmDiscard()) return;
    const name = b.dataset.sample!;
    const text = samples[name] ?? '';
    host.open({ name, bytes: new TextEncoder().encode(text) });
    mountGrid();
  }),
);

// Drag and drop anywhere on the page.
let dragDepth = 0;
const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
window.addEventListener('dragenter', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth++;
  el.dropOverlay.hidden = false;
});
window.addEventListener('dragover', (e) => {
  if (hasFiles(e)) e.preventDefault();
});
window.addEventListener('dragleave', () => {
  if (--dragDepth <= 0) {
    dragDepth = 0;
    el.dropOverlay.hidden = true;
  }
});
window.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  el.dropOverlay.hidden = true;
  const item = e.dataTransfer?.items[0] as DropItem | undefined;
  const file = e.dataTransfer?.files[0];
  if (!file || !confirmDiscard()) return;
  // Chromium can give a handle, so Save writes back to the dropped file. Ask for it during the event.
  const handle = item?.getAsFileSystemHandle?.();
  void (async () => {
    const h = await handle?.catch(() => null);
    await openFile(file, h && h.kind === 'file' ? h : undefined);
  })();
});

// ---------- Save, undo, shortcuts ----------

el.saveBtn.addEventListener('click', () => void host.save());
if (!('showSaveFilePicker' in window)) {
  el.saveBtn.textContent = 'Download';
  el.saveBtn.title = 'Download the edited file (Ctrl+S)';
}

window.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (!mod || e.altKey) return;
  const key = e.key.toLowerCase();
  if (key === 's') {
    e.preventDefault();
    void host.save();
  } else if (key === 'o') {
    e.preventDefault();
    void pickFile();
  } else if (host.doc && (key === 'z' || key === 'y')) {
    // Text fields keep their own undo (webview/src/textUndo.ts stops the event before it gets here).
    e.preventDefault();
    if (key === 'y' || e.shiftKey) host.redo();
    else host.undo();
  }
});

window.addEventListener('beforeunload', (e) => {
  if (host.dirty) e.preventDefault();
});

// ---------- Encoding ----------

for (const { id, label } of ENCODINGS) el.encSelect.add(new Option(label, id));

function openEncodingDialog(): void {
  if (!host.file) return;
  el.encCurrent.textContent = `${host.file.name} is read and saved as ${host.encodingLabel}.`;
  el.encSelect.value = host.encoding;
  el.encDialog.showModal();
}

el.encodingBtn.addEventListener('click', openEncodingDialog);
el.encDialog.addEventListener('click', (e) => {
  const action = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-enc]')?.dataset.enc;
  if (!action) return;
  const id = el.encSelect.value as WebEncodingId;
  el.encDialog.close();
  if (action === 'save') host.setSaveEncoding(id);
  else if (action === 'reopen' && host.file && confirmDiscard()) {
    host.open(host.file, id);
    mountGrid();
  }
});

// ---------- Theme ----------

el.themeBtn.addEventListener('click', () => {
  const light = !document.documentElement.classList.contains('light');
  document.documentElement.classList.toggle('light', light);
  localStorage.setItem('csvier-web:theme', light ? 'light' : 'dark');
});

// ---------- Start ----------

if (framed) {
  document.body.textContent = '';
  const p = document.createElement('p');
  p.className = 'framed';
  p.append('CSVier does not run inside other pages. ');
  const a = document.createElement('a');
  a.href = location.href;
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = 'Open CSVier in its own tab';
  p.append(a, '.');
  document.body.append(p);
} else {
  keepUndoInTextFields();
  refresh();
}
