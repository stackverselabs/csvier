import { describe, expect, it } from 'vitest';
import { reorderFields } from '../webview/src/csv/reorder';
import { CsvModel } from '../webview/src/csv/model';

describe('reorderFields', () => {
  it('moves fields to the new order', () => {
    expect(reorderFields(['a', 'b', 'c'], [1, 0, 2])).toEqual(['b', 'a', 'c']);
    expect(reorderFields(['a', 'b', 'c'], [2, 0, 1])).toEqual(['c', 'a', 'b']);
  });
  it('keeps extra fields at the end of a long row', () => {
    expect(reorderFields(['a', 'b', 'c', 'extra'], [1, 0, 2])).toEqual(['b', 'a', 'c', 'extra']);
  });
  it('keeps the field count of a short row', () => {
    // Missing third field: moving column 3 to the front leaves the row with 2 fields.
    expect(reorderFields(['a', 'b'], [2, 0, 1])).toEqual(['', 'a', 'b']);
    expect(reorderFields(['a', 'b'], [1, 0, 2])).toEqual(['b', 'a']);
  });
  it('returns null when nothing changes', () => {
    expect(reorderFields(['', '', ''], [2, 1, 0])).toBeNull();
    expect(reorderFields(['x', 'x'], [1, 0])).toBeNull();
  });
});

describe('moving a column in a file', () => {
  it('rewrites every row in one set of edits and keeps quoting', () => {
    const m = CsvModel.fromText('id,name,note\n1,"Tan, Ah Kow",hi\n2,Bob,"multi\nline"\n');
    const changes = new Map<number, string[]>();
    m.records.forEach((f, r) => {
      const next = reorderFields(f, [1, 0, 2]);
      if (next) changes.set(r, next);
    });
    m.replaceRecords(changes);
    expect(m.text).toBe('name,id,note\n"Tan, Ah Kow",1,hi\nBob,2,"multi\nline"\n');
  });
});
