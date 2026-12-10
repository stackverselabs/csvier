import { parseCsv } from './parser';

export type Eol = '\n' | '\r\n' | '\r';

export interface Dialect {
  delimiter: string;
  quote: string;
  eol: Eol;
  /** Every field was quoted in the source, so keep quoting every field when writing. */
  quoteAll: boolean;
  trailingNewline: boolean;
}

export const DELIMITERS: { value: string; label: string }[] = [
  { value: ',', label: 'Comma (,)' },
  { value: ';', label: 'Semicolon (;)' },
  { value: '\t', label: 'Tab' },
  { value: '|', label: 'Pipe (|)' },
];

export function delimiterLabel(d: string): string {
  return DELIMITERS.find((x) => x.value === d)?.label ?? JSON.stringify(d);
}

const SAMPLE_CHARS = 128 * 1024;
const SAMPLE_RECORDS = 80;

function defaultDelimiterFor(fileName?: string): string {
  const ext = fileName?.toLowerCase().split('.').pop();
  if (ext === 'tsv' || ext === 'tab') return '\t';
  if (ext === 'psv') return '|';
  return ',';
}

export function detectEol(text: string): Eol {
  const lf = text.indexOf('\n');
  if (lf === -1) return text.includes('\r') ? '\r' : '\n';
  return lf > 0 && text.charCodeAt(lf - 1) === 13 ? '\r\n' : '\n';
}

/** Picks the delimiter that yields the most consistent field count (> 1) over a sample. */
export function detectDelimiter(text: string, quote = '"', fileName?: string): string {
  const sample = text.slice(0, SAMPLE_CHARS);
  const truncated = text.length > SAMPLE_CHARS;
  const fallback = defaultDelimiterFor(fileName);
  let best = { delim: fallback, consistency: 0, mode: 1 };

  for (const d of [fallback, ...DELIMITERS.map((x) => x.value).filter((x) => x !== fallback)]) {
    const { records } = parseCsv(sample, d, quote, SAMPLE_RECORDS + 1);
    if (truncated && records.length > 1) records.pop(); // last record may be cut off
    const counts = records.filter((r) => !(r.length === 1 && r[0] === '')).map((r) => r.length);
    if (counts.length === 0) continue;
    const freq = new Map<number, number>();
    for (const c of counts) freq.set(c, (freq.get(c) ?? 0) + 1);
    let mode = 1;
    let modeFreq = 0;
    for (const [c, f] of freq) {
      if (f > modeFreq || (f === modeFreq && c > mode)) {
        mode = c;
        modeFreq = f;
      }
    }
    if (mode <= 1) continue;
    const consistency = modeFreq / counts.length;
    const better =
      consistency > best.consistency + 0.01 ||
      (Math.abs(consistency - best.consistency) <= 0.01 && mode > best.mode);
    if (better) best = { delim: d, consistency, mode };
  }
  return best.delim;
}

function detectQuoteAll(text: string, delimiter: string, quote: string): boolean {
  const { records, starts, ends } = parseCsv(text.slice(0, SAMPLE_CHARS), delimiter, quote, 20);
  let checked = 0;
  let quoted = 0;
  const sep = quote + delimiter + quote;
  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    if (r.length < 2) continue;
    const raw = text.slice(starts[i], ends[i]);
    checked++;
    const seps = raw.split(sep).length - 1;
    if (raw.startsWith(quote) && raw.endsWith(quote) && seps >= r.length - 1) quoted++;
  }
  return checked > 0 && quoted / checked >= 0.9;
}

export interface DialectOverride {
  delimiter?: string;
  quote?: string;
}

export function detectDialect(text: string, fileName?: string, override: DialectOverride = {}): Dialect {
  const quote = override.quote || '"';
  const delimiter = override.delimiter || detectDelimiter(text, quote, fileName);
  return {
    delimiter,
    quote,
    eol: detectEol(text),
    quoteAll: detectQuoteAll(text, delimiter, quote),
    trailingNewline: /(\r\n|\n|\r)$/.test(text),
  };
}

const NUMERIC = /^[-+]?(\d{1,3}(,\d{3})+|\d+)?(\.\d+)?([eE][-+]?\d+)?%?$/;

function isNumeric(v: string): boolean {
  const t = v.trim();
  // Fast reject before the regex: a number starts with a digit, a sign or a point.
  const c = t.charCodeAt(0);
  if (!((c >= 48 && c <= 57) || c === 45 || c === 43 || c === 46)) return false;
  return t !== '.' && t !== '-' && t !== '+' && NUMERIC.test(t);
}

/** Heuristic: is the first record a header row? */
export function detectHeader(records: string[][]): boolean {
  if (records.length < 2) return false;
  const head = records[0];
  const nonEmpty = head.filter((h) => h.trim() !== '');
  if (nonEmpty.length === 0) return false;
  if (head.some(isNumeric)) return false;
  const lowered = nonEmpty.map((h) => h.trim().toLowerCase());
  if (new Set(lowered).size !== lowered.length) return false;
  if (nonEmpty.length < head.length / 2) return false;

  // Strong signal: a column whose header is text but whose values are mostly numeric.
  const sample = records.slice(1, 51);
  for (let c = 0; c < head.length; c++) {
    const vals = sample.map((r) => r[c] ?? '').filter((v) => v.trim() !== '');
    if (vals.length >= 3 && vals.filter(isNumeric).length / vals.length > 0.8) return true;
  }
  // Otherwise: header labels tend to be short.
  const avgHead = nonEmpty.reduce((a, h) => a + h.length, 0) / nonEmpty.length;
  return avgHead <= 40;
}

/**
 * Finds where the table starts when a file has title/preamble lines above the
 * header: the first record (within the first 20) whose width matches the most
 * common record width.
 */
export function detectTableStart(records: string[][]): number {
  const sample = records.slice(0, 200).filter((r) => !(r.length === 1 && r[0] === ''));
  const freq = new Map<number, number>();
  for (const r of sample) freq.set(r.length, (freq.get(r.length) ?? 0) + 1);
  let mode = 1;
  let best = 0;
  for (const [len, f] of freq) if (f > best || (f === best && len > mode)) [best, mode] = [f, len];
  if (mode <= 1) return 0;
  for (let i = 0; i < Math.min(records.length, 20); i++) if (records[i].length === mode) return i;
  return 0;
}

/** Header row index and whether there is a header at all. */
export function detectHeaderRow(records: string[][]): { hasHeader: boolean; headerRow: number } {
  const start = detectTableStart(records);
  const hasHeader = detectHeader(records.slice(start));
  return { hasHeader: hasHeader || start > 0, headerRow: start };
}

export { isNumeric };
