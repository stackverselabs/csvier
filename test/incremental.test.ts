import { describe, expect, it } from 'vitest';
import { CsvModel, commonPrefix, commonSuffix } from '../webview/src/csv/model';
import { parseCsv } from '../webview/src/csv/parser';

let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = <T>(xs: T[]): T => xs[Math.floor(rnd() * xs.length)];

/** A CSV with quoted fields, embedded delimiters / quotes / line breaks, blank lines and mixed line endings. */
function makeText(rows: number, eol: string): string {
  const out: string[] = ['id,name,note'];
  for (let i = 0; i < rows; i++) {
    const r = rnd();
    if (r < 0.02) out.push('');
    else if (r < 0.1) out.push(`${i},"quoted, with comma","line one${eol}line two"`);
    else if (r < 0.15) out.push(`${i},"say ""hi""",x`);
    else out.push(`${i},name ${i},${pick(['a', 'b', '', 'c d'])}`);
  }
  return out.join(eol) + (rnd() < 0.5 ? eol : '');
}

const PIECES = ['', 'x', ',', '"', '""', '\n', '\r\n', '\r', 'a,b\n', '"open', 'close"', '\n\n', 'z,"q\nq",z\n'];

function expectSameAsFullParse(m: CsvModel) {
  const full = parseCsv(m.text, m.dialect.delimiter, m.dialect.quote);
  expect(m.records).toEqual(full.records);
  expect(m.starts).toEqual(full.starts);
  expect(m.ends).toEqual(full.ends);
}

describe('commonPrefix / commonSuffix', () => {
  it('measures the shared start and end, also across the 16K blocks', () => {
    const a = 'x'.repeat(40000) + 'abc' + 'y'.repeat(20000);
    const b = 'x'.repeat(40000) + 'aXc' + 'y'.repeat(20000);
    expect(commonPrefix(a, b)).toBe(40001);
    expect(commonSuffix(a, b, a.length - 40001)).toBe(20001);
    expect(commonPrefix('abc', 'abc')).toBe(3);
    expect(commonSuffix('abc', 'zbc', 3)).toBe(2);
    expect(commonSuffix('aaa', 'aaaa', 1)).toBe(1);
  });
});

describe('CsvModel.fromNewText (incremental re-parse)', () => {
  it('matches a full parse after random edits anywhere in the text', () => {
    for (let round = 0; round < 250; round++) {
      const eol = pick(['\n', '\r\n']);
      const text = makeText(1100 + Math.floor(rnd() * 200), eol);
      const prev = CsvModel.fromText(text, 'a.csv');
      // 1–3 random replacements (insert, delete, replace), sometimes at the very start or end.
      let next = text;
      const k = 1 + Math.floor(rnd() * 3);
      for (let j = 0; j < k; j++) {
        const where = rnd() < 0.1 ? 0 : rnd() < 0.1 ? next.length : Math.floor(rnd() * next.length);
        const len = rnd() < 0.5 ? 0 : Math.floor(rnd() * (rnd() < 0.1 ? 3000 : 30));
        next = next.slice(0, where) + pick(PIECES) + next.slice(Math.min(next.length, where + len));
      }
      const m = CsvModel.fromNewText(prev, next, 'a.csv');
      expect(m.text).toBe(next);
      expectSameAsFullParse(m);
    }
  }, 60_000);
  it('handles deleting everything, unchanged text and a whole new file', () => {
    const text = makeText(1500, '\n');
    expectSameAsFullParse(CsvModel.fromNewText(CsvModel.fromText(text, 'a.csv'), '', 'a.csv'));
    expectSameAsFullParse(CsvModel.fromNewText(CsvModel.fromText(text, 'a.csv'), text, 'a.csv'));
    expectSameAsFullParse(CsvModel.fromNewText(CsvModel.fromText(text, 'a.csv'), makeText(1200, '\r\n'), 'a.csv'));
  });
  it('re-detects the dialect (a new delimiter parses everything again)', () => {
    const text = makeText(1200, '\n');
    const m = CsvModel.fromNewText(CsvModel.fromText(text, 'a.csv'), text.replace(/,/g, ';'), 'a.csv');
    expect(m.dialect.delimiter).toBe(';');
    expectSameAsFullParse(m);
  });
});

describe('CsvModel structural edits (incremental)', () => {
  it('insert and delete rows keep records and offsets equal to a full parse', () => {
    for (let round = 0; round < 60; round++) {
      const m = CsvModel.fromText(makeText(1200, pick(['\n', '\r\n'])), 'a.csv');
      for (let j = 0; j < 4; j++) {
        const n = m.records.length;
        if (rnd() < 0.5) m.insertRecords(Math.floor(rnd() * (n + 1)) - 1, [['new', 'row, "q"', 'line\nbreak'], ['']]);
        else m.deleteRecords(Array.from({ length: 1 + Math.floor(rnd() * 5) }, () => Math.floor(rnd() * n)));
        expectSameAsFullParse(m);
      }
      m.patchRows(new Map([[3, ['p', 'q', 'r']]]), [['added', '1', '2']]);
      expectSameAsFullParse(m);
    }
  }, 60_000);
});
