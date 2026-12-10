import { useMemo, useState } from 'react';

export interface ValuesFilterProps {
  /** All values of the column (data rows only). */
  values: () => string[];
  current: string[] | undefined;
  onApply: (allowed: string[] | undefined) => void;
}

const MAX_LIST = 1000;
const BLANK = '';

/**
 * Checklist of distinct values with counts (like Excel's AutoFilter).
 * AG Grid's Set Filter is Enterprise-only, so this is built in.
 */
export function ValuesFilter({ values, current, onApply }: ValuesFilterProps) {
  // Snapshot when the filter opens; recomputing on every parent render would be wasteful.
  const [counts] = useState(() => {
    const m = new Map<string, number>();
    for (const v of values()) m.set(v, (m.get(v) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  });

  const [selected, setSelected] = useState<Set<string>>(() => new Set(current ?? counts.map(([v]) => v)));
  const [q, setQ] = useState('');

  const visible = useMemo(() => {
    const ql = q.toLowerCase();
    const list = ql ? counts.filter(([v]) => v.toLowerCase().includes(ql)) : counts;
    return list;
  }, [counts, q]);

  const toggle = (v: string) => {
    const s = new Set(selected);
    if (s.has(v)) s.delete(v);
    else s.add(v);
    setSelected(s);
  };
  const setVisible = (on: boolean) => {
    const s = new Set(selected);
    for (const [v] of visible) {
      if (on) s.add(v);
      else s.delete(v);
    }
    setSelected(s);
  };

  const allSelected = selected.size === counts.length;

  return (
    <div className="values-filter">
      <input className="input" placeholder={`Search ${counts.length.toLocaleString()} distinct values…`} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="vf-actions">
        <button className="link-btn" onClick={() => setVisible(true)}>
          Select {q ? 'matching' : 'all'}
        </button>
        <button className="link-btn" onClick={() => setVisible(false)}>
          Clear {q ? 'matching' : 'all'}
        </button>
        <span className="muted small">{selected.size.toLocaleString()} selected</span>
      </div>
      <div className="vf-list">
        {visible.slice(0, MAX_LIST).map(([v, n]) => (
          <label key={v} className="vf-item">
            <input type="checkbox" checked={selected.has(v)} onChange={() => toggle(v)} />
            <span className={v === BLANK ? 'vf-value muted' : 'vf-value'} title={v}>
              {v === BLANK ? '(blank)' : v.length > 120 ? v.slice(0, 120) + '…' : v}
            </span>
            <span className="vf-count">{n.toLocaleString()}</span>
          </label>
        ))}
        {visible.length > MAX_LIST && (
          <div className="muted small">Showing {MAX_LIST.toLocaleString()} of {visible.length.toLocaleString()}; search to narrow.</div>
        )}
      </div>
      <div className="vf-footer">
        <button className="btn" onClick={() => onApply(undefined)}>
          Remove filter
        </button>
        <button className="btn primary" onClick={() => onApply(allSelected ? undefined : [...selected])}>
          Apply
        </button>
      </div>
    </div>
  );
}
