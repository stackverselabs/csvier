import type { CleanupKind, CleanupOptions, CleanupPlan } from '../csv/cleanup';
import { Icon } from '../icons';

const OPS: { group: string; items: { id: CleanupKind; label: string }[] }[] = [
  {
    group: 'Values',
    items: [
      { id: 'trim', label: 'Trim spaces' },
      { id: 'case', label: 'Change case' },
      { id: 'fillDown', label: 'Fill blank cells from above' },
      { id: 'fillValue', label: 'Fill blank cells with a value' },
    ],
  },
  {
    group: 'Columns',
    items: [
      { id: 'split', label: 'Split a column' },
      { id: 'merge', label: 'Merge columns' },
      { id: 'addId', label: 'Add a numbered column' },
    ],
  },
  {
    group: 'Rows',
    items: [
      { id: 'dedupe', label: 'Remove duplicate rows' },
      { id: 'removeEmpty', label: 'Remove empty rows' },
      { id: 'deleteShown', label: 'Delete the shown rows' },
      { id: 'keepShown', label: 'Keep only the shown rows' },
    ],
  },
];

export const CLEANUP_LABEL: Record<CleanupKind, string> = Object.fromEntries(OPS.flatMap((g) => g.items.map((i) => [i.id, i.label]))) as Record<
  CleanupKind,
  string
>;

const VALUE_OPS: CleanupKind[] = ['trim', 'case', 'fillDown', 'fillValue'];

interface Props {
  options: CleanupOptions;
  names: string[];
  totalRows: number;
  shownRows: number;
  plan: CleanupPlan;
  /** Why nothing can be changed (read-only), or null. */
  locked: string | null;
  /** 1-based row number as the grid shows it. */
  rowNo: (r: number) => number;
  rowText: (r: number) => string;
  onChange: (o: CleanupOptions) => void;
  onApply: () => void;
  onClose: () => void;
}

/** A value as the preview shows it: blanks named, spaces at the ends visible. */
function Val({ v }: { v: string }) {
  if (v === '') return <em className="muted">(blank)</em>;
  const one = v.replace(/\r?\n/g, ' ⏎ ');
  const edges = one.trim() !== one;
  return <span className="cu-val">{edges ? `"${one}"` : one}</span>;
}

function ColumnChecks({ names, cols, onChange, hint }: { names: string[]; cols: number[]; onChange: (cols: number[]) => void; hint?: string }) {
  const on = new Set(cols);
  const toggle = (c: number) => onChange(on.has(c) ? cols.filter((x) => x !== c) : [...cols, c].sort((a, b) => a - b));
  return (
    <div className="cu-cols">
      <div className="inline small">
        <span className="muted">{hint ?? 'Columns'}</span>
        <span>
          <button className="link-btn" onClick={() => onChange(names.map((_, i) => i))}>
            All
          </button>{' '}
          ·{' '}
          <button className="link-btn" onClick={() => onChange([])}>
            None
          </button>
        </span>
      </div>
      <div className="cu-col-list" role="group" aria-label="Columns">
        {names.map((nm, i) => (
          <label key={i} className="check small">
            <input type="checkbox" checked={on.has(i)} onChange={() => toggle(i)} />
            {nm}
          </label>
        ))}
      </div>
    </div>
  );
}

/** Trim, change case, fill, split, merge, number, de-duplicate, delete rows: previewed, then one undo step. */
export function CleanupDialog(p: Props) {
  const o = p.options;
  const set = (patch: Partial<CleanupOptions>) => p.onChange({ ...o, ...patch });
  const filtered = p.shownRows !== p.totalRows;
  const plan = p.plan;

  const summary =
    plan.kind === 'cells'
      ? `${plan.cells.toLocaleString()} cell${plan.cells === 1 ? '' : 's'} in ${plan.changes.size.toLocaleString()} row${plan.changes.size === 1 ? '' : 's'} will change`
      : plan.kind === 'rows'
        ? `${plan.remove.length.toLocaleString()} row${plan.remove.length === 1 ? '' : 's'} will be deleted`
        : plan.kind === 'columns'
          ? [plan.added && `${plan.added} new column${plan.added === 1 ? '' : 's'}`, plan.removed && `${plan.removed} column${plan.removed === 1 ? '' : 's'} removed`]
              .filter(Boolean)
              .join(', ') + ` · every row is rewritten`
          : plan.reason;

  return (
    <div className="export-dialog cleanup-dialog" role="dialog" aria-label="Clean up">
      <div className="export-head">
        <span className="pop-title">Clean up</span>
        <button className="icon-btn" title="Close (Esc)" onClick={p.onClose}>
          <Icon name="close" size={14} />
        </button>
      </div>

      <div className="pop-section">
        <label className="inline">
          <span className="small muted">Do</span>
          <select value={o.kind} onChange={(e) => set({ kind: e.target.value as CleanupKind })} aria-label="Cleanup command">
            {OPS.map((g) => (
              <optgroup key={g.group} label={g.group}>
                {g.items.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.label}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>

        {VALUE_OPS.includes(o.kind) && (
          <>
            <ColumnChecks names={p.names} cols={o.cols} onChange={(cols) => set({ cols })} />
            <div className="inline">
              <span className="small muted">Rows</span>
              <div className="seg" role="radiogroup" aria-label="Rows to change">
                <button role="radio" aria-checked={o.scope === 'all'} className={o.scope === 'all' ? 'seg-btn on' : 'seg-btn'} onClick={() => set({ scope: 'all' })}>
                  All rows
                </button>
                <button
                  role="radio"
                  aria-checked={o.scope === 'shown'}
                  className={o.scope === 'shown' ? 'seg-btn on' : 'seg-btn'}
                  disabled={!filtered}
                  title={filtered ? `The ${p.shownRows.toLocaleString()} rows the filters show` : 'No filter is on'}
                  onClick={() => set({ scope: 'shown' })}
                >
                  Shown rows
                </button>
              </div>
            </div>
          </>
        )}

        {o.kind === 'trim' && (
          <label className="check small">
            <input type="checkbox" checked={o.inner} onChange={(e) => set({ inner: e.target.checked })} />
            Also turn runs of spaces inside a value into one space
          </label>
        )}
        {o.kind === 'case' && (
          <div className="inline">
            <span className="small muted">Make</span>
            <div className="seg" role="radiogroup" aria-label="Case">
              {(
                [
                  ['upper', 'UPPER'],
                  ['lower', 'lower'],
                  ['title', 'Title Case'],
                ] as const
              ).map(([id, label]) => (
                <button key={id} role="radio" aria-checked={o.caseTo === id} className={o.caseTo === id ? 'seg-btn on' : 'seg-btn'} onClick={() => set({ caseTo: id })}>
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
        {o.kind === 'fillDown' && <div className="small muted">Each blank cell takes the nearest value above it, in file order.</div>}
        {o.kind === 'fillValue' && (
          <label className="inline">
            <span className="small muted">Value</span>
            <input className="cu-input" value={o.value} placeholder="e.g. 0 or N/A" onChange={(e) => set({ value: e.target.value })} />
          </label>
        )}

        {o.kind === 'split' && (
          <>
            <label className="inline">
              <span className="small muted">Column</span>
              <select value={o.col} onChange={(e) => set({ col: Number(e.target.value) })}>
                {p.names.map((nm, i) => (
                  <option key={i} value={i}>
                    {nm}
                  </option>
                ))}
              </select>
            </label>
            <label className="inline">
              <span className="small muted">Split at</span>
              <input className="cu-input" value={o.sep} spellCheck={false} onChange={(e) => set({ sep: e.target.value })} aria-label="Separator" />
            </label>
            <div className="inline">
              <label className="check small">
                <input type="checkbox" checked={o.regex} onChange={(e) => set({ regex: e.target.checked })} />
                Regular expression
              </label>
              <label className="check small">
                <input type="checkbox" checked={o.trimParts} onChange={(e) => set({ trimParts: e.target.checked })} />
                Trim the parts
              </label>
              <label className="check small">
                <input type="checkbox" checked={o.keep} onChange={(e) => set({ keep: e.target.checked })} />
                Keep the original
              </label>
            </div>
          </>
        )}

        {o.kind === 'merge' && (
          <>
            <ColumnChecks names={p.names} cols={o.cols} onChange={(cols) => set({ cols })} hint="Columns to merge (in file order)" />
            <label className="inline">
              <span className="small muted">Join with</span>
              <input className="cu-input" value={o.sep} spellCheck={false} onChange={(e) => set({ sep: e.target.value })} aria-label="Separator" />
            </label>
            <label className="inline">
              <span className="small muted">New column</span>
              <input
                className="cu-input"
                value={o.name}
                placeholder={o.cols.map((c) => p.names[c]).join(' + ') || 'name'}
                onChange={(e) => set({ name: e.target.value })}
                aria-label="New column name"
              />
            </label>
            <div className="inline">
              <label className="check small">
                <input type="checkbox" checked={o.skipBlanks} onChange={(e) => set({ skipBlanks: e.target.checked })} />
                Leave out blank values
              </label>
              <label className="check small">
                <input type="checkbox" checked={o.keep} onChange={(e) => set({ keep: e.target.checked })} />
                Keep the original columns
              </label>
            </div>
          </>
        )}

        {o.kind === 'addId' && (
          <>
            <label className="inline">
              <span className="small muted">Put it</span>
              <select value={o.col} onChange={(e) => set({ col: Number(e.target.value) })}>
                {p.names.map((nm, i) => (
                  <option key={i} value={i}>
                    {i === 0 ? 'First' : `Before "${nm}"`}
                  </option>
                ))}
                <option value={p.names.length}>Last</option>
              </select>
            </label>
            <label className="inline">
              <span className="small muted">Name</span>
              <input className="cu-input" value={o.name} placeholder="ID" onChange={(e) => set({ name: e.target.value })} aria-label="New column name" />
            </label>
            <label className="inline">
              <span className="small muted">Start at</span>
              <input
                className="cu-input"
                type="number"
                value={o.start}
                onChange={(e) => set({ start: Number.isFinite(e.target.valueAsNumber) ? Math.trunc(e.target.valueAsNumber) : 1 })}
                aria-label="First number"
              />
            </label>
            <div className="small muted">Numbers the data rows in file order.</div>
          </>
        )}

        {o.kind === 'dedupe' && (
          <>
            <ColumnChecks names={p.names} cols={o.cols} onChange={(cols) => set({ cols })} hint="Compare (none ticked = the whole row)" />
            <label className="check small">
              <input type="checkbox" checked={o.loose} onChange={(e) => set({ loose: e.target.checked })} />
              Ignore case and spaces around values
            </label>
            <div className="small muted">The first row of each group stays; later copies are deleted.</div>
          </>
        )}
        {o.kind === 'removeEmpty' && <div className="small muted">Deletes data rows whose cells are all blank.</div>}
        {(o.kind === 'deleteShown' || o.kind === 'keepShown') && (
          <div className="small muted">
            {filtered
              ? `${p.shownRows.toLocaleString()} of ${p.totalRows.toLocaleString()} rows are shown by the current filters and search.`
              : 'Filter or search first: every row is shown.'}
          </div>
        )}
      </div>

      <div className="pop-section">
        <div className={plan.kind === 'none' ? 'small muted' : 'small'}>{summary}</div>
        {plan.kind === 'cells' && (
          <table className="cu-table">
            <thead>
              <tr>
                <th className="num">Row</th>
                <th>Column</th>
                <th>Before</th>
                <th>After</th>
              </tr>
            </thead>
            <tbody>
              {plan.examples.map((e) => (
                <tr key={`${e.r}:${e.c}`}>
                  <td className="num">{p.rowNo(e.r)}</td>
                  <td>{p.names[e.c]}</td>
                  <td>
                    <Val v={e.before} />
                  </td>
                  <td>
                    <Val v={e.after} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {plan.kind === 'rows' && (
          <table className="cu-table">
            <tbody>
              {plan.examples.map((r) => (
                <tr key={r}>
                  <td className="num">{p.rowNo(r)}</td>
                  <td className="cu-row">{p.rowText(r) || <em className="muted">(empty)</em>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {plan.kind === 'columns' && (
          <table className="cu-table">
            <thead>
              <tr>
                {plan.preview.head.map((h, i) => (
                  <th key={i}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {plan.preview.rows.map((row, k) => (
                <tr key={k}>
                  {row.map((v, i) => (
                    <td key={i}>
                      <Val v={v} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="export-actions">
          {p.locked && <span className="small warn-text cu-locked">{p.locked}</span>}
          <button className="btn" onClick={p.onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={plan.kind === 'none' || !!p.locked} title="Changes the file as one step: Ctrl+Z undoes it" onClick={p.onApply}>
            Apply
          </button>
        </div>
      </div>
    </div>
  );
}
