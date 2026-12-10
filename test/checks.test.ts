import { describe, expect, it } from 'vitest';
import { excelRisk, fieldsHash, isHit, looksLikeFormula, rowsFor, runChecks, runChecksSliced, suggestKeyColumn, type CheckId } from '../webview/src/checks';
import { inferColumns } from '../webview/src/csv/inferTypes';
import type { RowItem } from '../webview/src/view';

function setup(records: string[][], keyCols: number[] = []) {
  const header = records[0];
  const rows: RowItem[] = records.slice(1).map((c, k) => ({ i: k + 1, c }));
  const cols = inferColumns(records, 1, header.length, header);
  const results = runChecks({ rows, cols, expectedFields: header.length, keyCols });
  const get = (id: CheckId) => results.find((r) => r.id === id)!;
  return { cols, results, get };
}

describe('excelRisk', () => {
  it('flags values Excel converts', () => {
    expect(excelRisk('02210', 'text')).toBe('leadingZero');
    expect(excelRisk('007', 'number')).toBe('leadingZero');
    expect(excelRisk('123456789012', 'number')).toBe('longNumber');
    expect(excelRisk('0503E000', 'text')).toBe('eNotation');
    expect(excelRisk('503E10', 'text')).toBe('eNotation');
    expect(excelRisk('1.5e3', 'number')).toBeNull();
    expect(excelRisk('SEPT2', 'text')).toBe('date');
    expect(excelRisk('MARCH1', 'text')).toBe('date');
    expect(excelRisk('1-2', 'text')).toBe('date');
    expect(excelRisk('3-Jan', 'text')).toBe('date');
    expect(excelRisk('2024-03-05', 'text')).toBe('date');
  });
  it('leaves ordinary values alone', () => {
    for (const v of ['0', '0.5', '12345', 'hello', 'Septimus', 'Maybe 2']) expect(excelRisk(v, 'text')).toBeNull();
    expect(excelRisk('2024-03-05', 'date')).toBeNull();
  });
});

describe('looksLikeFormula', () => {
  it('flags text starting with = + - @ but not numbers', () => {
    for (const v of ['=SUM(A1)', '+65 9123 4567', '@user', '- item']) expect(looksLikeFormula(v)).toBe(true);
    for (const v of ['-5', '+3.2', 'a=b', '']) expect(looksLikeFormula(v)).toBe(false);
  });
});

describe('runChecks', () => {
  it('finds ragged, empty and duplicate rows', () => {
    const { get } = setup([
      ['id', 'name'],
      ['1', 'a'],
      ['2', 'b', 'extra'],
      ['', ''],
      ['1', 'a'],
      ['1', 'a'],
    ]);
    expect(get('ragged').rowCount).toBe(1);
    expect(get('ragged').parts[0].label).toBe('3 fields (expected 2)');
    expect(rowsFor(get('emptyRows'))).toEqual([3]);
    const dup = get('dupRows');
    expect(rowsFor(dup)).toEqual([1, 4, 5]);
    expect(dup.count).toBe(2); // extra copies
    expect(dup.groups).toBe(1);
  });

  it('finds duplicate keys over one or two columns, ignoring blank keys', () => {
    const recs = [['id', 'region', 'v'], ['1', 'N', 'x'], ['1', 'S', 'y'], ['2', 'N', 'z'], ['', '', 'w'], ['', '', 'q']];
    expect(rowsFor(setup(recs, [0]).get('dupKeys'))).toEqual([1, 2]);
    expect(setup(recs, [0, 1]).get('dupKeys').rowCount).toBe(0);
    expect(setup(recs).get('dupKeys').rowCount).toBe(0);
  });

  it('flags type mismatches, spaces, Excel risks and formulas per column', () => {
    const recs = [['amount', 'zip', 'phone', 'note']];
    for (let k = 0; k < 30; k++) recs.push([String(k * 10), '12345', '9123 4567', 'ok']);
    recs.push(['N/A', '02210', '+65 9123 4567', ' padded']);
    const { get } = setup(recs);
    const mm = get('mismatch');
    expect(mm.count).toBe(1);
    expect(mm.parts[0]).toMatchObject({ col: 0, label: 'amount (number)', examples: ['N/A'] });
    expect(isHit(mm, 31, 0)).toBe(true);
    expect(isHit(mm, 31, 1)).toBe(false);
    expect(get('excel').parts.map((p) => p.label)).toEqual(['Leading zeros dropped · zip']);
    expect(get('formula').parts[0]).toMatchObject({ col: 2, count: 1 });
    expect(get('spaces').parts[0]).toMatchObject({ col: 3, examples: ['" padded"'] });
  });

  it('flags text in a small, mostly-number column (the column type alone would call it text)', () => {
    const recs = [['amount']];
    for (let k = 0; k < 10; k++) recs.push([`${k}.50`]);
    recs.push(['N/A']);
    const { cols, get } = setup(recs);
    expect(cols[0].type).toBe('text');
    expect(get('mismatch').parts[0]).toMatchObject({ label: 'amount (number)', examples: ['N/A'] });
  });

  it('reports blanks only in mostly-filled columns', () => {
    const recs = [['a', 'b']];
    for (let k = 0; k < 20; k++) recs.push([k === 2 ? '' : 'x', k % 2 ? '' : 'y']);
    const missing = setupMissing(recs);
    expect(missing.parts.map((p) => p.col)).toEqual([0]);
    expect(rowsFor(missing)).toEqual([3]);
  });
});

function setupMissing(recs: string[][]) {
  return setup(recs).get('missing');
}

describe('suggestKeyColumn', () => {
  it('prefers an id-like unique column', () => {
    const recs = [['name', 'customer_id', 'n'], ['a', '10', '1'], ['b', '11', '1'], ['c', '12', '2']];
    const cols = inferColumns(recs, 1, 3, recs[0]);
    expect(suggestKeyColumn(cols)).toBe(1);
  });
  it('still suggests an id column that already holds a few duplicates', () => {
    const recs = [['id', 'name']];
    for (let k = 0; k < 12; k++) recs.push([String(1000 + k), 'x']);
    recs.push(['1003', 'x']);
    expect(suggestKeyColumn(inferColumns(recs, 1, 2, recs[0]))).toBe(0);
  });
  it('returns null when nothing is unique', () => {
    const recs = [['a', 'b'], ['x', '1'], ['x', '1']];
    expect(suggestKeyColumn(inferColumns(recs, 1, 2, recs[0]))).toBeNull();
  });
});

describe('duplicate fingerprints', () => {
  it('gives equal fields equal fingerprints and tells apart lists that join the same', () => {
    expect(fieldsHash(['a', 'b'])).toBe(fieldsHash(['a', 'b']));
    expect(fieldsHash(['a', ''])).not.toBe(fieldsHash(['a']));
    expect(fieldsHash(['ab', 'c'])).not.toBe(fieldsHash(['a', 'bc']));
    expect(fieldsHash([])).not.toBe(fieldsHash(['']));
    expect(Number.isSafeInteger(fieldsHash(['x', 'yz']))).toBe(true);
  });
  it('matches rows exactly (a trailing empty field makes a different row)', () => {
    const { get } = setup([
      ['a', 'b'],
      ['1', ''],
      ['1'],
      ['1', ''],
      ['x', 'y'],
    ]);
    expect(rowsFor(get('dupRows'))).toEqual([1, 3]);
  });
  it('finds duplicate keys over two columns among many rows', () => {
    const records = [['k1', 'k2', 'v']];
    for (let i = 0; i < 5000; i++) records.push([String(i % 2500), i < 2500 ? 'a' : 'b', String(i)]);
    records.push(['7', 'a', 'again']);
    const { get } = setup(records, [0, 1]);
    expect(rowsFor(get('dupKeys'))).toEqual([8, 5001]);
    expect(get('dupKeys').groups).toBe(1);
    expect(get('dupRows').count).toBe(0);
  });
});

describe('runChecksSliced', () => {
  it('gives the same results as runChecks, in slices', async () => {
    const records = [['id', 'n', 'when']];
    for (let i = 0; i < 6000; i++) records.push([String(i % 4000), i % 7 ? String(i) : 'N/A', i % 5 ? '2024-01-02' : ' x']);
    const header = records[0];
    const rows = records.slice(1).map((c, k) => ({ i: k + 1, c }));
    const cols = inferColumns(records, 1, header.length, header);
    const input = { rows, cols, expectedFields: 3, keyCols: [0] };
    const sliced = await new Promise((resolve) => runChecksSliced(input, resolve, 0));
    expect(sliced).toEqual(runChecks(input));
  });
  it('can be cancelled', async () => {
    const rows = Array.from({ length: 5000 }, (_, k) => ({ i: k + 1, c: [String(k)] }));
    const cols = inferColumns([['a'], ...rows.map((r) => r.c)], 1, 1, ['a']);
    let done = false;
    const cancel = runChecksSliced({ rows, cols, expectedFields: 1, keyCols: [] }, () => (done = true), 0);
    cancel();
    await new Promise((r) => setTimeout(r, 50));
    expect(done).toBe(false);
  });
});
