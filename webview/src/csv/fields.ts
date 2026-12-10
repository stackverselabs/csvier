/**
 * Field-level scanning of raw CSV text, shared by the webview (Table ⇄ File
 * cursor mapping) and the extension host (column colors in the text editor).
 *
 * Follows the same rules as parser.ts: a quote only opens a field when it is
 * the field's first character, "" inside quotes is an escaped quote, and line
 * breaks inside quotes belong to the field. Line breaks are \r\n, \n or \r,
 * matching how VS Code splits lines.
 */

export interface FieldState {
  /** Index of the field the position is in, within its record. */
  field: number;
  /** Inside a quoted field (so a line break does not end the record). */
  inQuote: boolean;
}

export const START: FieldState = { field: 0, inQuote: false };

/**
 * Walks text[from, to), where `from` is the start of a line in `state`.
 * `emit(start, end, field)` reports each field fragment (fragments never span a line break,
 * so a multi-line quoted field gives one fragment per line; empty fields give empty fragments).
 * `onLine(state)` is called after every line break with the state the next line starts in.
 * Returns the state at `to`.
 */
export function scanFields(
  text: string,
  from: number,
  to: number,
  delimiter: string,
  quote: string,
  state: FieldState = START,
  emit?: (start: number, end: number, field: number) => void,
  onLine?: (state: FieldState) => void,
): FieldState {
  const D = delimiter.charCodeAt(0);
  const Q = quote.charCodeAt(0);
  let field = state.field;
  let inQuote = state.inQuote;
  let atStart = !inQuote;
  let frag = from;
  let i = from;
  while (i < to) {
    const c = text.charCodeAt(i);
    if (c === 13 || c === 10) {
      emit?.(frag, i, field);
      i += c === 13 && text.charCodeAt(i + 1) === 10 ? 2 : 1;
      if (!inQuote) {
        field = 0;
        atStart = true;
      }
      frag = i;
      onLine?.({ field, inQuote });
      continue;
    }
    if (inQuote) {
      if (c === Q) {
        if (text.charCodeAt(i + 1) === Q) {
          i += 2;
          continue;
        }
        inQuote = false;
      }
      i++;
      continue;
    }
    if (c === D) {
      emit?.(frag, i, field);
      field++;
      i++;
      frag = i;
      atStart = true;
      continue;
    }
    if (c === Q && atStart) inQuote = true;
    atStart = false;
    i++;
  }
  emit?.(frag, Math.max(frag, i), field); // the last fragment (may be empty, e.g. after a trailing delimiter)
  return { field, inQuote };
}

/** The state at the start of every line (index = line number), from one pass over the text. */
export function lineStates(text: string, delimiter: string, quote: string): { field: Int32Array; inQuote: Uint8Array } {
  const fields: number[] = [0];
  const quotes: number[] = [0];
  scanFields(text, 0, text.length, delimiter, quote, START, undefined, (s) => {
    fields.push(s.field);
    quotes.push(s.inQuote ? 1 : 0);
  });
  return { field: Int32Array.from(fields), inQuote: Uint8Array.from(quotes) };
}

/** Index of the last record starting at or before `offset` (records are sorted by start). */
export function recordAt(starts: ArrayLike<number>, offset: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  if (hi < 0) return -1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Record and field at a text offset (e.g. the text editor's cursor). */
export function cellAtOffset(
  text: string,
  starts: ArrayLike<number>,
  ends: ArrayLike<number>,
  offset: number,
  delimiter: string,
  quote: string,
): { record: number; field: number } | null {
  const record = recordAt(starts, offset);
  if (record < 0) return null;
  const to = Math.min(Math.max(offset, starts[record]), ends[record]);
  return { record, field: scanFields(text, starts[record], to, delimiter, quote).field };
}

/** Text offset where field `field` of the record [start, end) begins (its end if the record is shorter). */
export function fieldOffset(text: string, start: number, end: number, field: number, delimiter: string, quote: string): number {
  if (field <= 0) return start;
  let found = -1;
  scanFields(text, start, end, delimiter, quote, START, (s, _e, k) => {
    if (found < 0 && k === field) found = s;
  });
  if (found >= 0) return found;
  // The field is empty and last (e.g. "a,b,") or missing: point just past the last delimiter / at the end.
  return end;
}
