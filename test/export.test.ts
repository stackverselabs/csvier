import { describe, expect, it } from 'vitest';
import { exportText, uniqueNames, writeCsv, writeJson, writeMarkdown, writeSqlInList } from '../webview/src/csv/exportFormats';
import { parseCsv } from '../webview/src/csv/parser';

const csv = { delimiter: ',', quote: '"', quoteAll: false, eol: '\n' as const };

describe('writeCsv', () => {
  it('quotes only fields that need it and round-trips through the parser', () => {
    const rows = [
      ['id', 'note'],
      ['007', 'a, b'],
      ['2', 'say "hi"'],
      ['3', 'line1\nline2'],
      ['4', ' padded '],
    ];
    const out = writeCsv(rows, csv);
    expect(out).toBe('id,note\n007,"a, b"\n2,"say ""hi"""\n3,"line1\nline2"\n4," padded "\n');
    expect(parseCsv(out, ',').records).toEqual(rows);
  });

  it('supports other delimiters, quote-all and CRLF', () => {
    expect(writeCsv([['a', 'b;c']], { ...csv, delimiter: ';' })).toBe('a;"b;c"\n');
    expect(writeCsv([['a', '']], { ...csv, quoteAll: true, eol: '\r\n' })).toBe('"a",""\r\n');
    expect(writeCsv([], csv)).toBe('');
  });
});

describe('writeMarkdown', () => {
  it('escapes pipes, turns line breaks into <br> and right-aligns numbers', () => {
    const out = writeMarkdown(['name', 'qty', ''], [['a|b', '5', 'x\ny'], ['c']], [false, true, false]);
    expect(out).toBe('| name | qty | Column 3 |\n| --- | ---: | --- |\n| a\\|b | 5 | x<br>y |\n| c |  |  |\n');
  });
});

describe('writeJson', () => {
  it('keys by unique header names and keeps values as strings', () => {
    const out = JSON.parse(writeJson(['id', 'id', '', '__proto__'], [['007', '1', 'x', 'p']]));
    expect(out).toEqual([{ id: '007', 'id (2)': '1', 'Column 3': 'x', ['__proto__']: 'p' }]);
    expect(Object.keys(out[0])).toEqual(['id', 'id (2)', 'Column 3', '__proto__']);
  });

  it('uniqueNames handles repeats of generated names', () => {
    expect(uniqueNames(['a', 'a', 'a (2)', ' '])).toEqual(['a', 'a (2)', 'a (2) (2)', 'Column 4']);
  });
});

describe('writeSqlInList', () => {
  it('leaves plain numbers unquoted', () => {
    expect(writeSqlInList(['3', '10', '3', '', '-2.5'])).toBe('(3, 10, -2.5)');
  });
  it('quotes text and codes with leading zeros, doubling quotes', () => {
    expect(writeSqlInList(['007', '12'])).toBe("('007', '12')");
    expect(writeSqlInList(["O'Brien", 'Lee'])).toBe("('O''Brien', 'Lee')");
    expect(writeSqlInList([''])).toBe('()');
  });
});

describe('exportText', () => {
  const table = { header: ['a', 'b'], rows: [['1', 'x\ty']], numeric: [true, false] };
  it('writes TSV with quoting for tabs, with or without the header', () => {
    expect(exportText(table, { format: 'tsv', header: true, csv })).toBe('a\tb\n1\t"x\ty"\n');
    expect(exportText(table, { format: 'tsv', header: false, csv })).toBe('1\t"x\ty"\n');
  });
  it('writes CSV with the chosen dialect', () => {
    expect(exportText(table, { format: 'csv', header: true, csv: { ...csv, delimiter: ';', eol: '\r\n' } })).toBe('a;b\r\n1;x\ty\r\n');
  });
});
