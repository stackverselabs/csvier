import type { FromWebview, ToWebview, WireEdit } from '../../src/shared/messages';

interface VsCodeApi {
  postMessage(msg: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare global {
  interface Window {
    acquireVsCodeApi?: () => VsCodeApi;
  }
}

const api: VsCodeApi = window.acquireVsCodeApi
  ? window.acquireVsCodeApi()
  : { postMessage: (m) => console.debug('[csvier → host]', m), getState: () => undefined, setState: () => {} };

export function post(msg: FromWebview): void {
  api.postMessage(msg);
}

export function onMessage(fn: (msg: ToWebview) => void): () => void {
  const h = (e: MessageEvent) => fn(e.data as ToWebview);
  window.addEventListener('message', h);
  return () => window.removeEventListener('message', h);
}

/**
 * Sends edits to the extension one at a time. Each edit carries the document
 * version it was computed against; the host rejects it if the document changed
 * in the meantime, and the webview then reloads from the fresh text.
 */
export class DocSync {
  version = 0;
  private nextId = 1;
  private inflight: { id: number } | null = null;
  private queue: { edits: WireEdit[]; label: string }[] = [];

  send(edits: WireEdit[], label: string): void {
    if (edits.length === 0) return;
    this.queue.push({ edits, label });
    this.pump();
  }

  get busy(): boolean {
    return this.inflight !== null || this.queue.length > 0;
  }

  private pump(): void {
    if (this.inflight || this.queue.length === 0) return;
    const next = this.queue.shift()!;
    const id = this.nextId++;
    this.inflight = { id };
    post({ type: 'edit', id, baseVersion: this.version, edits: next.edits, label: next.label });
  }

  ack(id: number, version: number): void {
    if (this.inflight?.id !== id) return;
    this.version = version;
    this.inflight = null;
    this.pump();
  }

  /** The document was replaced (external change, undo, or a rejected edit): drop pending work. */
  reset(version: number): void {
    this.version = version;
    this.inflight = null;
    this.queue = [];
  }
}
