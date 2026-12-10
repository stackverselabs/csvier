import { Icon } from '../icons';
import { legendBackground, type ValueScale } from '../grid/valueScale';

export interface Chip {
  key: string;
  label: string;
  title?: string;
  kind: 'column' | 'values' | 'exclude' | 'search' | 'check';
  onRemove: () => void;
}

const OPS: Record<string, string> = {
  contains: 'contains',
  notContains: 'does not contain',
  equals: '=',
  notEqual: '≠',
  startsWith: 'starts with',
  endsWith: 'ends with',
  blank: 'is blank',
  notBlank: 'is not blank',
  regex: 'matches',
  notRegex: 'does not match',
  lessThan: '<',
  lessThanOrEqual: '≤',
  greaterThan: '>',
  greaterThanOrEqual: '≥',
  inRange: 'between',
};

const short = (v: unknown, n = 24) => {
  const s = String(v ?? '');
  return s.length > n ? s.slice(0, n) + '…' : s;
};

type Cond = { type?: string; filter?: unknown; filterTo?: unknown; dateFrom?: string | null; dateTo?: string | null; filterType?: string };

function describeCondition(m: Cond): string {
  const op = OPS[m.type ?? ''] ?? m.type ?? '';
  if (m.type === 'blank' || m.type === 'notBlank') return op;
  const isDate = m.filterType === 'date';
  const a = isDate ? (m.dateFrom ?? '').slice(0, 10) : m.filter;
  const b = isDate ? (m.dateTo ?? '').slice(0, 10) : m.filterTo;
  const fmt = (v: unknown) => (m.filterType === 'text' ? `"${short(v)}"` : short(v));
  if (m.type === 'inRange') return `${op} ${fmt(a)} and ${fmt(b)}`;
  return `${op} ${fmt(a)}`;
}

/** Human-readable text for an AG Grid column filter model entry. */
export function describeFilter(model: Record<string, unknown>): string {
  const conditions = model.conditions as Cond[] | undefined;
  if (conditions?.length) return conditions.map(describeCondition).join(` ${String(model.operator ?? 'AND').toLowerCase()} `);
  return describeCondition(model as Cond);
}

export function describeValues(values: string[], negate: boolean): string {
  const show = values.slice(0, 2).map((v) => (v === '' ? '(blank)' : `"${short(v, 18)}"`));
  const more = values.length > 2 ? ` +${values.length - 2}` : '';
  return `${negate ? '≠' : '='} ${show.join(', ')}${more}`;
}

/** Legend for "Color rows by this column": each value's color; clicking a value filters to it. */
export interface RowLegend {
  column: string;
  items: { value: string; count: number; color: number }[];
  /** Distinct values beyond the colored ones (shown uncolored). */
  others: number;
  onPick: (value: string) => void;
  onClear: () => void;
}

function Legend({ legend }: { legend: RowLegend }) {
  return (
    <span className="legend" role="group" aria-label={`Rows colored by ${legend.column}`}>
      <span className="legend-title" title="Rows are colored by this column's values. Click a value to show only those rows.">
        <Icon name="rowColor" size={14} />
        {short(legend.column, 20)}:
      </span>
      {legend.items.map((it) => (
        <button
          key={it.value}
          className="legend-item"
          title={`${it.value === '' ? '(blank)' : it.value} · ${it.count.toLocaleString()} rows — click to show only these`}
          onClick={() => legend.onPick(it.value)}
        >
          <span className={`swatch cc-bg-${it.color}`} />
          {it.value === '' ? <em>(blank)</em> : short(it.value, 16)}
        </button>
      ))}
      {legend.others > 0 && <span className="muted small" title="Only the 8 most common values get a color">+{legend.others.toLocaleString()} other</span>}
      <button className="chip-x" aria-label="Stop coloring rows" title="Stop coloring rows" onClick={legend.onClear}>
        <Icon name="close" size={12} />
      </button>
    </span>
  );
}

/** Legend for "Color by value" on one number column. */
export interface ScaleLegend {
  key: string;
  column: string;
  scale: ValueScale;
  onClear: () => void;
}

const fmtNum = (n: number) => n.toLocaleString(undefined, { maximumSignificantDigits: 6 });

function ScaleKey({ s }: { s: ScaleLegend }) {
  const what = s.scale.mode === 'bars' ? 'data bars' : 'color scale';
  return (
    <span className="legend scale-legend" role="group" aria-label={`${s.column}: ${what}`}>
      <span className="legend-title" title={`${s.column} is shown as a ${what} (display only: the file is not changed)`}>
        <Icon name="scale" size={14} />
        {short(s.column, 20)}:
      </span>
      <span className="scale-end">{fmtNum(s.scale.min)}</span>
      <span className="scale-swatch" style={{ backgroundImage: legendBackground(s.scale) }} />
      <span className="scale-end">{fmtNum(s.scale.max)}</span>
      <button className="chip-x" aria-label={`Stop coloring ${s.column} by value`} title="Stop coloring by value" onClick={s.onClear}>
        <Icon name="close" size={12} />
      </button>
    </span>
  );
}

/** Shows every active filter as a removable chip, so it is always clear why rows are hidden. */
export function FilterChips({
  chips,
  onClearAll,
  shown,
  total,
  legend,
  scales = [],
}: {
  chips: Chip[];
  onClearAll: () => void;
  shown: number;
  total: number;
  legend?: RowLegend | null;
  scales?: ScaleLegend[];
}) {
  if (chips.length === 0 && !legend && scales.length === 0) return null;
  return (
    <div className="chips" role="region" aria-label="Active filters">
      {legend && <Legend legend={legend} />}
      {scales.map((s) => (
        <ScaleKey key={s.key} s={s} />
      ))}
      {chips.length > 0 && (
        <span className="chips-title">
          <Icon name="filter" size={14} />
          {shown.toLocaleString()} of {total.toLocaleString()} rows
        </span>
      )}
      {chips.map((c) => (
        <span key={c.key} className={`chip k-${c.kind}`} title={c.title ?? c.label}>
          <span className="chip-label">{c.label}</span>
          <button className="chip-x" aria-label={`Remove filter ${c.label}`} onClick={c.onRemove}>
            <Icon name="close" size={12} />
          </button>
        </span>
      ))}
      {chips.length > 1 && (
        <button className="link-btn" onClick={onClearAll}>
          Clear all
        </button>
      )}
    </div>
  );
}
