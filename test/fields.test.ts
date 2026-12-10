import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cellAtOffset, fieldOffset, lineStates, recordAt, scanFields } from '../webview/src/csv/fields';
import { parseCsv } from '../webview/src/csv/parser';

const fx = (name: string) => readFileSync(resolve(__dirname, 'fixtures', name), 'utf8');

/** Fragments of one line, as [text, field] pairs (what the text editor colors). */
function fragments(text: string, line: number, delimiter = ',', quote = '"'): [string, number][] {
  const lines = text.split(/\r\n|\n|\r/);
  const states = lineStates(text, delimiter, quote);
  let from = 0;
  const re = /\r\n|\n|\r/g;
  for (let l = 0; l < line; l++) {
    re.exec(text);
    from = re.lastIndex;
  }
  const out: [string, number][] = [];
  scanFields(text, from, from + lines[line].length, delimiter, quote, { field: states.field[line], inQuote: states.inQuote[line] === 1 }, (s, e, k) => {
    if (e > s) out.push([text.slice(s, e), k]);
  });
  return out;
}

describe('scanFields / lineStates (column colors in File view)', () => {
  it('splits simple lines into fields, skipping delimiters', () => {
    expect(fragments('a,bb,c\n1,2,3\n', 1)).toEqual([
      ['1', 0],
      ['2', 1],
      ['3', 2],
    ]);
  });

  it('keeps delimiters inside quotes and handles escaped quotes', () => {
    expect(fragments('x,"a, ""b"", c",y\n', 0)).toEqual([
      ['x', 0],
      ['"a, ""b"", c"', 1],
      ['y', 2],
    ]);
  });

  it('continues a multi-line quoted field on the next lines with the same column', () => {
    const t = fx('quoted-multiline.csv');
    // Line 1: 1,"First, with comma","Line one   → the third field starts here and continues
    expect(fragments(t, 1).map(([, k]) => k)).toEqual([0, 1, 2]);
    expect(fragments(t, 2)).toEqual([['Line two', 2]]);
    expect(fragments(t, 3)).toEqual([['Line three"', 2]]);
    // The next record starts back at column 0.
    expect(fragments(t, 4)[0]).toEqual(['2', 0]);
  });

  it('treats CRLF and lone CR as line breaks like VS Code', () => {
    const s = lineStates('a,"b\r\nc",d\re,f', ',', '"');
    expect(Array.from(s.field)).toEqual([0, 1, 0]);
    expect(Array.from(s.inQuote)).toEqual([0, 1, 0]);
  });

  it('respects a custom delimiter (semicolon / tab)', () => {
    expect(fragments('a;b,c;d\n', 0, ';').map(([v]) => v)).toEqual(['a', 'b,c', 'd']);
    expect(fragments('a\tb\n', 0, '\t').map(([, k]) => k)).toEqual([0, 1]);
  });

  it('a quote in the middle of a field is literal (same as the parser)', () => {
    expect(fragments('5" pipe,x\n', 0)).toEqual([
      ['5" pipe', 0],
      ['x', 1],
    ]);
  });
});

describe('Table ⇄ File cursor mapping', () => {
  const text = 'id,name,notes\n1,Ann,"multi\nline, text"\n2,,last\n';
  const { starts, ends } = parseCsv(text, ',');

  it('recordAt finds the record containing an offset', () => {
    expect(recordAt(starts, 0)).toBe(0);
    expect(recordAt(starts, text.indexOf('Ann'))).toBe(1);
    expect(recordAt(starts, text.indexOf('line, text'))).toBe(1);
    expect(recordAt(starts, text.indexOf('last'))).toBe(2);
  });

  it('cellAtOffset maps a text cursor to record and column, including inside multi-line cells', () => {
    const at = (needle: string) => cellAtOffset(text, starts, ends, text.indexOf(needle), ',', '"');
    expect(at('name')).toEqual({ record: 0, field: 1 });
    expect(at('Ann')).toEqual({ record: 1, field: 1 });
    expect(at('line, text')).toEqual({ record: 1, field: 2 });
    expect(at('last')).toEqual({ record: 2, field: 2 });
  });

  it('fieldOffset maps a cell back to the text, round-tripping with cellAtOffset', () => {
    for (let r = 0; r < starts.length - 1; r++) {
      for (let c = 0; c < 3; c++) {
        const off = fieldOffset(text, starts[r], ends[r], c, ',', '"');
        expect(cellAtOffset(text, starts, ends, off, ',', '"')).toEqual({ record: r, field: c });
      }
    }
    // Empty field (2,,last): points between the delimiters.
    expect(fieldOffset(text, starts[2], ends[2], 1, ',', '"')).toBe(text.indexOf(',,last') + 1);
    // Missing field: end of the record.
    expect(fieldOffset(text, starts[2], ends[2], 9, ',', '"')).toBe(ends[2]);
  });
});
