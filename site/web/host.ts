/**
 * Browser host for the CSVier webview on the website (/app/). It plays the part of the extension host
 * (src/csvEditorProvider.ts): it owns the file's text, applies the grid's edits, keeps undo/redo, and saves.
 *
 * Everything stays in the page. The page's Content-Security-Policy has connect-src 'none', so the browser
 * itself refuses any request that could carry file contents away.
 */
import type { FromWebview, Settings, ToWebview, ViewState } from '../../src/shared/messages';
import { decode, detectEncoding, encode, EncodeError, encodingInfo, ENCODINGS, type WebEncodingId } from './encoding';
import { TextDoc } from './textDoc';

/** File System Access API (Chromium only): lets Save write back to the opened file. Not in TypeScript's DOM lib. */
export interface WritableHandle {
  readonly name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }>;
  queryPermission?(o: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission?(o: { mode: 'readwrite' }): Promise<PermissionState>;
}

interface PickerWindow {
  showSaveFilePicker?(o: { suggestedName?: string }): Promise<WritableHandle>;
}

export interface OpenedFile {
  name: string;
  bytes: Uint8Array;
  handle?: WritableHandle;
}

export interface HostUi {
  notify(level: 'info' | 'warn' | 'error', message: string): void;
  /** The file name, unsaved state or encoding changed: refresh the page around the grid. */
  changed(): void;
  /** The grid asked for another encoding (status bar → encoding menu). */
  pickEncoding(): void;
}

const SETTINGS_KEY = 'csvier-web:settings';
const stateKey = (name: string) => `csvier-web:state:${name}`;

function load<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

function store(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or disabled (private mode): view state is only a convenience.
  }
}

/** Downloads a Blob as a file (the fallback when the browser can't show a Save dialog). */
export function download(blob: Blob, name: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}

function isAbort(e: unknown): boolean {
  return e instanceof DOMException && e.name === 'AbortError';
}

/**
 * Writes a Blob to the handle if there is one (and the user allows it), else asks where to save (Chromium),
 * else downloads it. Resolves to the handle written through, 'download', or null if the user cancelled.
 */
async function writeOut(blob: Blob, name: string, handle?: WritableHandle): Promise<WritableHandle | 'download' | null> {
  const picker = (window as PickerWindow).showSaveFilePicker;
  if (handle) {
    try {
      const perm = (await handle.queryPermission?.({ mode: 'readwrite' })) ?? 'granted';
      if (perm === 'granted' || (await handle.requestPermission?.({ mode: 'readwrite' })) === 'granted') {
        const w = await handle.createWritable();
        await w.write(blob);
        await w.close();
        return handle;
      }
    } catch (e) {
      if (isAbort(e)) return null;
      // Fall through: the file may have moved or been locked; ask where to save instead.
    }
  }
  if (picker) {
    try {
      const h = await picker.call(window, { suggestedName: name });
      const w = await h.createWritable();
      await w.write(blob);
      await w.close();
      return h;
    } catch (e) {
      if (isAbort(e)) return null;
    }
  }
  download(blob, name);
  return 'download';
}

/** Opens text or HTML in a new tab from a Blob URL (no network involved). */
function openBlobTab(blob: Blob): void {
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** The pop-out view: already-sanitized HTML in a static page that may not run scripts or load anything. */
function popoutDocument(title: string, html: string): string {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return `<!DOCTYPE html>
<html><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<title>${escapeHtml(title)}</title>
<style>
  body { font: 15px/1.55 system-ui, -apple-system, 'Segoe UI', sans-serif; color: ${v('--vscode-foreground', '#333')}; background: ${v('--vscode-editor-background', '#fff')}; padding: 12px 24px; max-width: 980px; }
  pre, code { font-family: ui-monospace, Consolas, monospace; background: ${v('--vscode-textCodeBlock-background', '#eee')}; }
  pre { padding: 10px; overflow: auto; white-space: pre-wrap; word-break: break-word; }
  a { color: ${v('--vscode-textLink-foreground', '#06c')}; }
  table { border-collapse: collapse; } td, th { border: 1px solid ${v('--vscode-panel-border', '#ccc')}; padding: 4px 8px; }
  blockquote { border-left: 3px solid ${v('--vscode-textBlockQuote-border', '#999')}; margin: 0; padding-left: 12px; }
  img { max-width: 100%; }
</style></head><body>${html}</body></html>`;
}

export class WebHost {
  doc: TextDoc | null = null;
  file: OpenedFile | null = null;
  /** The encoding the file was read with and is saved with. */
  encoding: WebEncodingId = 'utf8';
  private encodingExact = true;
  settings: Settings = { allowRemoteImages: false, wrapLongText: false, columnColors: false, columnLines: true, readOnlyByDefault: false, ...load<Partial<Settings>>(SETTINGS_KEY) };
  ui: HostUi = { notify: () => {}, changed: () => {}, pickEncoding: () => {} };
  private saving = false;

  /** What the webview's bridge gets from acquireVsCodeApi(). */
  api() {
    return { postMessage: (m: unknown) => this.receive(m as FromWebview), getState: () => undefined, setState: () => {} };
  }

  /** Loads a file. The page then (re)mounts the grid, which sends 'ready' and gets the text in 'init'. */
  open(file: OpenedFile, encoding?: WebEncodingId): void {
    const det = encoding ? { id: encoding, exact: true } : detectEncoding(file.bytes);
    this.file = file;
    this.encoding = det.id;
    this.encodingExact = det.exact;
    this.doc = new TextDoc(decode(file.bytes, det.id));
    this.ui.changed();
  }

  /** Saves with another encoding from now on (keeps the edits; the next Save writes the new bytes). */
  setSaveEncoding(id: WebEncodingId): void {
    this.encoding = id;
    this.encodingExact = true;
    this.send({ type: 'encoding', encoding: encodingInfo(id, true) });
    this.ui.changed();
  }

  get encodingLabel(): string {
    return ENCODINGS.find((e) => e.id === this.encoding)?.label ?? this.encoding;
  }

  get dirty(): boolean {
    return !!this.doc?.dirty;
  }

  undo(): void {
    if (this.doc?.undo()) this.afterChange();
  }

  redo(): void {
    if (this.doc?.redo()) this.afterChange();
  }

  /** Writes the file: back to the opened file where the browser allows it, otherwise as a download. */
  async save(): Promise<void> {
    const { doc, file } = this;
    if (!doc || !file || this.saving) return;
    let bytes: Uint8Array;
    try {
      bytes = encode(doc.text, this.encoding);
    } catch (e) {
      if (!(e instanceof EncodeError)) throw e;
      this.ui.notify('error', `${e.message} Save it as UTF-8 instead: click the encoding next to the file name and choose “Save with this encoding”.`);
      return;
    }
    this.saving = true;
    const state = doc.text;
    try {
      const result = await writeOut(new Blob([bytes as BlobPart], { type: 'text/csv' }), file.name, file.handle);
      if (!result) return;
      if (result !== 'download') file.handle = result;
      // Edits made while the save dialog was open are not in the saved bytes.
      if (doc.text === state) doc.markSaved();
      this.ui.notify('info', result === 'download' ? `Downloaded ${file.name}.` : `Saved ${result.name}.`);
      this.ui.changed();
    } catch (e) {
      this.ui.notify('error', `Could not save ${file.name}: ${(e as Error).message}`);
    } finally {
      this.saving = false;
    }
  }

  private send(msg: ToWebview): void {
    window.postMessage(msg, location.origin);
  }

  private afterChange(): void {
    const doc = this.doc!;
    this.send({ type: 'update', text: doc.text, version: doc.version });
    this.ui.changed();
  }

  private receive(m: FromWebview): void {
    const doc = this.doc;
    const file = this.file;
    switch (m.type) {
      case 'ready':
        if (!doc || !file) return;
        this.send({
          type: 'init',
          text: doc.text,
          version: doc.version,
          fileName: file.name,
          state: load<ViewState>(stateKey(file.name)) ?? {},
          settings: this.settings,
          readOnly: null,
          encoding: encodingInfo(this.encoding, this.encodingExact),
          host: 'web',
        });
        break;
      case 'edit':
        if (!doc) return;
        if (m.baseVersion !== doc.version) {
          this.send({ type: 'reject', id: m.id, text: doc.text, version: doc.version, reason: 'The file changed while editing; showing the latest version.' });
          return;
        }
        try {
          doc.edit(m.edits);
        } catch (e) {
          this.send({ type: 'reject', id: m.id, text: doc.text, version: doc.version, reason: `Edit not applied: ${(e as Error).message}` });
          return;
        }
        this.send({ type: 'ack', id: m.id, version: doc.version });
        this.ui.changed();
        break;
      case 'undo':
        this.undo();
        break;
      case 'redo':
        this.redo();
        break;
      case 'setEol':
        if (!doc) return;
        doc.replaceAll(doc.text.replace(/\r\n|\n|\r/g, m.eol));
        this.afterChange();
        break;
      case 'saveState':
        if (file) store(stateKey(file.name), m.state);
        break;
      case 'copy':
        void navigator.clipboard?.writeText(m.text).catch(() => this.ui.notify('warn', 'The browser blocked copying to the clipboard. Allow clipboard access for this site and copy again.'));
        break;
      case 'readClipboard':
        if (!navigator.clipboard?.readText) {
          this.ui.notify('warn', 'This browser does not let pages read the clipboard. Paste is not available here.');
          return;
        }
        navigator.clipboard
          .readText()
          .then((text) => this.send({ type: 'clipboard', id: m.id, text }))
          .catch(() => this.ui.notify('warn', 'The browser did not allow reading the clipboard. Allow clipboard access for this site, then paste again.'));
        break;
      case 'openLink':
        if (/^(https?:|mailto:)/i.test(m.href)) window.open(m.href, '_blank', 'noopener,noreferrer');
        break;
      case 'popout':
        openBlobTab(new Blob([popoutDocument(m.title, m.html)], { type: 'text/html' }));
        break;
      case 'openDocument':
        openBlobTab(new Blob([m.content], { type: 'text/plain;charset=utf-8' }));
        break;
      case 'saveFile':
        void writeOut(new Blob([encode(m.content, m.bom ? 'utf8bom' : 'utf8') as BlobPart], { type: 'text/plain' }), m.fileName).then((r) => {
          if (r) this.ui.notify('info', r === 'download' ? `Downloaded ${m.fileName}.` : `Saved ${r.name}.`);
        });
        break;
      case 'notify':
        this.ui.notify(m.level, m.message);
        break;
      case 'setColumnColors':
        this.settings = { ...this.settings, columnColors: m.on };
        store(SETTINGS_KEY, this.settings);
        this.send({ type: 'settings', settings: this.settings });
        break;
      case 'changeEncoding':
        this.ui.pickEncoding();
        break;
      case 'switchMode':
        // No File view in the browser; the grid hides the switch (FEATURE: web-host).
        break;
    }
  }
}
