import { describe, expect, it } from 'vitest';
import { percentile, profileColumn } from '../webview/src/csv/profile';

const recs = (vals: string[]) => [['h'], ...vals.map((v) => [v])];
const all = (vals: string[]) => Array.from({ length: vals.length }, (_, i) => i + 1);

describe('profileColumn: counts', () => {
  const vals = ['b', 'a', 'b', '', '  ', 'c', 'a', 'b', ' d'];
  const p = profileColumn(recs(vals), 0, all(vals), 'text');
  it('counts blanks, distinct and one-off values', () => {
    expect(p.rows).toBe(9);
    expect(p.blanks).toBe(2);
    expect(p.distinct).toBe(4);
    expect(p.singles).toBe(2); // c, " d"
    expect(p.padded).toBe(1);
  });
  it('lists the most common values first, ties in file order', () => {
    expect(p.top).toEqual([
      { value: 'b', count: 3 },
      { value: 'a', count: 2 },
      { value: 'c', count: 1 },
      { value: ' d', count: 1 },
    ]);
  });
  it('keeps only topN', () => {
    expect(profileColumn(recs(vals), 0, all(vals), 'text', undefined, 2).top.map((t) => t.value)).toEqual(['b', 'a']);
  });
  it('measures text length', () => {
    expect(p.length).toMatchObject({ min: 1, max: 2, shortest: 'b', longest: ' d' });
  });
  it('can profile some rows only', () => {
    const some = profileColumn(recs(vals), 0, [1, 2], 'text');
    expect(some.rows).toBe(2);
    expect(some.top).toEqual([
      { value: 'b', count: 1 },
      { value: 'a', count: 1 },
    ]);
  });
});

describe('profileColumn: numbers', () => {
  const vals = ['1', '2', '3', '4', '5', '5', 'n/a', ''];
  const p = profileColumn(recs(vals), 0, all(vals), 'number');
  it('computes the spread', () => {
    expect(p.numbers).toMatchObject({ count: 6, min: 1, max: 5, sum: 20, median: 3.5, p25: 2.25, p75: 4.75, integers: true });
    expect(p.numbers!.stdev).toBeCloseTo(1.633, 3);
    expect(p.notNumbers).toBe(1);
  });
  it('gives whole numbers one bin each', () => {
    expect(p.histogram!.whole).toBe(true);
    expect(p.histogram!.bins.map((b) => [b.label, b.count])).toEqual([
      ['1', 1],
      ['2', 1],
      ['3', 1],
      ['4', 1],
      ['5', 2],
    ]);
  });
  it('uses round bin widths for decimals and puts the maximum in the last bin', () => {
    const d = ['0.5', '9.9', '20', '33.3', '100'];
    const h = profileColumn(recs(d), 0, all(d), 'number').histogram!;
    expect(h.bins[0].lo).toBe(0);
    expect(h.bins[1].lo - h.bins[0].lo).toBe(5);
    expect(h.bins.at(-1)!.hi).toBe(100);
    expect(h.bins.reduce((s, b) => s + b.count, 0)).toBe(5);
    expect(h.bins.at(-1)!.count).toBe(1);
  });
  it('gives far-out values their own bar instead of squashing the rest', () => {
    const v = ['10', '20', '30', '40', '50', '1234567890123'];
    const h = profileColumn(recs(v), 0, all(v), 'number').histogram!;
    const last = h.bins.at(-1)!;
    expect(last).toMatchObject({ outlier: 'high', count: 1, label: '> 50' });
    expect(h.bins.length).toBeLessThan(30);
    expect(h.bins.filter((b) => !b.outlier).reduce((s, b) => s + b.count, 0)).toBe(5);
    const w = ['-999999', '10', '11', '12', '13', '14'];
    expect(profileColumn(recs(w), 0, all(w), 'number').histogram!.bins[0]).toMatchObject({ outlier: 'low', count: 1, label: '< 10' });
  });
  it('uses the parsed keys when given', () => {
    const keys = [NaN, 10, 20, NaN];
    const q = profileColumn([['h'], ['x'], ['y'], ['']], 0, [1, 2, 3], 'number', keys);
    expect(q.numbers).toMatchObject({ min: 10, max: 20, count: 2 });
    expect(q.notNumbers).toBe(0);
  });
});

describe('profileColumn: text that is mostly numbers or dates', () => {
  it('profiles an amount column with a few N/A as numbers', () => {
    const v = ['10', '20', 'N/A', '30', '40', '50'];
    const p = profileColumn(recs(v), 0, all(v), 'text');
    expect(p.mostly).toBe('number');
    expect(p.numbers).toMatchObject({ count: 5, min: 10, max: 50 });
    expect(p.notNumbers).toBe(1);
    expect(p.histogram!.kind).toBe('number');
  });
  it('profiles mostly-dates as dates, and leaves real text alone', () => {
    const d = ['2024-01-01', '2024-01-05', 'soon', '2024-01-09', '2024-01-10'];
    expect(profileColumn(recs(d), 0, all(d), 'text')).toMatchObject({ mostly: 'date', notDates: 1 });
    const t = ['a1', '2', 'b', 'c', 'd'];
    expect(profileColumn(recs(t), 0, all(t), 'text')).toMatchObject({ mostly: null, numbers: null, notNumbers: 0 });
  });
});

describe('profileColumn: dates', () => {
  it('bins by day for a short span', () => {
    const d = ['2024-03-01', '2024-03-01', '2024-03-03'];
    const p = profileColumn(recs(d), 0, all(d), 'date');
    expect(p.histogram!.unit).toBe('day');
    expect(p.histogram!.bins.map((b) => [b.label, b.count])).toEqual([
      ['2024-03-01', 2],
      ['2024-03-02', 0],
      ['2024-03-03', 1],
    ]);
  });
  it('bins by month, then by years', () => {
    const m = ['2023-11-30', '2024-01-15', '2024-02-03', '2025-06-01'];
    const pm = profileColumn(recs(m), 0, all(m), 'date').histogram!;
    expect(pm.unit).toBe('month');
    expect(pm.bins[0].label).toBe('2023-11');
    expect(pm.bins.at(-1)!.label).toBe('2025-06');
    const y = ['1950-05-05', '2024-01-01'];
    const py = profileColumn(recs(y), 0, all(y), 'date').histogram!;
    expect(py.unit).toBe('year');
    expect(py.bins[0].label).toBe('1950–1954');
    expect(py.bins.reduce((s, b) => s + b.count, 0)).toBe(2);
  });
});

describe('percentile', () => {
  it('interpolates like PERCENTILE.INC', () => {
    expect(percentile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(percentile([7], 0.9)).toBe(7);
  });
});
