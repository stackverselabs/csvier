import type { KeyboardEvent } from 'react';
import type { ColumnInfo } from '../csv/inferTypes';
import { Icon } from '../icons';

export interface RecordViewProps {
  record: { r: number; row: number; fields: string[]; displayIndex: number; displayCount: number } | null;
  cols: ColumnInfo[];
  activeCol: number | null;
  onMove: (delta: number) => void;
  onPickField: (c: number) => void;
}

const PREVIEW = 600;

/** The focused row as a vertical form: easier to read than a very wide grid row. */
export function RecordView({ record, cols, activeCol, onMove, onPickField }: RecordViewProps) {
  if (!record) return <div className="empty-panel">Select a row to see it as a record.</div>;

  const onKey = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'ArrowUp') {
      e.preventDefault();
      onMove(-1);
    } else if ((e.ctrlKey || e.metaKey) && e.key === 'ArrowDown') {
      e.preventDefault();
      onMove(1);
    }
  };

  return (
    <div className="record-view" tabIndex={0} onKeyDown={onKey}>
      <div className="record-nav">
        <button className="icon-btn" title="Previous row (Ctrl+↑)" disabled={record.displayIndex <= 0} onClick={() => onMove(-1)}>
          <Icon name="up" />
        </button>
        <button
          className="icon-btn"
          title="Next row (Ctrl+↓)"
          disabled={record.displayIndex >= record.displayCount - 1}
          onClick={() => onMove(1)}
        >
          <Icon name="down" />
        </button>
        <span className="muted small">
          Row {record.row.toLocaleString()} · {(record.displayIndex + 1).toLocaleString()} of {record.displayCount.toLocaleString()} shown
        </span>
      </div>
      <dl className="record-fields">
        {cols.map((col) => {
          const v = record.fields[col.index] ?? '';
          const long = v.length > PREVIEW;
          return (
            <div
              key={col.index}
              className={col.index === activeCol ? 'field active' : 'field'}
              onClick={() => onPickField(col.index)}
              title="Click to inspect this field"
            >
              <dt>
                {col.name}
                <span className={`type-badge t-${col.type}`}>{col.type}</span>
              </dt>
              <dd className={v === '' ? 'muted' : undefined}>
                {v === '' ? '(empty)' : long ? v.slice(0, PREVIEW) + '…' : v}
                {long && <span className="more"> ({v.length.toLocaleString()} chars, click to open in Inspector)</span>}
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}
