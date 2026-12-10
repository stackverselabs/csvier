import { isNumeric } from './csv/dialect';
import { parseDate, parseNumber, type ColumnInfo } from './csv/inferTypes';
import type { RowItem } from './view';

export type CheckId = 'ragged' | 'emptyRows' | 'dupRows' | 'dupKeys' | 'missing' | 'mismatch' | 'spaces' | 'excel' | 'formula';

/** One line of a check's result: usually one column (col = null: whole rows). */
export interface CheckPart {
  key: string;
  label: string;
  col: number | null;
  count: number;
  examples: string[];
}

export interface CheckResult {
  id: CheckId;
  /** Problem cells (or rows, for row-level checks). */
  count: number;
  rowCount: number;
  parts: CheckPart[];
  /** Record index → the part keys and columns hit in that record (col -1 = the whole row). */
  hits: Map<number, { col: number; part: string }[]>;
  /** Duplicate checks: number of distinct repeated values. */
  groups?: number;
}

export interface CheckMeta {
  id: CheckId;
  section: 'Structure' | 'Values' | 'Before opening in Excel';
  title: string;
  help: string;
}

export const CHECKS: CheckMeta[] = [
  { id: 'ragged', section: 'Structure', title: 'Rows with a different number of fields', help: 'Usually a missing or extra delimiter, or an unclosed quote.' },
  { id: 'emptyRows', section: 'Structure', title: 'Empty rows', help: 'Rows where every field is blank.' },
  { id: 'dupRows', section: 'Structure', title: 'Duplicate rows', help: 'Rows identical to another row in every field.' },
  { id: 'dupKeys', section: 'Structure', title: 'Duplicate keys', help: 'Rows sharing the same value in the key column(s).' },
  { id: 'missing', section: 'Values', title: 'Blanks in mostly-filled columns', help: 'Columns at least 90% filled that still have blank cells.' },
  { id: 'mismatch', section: 'Values', title: "Values that don't match the column type", help: 'Text in a column that is mostly numbers or dates (e.g. "N/A", "TBC").' },
  { id: 'spaces', section: 'Values', title: 'Leading or trailing spaces', help: 'Invisible spaces that break lookups, joins and duplicate checks.' },
  {
    id: 'excel',
    section: 'Before opening in Excel',
    title: 'Values Excel will change',
    help: 'Excel converts these when it opens a CSV, and saves the converted value back.',
  },
  {
    id: 'formula',
    section: 'Before opening in Excel',
    title: 'Cells Excel would treat as formulas',
    help: 'Text starting with = + - or @ (e.g. phone numbers like +65…) shows as an error, or runs as a formula.',
  },
];

const EXCEL_KINDS = {
  leadingZero: 'Leading zeros dropped',
  longNumber: 'Long numbers rounded or shown as 1.2E+15',
  eNotation: 'Codes read as numbers (E-notation)',
  date: 'Turned into dates',
} as const;
type ExcelKind = keyof typeof EXCEL_KINDS;

const MONTH = '(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t(ember)?)?|oct(ober)?|nov(ember)?|dec(ember)?)';
const DATE_LIKE = [
  /^\d{1,2}[-/]\d{1,2}$/, // 1-2, 3/4
  new RegExp(`^\\d{1,2}[- ]${MONTH}$`, 'i'), // 1-Jan
  new RegExp(`^${MONTH}[- ]?\\d{1,4}$`, 'i'), // MAR1, SEPT2, Jan-21
];
const BOOL = /^(true|false|yes|no|y|n|t|f)$/i;

/** How Excel would change a value when it opens the CSV, or null. */
export function excelRisk(v: string, type: ColumnInfo['type'], isDate?: boolean): ExcelKind | null {
  const c = v.charCodeAt(0);
  const digit = c >= 48 && c <= 57;
  if (digit) {
    if (/^0\d+$/.test(v)) return 'leadingZero';
    if (/^\d{12,}$/.test(v)) return 'longNumber';
    if (type !== 'number' && /^\d+(\.\d+)?[eE][-+]?\d+$/.test(v)) return 'eNotation';
  }
  if (type !== 'date' && v.length <= 20) {
    // The DATE_LIKE patterns match at most 14 characters.
    if (v.length <= 14 && DATE_LIKE.some((re) => re.test(v))) return 'date';
    if (digit && (isDate ?? parseDate(v) !== null)) return 'date';
  }
  return null;
}

/** Text Excel would read as a formula: starts with = + - @ (or a tab/CR) and is not a plain number. */
export function looksLikeFormula(v: string): boolean {
  const c = v[0];
  return (c === '=' || c === '+' || c === '-' || c === '@' || c === '\t' || c === '\r') && !isNumeric(v);
}

function typeMismatch(v: string, type: ColumnInfo['type']): boolean {
  if (type === 'number') return parseNumber(v) === null;
  if (type === 'date') return parseDate(v) === null;
  if (type === 'boolean') return !BOOL.test(v.trim());
  return false;
}

const isSpace = (code: number) => code === 32 || code === 9;

/**
 * A likely key column: named like an id and nearly unique (it may already hold the
 * duplicates the check is meant to find), else the first column unique in the sample.
 */
export function suggestKeyColumn(cols: ColumnInfo[]): number | null {
  const filled = (c: ColumnInfo) => c.sampleSize - c.blanks;
  const unique = (c: ColumnInfo) => filled(c) > 1 && c.distinct === filled(c);
  const mostlyUnique = (c: ColumnInfo) => filled(c) > 1 && c.distinct >= 0.9 * filled(c);
  const named = cols.find((c) => /^(id|key|code|no\.?|#)$|[ _-]id$|^id[ _-]/i.test(c.rawName.trim()) && mostlyUnique(c));
  return (named ?? cols.find((c) => c.type !== 'boolean' && !c.longText && unique(c)))?.index ?? null;
}

class Builder {
  hits = new Map<number, { col: number; part: string }[]>();
  parts = new Map<string, CheckPart>();
  count = 0;
  constructor(readonly id: CheckId) {}

  add(r: number, col: number, key: string, label: string, partCol: number | null, example?: string) {
    let part = this.parts.get(key);
    if (!part) this.parts.set(key, (part = { key, label, col: partCol, count: 0, examples: [] }));
    part.count++;
    if (example !== undefined && part.examples.length < 3 && !part.examples.includes(example)) part.examples.push(example);
    let list = this.hits.get(r);
    if (!list) this.hits.set(r, (list = []));
    list.push({ col, part: key });
    this.count++;
  }

  done(extra: Partial<CheckResult> = {}): CheckResult {
    const parts = [...this.parts.values()].sort((a, b) => b.count - a.count);
    return { id: this.id, count: this.count, rowCount: this.hits.size, parts, hits: this.hits, ...extra };
  }
}

const short = (v: string, n = 24) => (v.length > n ? v.slice(0, n) + '…' : v);

/**
 * A 53-bit fingerprint of a list of fields (two 32-bit FNV-1a style hashes). Equal lists always get equal
 * fingerprints; the field count is part of it, so ['a', ''] and ['a'] differ.
 */
export function fieldsHash(fields: readonly string[]): number {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ fields.length;
  for (let k = 0; k < fields.length; k++) {
    const v = fields[k];
    for (let j = 0; j < v.length; j++) {
      const ch = v.charCodeAt(j);
      h1 = Math.imul(h1 ^ ch, 0x01000193);
      h2 = Math.imul(h2 ^ ch, 0x5bd1e995);
      h2 ^= h2 >>> 15;
    }
    // Field separator (not a char code a string can hold beyond 0xffff).
    h1 = Math.imul(h1 ^ 0x10000, 0x01000193);
    h2 = Math.imul(h2 ^ 0x10001, 0x5bd1e995);
    h2 ^= h2 >>> 13;
  }
  return (h1 >>> 0) * 0x200000 + ((h2 >>> 0) & 0x1fffff);
}

/**
 * Rows that share the same key with another row. `partsOf` gives the fields that make up the key (null = skip
 * the row). Fingerprints find the candidates in one pass without building a string per row; only rows whose
 * fingerprint repeats get an exact string key, so a fingerprint collision can never report a false duplicate.
 */
function* duplicates(id: CheckId, rows: RowItem[], partsOf: (r: RowItem) => readonly string[] | null, label: string): Generator<void, CheckResult> {
  const hashes = new Float64Array(rows.length);
  for (let k = 0; k < rows.length; k++) {
    if ((k & PAUSE) === PAUSE) yield;
    const p = partsOf(rows[k]);
    hashes[k] = p === null ? NaN : fieldsHash(p);
  }
  // Fingerprints seen more than once: sort a copy (NaN sorts last) and scan neighbours.
  const sorted = hashes.slice().sort();
  const repeated = new Set<number>();
  for (let k = 1; k < sorted.length; k++) {
    const h = sorted[k];
    if (h !== h) break;
    if (h === sorted[k - 1]) repeated.add(h);
  }
  const b = new Builder(id);
  if (repeated.size === 0) return b.done({ groups: 0 });

  const counts = new Map<string, number>();
  const candidates: { row: RowItem; key: string }[] = [];
  for (let k = 0; k < rows.length; k++) {
    if ((k & PAUSE) === PAUSE) yield;
    if (!repeated.has(hashes[k])) continue;
    const key = partsOf(rows[k])!.join('\u0000');
    candidates.push({ row: rows[k], key });
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let groups = 0;
  for (const n of counts.values()) if (n > 1) groups++;
  for (const { row, key } of candidates) {
    if ((counts.get(key) ?? 0) < 2) continue;
    b.add(row.i, -1, 'all', label, null, short(key.split('\u0000').join(' · '), 40));
  }
  const res = b.done({ groups });
  // Count extra copies, not every member of a group.
  res.count = res.rowCount - groups;
  return res;
}

export interface CheckInput {
  rows: RowItem[];
  cols: ColumnInfo[];
  expectedFields: number;
  /** Columns that together identify a row (duplicate keys check); empty = skip. */
  keyCols: number[];
}

/** Runs every check over the data rows, at once (tests, small files). */
export function runChecks(input: CheckInput): CheckResult[] {
  const job = checksJob(input);
  for (;;) {
    const r = job.next();
    if (r.done) return r.value;
  }
}

/** Lets the browser handle input and paint between slices (no 4 ms setTimeout clamp). */
const nextTask = (() => {
  const queue: (() => void)[] = [];
  let ch: MessageChannel | null = null;
  return (fn: () => void) => {
    if (!ch) {
      ch = new MessageChannel();
      ch.port1.onmessage = () => queue.shift()?.();
    }
    queue.push(fn);
    ch.port2.postMessage(0);
  };
})();

/**
 * Runs the checks in slices of about `budgetMs`, so the grid stays responsive on large files. Calls `onDone` with
 * the results unless cancelled first (call the returned function, e.g. when the data changes again).
 */
export function runChecksSliced(input: CheckInput, onDone: (results: CheckResult[]) => void, budgetMs = 12): () => void {
  const job = checksJob(input);
  let cancelled = false;
  const step = () => {
    if (cancelled) return;
    const t = performance.now();
    for (;;) {
      const r = job.next();
      if (r.done) return onDone(r.value);
      if (performance.now() - t > budgetMs) break;
    }
    nextTask(step);
  };
  nextTask(step);
  return () => {
    cancelled = true;
  };
}

/** Rows between chances to pause (a power of two minus one, for a cheap mask test). */
const PAUSE = 1023;

/** Every check over the data rows, pausing (yield) every PAUSE + 1 rows. One pass for the cell checks. */
function* checksJob({ rows, cols, expectedFields, keyCols }: CheckInput): Generator<void, CheckResult[]> {
  const ncols = cols.length;
  const name = (c: number) => cols[c]?.name ?? `Column ${c + 1}`;
  const isEmpty = (r: RowItem) => r.c.every((v) => v === '');

  const ragged = new Builder('ragged');
  const empty = new Builder('emptyRows');
  const spaces = new Builder('spaces');
  const excel = new Builder('excel');
  const formula = new Builder('formula');
  const blanks = new Array<number>(ncols).fill(0);
  // Per column: filled cells, and how many read as numbers / dates (for the type check, over every row).
  const filled = new Array<number>(ncols).fill(0);
  const nums = new Array<number>(ncols).fill(0);
  const dates = new Array<number>(ncols).fill(0);
  let nonEmptyRows = 0;

  for (let k = 0; k < rows.length; k++) {
    if ((k & PAUSE) === PAUSE) yield;
    const row = rows[k];
    const f = row.c;
    if (isEmpty(row)) {
      empty.add(row.i, -1, 'all', 'Empty rows', null);
      continue;
    }
    nonEmptyRows++;
    if (f.length !== expectedFields) ragged.add(row.i, -1, `n${f.length}`, `${f.length} field${f.length === 1 ? '' : 's'} (expected ${expectedFields})`, null);
    for (let c = 0; c < ncols; c++) {
      const v = f[c] ?? '';
      if (v === '') {
        blanks[c]++;
        continue;
      }
      const col = cols[c];
      if (isSpace(v.charCodeAt(0)) || isSpace(v.charCodeAt(v.length - 1))) {
        if (v.trim() === '') {
          blanks[c]++;
          continue;
        }
        spaces.add(row.i, c, `c${c}`, name(c), c, JSON.stringify(short(v, 20)));
      }
      filled[c]++;
      let isDate = false;
      if (parseNumber(v) !== null) nums[c]++;
      else if (parseDate(v) !== null) {
        dates[c]++;
        isDate = true;
      }
      const risk = excelRisk(v, col.type, isDate);
      if (risk) excel.add(row.i, c, `${risk}:${c}`, `${EXCEL_KINDS[risk]} · ${name(c)}`, c, short(v));
      if (looksLikeFormula(v)) formula.add(row.i, c, `c${c}`, name(c), c, short(v));
    }
  }

  // A column that is mostly (≥ 80%) numbers or dates: flag the values that are not.
  const mismatch = new Builder('mismatch');
  const expected = cols.map((_, c): 'number' | 'date' | 'boolean' | null => {
    const n = filled[c];
    if (n < 5) return null;
    if (nums[c] >= n * 0.8 && nums[c] < n) return 'number';
    if (dates[c] >= n * 0.8 && dates[c] < n) return 'date';
    return cols[c].type === 'boolean' ? 'boolean' : null;
  });
  if (expected.some(Boolean)) {
    for (let k = 0; k < rows.length; k++) {
      if ((k & PAUSE) === PAUSE) yield;
      const row = rows[k];
      for (let c = 0; c < ncols; c++) {
        const t = expected[c];
        const v = row.c[c] ?? '';
        if (!t || v.trim() === '' || !typeMismatch(v, t)) continue;
        mismatch.add(row.i, c, `c${c}`, `${name(c)} (${t === 'boolean' ? 'yes/no' : t})`, c, short(v));
      }
    }
  }

  const missing = new Builder('missing');
  const mostlyFilled = blanks.map((n) => nonEmptyRows >= 10 && n > 0 && n <= nonEmptyRows * 0.1);
  if (mostlyFilled.some(Boolean)) {
    for (let k = 0; k < rows.length; k++) {
      if ((k & PAUSE) === PAUSE) yield;
      const row = rows[k];
      if (isEmpty(row)) continue;
      for (let c = 0; c < ncols; c++) {
        if (mostlyFilled[c] && (row.c[c] ?? '').trim() === '') missing.add(row.i, c, `c${c}`, name(c), c);
      }
    }
  }

  const dupRows = yield* duplicates('dupRows', rows, (r) => (isEmpty(r) ? null : r.c), 'Identical rows');
  const keys = keyCols.filter((c) => c >= 0 && c < ncols);
  const dupKeys = keys.length
    ? yield* duplicates(
        'dupKeys',
        rows,
        (r) => {
          const parts = keys.map((c) => r.c[c] ?? '');
          return parts.every((p) => p.trim() === '') ? null : parts;
        },
        'Repeated keys',
      )
    : new Builder('dupKeys').done({ groups: 0 });

  return [ragged.done(), empty.done(), dupRows, dupKeys, missing.done(), mismatch.done(), spaces.done(), excel.done(), formula.done()];
}

/** Record indices with a hit for the check (or one of its parts), in file order. */
export function rowsFor(res: CheckResult, part?: string): number[] {
  const out: number[] = [];
  for (const [r, list] of res.hits) if (!part || list.some((h) => h.part === part)) out.push(r);
  return out.sort((a, b) => a - b);
}

/** Is this cell (or its whole row) flagged by the check / part? */
export function isHit(res: CheckResult, r: number, c: number, part?: string): boolean {
  const list = res.hits.get(r);
  if (!list) return false;
  return list.some((h) => (h.col === c || h.col === -1) && (!part || h.part === part));
}
