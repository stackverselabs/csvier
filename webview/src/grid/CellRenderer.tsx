import type { CustomCellRendererProps } from 'ag-grid-react';
import type { GridContext } from './columnDefs';
import { detectFormat } from '../panels/render/detectFormat';
import { Icon } from '../icons';

const MAX_RENDER = 2000;
const FORMAT_HINT = /[#*<{[`>|_]/;
const BADGE: Record<string, string> = { markdown: 'MD', html: 'HTML', json: 'JSON' };

function highlight(text: string, re: RegExp | null): (string | React.JSX.Element)[] | string {
  if (!re || !text) return text;
  const parts: (string | React.JSX.Element)[] = [];
  let last = 0;
  let k = 0;
  re.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[0] === '') {
      re.lastIndex++;
      continue;
    }
    if (m.index > last) parts.push(text.slice(last, m.index));
    parts.push(<mark key={k++}>{m[0]}</mark>);
    last = m.index + m[0].length;
    if (k > 200) break;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

/**
 * Cell: compact mode shows line breaks as ↵; search matches are highlighted.
 * Long or structured values get a format badge and an "open in Inspector" button.
 */
export function CellRenderer(props: CustomCellRendererProps) {
  const ctx = props.context as GridContext;
  const raw = props.value == null ? '' : String(props.value);
  const wrap = !!props.colDef?.wrapText;
  let text = raw.length > MAX_RENDER ? raw.slice(0, MAX_RENDER) + '…' : raw;
  const multiline = /\r|\n/.test(text);
  if (!wrap && multiline) text = text.replace(/\r\n|\n|\r/g, ' ↵ ');

  const isLong = raw.length > 60 || multiline;
  const format = raw.length >= 12 && FORMAT_HINT.test(raw) ? detectFormat(raw) : 'raw';
  const badge = BADGE[format];

  return (
    <span className={wrap ? 'cell wrap' : 'cell'}>
      <span className="cell-text">{highlight(text, ctx.highlight)}</span>
      {badge && <span className={`cell-badge f-${format}`}>{badge}</span>}
      {(isLong || badge) && props.data && (
        <button
          className="cell-expand"
          title="Open in Inspector"
          tabIndex={-1}
          onClick={() => ctx.inspect(props.data.i, Number(props.column?.getColId()))}
        >
          <Icon name="expand" size={12} />
        </button>
      )}
    </span>
  );
}

export function RowNumberRenderer(props: CustomCellRendererProps) {
  const ctx = props.context as GridContext;
  const fields = (props.data?.c as string[] | undefined)?.length ?? 0;
  const ragged = fields !== ctx.expectedFields;
  return (
    <span
      className={ragged ? 'rownum ragged' : 'rownum'}
      title={`Record ${(props.data?.i ?? 0) + 1} in the file${ragged ? ` · has ${fields} field(s), expected ${ctx.expectedFields}` : ''}`}
    >
      {ragged && <span className="warn">⚠</span>}
      {props.value}
    </span>
  );
}
