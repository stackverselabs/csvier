import { parseCsv } from './parser';
import { detectDialect, type Dialect, type DialectOverride } from './dialect';
import { recordAt } from './fields';
import { serializeAll, serializeRecord } from './serialize';

/** A replacement of text[start, end) with `text`, in offsets of the pre-edit document. */
export interface TextEdit {
  start: number;
  end: number;
  text: string;
}

/** Applies non-overlapping edits in O(n). */
export function applyEdits(text: string, edits: TextEdit[]): string {
  const sorted = [...edits].sort((a, b) => a.start - b.start);
  const parts: string[] = [];
  let pos = 0;
  for (const e of sorted) {
    parts.push(text.slice(pos, e.start), e.text);
    pos = e.end;
  }
  parts.push(text.slice(pos));
  return parts.join('');
}

/** Length of the common start of two strings (compares 16K blocks natively first). */
export function commonPrefix(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  const B = 1 << 14;
  let i = 0;
  while (i + B <= n && a.slice(i, i + B) === b.slice(i, i + B)) i += B;
  while (i < n && a.charCodeAt(i) === b.charCodeAt(i)) i++;
  return i;
}

/** Length of the common end of two strings, at most `max`. */
export function commonSuffix(a: string, b: string, max: number): number {
  const B = 1 << 14;
  const la = a.length;
  const lb = b.length;
  let k = 0;
  while (k + B <= max && a.slice(la - k - B, la - k) === b.slice(lb - k - B, lb - k)) k += B;
  while (k < max && a.charCodeAt(la - k - 1) === b.charCodeAt(lb - k - 1)) k++;
  return k;
}

/** Below this many records a full parse is as quick as working out what changed. */
const INCREMENTAL_MIN_RECORDS = 1000;

/** Beyond this many changed records, emit one merged edit instead of thousands of tiny ones. */
const MERGE_THRESHOLD = 2000;

/**
 * Holds the document text and its parsed records and offsets.
 * Every mutation returns the TextEdits to send to VS Code and also updates
 * this model, so the webview and the document stay in sync without a round trip.
 */
export class CsvModel {
  text: string;
  dialect: Dialect;
  records: string[][] = [];
  starts: number[] = [];
  ends: number[] = [];
  parseMs = 0;

  constructor(text: string, dialect: Dialect) {
    this.text = text;
    this.dialect = dialect;
    this.reparse();
  }

  static fromText(text: string, fileName?: string, override: DialectOverride = {}): CsvModel {
    return new CsvModel(text, detectDialect(text, fileName, override));
  }

  /**
   * A model for a new version of `prev`'s document (undo, redo, an edit made in File view): re-parses only the
   * records around the part of the text that changed. `prev` must not be used afterwards (its arrays are reused).
   */
  static fromNewText(prev: CsvModel | null, text: string, fileName?: string, override: DialectOverride = {}): CsvModel {
    const dialect = detectDialect(text, fileName, override);
    if (!prev || prev.records.length < INCREMENTAL_MIN_RECORDS || prev.dialect.delimiter !== dialect.delimiter || prev.dialect.quote !== dialect.quote) {
      return new CsvModel(text, dialect);
    }
    const t0 = performance.now();
    const old = prev.text;
    const p = commonPrefix(old, text);
    const s = commonSuffix(old, text, Math.min(old.length, text.length) - p);
    const m = Object.create(CsvModel.prototype) as CsvModel;
    m.text = text;
    m.dialect = dialect;
    m.records = prev.records;
    m.starts = prev.starts;
    m.ends = prev.ends;
    m.reparseChanged(old.length, p, s);
    m.parseMs = performance.now() - t0;
    return m;
  }

  /**
   * After the text changed (it was `oldLength` long; its first `same` and last `sameEnd` characters are unchanged),
   * re-parses from the record before the change until a record boundary in the unchanged end that was also a
   * boundary before; records after it are kept, with their offsets shifted.
   */
  private reparseChanged(oldLength: number, same: number, sameEnd: number): void {
    const n = this.records.length;
    const text = this.text;
    if (n < INCREMENTAL_MIN_RECORDS) return this.reparse();
    const delta = text.length - oldLength;
    const changeEnd = text.length - sameEnd;
    // One record back: a change at the start of a record can join it to the previous one (a deleted line break).
    const r0 = Math.max(0, recordAt(this.starts, same) - 1);
    const oldStarts = this.starts;
    let r1 = n;
    const res = parseCsv(text, this.dialect.delimiter, this.dialect.quote, Infinity, oldStarts[r0], (q) => {
      if (q < changeEnd) return false;
      const was = q - delta;
      const r = recordAt(oldStarts, was);
      if (r < r0 || oldStarts[r] !== was) return false;
      r1 = r;
      return true;
    });
    const spliceIn = <T>(arr: T[], items: T[]) => {
      if (items.length < 10000) arr.splice(r0, r1 - r0, ...items);
      else {
        const tail = arr.slice(r1);
        arr.length = r0;
        for (const x of items) arr.push(x);
        for (const x of tail) arr.push(x);
      }
    };
    spliceIn(this.records, res.records);
    spliceIn(this.starts, res.starts);
    spliceIn(this.ends, res.ends);
    if (delta !== 0) {
      for (let r = r0 + res.records.length; r < this.starts.length; r++) {
        this.starts[r] += delta;
        this.ends[r] += delta;
      }
    }
  }

  /** Applies edits to the text and re-parses the part they touched. */
  private applyAndReparse(edits: TextEdit[]): void {
    const oldLength = this.text.length;
    let lo = Infinity;
    let hi = -Infinity;
    for (const e of edits) {
      if (e.start < lo) lo = e.start;
      if (e.end > hi) hi = e.end;
    }
    this.setText(applyEdits(this.text, edits));
    if (!edits.length) return;
    this.reparseChanged(oldLength, lo, oldLength - hi);
  }

  reparse(): void {
    const t0 = performance.now();
    const r = parseCsv(this.text, this.dialect.delimiter, this.dialect.quote);
    this.records = r.records;
    this.starts = r.starts;
    this.ends = r.ends;
    this.parseMs = performance.now() - t0;
  }

  private setText(text: string): void {
    this.text = text;
    this.dialect.trailingNewline = /(\r\n|\n|\r)$/.test(text);
  }

  /**
   * Replaces whole records, rewriting only the changed rows. Untouched rows
   * keep their exact original bytes (quoting, spacing).
   */
  replaceRecords(changes: Map<number, string[]>): TextEdit[] {
    if (changes.size === 0) return [];
    const idx = [...changes.keys()].sort((a, b) => a - b);
    const ser = (r: number) => serializeRecord(changes.get(r)!, this.dialect);
    const edits = this.replaceEdits(changes, idx);

    // Fast local update: shift offsets instead of reparsing.
    let delta = 0;
    let k = 0;
    const n = this.records.length;
    const newLen = new Map<number, number>();
    for (const r of idx) newLen.set(r, ser(r).length);
    for (let r = idx[0]; r < n; r++) {
      this.starts[r] += delta;
      if (k < idx.length && idx[k] === r) {
        const oldLen = this.ends[r] - (this.starts[r] - delta);
        const len = newLen.get(r)!;
        this.records[r] = changes.get(r)!;
        this.ends[r] = this.starts[r] + len;
        delta += len - oldLen;
        k++;
      } else {
        this.ends[r] += delta;
      }
    }
    this.setText(applyEdits(this.text, edits));
    return edits;
  }

  /** Edits (against the current text) that rewrite the changed records. */
  private replaceEdits(changes: Map<number, string[]>, idx: number[]): TextEdit[] {
    const ser = (r: number) => serializeRecord(changes.get(r)!, this.dialect);
    if (idx.length > MERGE_THRESHOLD) {
      // One edit spanning first..last changed record; unchanged rows in between are copied verbatim.
      const first = idx[0];
      const last = idx[idx.length - 1];
      const parts: string[] = [];
      for (let r = first; r <= last; r++) {
        if (changes.has(r)) parts.push(ser(r));
        else parts.push(this.text.slice(this.starts[r], this.ends[r]));
        if (r < last) parts.push(this.text.slice(this.ends[r], this.starts[r + 1]));
      }
      return [{ start: this.starts[first], end: this.ends[last], text: parts.join('') }];
    }
    return idx.map((r) => ({ start: this.starts[r], end: this.ends[r], text: ser(r) }));
  }

  /**
   * Rewrites changed records and appends new rows at the end of the file, as
   * one set of non-overlapping edits (one undo step). Used by paste.
   */
  patchRows(changes: Map<number, string[]>, append: string[][]): TextEdit[] {
    if (append.length === 0) return this.replaceRecords(changes);
    const n = this.records.length;
    const { eol } = this.dialect;
    const tail = append.map((r) => serializeRecord(r, this.dialect)).join(eol);
    let edits: TextEdit[];
    if (n === 0) {
      edits = [{ start: 0, end: this.text.length, text: serializeAll(append, { ...this.dialect, trailingNewline: true }) }];
    } else {
      const idx = [...changes.keys()].filter((r) => r >= 0 && r < n).sort((a, b) => a - b);
      edits = this.replaceEdits(changes, idx);
      const at = this.ends[n - 1];
      // If an edit already ends at the last record, extend it instead of adding a touching insert.
      const last = edits.find((e) => e.end === at);
      if (last) last.text += eol + tail;
      else edits.push({ start: at, end: at, text: eol + tail });
    }
    this.applyAndReparse(edits);
    return edits;
  }

  setCell(r: number, c: number, value: string): TextEdit[] {
    const fields = [...(this.records[r] ?? [])];
    while (fields.length <= c) fields.push('');
    fields[c] = value;
    return this.replaceRecords(new Map([[r, fields]]));
  }

  /** Inserts rows after record `after` (-1 = at the very beginning). */
  insertRecords(after: number, rows: string[][]): TextEdit[] {
    const { eol } = this.dialect;
    const body = rows.map((r) => serializeRecord(r, this.dialect)).join(eol);
    let edit: TextEdit;
    if (this.records.length === 0) {
      edit = { start: 0, end: this.text.length, text: serializeAll(rows, { ...this.dialect, trailingNewline: true }) };
    } else if (after < 0) {
      edit = { start: 0, end: 0, text: body + eol };
    } else {
      const at = this.ends[Math.min(after, this.records.length - 1)];
      edit = { start: at, end: at, text: eol + body };
    }
    this.applyAndReparse([edit]);
    return [edit];
  }

  /** Deletes records, merging contiguous runs so line breaks stay consistent. */
  deleteRecords(indices: number[]): TextEdit[] {
    const n = this.records.length;
    const idx = [...new Set(indices)].filter((i) => i >= 0 && i < n).sort((a, b) => a - b);
    if (idx.length === 0) return [];
    const runs: [number, number][] = [];
    for (const i of idx) {
      const last = runs[runs.length - 1];
      if (last && last[1] === i - 1) last[1] = i;
      else runs.push([i, i]);
    }
    const edits: TextEdit[] = runs.map(([a, b]) => {
      if (b < n - 1) return { start: this.starts[a], end: this.starts[b + 1], text: '' };
      if (a > 0) return { start: this.ends[a - 1], end: this.ends[b], text: '' };
      return { start: 0, end: this.text.length, text: '' };
    });
    this.applyAndReparse(edits);
    return edits;
  }
}
