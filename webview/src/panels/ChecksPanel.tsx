import { CHECKS, type CheckId, type CheckPart, type CheckResult } from '../checks';
import type { ColumnInfo } from '../csv/inferTypes';
import { Icon } from '../icons';

export interface CheckRef {
  id: CheckId;
  part?: string;
}

interface Props {
  /** null while the checks are running. */
  results: CheckResult[] | null;
  cols: ColumnInfo[];
  rowsChecked: number;
  keyCols: number[];
  onKeyCols: (cols: number[]) => void;
  /** The check (or part) whose cells are highlighted in the grid. */
  active: CheckRef | null;
  /** The check (or part) the grid is filtered to. */
  filtered: CheckRef | null;
  /** The file starts with "ID" (Excel's SYLK problem). */
  sylk: boolean;
  onSelect: (ref: CheckRef | null) => void;
  onShow: (ref: CheckRef) => void;
  onNext: (ref: CheckRef) => void;
  /** Open Clean up with the command that fixes this check (absent when the file is read-only). */
  onFix?: (id: CheckId, anchor: HTMLElement) => void;
}

/** Checks a Clean up command can fix: empty rows, duplicates, spaces. */
const FIXABLE: Partial<Record<CheckId, string>> = {
  emptyRows: 'Remove the empty rows (Clean up, with a preview)',
  dupRows: 'Remove the extra copies (Clean up, with a preview)',
  dupKeys: 'Remove rows that repeat a key, keeping the first (Clean up, with a preview)',
  spaces: 'Trim the spaces (Clean up, with a preview)',
};

const same = (a: CheckRef | null, b: CheckRef) => !!a && a.id === b.id && a.part === b.part;

function summary(res: CheckResult): string {
  if (res.id === 'dupRows') return `${res.count.toLocaleString()} extra cop${res.count === 1 ? 'y' : 'ies'} of ${res.groups!.toLocaleString()} row${res.groups === 1 ? '' : 's'}`;
  if (res.id === 'dupKeys') return `${res.groups!.toLocaleString()} key${res.groups === 1 ? '' : 's'} used by ${res.rowCount.toLocaleString()} rows`;
  if (res.id === 'ragged' || res.id === 'emptyRows') return `${res.rowCount.toLocaleString()} row${res.rowCount === 1 ? '' : 's'}`;
  return `${res.count.toLocaleString()} cell${res.count === 1 ? '' : 's'} in ${res.rowCount.toLocaleString()} row${res.rowCount === 1 ? '' : 's'}`;
}

function Actions({
  target: r,
  onShow,
  onNext,
  onFix,
  filtered,
}: {
  target: CheckRef;
  onShow: Props['onShow'];
  onNext: Props['onNext'];
  onFix?: Props['onFix'];
  filtered: boolean;
}) {
  const fix = !r.part && onFix ? FIXABLE[r.id] : undefined;
  return (
    <span className="chk-actions">
      {fix && (
        <button
          className="icon-btn"
          title={fix}
          aria-label={fix}
          onClick={(e) => {
            e.stopPropagation();
            onFix!(r.id, e.currentTarget);
          }}
        >
          <Icon name="clean" size={14} />
        </button>
      )}
      <button
        className={filtered ? 'icon-btn on' : 'icon-btn'}
        title={filtered ? 'Showing only these rows (remove the filter chip to show all)' : 'Show only these rows'}
        onClick={(e) => {
          e.stopPropagation();
          onShow(r);
        }}
      >
        <Icon name="filter" size={14} />
      </button>
      <button
        className="icon-btn"
        title="Go to the next one"
        onClick={(e) => {
          e.stopPropagation();
          onNext(r);
        }}
      >
        <Icon name="down" size={14} />
      </button>
    </span>
  );
}

function Part({ part, check, p }: { part: CheckPart; check: CheckId; p: Props }) {
  const ref = { id: check, part: part.key };
  return (
    <div
      role="button"
      tabIndex={0}
      className={same(p.active, ref) ? 'chk-part active' : 'chk-part'}
      title={part.examples.length ? `For example: ${part.examples.join(', ')}` : undefined}
      onClick={() => p.onSelect(same(p.active, ref) ? null : ref)}
      onKeyDown={(e) => e.key === 'Enter' && p.onSelect(ref)}
    >
      <span className="chk-part-label">{part.label}</span>
      {part.examples.length > 0 && <span className="chk-ex">{part.examples.join(', ')}</span>}
      <span className="chk-num">{part.count.toLocaleString()}</span>
      <Actions target={ref} onShow={p.onShow} onNext={p.onNext} filtered={same(p.filtered, ref)} />
    </div>
  );
}

/** Data checks: structure, values, and what Excel would change. Click a check to highlight its cells. */
export function ChecksPanel(p: Props) {
  if (!p.results) return <div className="empty-panel">Checking {p.rowsChecked.toLocaleString()} rows…</div>;
  const byId = new Map(p.results.map((r) => [r.id, r]));
  const total = p.results.reduce((n, r) => n + (r.count > 0 ? 1 : 0), 0) + (p.sylk ? 1 : 0);
  let section = '';

  return (
    <div className="checks">
      <div className="chk-intro small muted">
        {total === 0 ? 'No problems found' : `${total} check${total === 1 ? '' : 's'} found something`} in {p.rowsChecked.toLocaleString()} rows. Click a check to
        highlight its cells.
      </div>
      {CHECKS.map((meta) => {
        const res = byId.get(meta.id);
        if (!res) return null;
        const head = meta.section !== section ? <h4 className="chk-section">{(section = meta.section)}</h4> : null;
        const ref = { id: meta.id };
        const n = res.count;
        const showParts = res.parts.length > 1 || (res.parts.length === 1 && res.parts[0].col !== null);
        const sylkHere = meta.id === 'excel' && p.sylk;
        return (
          <div key={meta.id}>
            {head}
            <section className={n > 0 ? 'chk has' : 'chk'}>
              <div
                role="button"
                tabIndex={0}
                className={same(p.active, ref) ? 'chk-head active' : 'chk-head'}
                onClick={() => n > 0 && p.onSelect(same(p.active, ref) ? null : ref)}
                onKeyDown={(e) => e.key === 'Enter' && n > 0 && p.onSelect(ref)}
              >
                <span className={n > 0 || sylkHere ? 'chk-badge warn' : 'chk-badge ok'}>{n > 0 ? n.toLocaleString() : <Icon name="check" size={12} />}</span>
                <span className="chk-title">{meta.title}</span>
                {n > 0 && <Actions target={ref} onShow={p.onShow} onNext={p.onNext} onFix={p.onFix} filtered={same(p.filtered, ref)} />}
              </div>
              <div className="chk-help small muted">{n > 0 ? `${summary(res)}. ${meta.help}` : meta.help}</div>
              {meta.id === 'dupKeys' && <KeyPicker cols={p.cols} keyCols={p.keyCols} onChange={p.onKeyCols} />}
              {sylkHere && (
                <div className="chk-note small">
                  The file starts with "ID": Excel may call it a SYLK file and refuse to open it. Lowercase "id" or a leading space avoids this.
                </div>
              )}
              {n > 0 && showParts && (
                <div className="chk-parts">
                  {res.parts.map((part) => (
                    <Part key={part.key} part={part} check={meta.id} p={p} />
                  ))}
                </div>
              )}
              {n > 0 && !showParts && res.parts[0]?.examples.length > 0 && (
                <div className="chk-ex-line small muted">For example: {res.parts[0].examples.join(' | ')}</div>
              )}
            </section>
          </div>
        );
      })}
    </div>
  );
}

function KeyPicker({ cols, keyCols, onChange }: { cols: ColumnInfo[]; keyCols: number[]; onChange: (c: number[]) => void }) {
  const [a = -1, b = -1] = keyCols;
  const pick = (i: number, v: number) => {
    const next = [a, b];
    next[i] = v;
    onChange(next.filter((c, k) => c >= 0 && next.indexOf(c) === k));
  };
  const options = (exclude: number) =>
    cols
      .filter((c) => c.index !== exclude)
      .map((c) => (
        <option key={c.index} value={c.index}>
          {c.name}
        </option>
      ));
  return (
    <div className="chk-keys small">
      <span className="muted">Key</span>
      <select value={a} onChange={(e) => pick(0, Number(e.target.value))} aria-label="Key column">
        <option value={-1}>(choose a column)</option>
        {options(b)}
      </select>
      {a >= 0 && (
        <>
          <span className="muted">+</span>
          <select value={b} onChange={(e) => pick(1, Number(e.target.value))} aria-label="Second key column">
            <option value={-1}>(none)</option>
            {options(a)}
          </select>
        </>
      )}
    </div>
  );
}
