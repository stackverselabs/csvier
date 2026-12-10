import { useMemo, type MouseEvent, type ReactNode } from 'react';
import { post } from '../../bridge';
import type { RenderMode } from './detectFormat';
import { escapeHtml, renderMarkdown, sanitizeHtml } from './sanitize';

const URL_RE = /\bhttps?:\/\/[^\s<>"'`)\]]+/g;

/** Opens links through the extension (validated http/https/mailto only). */
export function interceptLinks(e: MouseEvent<HTMLElement>) {
  const a = (e.target as HTMLElement).closest('a');
  if (!a) return;
  e.preventDefault();
  const href = a.getAttribute('href');
  if (href) post({ type: 'openLink', href });
}

function linkify(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let k = 0;
  for (const m of text.matchAll(URL_RE)) {
    if (m.index! > last) out.push(text.slice(last, m.index));
    out.push(
      <a key={k++} href={m[0]}>
        {m[0]}
      </a>,
    );
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function RawView({ value }: { value: string }) {
  return (
    <pre className="raw-view" onClick={interceptLinks}>
      {value === '' ? <span className="muted" data-nofind>(empty)</span> : linkify(value)}
    </pre>
  );
}

export function MarkdownView({ value, allowRemoteImages }: { value: string; allowRemoteImages: boolean }) {
  const html = useMemo(() => renderMarkdown(value, { allowRemoteImages }), [value, allowRemoteImages]);
  return <div className="rendered markdown-body" onClick={interceptLinks} dangerouslySetInnerHTML={{ __html: html }} />;
}

export function HtmlView({ value, allowRemoteImages }: { value: string; allowRemoteImages: boolean }) {
  const html = useMemo(() => sanitizeHtml(value, { allowRemoteImages }), [value, allowRemoteImages]);
  return <div className="rendered" onClick={interceptLinks} dangerouslySetInnerHTML={{ __html: html }} />;
}

function JsonNode({ name, value, depth }: { name?: string; value: unknown; depth: number }) {
  const label = name !== undefined ? <span className="json-key">{name}: </span> : null;
  if (value !== null && typeof value === 'object') {
    const isArr = Array.isArray(value);
    const entries = isArr ? (value as unknown[]).map((v, i) => [String(i), v] as const) : Object.entries(value as object);
    const summary = isArr ? `Array(${entries.length})` : `{${entries.length} key${entries.length === 1 ? '' : 's'}}`;
    return (
      <details open={depth < 2} className="json-node">
        <summary>
          {label}
          <span className="json-summary" data-nofind>
            {summary}
          </span>
        </summary>
        <div className="json-children">
          {entries.slice(0, 2000).map(([k, v]) => (
            <JsonNode key={k} name={k} value={v} depth={depth + 1} />
          ))}
          {entries.length > 2000 && <div className="muted" data-nofind>… {entries.length - 2000} more</div>}
        </div>
      </details>
    );
  }
  const cls = value === null ? 'json-null' : `json-${typeof value}`;
  const text = typeof value === 'string' ? JSON.stringify(value) : String(value);
  return (
    <div className="json-leaf">
      {label}
      <span className={cls}>{text}</span>
    </div>
  );
}

export function JsonView({ value }: { value: string }) {
  const parsed = useMemo(() => {
    try {
      return { ok: true as const, v: JSON.parse(value) as unknown };
    } catch (e) {
      return { ok: false as const, err: (e as Error).message };
    }
  }, [value]);
  if (!parsed.ok) {
    return (
      <div>
        <div className="error-note" data-nofind>
          Not valid JSON: {parsed.err}
        </div>
        <RawView value={value} />
      </div>
    );
  }
  return (
    <div className="json-view">
      <JsonNode value={parsed.v} depth={0} />
    </div>
  );
}

export function RenderedValue({ value, mode, allowRemoteImages }: { value: string; mode: RenderMode; allowRemoteImages: boolean }) {
  switch (mode) {
    case 'markdown':
      return <MarkdownView value={value} allowRemoteImages={allowRemoteImages} />;
    case 'html':
      return <HtmlView value={value} allowRemoteImages={allowRemoteImages} />;
    case 'json':
      return <JsonView value={value} />;
    default:
      return <RawView value={value} />;
  }
}

/** Static, already-sanitized HTML for the pop-out tab (which runs no scripts). */
export function toPopoutHtml(value: string, mode: RenderMode, allowRemoteImages: boolean): string {
  switch (mode) {
    case 'markdown':
      return renderMarkdown(value, { allowRemoteImages });
    case 'html':
      return sanitizeHtml(value, { allowRemoteImages });
    case 'json':
      try {
        return `<pre>${escapeHtml(JSON.stringify(JSON.parse(value), null, 2))}</pre>`;
      } catch {
        return `<pre>${escapeHtml(value)}</pre>`;
      }
    default:
      return `<pre>${escapeHtml(value)}</pre>`;
  }
}
