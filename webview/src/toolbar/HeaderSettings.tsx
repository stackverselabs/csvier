import { useEffect, useRef, useState } from 'react';
import { DELIMITERS, delimiterLabel } from '../csv/dialect';
import { Icon } from '../icons';

interface Props {
  hasHeader: boolean;
  headerRow: number;
  maxRow: number;
  delimiterOverride: string;
  quoteOverride: string;
  detectedDelimiter: string;
  onChange: (patch: { hasHeader?: boolean; headerRow?: number; delimiter?: string; quote?: string }) => void;
  onRedetect: () => void;
}

/** Popover for how the file is interpreted: header row, delimiter, quote. View-only: never rewrites the file. */
export function HeaderSettings(p: Props) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  return (
    <div className="popover-anchor" ref={ref}>
      <button className={open ? 'tb-btn on' : 'tb-btn'} onClick={() => setOpen(!open)} title="Header row, delimiter and quote settings">
        <Icon name="header" />
        <span>{p.hasHeader ? (p.headerRow > 0 ? `Header: row ${p.headerRow + 1}` : 'Header') : 'No header'}</span>
        <Icon name="down" size={12} />
      </button>
      {open && (
        <div className="popover">
          <div className="pop-section">
            <label className="check">
              <input type="checkbox" checked={p.hasHeader} onChange={(e) => p.onChange({ hasHeader: e.target.checked })} />
              File has a header row
            </label>
            <label className={p.hasHeader ? 'inline' : 'inline disabled'}>
              Header is on row
              <input
                type="number"
                className="input num-input"
                min={1}
                max={Math.max(1, p.maxRow)}
                disabled={!p.hasHeader}
                value={p.headerRow + 1}
                onChange={(e) => {
                  const n = Math.max(1, Math.min(p.maxRow || 1, Number(e.target.value) || 1));
                  p.onChange({ headerRow: n - 1 });
                }}
              />
            </label>
            {p.hasHeader && p.headerRow > 0 && (
              <div className="muted small">
                Rows 1–{p.headerRow} are treated as a preamble and hidden from the grid.
              </div>
            )}
          </div>
          <div className="pop-section">
            <label className="inline">
              Delimiter
              <select value={p.delimiterOverride} onChange={(e) => p.onChange({ delimiter: e.target.value })}>
                <option value="">Auto: {delimiterLabel(p.detectedDelimiter)}</option>
                {DELIMITERS.map((d) => (
                  <option key={d.label} value={d.value}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="inline">
              Quote
              <select value={p.quoteOverride} onChange={(e) => p.onChange({ quote: e.target.value })}>
                <option value="">Auto: double quote (")</option>
                <option value={'"'}>Double quote (")</option>
                <option value={"'"}>Single quote (')</option>
              </select>
            </label>
          </div>
          <div className="pop-section row">
            <span className="muted small">These settings change how the file is read, not its contents.</span>
            <button className="btn" onClick={p.onRedetect}>
              Re-detect
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
