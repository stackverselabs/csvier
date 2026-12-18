import { describe, expect, it } from 'vitest';
import { detectPasteSplit, pasteBlock } from '../webview/src/csv/pasteSplit';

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

describe('pasteBlock (Paste special)', () => {
  it('cell: the whole text in one cell, line breaks and separators kept (only the trailing line break dropped)', () => {
    expect(pasteBlock('a,b\tc\n"d"\n', 'cell').block).toEqual([['a,b\tc\n"d"']]);
  });

  it('lines: one line per cell down the column, nothing split', () => {
    expect(pasteBlock('a,b\tc\r\nd;e\n', 'lines').block).toEqual([['a,b\tc'], ['d;e']]);
  });

  it('sep: splits at the chosen delimiter, respecting quotes', () => {
    expect(pasteBlock('a; b\n"x;y";z\n', 'sep:;').block).toEqual([
      ['a', 'b'],
      ['x;y', 'z'],
    ]);
    expect(pasteBlock('1,200,3', 'sep:,').block).toEqual([['1', '200', '3']]); // auto would keep "1,200,3"-like numbers whole
    expect(pasteBlock('a\tb\nc\td', 'sep:\t').block).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(pasteBlock('', 'sep:|').block).toEqual([['']]);
  });

  it('auto: unchanged Ctrl+V behaviour (tabs, or a clear table)', () => {
    expect(pasteBlock('a\tb', 'auto')).toMatchObject({ block: [['a', 'b']], didSplit: false, label: 'Paste' });
    expect(pasteBlock('a,b\nc,d', 'auto')).toMatchObject({ block: [['a', 'b'], ['c', 'd']], didSplit: true });
    expect(pasteBlock('Lim, Wei', 'auto')).toMatchObject({ block: [['Lim, Wei']], didSplit: false });
    expect(pasteBlock('Lim, Wei', 'split')).toMatchObject({ block: [['Lim', 'Wei']], didSplit: true });
  });
});
