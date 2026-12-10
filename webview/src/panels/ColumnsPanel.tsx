import { useEffect, useRef, useState } from 'react';
import type { ColumnInfo } from '../csv/inferTypes';
import type { ColumnRenderMode } from './render/detectFormat';
import { ValuesFilter } from '../grid/filters/ValuesFilter';
import { Icon } from '../icons';

export interface ColState {
  colId: string;
  hide?: boolean | null;
  pinned?: 'left' | 'right' | boolean | null;
}

export interface ColumnsPanelProps {
  cols: ColumnInfo[];
  colState: ColState[];
  hasHeader: boolean;
  /** File is read-only: names are shown, not editable. */
  locked?: boolean;
  activeCol: number | null;
  renderModes: Record<string, string>;
  valueFilters: Record<string, string[]>;
  columnFilterActive: (colId: string) => boolean;
  getValues: (c: number) => string[];
  onVisible: (colIds: string[], visible: boolean) => void;
  onPin: (colId: string, pinned: 'left' | 'right' | null) => void;
  onRename: (c: number, name: string) => void;
  onRenderMode: (c: number, mode: ColumnRenderMode) => void;
  onValueFilter: (c: number, allowed: string[] | undefined) => void;
  onAutoFit: () => void;
  onResetLayout: () => void;
}

function NameEditor({ col, hasHeader, locked, onRename }: { col: ColumnInfo; hasHeader: boolean; locked: boolean; onRename: (name: string) => void }) {
  const [v, setV] = useState(col.rawName);
  useEffect(() => setV(col.rawName), [col.rawName]);
  if (!hasHeader || locked) {
    return (
      <span className="col-name" title={locked ? 'Read-only: unlock the file to rename columns' : 'Turn on the header row to rename columns in the file'}>
        {col.name}
      </span>
    );
  }
  const commit = () => {
    if (v !== col.rawName) onRename(v);
  };
  return (
    <input
      className="col-name-input"
      value={v}
      title="Rename column (writes the header row)"
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') setV(col.rawName);
      }}
    />
  );
}

/** Column chooser + per-column settings (visibility, pinning, rename, render mode, values filter). */
export function ColumnsPanel(p: ColumnsPanelProps) {
  const [q, setQ] = useState('');
  const [openFilter, setOpenFilter] = useState<number | null>(null);
  const activeRef = useRef<HTMLDivElement>(null);
  const stateById = new Map(p.colState.map((s) => [s.colId, s]));

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest' });
  }, [p.activeCol]);

  const ql = q.toLowerCase();
  const shown = p.cols.filter((c) => !ql || c.name.toLowerCase().includes(ql));
  const hiddenCount = p.cols.filter((c) => stateById.get(String(c.index))?.hide).length;

  return (
    <div className="columns-panel">
      <div className="cp-toolbar">
        <input className="input" placeholder={`Find among ${p.cols.length} columns…`} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="cp-actions">
        <button className="link-btn" onClick={() => p.onVisible(shown.map((c) => String(c.index)), true)}>
          Show {q ? 'matching' : 'all'}
        </button>
        <button className="link-btn" onClick={() => p.onVisible(shown.map((c) => String(c.index)), false)}>
          Hide {q ? 'matching' : 'all'}
        </button>
        <button className="link-btn" onClick={p.onAutoFit}>
          Auto-fit widths
        </button>
        <button className="link-btn" onClick={p.onResetLayout}>
          Reset layout
        </button>
        {hiddenCount > 0 && <span className="muted small">{hiddenCount} hidden</span>}
      </div>
      <div className="cp-list">
        {shown.map((col) => {
          const id = String(col.index);
          const st = stateById.get(id);
          const visible = !st?.hide;
          const pinned = st?.pinned === true ? 'left' : st?.pinned || null;
          const hasValueFilter = !!p.valueFilters[id];
          const filtered = hasValueFilter || p.columnFilterActive(id);
          const isActive = p.activeCol === col.index;
          return (
            <div key={id} ref={isActive ? activeRef : undefined} className={isActive ? 'cp-item active' : 'cp-item'}>
              <div className="cp-row">
                <input type="checkbox" checked={visible} title={visible ? 'Hide column' : 'Show column'} onChange={(e) => p.onVisible([id], e.target.checked)} />
                <NameEditor col={col} hasHeader={p.hasHeader} locked={!!p.locked} onRename={(name) => p.onRename(col.index, name)} />
                <span className={`type-badge t-${col.type}`} title={`Inferred type: ${col.type}`}>
                  {col.type}
                </span>
                <button
                  className={filtered ? 'icon-btn on' : 'icon-btn'}
                  title={hasValueFilter ? 'Values filter active: edit' : 'Filter by values'}
                  onClick={() => setOpenFilter(openFilter === col.index ? null : col.index)}
                >
                  <Icon name="filter" />
                </button>
              </div>
              <div className="cp-row sub">
                <span className="muted small">
                  {col.blanks.toLocaleString()} blank · {col.distinct.toLocaleString()} distinct
                </span>
                <span className="spacer" />
                <select
                  title="Pin column"
                  value={pinned ?? ''}
                  onChange={(e) => p.onPin(id, (e.target.value || null) as 'left' | 'right' | null)}
                >
                  <option value="">Not pinned</option>
                  <option value="left">Pin left</option>
                  <option value="right">Pin right</option>
                </select>
                <select
                  title="Default view for long text in this column"
                  value={p.renderModes[id] ?? 'auto'}
                  onChange={(e) => p.onRenderMode(col.index, e.target.value as ColumnRenderMode)}
                >
                  <option value="auto">View: auto</option>
                  <option value="raw">View: raw</option>
                  <option value="markdown">View: markdown</option>
                  <option value="html">View: HTML</option>
                  <option value="json">View: JSON</option>
                </select>
              </div>
              {openFilter === col.index && (
                <ValuesFilter
                  values={() => p.getValues(col.index)}
                  current={p.valueFilters[id]}
                  onApply={(allowed) => {
                    p.onValueFilter(col.index, allowed);
                    setOpenFilter(null);
                  }}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
