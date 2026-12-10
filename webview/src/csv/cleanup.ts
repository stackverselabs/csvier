/**
 * Cleanup commands: each one is planned first (what changes, with a preview), then applied by the caller as one
 * edit, so one undo step. Three kinds of plan: cell values change in place, columns are added/removed (every row
 * is rewritten), or rows are deleted.
 */

export type CleanupKind =
  | 'trim'
  | 'case'
  | 'fillDown'
  | 'fillValue'
  | 'split'
  | 'merge'
  | 'addId'
  | 'dedupe'
  | 'removeEmpty'
  | 'deleteShown'
  | 'keepShown';

export type CaseTo = 'upper' | 'lower' | 'title';

export interface CleanupOptions {
  kind: CleanupKind;
  /** Columns for value changes, merge and duplicate keys, in file order ([] for dedupe = the whole row). */
  cols: number[];
  /** Value changes: every data row, or only the rows the filters show. */
  scope: 'all' | 'shown';
  /** Trim: also turn runs of spaces inside the value into one space. */
  inner: boolean;
  caseTo: CaseTo;
  /** Fill blank cells with this value. */
  value: string;
  /** Split: the column. Add ID: where the new column goes (0 = first). */
  col: number;
  /** Split / merge separator. */
  sep: string;
  /** Split at a regular expression. */
  regex: boolean;
  /** Split: trim spaces around each part. */
  trimParts: boolean;
  /** Split / merge: keep the original column(s). */
  keep: boolean;
  /** Merge: leave blank values out (no doubled separators). */
  skipBlanks: boolean;
  /** Merge / add ID: the new column's header. */
  name: string;
  /** Add ID: first number. */
  start: number;
  /** Duplicates: ignore case and spaces around values. */
  loose: boolean;
}

export const DEFAULT_CLEANUP: CleanupOptions = {
  kind: 'trim',
  cols: [],
  scope: 'all',
  inner: false,
  caseTo: 'upper',
  value: '',
  col: 0,
  sep: ',',
  regex: false,
  trimParts: true,
  keep: true,
  skipBlanks: true,
  name: '',
  start: 1,
  loose: false,
};

export interface CleanupContext {
  records: string[][];
  /** The header record, or -1. */
  headerRow: number;
  /** Data records, in file order. */
  rows: number[];
  /** Data records the filters show, in file order. */
  shown: number[];
  names: string[];
}

export interface CellChange {
  r: number;
  c: number;
  before: string;
  after: string;
}

/** Same shape as the grid's column remap: `to` maps an old column to its new place (null = gone). */
export interface ColumnMove {
  to: (old: number) => number | null;
  count: number;
  order: 'keep';
}

export type CleanupPlan =
  | { kind: 'cells'; changes: Map<number, string[]>; cells: number; examples: CellChange[] }
  | {
      kind: 'columns';
      /** New column → old column (null = new). */
      layout: (number | null)[];
      /** A fresh row rewriter for the whole file (it numbers rows as it goes). */
      reshape: () => (fields: string[], isHeader: boolean) => string[];
      redo: ColumnMove;
      undo: ColumnMove;
      added: number;
      removed: number;
      preview: { head: string[]; rows: string[][] };
    }
  | { kind: 'rows'; remove: number[]; examples: number[] }
  | { kind: 'none'; reason: string };

const EXAMPLES = 8;
const PREVIEW_ROWS = 6;
const MAX_PARTS = 20;

const blank = (v: string) => v.trim() === '';

export function titleCase(v: string): string {
  return v.toLowerCase().replace(/(^|[^\p{L}\p{N}'’])(\p{L})/gu, (_m, a: string, b: string) => a + b.toUpperCase());
}

/** Splits at a separator or regex, keeping text past the last allowed part together (exactly as written). */
export function splitValue(v: string, sep: string, regex: boolean, max = MAX_PARTS): string[] {
  if (v === '' || sep === '') return [v];
  const cuts: [number, number][] = [];
  if (regex) {
    let re: RegExp;
    try {
      re = new RegExp(sep, 'g');
    } catch {
      return [v];
    }
    for (const m of v.matchAll(re)) {
      if (m[0] === '') continue;
      cuts.push([m.index!, m.index! + m[0].length]);
      if (cuts.length === max - 1) break;
    }
  } else {
    let at = v.indexOf(sep);
    while (at !== -1 && cuts.length < max - 1) {
      cuts.push([at, at + sep.length]);
      at = v.indexOf(sep, at + sep.length);
    }
  }
  const parts: string[] = [];
  let from = 0;
  for (const [a, b] of cuts) {
    parts.push(v.slice(from, a));
    from = b;
  }
  parts.push(v.slice(from));
  return parts;
}

function cellValue(o: CleanupOptions, v: string): string {
  switch (o.kind) {
    case 'trim': {
      const t = v.trim();
      return o.inner ? t.replace(/[ \t ]{2,}| /g, ' ') : t;
    }
    case 'case':
      return o.caseTo === 'upper' ? v.toUpperCase() : o.caseTo === 'lower' ? v.toLowerCase() : titleCase(v);
    case 'fillValue':
      return blank(v) ? o.value : v;
    default:
      return v;
  }
}

function planCells(o: CleanupOptions, ctx: CleanupContext): CleanupPlan {
  if (!o.cols.length) return { kind: 'none', reason: 'Choose at least one column.' };
  if (o.kind === 'fillValue' && o.value === '') return { kind: 'none', reason: 'Type the value to put in blank cells.' };
  const rows = o.scope === 'shown' ? ctx.shown : ctx.rows;
  const changes = new Map<number, string[]>();
  const examples: CellChange[] = [];
  let cells = 0;
  const set = (r: number, c: number, before: string, after: string) => {
    let rec = changes.get(r);
    if (!rec) {
      rec = [...ctx.records[r]];
      changes.set(r, rec);
    }
    while (rec.length <= c) rec.push('');
    rec[c] = after;
    cells++;
    if (examples.length < EXAMPLES) examples.push({ r, c, before, after });
  };
  if (o.kind === 'fillDown') {
    for (const c of o.cols) {
      let last = '';
      for (const r of rows) {
        const v = ctx.records[r][c] ?? '';
        if (!blank(v)) last = v;
        else if (last !== '' && v !== last) set(r, c, v, last);
      }
    }
  } else {
    for (const r of rows) {
      const rec = ctx.records[r];
      for (const c of o.cols) {
        const v = rec[c] ?? '';
        if (c >= rec.length && o.kind !== 'fillValue') continue;
        const next = cellValue(o, v);
        if (next !== v) set(r, c, v, next);
      }
    }
  }
  if (!cells) return { kind: 'none', reason: 'Nothing to change: every value is already like that.' };
  examples.sort((a, b) => a.r - b.r || a.c - b.c);
  return { kind: 'cells', changes, cells, examples };
}

function planRows(o: CleanupOptions, ctx: CleanupContext): CleanupPlan {
  let remove: number[] = [];
  if (o.kind === 'removeEmpty') {
    remove = ctx.rows.filter((r) => ctx.records[r].every(blank));
    if (!remove.length) return { kind: 'none', reason: 'There are no empty rows.' };
  } else if (o.kind === 'dedupe') {
    const seen = new Set<string>();
    const norm = o.loose ? (v: string) => v.trim().toLowerCase() : (v: string) => v;
    for (const r of ctx.rows) {
      const rec = ctx.records[r];
      if (rec.every(blank)) continue; // empty rows: "Remove empty rows"
      const key = (o.cols.length ? o.cols.map((c) => rec[c] ?? '') : rec).map(norm).join('\u0000');
      if (seen.has(key)) remove.push(r);
      else seen.add(key);
    }
    if (!remove.length) return { kind: 'none', reason: o.cols.length ? 'No two rows share these values.' : 'There are no duplicate rows.' };
  } else {
    if (ctx.shown.length === ctx.rows.length) return { kind: 'none', reason: 'Every row is shown: filter or search first.' };
    if (o.kind === 'deleteShown') remove = ctx.shown;
    else {
      const keep = new Set(ctx.shown);
      remove = ctx.rows.filter((r) => !keep.has(r));
    }
    if (!remove.length) return { kind: 'none', reason: 'No rows to delete.' };
  }
  return { kind: 'rows', remove, examples: remove.slice(0, EXAMPLES) };
}

function planColumns(o: CleanupOptions, ctx: CleanupContext): CleanupPlan {
  const n = ctx.names.length;
  const layout: (number | null)[] = [];
  let newNames: string[];
  let values: (fields: string[]) => string[];
  let numbered = false;
  let show: number[]; // old columns to show next to the new ones in the preview
  if (o.kind === 'split') {
    const c = o.col;
    if (c < 0 || c >= n) return { kind: 'none', reason: 'Choose the column to split.' };
    if (o.sep === '') return { kind: 'none', reason: 'Type the separator to split at.' };
    if (o.regex) {
      try {
        new RegExp(o.sep);
      } catch (e) {
        return { kind: 'none', reason: `Not a valid regular expression: ${(e as Error).message}` };
      }
    }
    const split = (v: string) => {
      const parts = splitValue(v, o.sep, o.regex);
      return o.trimParts ? parts.map((p) => p.trim()) : parts;
    };
    let k = 1;
    for (const r of ctx.rows) k = Math.max(k, split(ctx.records[r][c] ?? '').length);
    if (k < 2) return { kind: 'none', reason: 'No value contains the separator.' };
    for (let i = 0; i < n; i++) {
      if (i !== c || o.keep) layout.push(i);
      if (i === c) for (let j = 0; j < k; j++) layout.push(null);
    }
    newNames = Array.from({ length: k }, (_, j) => `${ctx.names[c]} ${j + 1}`);
    values = (f) => {
      const parts = split(f[c] ?? '');
      return Array.from({ length: k }, (_, j) => parts[j] ?? '');
    };
    show = [c];
  } else if (o.kind === 'merge') {
    const cols = [...new Set(o.cols)].filter((c) => c >= 0 && c < n).sort((a, b) => a - b);
    if (cols.length < 2) return { kind: 'none', reason: 'Choose two or more columns to merge.' };
    const set = new Set(cols);
    const last = cols[cols.length - 1];
    for (let i = 0; i < n; i++) {
      if (o.keep || !set.has(i)) layout.push(i);
      else if (i === cols[0]) layout.push(null);
      if (o.keep && i === last) layout.push(null);
    }
    newNames = [o.name.trim() || cols.map((c) => ctx.names[c]).join(' + ')];
    values = (f) => [
      cols
        .map((c) => f[c] ?? '')
        .filter((v) => !o.skipBlanks || !blank(v))
        .join(o.sep),
    ];
    show = cols;
  } else {
    const at = Math.max(0, Math.min(n, o.col));
    for (let i = 0; i <= n; i++) {
      if (i === at) layout.push(null);
      if (i < n) layout.push(i);
    }
    newNames = [o.name.trim() || 'ID'];
    numbered = true;
    values = () => [];
    show = at < n ? [at] : n ? [n - 1] : [];
  }

  const reshape = () => {
    let no = o.start;
    return (f: string[], isHeader: boolean): string[] => {
      const add = isHeader ? newNames : numbered ? [String(no++)] : values(f);
      let k = 0;
      const out = layout.map((old) => (old === null ? (add[k++] ?? '') : (f[old] ?? '')));
      // A short (ragged) row stays short: fields it never had are only filled in where a new column follows.
      let end = out.length;
      while (end > 0 && (layout[end - 1] ?? -1) >= f.length) end--;
      out.length = end;
      if (f.length > n) out.push(...f.slice(n));
      return out;
    };
  };

  const pos = new Map<number, number>();
  layout.forEach((old, j) => old !== null && pos.set(old, j));
  const added = layout.filter((x) => x === null).length;
  const removed = n - pos.size;

  // Preview: the source columns (as they were) and the new ones, for the first rows.
  const fn = reshape();
  const newCols = layout.flatMap((old, j) => (old === null ? [j] : []));
  const head = [...show.map((c) => ctx.names[c]), ...newNames.map((nm) => `${nm} (new)`)];
  const rows = ctx.rows.slice(0, PREVIEW_ROWS).map((r) => {
    const rec = ctx.records[r];
    const out = fn([...rec], false);
    return [...show.map((c) => rec[c] ?? ''), ...newCols.map((j) => out[j])];
  });

  return {
    kind: 'columns',
    layout,
    reshape,
    redo: { to: (i) => pos.get(i) ?? null, count: layout.length, order: 'keep' },
    undo: { to: (j) => layout[j] ?? null, count: n, order: 'keep' },
    added,
    removed,
    preview: { head, rows },
  };
}

export function planCleanup(o: CleanupOptions, ctx: CleanupContext): CleanupPlan {
  switch (o.kind) {
    case 'trim':
    case 'case':
    case 'fillDown':
    case 'fillValue':
      return planCells(o, ctx);
    case 'split':
    case 'merge':
    case 'addId':
      return planColumns(o, ctx);
    default:
      return planRows(o, ctx);
  }
}
