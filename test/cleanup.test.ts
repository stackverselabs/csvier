import { describe, expect, it } from 'vitest';
import { DEFAULT_CLEANUP, planCleanup, splitValue, titleCase, type CleanupContext, type CleanupOptions } from '../webview/src/csv/cleanup';

// header + 5 data rows
const records = [
  ['name', 'city', 'tags', 'amount'],
  ['  Alice  Tan ', 'singapore', 'a, b', '10'],
  ['Bob', '', 'c', '20'],
  ['carol ong', 'JAKARTA', 'd, e, f', ''],
  ['', '', '', ''],
  ['Bob', ' ', 'c', '20'],
];
const ctx = (over: Partial<CleanupContext> = {}): CleanupContext => ({
  records: records.map((r) => [...r]),
  headerRow: 0,
  rows: [1, 2, 3, 4, 5],
  shown: [1, 2, 3, 4, 5],
  names: records[0],
  ...over,
});
const opts = (o: Partial<CleanupOptions>): CleanupOptions => ({ ...DEFAULT_CLEANUP, ...o });

describe('value changes', () => {
  it('trims, and optionally squeezes inner spaces', () => {
    const p = planCleanup(opts({ kind: 'trim', cols: [0, 1] }), ctx());
    expect(p.kind).toBe('cells');
    if (p.kind !== 'cells') return;
    expect(p.cells).toBe(2); // "  Alice  Tan " and " "
    expect(p.changes.get(1)![0]).toBe('Alice  Tan');
    expect(p.changes.get(5)![1]).toBe('');
    const q = planCleanup(opts({ kind: 'trim', cols: [0], inner: true }), ctx());
    expect(q.kind === 'cells' && q.changes.get(1)![0]).toBe('Alice Tan');
  });
  it('changes case', () => {
    const p = planCleanup(opts({ kind: 'case', cols: [1], caseTo: 'title' }), ctx());
    expect(p.kind === 'cells' && p.examples.map((e) => e.after)).toEqual(['Singapore', 'Jakarta']);
    expect(titleCase("o'neil mary-jane")).toBe("O'neil Mary-Jane");
  });
  it('only touches the shown rows when asked', () => {
    const p = planCleanup(opts({ kind: 'case', cols: [1], caseTo: 'upper', scope: 'shown' }), ctx({ shown: [2, 3] }));
    expect(p.kind).toBe('none'); // row 1 (singapore) is not shown; JAKARTA is already upper
  });
  it('fills blanks down and with a value', () => {
    const p = planCleanup(opts({ kind: 'fillDown', cols: [1] }), ctx());
    expect(p.kind === 'cells' && p.examples.map((e) => `${e.r}:${e.after}`)).toEqual(['2:singapore', '4:JAKARTA', '5:JAKARTA']);
    const q = planCleanup(opts({ kind: 'fillValue', cols: [3], value: '0' }), ctx());
    expect(q.kind === 'cells' && q.examples.map((e) => e.r)).toEqual([3, 4]);
    expect(planCleanup(opts({ kind: 'fillValue', cols: [3], value: '' }), ctx()).kind).toBe('none');
  });
  it('leaves the original records alone until applied', () => {
    const c = ctx();
    planCleanup(opts({ kind: 'trim', cols: [0] }), c);
    expect(c.records[1][0]).toBe('  Alice  Tan ');
  });
});

describe('rows', () => {
  it('removes empty rows', () => {
    const p = planCleanup(opts({ kind: 'removeEmpty' }), ctx());
    expect(p.kind === 'rows' && p.remove).toEqual([4]);
  });
  it('removes duplicates, keeping the first', () => {
    expect(planCleanup(opts({ kind: 'dedupe' }), ctx()).kind).toBe('none'); // rows 2 and 5 differ in city
    const p = planCleanup(opts({ kind: 'dedupe', cols: [0, 2] }), ctx());
    expect(p.kind === 'rows' && p.remove).toEqual([5]);
    const loose = planCleanup(opts({ kind: 'dedupe', loose: true }), ctx());
    expect(loose.kind === 'rows' && loose.remove).toEqual([5]);
  });
  it('deletes the shown rows or keeps only them', () => {
    expect(planCleanup(opts({ kind: 'deleteShown' }), ctx()).kind).toBe('none');
    const d = planCleanup(opts({ kind: 'deleteShown' }), ctx({ shown: [2, 5] }));
    expect(d.kind === 'rows' && d.remove).toEqual([2, 5]);
    const k = planCleanup(opts({ kind: 'keepShown' }), ctx({ shown: [2, 5] }));
    expect(k.kind === 'rows' && k.remove).toEqual([1, 3, 4]);
  });
});

describe('columns', () => {
  const apply = (o: Partial<CleanupOptions>) => {
    const p = planCleanup(opts(o), ctx());
    if (p.kind !== 'columns') throw new Error(p.kind === 'none' ? p.reason : p.kind);
    const fn = p.reshape();
    return { p, out: records.map((r, i) => fn([...r], i === 0)) };
  };
  it('splits a column into new columns next to it', () => {
    const { p, out } = apply({ kind: 'split', col: 2, sep: ',' });
    expect(out[0]).toEqual(['name', 'city', 'tags', 'tags 1', 'tags 2', 'tags 3', 'amount']);
    expect(out[3]).toEqual(['carol ong', 'JAKARTA', 'd, e, f', 'd', 'e', 'f', '']);
    expect(out[2]).toEqual(['Bob', '', 'c', 'c', '', '', '20']);
    expect(p.added).toBe(3);
    expect(p.redo.to(3)).toBe(6);
    expect(p.undo.to(6)).toBe(3);
    expect(p.undo.to(4)).toBeNull();
    expect(p.preview.head).toEqual(['tags', 'tags 1 (new)', 'tags 2 (new)', 'tags 3 (new)']);
  });
  it('can replace the column it splits, and split at a regex', () => {
    const { out } = apply({ kind: 'split', col: 2, sep: '\\s*,\\s*', regex: true, keep: false, trimParts: false });
    expect(out[3]).toEqual(['carol ong', 'JAKARTA', 'd', 'e', 'f', '']);
    expect(planCleanup(opts({ kind: 'split', col: 2, sep: '(', regex: true }), ctx()).kind).toBe('none');
    expect(planCleanup(opts({ kind: 'split', col: 0, sep: '|' }), ctx()).kind).toBe('none');
  });
  it('merges columns, skipping blanks', () => {
    const { out, p } = apply({ kind: 'merge', cols: [0, 1], sep: ' / ' });
    expect(out[0]).toEqual(['name', 'city', 'name + city', 'tags', 'amount']);
    expect(out[2][2]).toBe('Bob');
    expect(out[3][2]).toBe('carol ong / JAKARTA');
    expect(p.redo.to(2)).toBe(3);
    const replaced = apply({ kind: 'merge', cols: [0, 1], sep: ' ', keep: false, name: 'who' }).out;
    expect(replaced[0]).toEqual(['who', 'tags', 'amount']);
    expect(planCleanup(opts({ kind: 'merge', cols: [1] }), ctx()).kind).toBe('none');
  });
  it('adds a numbered column', () => {
    const { out, p } = apply({ kind: 'addId', col: 0, start: 100, name: '' });
    expect(out.map((r) => r[0])).toEqual(['ID', '100', '101', '102', '103', '104']);
    expect(p.redo.to(0)).toBe(1);
    // A fresh rewriter starts counting again.
    expect(p.reshape()(['x', 'y', 'z', 'w'], false)[0]).toBe('100');
  });
  it('keeps short rows short (no new empty fields at the end)', () => {
    const p = planCleanup(opts({ kind: 'split', col: 2, sep: ',' }), ctx({ names: [...records[0], 'Column 5'] }));
    if (p.kind !== 'columns') throw new Error();
    expect(p.reshape()(['a', 'b', 'x,y', 'd'], false)).toEqual(['a', 'b', 'x,y', 'x', 'y', '', 'd']);
    const q = planCleanup(opts({ kind: 'addId', col: 5 }), ctx({ names: [...records[0], 'Column 5'] }));
    if (q.kind !== 'columns') throw new Error();
    expect(q.reshape()(['a', 'b', 'c', 'd'], false)).toEqual(['a', 'b', 'c', 'd', '', '1']);
  });
  it('keeps extra fields of ragged rows at the end', () => {
    const p = planCleanup(opts({ kind: 'addId', col: 4 }), ctx());
    if (p.kind !== 'columns') throw new Error();
    expect(p.reshape()(['a', 'b', 'c', 'd', 'extra'], false)).toEqual(['a', 'b', 'c', 'd', '1', 'extra']);
  });
});

describe('splitValue', () => {
  it('keeps the rest together past the limit', () => {
    expect(splitValue('a,b,c,d', ',', false, 3)).toEqual(['a', 'b', 'c,d']);
    expect(splitValue('a1b22c', '\\d+', true)).toEqual(['a', 'b', 'c']);
    expect(splitValue('', ',', false)).toEqual(['']);
  });
});
