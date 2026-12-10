import { describe, expect, it } from 'vitest';
import { detectPasteSplit } from '../webview/src/csv/pasteSplit';

describe('detectPasteSplit', () => {
  it('splits a CSV table at commas without asking', () => {
    const s = detectPasteSplit('id,name\n1,"Tan, Ah Kow"\n2,Bob\n');
    expect(s).toMatchObject({ delimiter: ',', consistent: true, auto: true });
    expect(s!.rows).toEqual([['id', 'name'], ['1', 'Tan, Ah Kow'], ['2', 'Bob']]);
  });
  it('picks semicolons (European CSV) over the commas inside numbers', () => {
    const s = detectPasteSplit('name;amount\nAnn;1,50\nBob;2,75');
    expect(s).toMatchObject({ delimiter: ';', auto: true });
    expect(s!.rows[1]).toEqual(['Ann', '1,50']);
  });
  it('offers but does not split a single line (it may be one value)', () => {
    expect(detectPasteSplit('Tan, Ah Kow')).toMatchObject({ delimiter: ',', auto: false });
  });
  it('does not split a column of numbers with thousands separators', () => {
    expect(detectPasteSplit('1,200\n3,400.50\n-12,000')).toMatchObject({ auto: false });
  });
  it('does not split lines with different field counts automatically', () => {
    expect(detectPasteSplit('a,b\nc,d,e')).toMatchObject({ consistent: false, auto: false });
  });
  it('leaves tab-separated text and plain text alone', () => {
    expect(detectPasteSplit('a\tb\nc\td')).toBeNull();
    expect(detectPasteSplit('hello\nworld')).toBeNull();
    expect(detectPasteSplit('a,b\nplain')).toBeNull();
    expect(detectPasteSplit('')).toBeNull();
  });
});
