import { isNumeric } from './dialect';

export type ColumnType = 'number' | 'date' | 'boolean' | 'text';

export interface ColumnInfo {
  index: number;
  name: string;
  /** Header text from the file, or '' when there is no header row. */
  rawName: string;
  type: ColumnType;
  width: number;
  /** Average length of the values is large: likely prose, markdown or HTML. */
  longText: boolean;
  sampleSize: number;
  blanks: number;
  distinct: number;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
const SLASH_DATE = /^\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}( \d{1,2}:\d{2}(:\d{2})?)?$/;
const BOOL = /^(true|false|yes|no|y|n|t|f)$/i;

export function parseNumber(v: string): number | null {
  if (!isNumeric(v)) return null;
  const t = v.trim().replace(/,/g, '');
  const pct = t.endsWith('%');
  const n = Number(pct ? t.slice(0, -1) : t);
  return Number.isFinite(n) ? n : null;
}

/** Parses ISO and d/m/y-style dates to a timestamp (ms), or null. */
export function parseDate(v: string): number | null {
  const t = v.trim();
  // Fast reject before the regexes: both formats start with a digit and are short.
  const c = t.charCodeAt(0);
  if (!(c >= 48 && c <= 57) || t.length < 6 || t.length > 40) return null;
  if (ISO_DATE.test(t)) {
    const ms = Date.parse(t.length === 10 ? t + 'T00:00:00' : t.replace(' ', 'T'));
    return Number.isNaN(ms) ? null : ms;
  }
  if (SLASH_DATE.test(t)) {
    const [datePart, timePart] = t.split(' ');
    const [a, b, y] = datePart.split(/[/.-]/).map(Number);
    // Ambiguous d/m vs m/d: assume d/m unless the first part can only be a month-day pair.
    const [day, month] = a > 12 ? [a, b] : b > 12 ? [b, a] : [a, b];
    const year = y < 100 ? 2000 + y : y;
    const [hh = 0, mm = 0, ss = 0] = (timePart ?? '').split(':').filter(Boolean).map(Number);
    const d = new Date(year, month - 1, day, hh, mm, ss);
    return Number.isNaN(d.getTime()) ? null : d.getTime();
  }
  return null;
}

function classify(values: string[]): ColumnType {
  if (values.length === 0) return 'text';
  let num = 0, date = 0, bool = 0;
  for (const v of values) {
    if (parseNumber(v) !== null) num++;
    else if (parseDate(v) !== null) date++;
    else if (BOOL.test(v.trim())) bool++;
  }
  const n = values.length;
  if (num / n >= 0.95) return 'number';
  if (date / n >= 0.95) return 'date';
  if (bool / n >= 0.95 && values.some((v) => v.length > 1)) return 'boolean';
  return 'text';
}

const SAMPLE = 5000;

export function inferColumns(
  records: string[][],
  dataStart: number,
  ncols: number,
  headers: string[],
): ColumnInfo[] {
  const end = Math.min(records.length, dataStart + SAMPLE);
  const cols: ColumnInfo[] = [];
  for (let c = 0; c < ncols; c++) {
    const vals: string[] = [];
    let blanks = 0;
    let totalLen = 0;
    let maxLen = 0;
    const distinct = new Set<string>();
    for (let r = dataStart; r < end; r++) {
      const v = records[r][c] ?? '';
      if (v.trim() === '') {
        blanks++;
        continue;
      }
      vals.push(v);
      distinct.add(v);
      const firstLine = v.length > 200 ? 200 : v.indexOf('\n') === -1 ? v.length : v.indexOf('\n');
      totalLen += v.length;
      if (firstLine > maxLen) maxLen = firstLine;
    }
    const rawName = headers[c] ?? '';
    const name = rawName.trim() || `Column ${c + 1}`;
    const avg = vals.length ? totalLen / vals.length : 0;
    const longText = avg > 60;
    const charW = 7.5;
    // Header = type icon + label (bold) + sort/filter marks + ▾ button + padding.
    const headerW = Math.min(name.length, 32) * 8 + 78;
    const contentW = Math.min(maxLen, 40) * charW + 36;
    const width = Math.round(Math.min(longText ? 380 : 320, Math.max(90, headerW, contentW)));
    cols.push({
      index: c,
      name,
      rawName,
      type: classify(vals.slice(0, 1000)),
      width,
      longText,
      sampleSize: end - dataStart,
      blanks,
      distinct: distinct.size,
    });
  }
  return cols;
}
