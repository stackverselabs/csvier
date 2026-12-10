import { useState } from 'react';
import type { ColumnInfo } from '../csv/inferTypes';
import type { Bin, ColumnProfile } from '../csv/profile';
import { TypeGlyph } from '../grid/HeaderCell';
import { Icon } from '../icons';

export type ProfileScope = 'all' | 'shown';

export interface ProfilePanelProps {
  cols: ColumnInfo[];
  col: number | null;
  profile: ColumnProfile | null;
  scope: ProfileScope;
  totalRows: number;
  shownRows: number;
  /** Values the column's values filter currently allows (marked in the list). */
  allowed?: string[];
  onScope: (s: ProfileScope) => void;
  onPickColumn: (c: number) => void;
  onShowValue: (value: string) => void;
  onExcludeValue: (value: string) => void;
  onFilterBin: (bin: Bin, last: boolean, kind: 'number' | 'date') => void;
  onCopyValues: (text: string, count: number) => void;
}

const SHORT_LIST = 10;

const few = (k: number, one: string, many: string) => `${k.toLocaleString()} ${k === 1 ? one : many}`;

const num = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 4 });
const pct = (n: number, of: number) => (of ? `${((n / of) * 100).toLocaleString(undefined, { maximumFractionDigits: n / of < 0.01 ? 2 : 1 })}%` : '');
const pad = (x: number) => String(x).padStart(2, '0');
function when(ms: number): string {
  const d = new Date(ms);
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return d.getHours() || d.getMinutes() || d.getSeconds() ? `${day} ${pad(d.getHours())}:${pad(d.getMinutes())}` : day;
}
/** A value as it should read in a list: line breaks shown, edge spaces made visible. */
function shown(v: string): string {
  const one = v.replace(/\r?\n/g, ' ⏎ ');
  return one.trim() === one ? one : `"${one}"`;
}

/** Column profile: what one column holds, how values spread, the most common values. */
export function ProfilePanel(p: ProfilePanelProps) {
  const [long, setLong] = useState(false);
  const col = p.col === null ? undefined : p.cols[p.col];
  const pr = p.profile;
  const filled = pr ? pr.rows - pr.blanks : 0;

  const header = (
    <div className="pf-head">
      <select value={p.col ?? -1} onChange={(e) => p.onPickColumn(Number(e.target.value))} aria-label="Column to profile">
        {p.col === null && <option value={-1}>(choose a column)</option>}
        {p.cols.map((c) => (
          <option key={c.index} value={c.index}>
            {c.name}
          </option>
        ))}
      </select>
      <div className="seg" role="radiogroup" aria-label="Rows to profile">
        {(['all', 'shown'] as const).map((s) => (
          <button
            key={s}
            role="radio"
            aria-checked={p.scope === s}
            className={p.scope === s ? 'seg-btn on' : 'seg-btn'}
            title={s === 'all' ? `Every row (${p.totalRows.toLocaleString()})` : `Only the rows the filters show (${p.shownRows.toLocaleString()})`}
            onClick={() => p.onScope(s)}
          >
            {s === 'all' ? 'All rows' : 'Shown'}
          </button>
        ))}
      </div>
    </div>
  );

  if (!col || !pr) {
    return (
      <div className="profile">
        {header}
        <div className="empty-panel">Select a cell or pick a column to see what it holds.</div>
      </div>
    );
  }

  const n = pr.numbers;
  const top = long ? pr.top : pr.top.slice(0, SHORT_LIST);
  const maxCount = pr.top[0]?.count ?? 0;
  const listed = pr.top.reduce((s, t) => s + t.count, 0);
  const allowed = new Set(p.allowed ?? []);
  const copyList = () => {
    const lines = ['Value\tCount\tShare', ...pr.top.map((t) => `${t.value.replace(/[\t\r\n]+/g, ' ')}\t${t.count}\t${pct(t.count, filled)}`)];
    p.onCopyValues(lines.join('\n'), pr.top.length);
  };

  return (
    <div className="profile">
      {header}

      <section className="ov-section">
        <div className="pf-title">
          <TypeGlyph type={col.type} longText={col.longText} />
          <strong title={col.name}>{col.name}</strong>
          <span className="muted small">
            {pr.mostly ? `mostly ${pr.mostly}s` : col.longText && col.type === 'text' ? 'long text' : col.type} · {pr.rows.toLocaleString()} {p.scope === 'shown' ? 'shown ' : ''}rows
          </span>
        </div>
        <div className="ov-stats">
          <div title="Empty or only spaces">
            <strong>{pr.blanks.toLocaleString()}</strong>
            <span>blank {pct(pr.blanks, pr.rows)}</span>
          </div>
          <div title="Different non-blank values">
            <strong>{pr.distinct.toLocaleString()}</strong>
            <span>distinct</span>
          </div>
          <div title="Values that occur only once">
            <strong>{pr.singles.toLocaleString()}</strong>
            <span>unique</span>
          </div>
        </div>
        {(pr.notNumbers > 0 || pr.notDates > 0 || pr.padded > 0) && (
          <ul className="pf-notes small">
            {pr.notNumbers > 0 && <li className="warn-text">{few(pr.notNumbers, 'value is not a number', 'values are not numbers')}</li>}
            {pr.notDates > 0 && <li className="warn-text">{few(pr.notDates, 'value is not a date', 'values are not dates')}</li>}
            {pr.padded > 0 && <li>{few(pr.padded, 'value starts or ends with spaces', 'values start or end with spaces')}</li>}
          </ul>
        )}
      </section>

      {(n || pr.dates || pr.length) && (
        <section className="ov-section">
          <h4>{n ? 'Numbers' : pr.dates ? 'Dates' : 'Length'}</h4>
          <dl className="ov-facts pf-facts">
            {n && (
              <>
                <dt>Min</dt>
                <dd>{num(n.min)}</dd>
                <dt>25th percentile</dt>
                <dd>{num(n.p25)}</dd>
                <dt>Median</dt>
                <dd>{num(n.median)}</dd>
                <dt>75th percentile</dt>
                <dd>{num(n.p75)}</dd>
                <dt>Max</dt>
                <dd>{num(n.max)}</dd>
                <dt>Mean</dt>
                <dd>{num(n.mean)}</dd>
                <dt>Std deviation</dt>
                <dd>{num(n.stdev)}</dd>
                <dt>Sum</dt>
                <dd>{num(n.sum)}</dd>
              </>
            )}
            {pr.dates && (
              <>
                <dt>Earliest</dt>
                <dd>{when(pr.dates.min)}</dd>
                <dt>Latest</dt>
                <dd>{when(pr.dates.max)}</dd>
                <dt>Span</dt>
                <dd>{Math.round((pr.dates.max - pr.dates.min) / 86_400_000).toLocaleString()} days</dd>
              </>
            )}
            {!n && !pr.dates && pr.length && (
              <>
                <dt>Shortest</dt>
                <dd title={pr.length.shortest}>{pr.length.min.toLocaleString()} characters</dd>
                <dt>Longest</dt>
                <dd>{pr.length.max.toLocaleString()} characters</dd>
                <dt>Average</dt>
                <dd>{num(Math.round(pr.length.avg * 10) / 10)} characters</dd>
              </>
            )}
          </dl>
          {pr.histogram && pr.histogram.bins.length > 1 && (
            <HistogramView bins={pr.histogram.bins} total={n?.count ?? pr.dates?.count ?? 0} onPick={(b, last) => p.onFilterBin(b, last, pr.histogram!.kind)} />
          )}
        </section>
      )}

      <section className="ov-section">
        <div className="pf-list-head">
          <h4>Most common values</h4>
          {pr.top.length > 0 && (
            <button className="icon-btn" title="Copy this list (value, count, share) as tab-separated text" aria-label="Copy the list of values" onClick={copyList}>
              <Icon name="copy" size={14} />
            </button>
          )}
        </div>
        {pr.top.length === 0 ? (
          <div className="muted small">Every value is blank.</div>
        ) : (
          <ul className="pf-values">
            {top.map((t) => (
              <li key={t.value} className={allowed.has(t.value) ? 'on' : undefined}>
                <button className="pf-value" title={`${t.value}\n${t.count.toLocaleString()} rows (${pct(t.count, filled)}) — click to show only these rows`} onClick={() => p.onShowValue(t.value)}>
                  <span className="pf-fill" style={{ width: `${(t.count / maxCount) * 100}%` }} />
                  <span className="pf-text">{shown(t.value)}</span>
                  <span className="pf-count">{t.count.toLocaleString()}</span>
                  <span className="pf-pct">{pct(t.count, filled)}</span>
                </button>
                <button className="pf-x" title="Hide rows with this value" aria-label={`Hide rows with ${t.value}`} onClick={() => p.onExcludeValue(t.value)}>
                  <Icon name="eyeOff" size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="small muted pf-more">
          {pr.top.length > SHORT_LIST && (
            <button className="link-btn" onClick={() => setLong(!long)}>
              {long ? `Show top ${SHORT_LIST}` : `Show top ${pr.top.length}`}
            </button>
          )}
          {pr.distinct > pr.top.length && (
            <span>
              {(pr.distinct - pr.top.length).toLocaleString()} more distinct values ({pct(filled - listed, filled)} of rows)
            </span>
          )}
        </div>
      </section>
    </div>
  );
}

function HistogramView({ bins, total, onPick }: { bins: Bin[]; total: number; onPick: (bin: Bin, last: boolean) => void }) {
  const max = Math.max(...bins.map((b) => b.count));
  return (
    <div className="pf-hist">
      <div className="pf-bars" role="group" aria-label="Distribution">
        {bins.map((b, k) => (
          <button
            key={k}
            className={`pf-bar${b.count ? '' : ' empty'}${b.outlier ? ' outlier' : ''}`}
            disabled={!b.count}
            title={`${b.label}: ${b.count.toLocaleString()} (${pct(b.count, total)})${b.outlier ? ', far from the rest' : ''}${b.count ? ' — click to show only these rows' : ''}`}
            aria-label={`${b.label}: ${b.count}`}
            onClick={() => onPick(b, k === bins.length - 1)}
          >
            <span style={{ height: `${max ? Math.max(b.count ? 3 : 0, (b.count / max) * 100) : 0}%` }} />
          </button>
        ))}
      </div>
      <div className="pf-axis small muted">
        <span>{bins[0].label.split(' – ')[0]}</span>
        <span>{bins[bins.length - 1].label.split(' – ').at(-1)}</span>
      </div>
    </div>
  );
}
