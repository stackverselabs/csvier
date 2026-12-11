import { useState, type RefObject } from 'react';
import type { SearchState } from '../search';
import type { ColumnInfo } from '../csv/inferTypes';
import { Icon } from '../icons';

export interface ReplaceRequest {
  replacement: string;
  scope: 'all' | number;
  onlyShown: boolean;
}

interface Props {
  search: SearchState;
  onChange: (s: SearchState) => void;
  error: string | null;
  matchRows: number | null;
  onNext: (dir: 1 | -1) => void;
  inputRef: RefObject<HTMLInputElement | null>;
  replaceOpen: boolean;
  onToggleReplace: () => void;
  cols: ColumnInfo[];
  onReplaceAll: (r: ReplaceRequest) => void;
  /** Why replacing is not possible (file locked), or null. */
  readOnly?: string | null;
}

function Toggle({ on, title, onClick, children }: { on: boolean; title: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button className={on ? 'opt on' : 'opt'} aria-pressed={on} title={title} onClick={onClick}>
      {children}
    </button>
  );
}

export function SearchBar(p: Props) {
  const s = p.search;
  const set = (patch: Partial<SearchState>) => p.onChange({ ...s, ...patch });
  const [replacement, setReplacement] = useState('');
  const [scope, setScope] = useState<'all' | number>('all');
  const [onlyShown, setOnlyShown] = useState(false);

  return (
    <div className="searchbar">
      <div className="search-row">
        <button className={p.replaceOpen ? 'icon-btn on' : 'icon-btn'} title="Toggle Replace (Ctrl+H)" onClick={p.onToggleReplace}>
          <Icon name={p.replaceOpen ? 'down' : 'right'} />
        </button>
        <div className={p.error ? 'search-box invalid' : 'search-box'} title={p.error ?? undefined}>
          <Icon name="search" />
          <input
            ref={p.inputRef}
            value={s.query}
            placeholder="Search all cells (Ctrl+F)"
            onChange={(e) => set({ query: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter') p.onNext(e.shiftKey ? -1 : 1);
              if (e.key === 'Escape') set({ query: '' });
            }}
            spellCheck={false}
          />
          <Toggle on={s.caseSensitive} title="Match case" onClick={() => set({ caseSensitive: !s.caseSensitive })}>
            Aa
          </Toggle>
          <Toggle on={s.wholeWord} title="Match whole word" onClick={() => set({ wholeWord: !s.wholeWord })}>
            <u>ab</u>
          </Toggle>
          <Toggle on={s.regex} title="Use regular expression" onClick={() => set({ regex: !s.regex })}>
            .*
          </Toggle>
          <Toggle on={s.filterRows} title={s.filterRows ? 'Showing matching rows only (click to only highlight)' : 'Highlighting only (click to hide rows without a match)'} onClick={() => set({ filterRows: !s.filterRows })}>
            <Icon name="filter" size={14} />
          </Toggle>
        </div>
        <span className="match-count muted small">
          {p.error ? 'Invalid regex' : s.query && p.matchRows !== null ? `${p.matchRows.toLocaleString()} row${p.matchRows === 1 ? '' : 's'}` : ''}
        </span>
        <button className="icon-btn" title="Previous match (Shift+Enter / Shift+F3)" disabled={!s.query} onClick={() => p.onNext(-1)}>
          <Icon name="up" />
        </button>
        <button className="icon-btn" title="Next match (Enter / F3)" disabled={!s.query} onClick={() => p.onNext(1)}>
          <Icon name="down" />
        </button>
      </div>
      {p.replaceOpen && (
        <div className="search-row replace-row">
          <span className="icon-btn-spacer" />
          <div className="search-box">
            <Icon name="replace" />
            <input
              value={replacement}
              placeholder={s.regex ? 'Replace with ($1, $2 … for groups)' : 'Replace with'}
              onChange={(e) => setReplacement(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) p.onReplaceAll({ replacement, scope, onlyShown });
              }}
              spellCheck={false}
            />
          </div>
          <select value={String(scope)} onChange={(e) => setScope(e.target.value === 'all' ? 'all' : Number(e.target.value))} title="Columns to replace in">
            <option value="all">All columns</option>
            {p.cols.map((c) => (
              <option key={c.index} value={c.index}>
                {c.name}
              </option>
            ))}
          </select>
          <label className="small check" title="Only replace in rows currently shown by filters and search">
            <input type="checkbox" checked={onlyShown} onChange={(e) => setOnlyShown(e.target.checked)} />
            Shown rows only
          </label>
          <button
            className="btn primary"
            disabled={!s.query || !!p.error || !!p.readOnly}
            title={p.readOnly ?? 'Replace all (Ctrl+Enter). One undo step.'}
            onClick={() => p.onReplaceAll({ replacement, scope, onlyShown })}
          >
            Replace all
          </button>
        </div>
      )}
    </div>
  );
}
