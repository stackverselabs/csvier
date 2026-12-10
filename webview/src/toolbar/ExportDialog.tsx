import { useMemo } from 'react';
import type { ExportPrefs } from '../../../src/shared/messages';
import { DELIMITERS, delimiterLabel, type Dialect, type Eol } from '../csv/dialect';
import type { ExportFormat } from '../csv/exportFormats';
import { Icon } from '../icons';

export type ExportScope = 'selection' | 'shown' | 'all';

/** Export choices with every "same as the file" default filled in. */
export interface ResolvedExport {
  scope: ExportScope;
  format: ExportFormat;
  delimiter: string;
  quoteAll: boolean;
  eol: Eol;
  bom: boolean;
  header: boolean;
}

export function resolveExport(p: ExportPrefs, d: Dialect, hasHeader: boolean, hasSelection: boolean, fileBom = false): ResolvedExport {
  const fileEol: Eol = d.eol === '\r' ? '\n' : d.eol;
  return {
    scope: p.scope === 'selection' && !hasSelection ? 'shown' : (p.scope ?? (hasSelection ? 'selection' : 'shown')),
    format: p.format ?? 'csv',
    delimiter: p.delimiter || d.delimiter,
    quoteAll: p.quoteAll ?? d.quoteAll,
    eol: p.eol || fileEol,
    bom: p.bom ?? fileBom,
    header: p.header ?? hasHeader,
  };
}

const FORMATS: { id: ExportFormat; label: string }[] = [
  { id: 'csv', label: 'CSV' },
  { id: 'tsv', label: 'TSV' },
  { id: 'markdown', label: 'Markdown' },
  { id: 'json', label: 'JSON' },
];

const eolLabel = (e: Eol) => (e === '\r\n' ? 'CRLF (Windows)' : 'LF');

interface Props {
  prefs: ExportPrefs;
  dialect: Dialect;
  hasHeader: boolean;
  /** Title/preamble lines above the header (left out of every export). */
  preamble: number;
  sizes: Record<ExportScope, { rows: number; cols: number } | null>;
  /** The file starts with a BOM: tick the BOM box by default, so the export opens in Excel the same way. */
  fileBom?: boolean;
  preview: (r: ResolvedExport) => string;
  onChange: (p: ExportPrefs) => void;
  onCopy: (r: ResolvedExport) => void;
  onOpen: (r: ResolvedExport) => void;
  onSave: (r: ResolvedExport) => void;
  onClose: () => void;
}

const fmt = (s: { rows: number; cols: number }) => `${s.rows.toLocaleString()} × ${s.cols.toLocaleString()}`;

/** Copy, open or save the selection / shown rows / whole file as CSV, TSV, Markdown or JSON. */
export function ExportDialog(p: Props) {
  const r = resolveExport(p.prefs, p.dialect, p.hasHeader, !!p.sizes.selection, p.fileBom);
  const set = (patch: ExportPrefs) => p.onChange({ ...p.prefs, ...patch });
  const preview = useMemo(() => p.preview(r), [JSON.stringify(r), p.preview]); // eslint-disable-line react-hooks/exhaustive-deps
  const delimited = r.format === 'csv' || r.format === 'tsv';
  const size = p.sizes[r.scope];
  const fileEol: Eol = p.dialect.eol === '\r' ? '\n' : p.dialect.eol;

  const scopes: { id: ExportScope; label: string; title: string }[] = [
    { id: 'selection', label: 'Selection', title: 'The selected cells' },
    { id: 'shown', label: 'Shown rows', title: 'Rows left by filters and search, in the current sort order, with the visible columns in their current order' },
    { id: 'all', label: 'Whole file', title: 'Every data row and column, in file order' },
  ];

  return (
    <div className="export-dialog" role="dialog" aria-label="Export">
      <div className="export-head">
        <span className="pop-title">Export</span>
        <button className="icon-btn" title="Close (Esc)" onClick={p.onClose}>
          <Icon name="close" size={14} />
        </button>
      </div>

      <div className="pop-section">
        <div className="inline">
          <span className="small muted">Rows</span>
          <div className="seg" role="radiogroup" aria-label="Rows to export">
            {scopes.map((s) => {
              const sz = p.sizes[s.id];
              return (
                <button
                  key={s.id}
                  role="radio"
                  aria-checked={r.scope === s.id}
                  className={r.scope === s.id ? 'seg-btn on' : 'seg-btn'}
                  disabled={!sz}
                  title={sz ? `${s.title} (${fmt(sz)})` : 'Select a block of cells first'}
                  onClick={() => set({ scope: s.id })}
                >
                  {s.label}
                </button>
              );
            })}
          </div>
        </div>
        <div className="inline">
          <span className="small muted">Format</span>
          <div className="seg" role="radiogroup" aria-label="Format">
            {FORMATS.map((f) => (
              <button key={f.id} role="radio" aria-checked={r.format === f.id} className={r.format === f.id ? 'seg-btn on' : 'seg-btn'} onClick={() => set({ format: f.id })}>
                {f.label}
              </button>
            ))}
          </div>
        </div>
        {r.format === 'csv' && (
          <>
            <label className="inline">
              <span className="small muted">Delimiter</span>
              <select value={p.prefs.delimiter ?? ''} onChange={(e) => set({ delimiter: e.target.value })}>
                <option value="">{delimiterLabel(p.dialect.delimiter)}: same as file</option>
                {DELIMITERS.filter((d) => d.value !== p.dialect.delimiter).map((d) => (
                  <option key={d.value} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="inline">
              <span className="small muted">Quotes</span>
              <select value={r.quoteAll ? 'all' : 'needed'} onChange={(e) => set({ quoteAll: e.target.value === 'all' })}>
                <option value="needed">Only where needed</option>
                <option value="all">Around every field</option>
              </select>
            </label>
          </>
        )}
        {delimited && (
          <>
            <label className="inline">
              <span className="small muted">Line endings</span>
              <select value={p.prefs.eol ?? ''} onChange={(e) => set({ eol: e.target.value as ExportPrefs['eol'] })}>
                <option value="">{eolLabel(fileEol)}: same as file</option>
                <option value={fileEol === '\n' ? '\r\n' : '\n'}>{eolLabel(fileEol === '\n' ? '\r\n' : '\n')}</option>
              </select>
            </label>
            <div className="inline">
              <label className="check small">
                <input type="checkbox" checked={r.header} onChange={(e) => set({ header: e.target.checked })} />
                Header row
              </label>
              <label className="check small" title="Adds a byte-order mark when saving to a file, so Excel reads accents and non-Latin text correctly">
                <input type="checkbox" checked={r.bom} onChange={(e) => set({ bom: e.target.checked })} />
                UTF-8 BOM when saving (for Excel)
              </label>
            </div>
          </>
        )}
        {!delimited && <div className="small muted">Uses the header names. Values are written exactly as they are in the file.</div>}
      </div>

      <div className="pop-section">
        <div className="inline small">
          <span className="muted">Preview</span>
          <span className="muted">{size ? `${fmt(size)}${p.preamble > 0 ? ` · ${p.preamble} title line${p.preamble === 1 ? '' : 's'} above the header left out` : ''}` : ''}</span>
        </div>
        <pre className="export-preview">{preview}</pre>
        <div className="export-actions">
          <button className="btn" title="Copy to the clipboard" onClick={() => p.onCopy(r)}>
            <Icon name="copy" size={14} /> Copy
          </button>
          <button className="btn" title="Open in a new untitled editor tab" onClick={() => p.onOpen(r)}>
            <Icon name="popout" size={14} /> Open in new tab
          </button>
          <button className="btn primary" title="Save to a new file" onClick={() => p.onSave(r)}>
            <Icon name="save" size={14} /> Save as…
          </button>
        </div>
      </div>
    </div>
  );
}
