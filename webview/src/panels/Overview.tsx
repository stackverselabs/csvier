import type { ColumnInfo } from '../csv/inferTypes';
import type { Dialect } from '../csv/dialect';
import { delimiterLabel } from '../csv/dialect';
import { TypeGlyph } from '../grid/HeaderCell';
import { Icon } from '../icons';

export interface OverviewProps {
  fileName: string;
  dialect: Dialect;
  totalRows: number;
  shownRows: number;
  cols: ColumnInfo[];
  hasHeader: boolean;
  headerRow: number;
  raggedCount: number;
  expectedFields: number;
  parseMs: number;
  onJumpIrregular: () => void;
  /** Click on a column: open its profile (omitted while the profile feature is switched off). */
  onPickColumn?: (c: number) => void;
  onShowShortcuts: () => void;
}

/** What is in this file, at a glance. Shown when no cell is selected. */
export function Overview(p: OverviewProps) {
  const d = p.dialect;
  const eol = d.eol === '\r\n' ? 'CRLF (Windows)' : d.eol === '\r' ? 'CR' : 'LF (Unix)';
  return (
    <div className="overview">
      <section className="ov-section">
        <h3 className="ov-file" title={p.fileName}>
          {p.fileName || 'Untitled'}
        </h3>
        <div className="ov-stats">
          <div>
            <strong>{p.totalRows.toLocaleString()}</strong>
            <span>rows</span>
          </div>
          <div>
            <strong>{p.cols.length.toLocaleString()}</strong>
            <span>columns</span>
          </div>
          <div className={p.raggedCount ? 'warn-text' : undefined}>
            <strong>{p.raggedCount.toLocaleString()}</strong>
            <span>irregular</span>
          </div>
        </div>
        {p.shownRows !== p.totalRows && <div className="muted small">{p.shownRows.toLocaleString()} rows shown by current filters</div>}
        <dl className="ov-facts">
          <dt>Delimiter</dt>
          <dd>{delimiterLabel(d.delimiter)}</dd>
          <dt>Header</dt>
          <dd>{p.hasHeader ? (p.headerRow > 0 ? `row ${p.headerRow + 1} (${p.headerRow} preamble row${p.headerRow === 1 ? '' : 's'} hidden)` : 'first row') : 'none'}</dd>
          <dt>Line endings</dt>
          <dd>{eol}</dd>
          <dt>Quoting</dt>
          <dd>{d.quoteAll ? 'every field quoted' : 'only when needed'}</dd>
          <dt>Parsed in</dt>
          <dd>{Math.round(p.parseMs)} ms</dd>
        </dl>
        {p.raggedCount > 0 && (
          <button className="btn" onClick={p.onJumpIrregular} title={`Rows whose field count differs from ${p.expectedFields}`}>
            <Icon name="goto" size={14} /> Jump to next irregular row
          </button>
        )}
      </section>

      <section className="ov-section">
        <h4>Columns</h4>
        <table className="ov-cols">
          <thead>
            <tr>
              <th>Name</th>
              <th className="num">Blank</th>
              <th className="num">Distinct</th>
            </tr>
          </thead>
          <tbody>
            {p.cols.map((c) => (
              <tr
                key={c.index}
                onClick={p.onPickColumn ? () => p.onPickColumn!(c.index) : undefined}
                title={p.onPickColumn ? 'Show this column and its profile' : undefined}
                className={p.onPickColumn ? 'ov-pick' : undefined}
              >
                <td>
                  <span className="ov-colname">
                    <TypeGlyph type={c.type} longText={c.longText} />
                    {c.name}
                  </span>
                </td>
                <td className="num">{c.blanks.toLocaleString()}</td>
                <td className="num">{c.distinct.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {p.cols[0] && p.cols[0].sampleSize < p.totalRows && (
          <div className="muted small">Blank and distinct counts use the first {p.cols[0].sampleSize.toLocaleString()} rows.</div>
        )}
      </section>

      <section className="ov-section">
        <div className="muted small">
          Select a cell to inspect it. Right-click cells or use the ▾ on column headers for more actions.{' '}
          <button className="link-btn" onClick={p.onShowShortcuts}>
            Keyboard shortcuts
          </button>
        </div>
      </section>
    </div>
  );
}
