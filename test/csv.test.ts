import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseCsv } from '../webview/src/csv/parser';
import { detectDelimiter, detectDialect, detectEol, detectHeader, detectHeaderRow } from '../webview/src/csv/dialect';
import { fromTsv, serializeAll, serializeField, toTsv } from '../webview/src/csv/serialize';
import { applyEdits, CsvModel } from '../webview/src/csv/model';
import { inferColumns, parseDate, parseNumber } from '../webview/src/csv/inferTypes';

const fx = (name: string) => {
  const t = readFileSync(resolve(__dirname, 'fixtures', name), 'utf8');
  return t.charCodeAt(0) === 0xfeff ? t.slice(1) : t; // VS Code strips the BOM from TextDocument text
};

describe('parseCsv', () => {
  it('parses quoted fields, escaped quotes and embedded newlines', () => {
    const { records } = parseCsv(fx('quoted-multiline.csv'), ',');
    expect(records).toEqual([
      ['id', 'title', 'notes'],
      ['1', 'First, with comma', 'Line one\nLine two\nLine three'],
      ['2', 'Plain', 'He said "hi"'],
      ['3', 'Trailing space ', '  leading spaces'],
    ]);
  });

  it('records exact offsets for every record', () => {
    const text = 'a,b\r\n"x\ny",2\r\nlast,3';
    const { records, starts, ends } = parseCsv(text, ',');
    expect(records.length).toBe(3);
    for (let i = 0; i < records.length; i++) {
      const raw = text.slice(starts[i], ends[i]);
      expect(parseCsv(raw, ',').records[0]).toEqual(records[i]);
    }
    expect(text.slice(starts[2], ends[2])).toBe('last,3');
  });

  it('handles trailing delimiter, blank lines, CR-only, empty input', () => {
    expect(parseCsv('a,\n', ',').records).toEqual([['a', '']]);
    expect(parseCsv('a\n\nb', ',').records).toEqual([['a'], [''], ['b']]);
    expect(parseCsv('a,b\rc,d', ',').records).toEqual([['a', 'b'], ['c', 'd']]);
    expect(parseCsv('', ',').records).toEqual([]);
  });

  it('is lenient with unterminated quotes and junk after quotes', () => {
    expect(parseCsv('"abc,def', ',').records).toEqual([['abc,def']]);
    expect(parseCsv('"ab"cd,e', ',').records).toEqual([['abcd', 'e']]);
  });

  it('supports single-quote quoting', () => {
    expect(parseCsv("'a,b',c", ',', "'").records).toEqual([['a,b', 'c']]);
  });
});

describe('dialect detection', () => {
  it('detects delimiters', () => {
    expect(detectDelimiter(fx('basic.csv'))).toBe(',');
    expect(detectDelimiter(fx('semicolon.csv'))).toBe(';');
    expect(detectDelimiter(fx('tabs.tsv'), '"', 'tabs.tsv')).toBe('\t');
    expect(detectDelimiter('a|b|c\n1|2|3\n')).toBe('|');
  });

  it('detects EOL, trailing newline, quote-all', () => {
    expect(detectEol(fx('crlf.csv'))).toBe('\r\n');
    expect(detectEol(fx('basic.csv'))).toBe('\n');
    expect(detectDialect('a,b').trailingNewline).toBe(false);
    expect(detectDialect(fx('quote-all.csv')).quoteAll).toBe(true);
    expect(detectDialect(fx('basic.csv')).quoteAll).toBe(false);
  });

  it('detects header rows', () => {
    expect(detectHeader(parseCsv(fx('basic.csv'), ',').records)).toBe(true);
    expect(detectHeader(parseCsv('1,2,3\n4,5,6\n', ',').records)).toBe(false);
    expect(detectHeader(parseCsv('a,a\nb,c\n', ',').records)).toBe(false); // duplicate names
  });

  it('skips preamble lines above the header', () => {
    expect(detectHeaderRow(parseCsv(fx('preamble.csv'), ',').records)).toEqual({ hasHeader: true, headerRow: 2 });
    expect(detectHeaderRow(parseCsv(fx('basic.csv'), ',').records)).toEqual({ hasHeader: true, headerRow: 0 });
  });
});

describe('serialize', () => {
  const d = detectDialect('a,b\n');
  it('quotes only when needed', () => {
    expect(serializeField('plain', d)).toBe('plain');
    expect(serializeField('a,b', d)).toBe('"a,b"');
    expect(serializeField('say "hi"', d)).toBe('"say ""hi"""');
    expect(serializeField('two\nlines', d)).toBe('"two\nlines"');
    expect(serializeField(' padded ', d)).toBe('" padded "');
  });

  it('round-trips every fixture byte-for-byte when quoting is minimal', () => {
    for (const name of ['basic.csv', 'crlf.csv', 'bom.csv', 'tabs.tsv', 'quoted-multiline.csv', 'quote-all.csv', 'longtext.csv', 'semicolon.csv']) {
      const text = fx(name);
      const dialect = detectDialect(text, name);
      const { records } = parseCsv(text, dialect.delimiter, dialect.quote);
      expect(serializeAll(records, dialect), name).toBe(text);
    }
  });

  it('produces Excel-friendly TSV', () => {
    expect(toTsv([['a', 'b\tc'], ['x"y', 'z']])).toBe('a\t"b\tc"\r\n"x""y"\tz');
  });

  it('reads clipboard TSV (Excel style) back', () => {
    const rows = [['a', 'b\tc'], ['multi\nline', 'say "hi"'], ['', 'end']];
    expect(fromTsv(toTsv(rows))).toEqual(rows);
    expect(fromTsv('1\t2\r\n3\t4\r\n')).toEqual([['1', '2'], ['3', '4']]); // Excel adds a trailing CRLF
    expect(fromTsv('just "one" value')).toEqual([['just "one" value']]);
    expect(fromTsv('')).toEqual([['']]);
  });
});

describe('CsvModel edits', () => {
  const check = (m: CsvModel, original: string, edits: { start: number; end: number; text: string }[]) => {
    // The edits, applied to the original text, must give exactly the model's new text...
    expect(applyEdits(original, edits)).toBe(m.text);
    // ...and the model's records/offsets must match a fresh parse of that text.
    const fresh = parseCsv(m.text, m.dialect.delimiter, m.dialect.quote);
    expect(m.records).toEqual(fresh.records);
    expect(m.starts).toEqual(fresh.starts);
    expect(m.ends).toEqual(fresh.ends);
  };

  it('setCell rewrites only that row', () => {
    const text = fx('crlf.csv');
    const m = CsvModel.fromText(text);
    const edits = m.setCell(1, 1, 'two, with comma');
    expect(edits).toEqual([{ start: 7, end: 12, text: '1,"two, with comma",3' }]);
    expect(m.text).toBe('a,b,c\r\n1,"two, with comma",3\r\n4,5,6\r\n');
    check(m, text, edits);
  });

  it('keeps untouched rows byte-identical (only the edited line differs)', () => {
    const text = fx('quote-all.csv');
    const m = CsvModel.fromText(text);
    m.setCell(2, 1, 'Benny');
    const before = text.split('\n');
    const after = m.text.split('\n');
    const changed = before.filter((l, i) => l !== after[i]);
    expect(changed).toEqual(['"2","Ben","y, z"']);
    expect(after[2]).toBe('"2","Benny","y, z"');
  });

  it('successive edits keep offsets correct', () => {
    const text = fx('quoted-multiline.csv');
    const m = CsvModel.fromText(text);
    let cur = text;
    for (const [r, c, v] of [
      [1, 2, 'short'],
      [3, 0, 'thirty "three"'],
      [1, 1, 'multi\nline\nvalue'],
      [2, 2, ''],
    ] as const) {
      const edits = m.setCell(r, c, v);
      check(m, cur, edits);
      cur = m.text;
    }
  });

  it('replaceRecords merges many edits into one but keeps unchanged rows verbatim', () => {
    const rows = Array.from({ length: 5000 }, (_, i) => `${i},"q${i}"`).join('\n') + '\n';
    const text = 'id,v\n' + rows;
    const m = CsvModel.fromText(text);
    const changes = new Map<number, string[]>();
    for (let r = 1; r <= 5000; r += 2) changes.set(r, [String(r - 1), 'changed']);
    const edits = m.replaceRecords(changes);
    expect(edits.length).toBe(1);
    check(m, text, edits);
    expect(m.text.split('\n')[2]).toBe('1,"q1"'); // untouched row keeps its quotes
  });

  it('inserts and deletes rows with correct line breaks', () => {
    const text = 'h\na\nb\n';
    const m = CsvModel.fromText(text);
    let edits = m.insertRecords(1, [['new']]);
    expect(m.text).toBe('h\na\nnew\nb\n');
    check(m, text, edits);

    let cur = m.text;
    edits = m.deleteRecords([2]);
    expect(m.text).toBe('h\na\nb\n');
    check(m, cur, edits);

    cur = m.text;
    edits = m.deleteRecords([1, 2]); // trailing run
    expect(m.text).toBe('h\n');
    check(m, cur, edits);

    cur = m.text;
    edits = m.insertRecords(-1, [['top']]);
    expect(m.text).toBe('top\nh\n');
    check(m, cur, edits);
  });

  it('patchRows rewrites rows and appends new ones in one edit set', () => {
    const text = 'h1,h2\na,b\nc,d\n';
    const m = CsvModel.fromText(text);
    const edits = m.patchRows(new Map([[1, ['A', 'B']]]), [['e', 'f'], ['g', 'h, i']]);
    expect(m.text).toBe('h1,h2\nA,B\nc,d\ne,f\ng,"h, i"\n');
    check(m, text, edits);

    // Last row changed and rows appended: no touching insert, still one consistent result.
    const t2 = m.text;
    const e2 = m.patchRows(new Map([[4, ['G', 'H']]]), [['x', 'y']]);
    expect(m.text).toBe('h1,h2\nA,B\nc,d\ne,f\nG,H\nx,y\n');
    check(m, t2, e2);
    for (let i = 0; i < e2.length; i++) for (let j = i + 1; j < e2.length; j++) {
      expect(e2[i].end <= e2[j].start || e2[j].end <= e2[i].start).toBe(true);
    }

    // No trailing newline in the original file.
    const m3 = CsvModel.fromText('a,b\nc,d');
    m3.patchRows(new Map(), [['e', 'f']]);
    expect(m3.text).toBe('a,b\nc,d\ne,f');
  });

  it('deletes the last row of a file without trailing newline', () => {
    const m = CsvModel.fromText('h\na\nb');
    m.deleteRecords([2]);
    expect(m.text).toBe('h\na');
  });

  it('inserts into an empty document', () => {
    const m = CsvModel.fromText('');
    m.insertRecords(-1, [['a', 'b']]);
    expect(m.text).toBe('a,b\n');
  });
});

describe('type inference', () => {
  it('infers column types', () => {
    const { records } = parseCsv(fx('basic.csv'), ',');
    const cols = inferColumns(records, 1, 6, records[0]);
    expect(cols.map((c) => c.type)).toEqual(['number', 'text', 'text', 'number', 'date', 'boolean']);
    expect(cols[4].blanks).toBe(0);
    expect(cols[3].blanks).toBe(1);
  });

  it('parses numbers and dates', () => {
    expect(parseNumber('1,234.5')).toBe(1234.5);
    expect(parseNumber('12%')).toBe(12);
    expect(parseNumber('abc')).toBeNull();
    expect(parseDate('2024-01-15')).toBe(new Date(2024, 0, 15).getTime());
    expect(parseDate('31/12/2024')).toBe(new Date(2024, 11, 31).getTime());
    expect(parseDate('hello')).toBeNull();
  });
});
