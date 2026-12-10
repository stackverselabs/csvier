import type { CsvModel } from './csv/model';
import { inferColumns, type ColumnInfo } from './csv/inferTypes';

/** One grid row: `i` is the record index in the file, `c` its fields. */
export interface RowItem {
  i: number;
  c: string[];
}

export interface View {
  /** Index of the first data record (after the header and any preamble rows). */
  dataStart: number;
  hasHeader: boolean;
  headerRow: number;
  cols: ColumnInfo[];
  /** Field count that rows "should" have; rows that differ are flagged. */
  expectedFields: number;
  rowData: RowItem[];
  raggedCount: number;
}

export function computeView(model: CsvModel, hasHeader: boolean, headerRow: number): View {
  const recs = model.records;
  const hr = hasHeader ? Math.max(0, Math.min(headerRow, recs.length - 1)) : 0;
  const dataStart = hasHeader && recs.length > 0 ? hr + 1 : 0;
  const headers = hasHeader && recs.length > 0 ? recs[hr] : [];

  // Expected field count: header width, or the most common width in the data.
  let expected = headers.length;
  if (!hasHeader) {
    const freq = new Map<number, number>();
    for (let r = 0; r < Math.min(recs.length, 2000); r++) freq.set(recs[r].length, (freq.get(recs[r].length) ?? 0) + 1);
    let best = 0;
    for (const [len, f] of freq) if (f > best) [best, expected] = [f, len];
  }

  let ncols = headers.length;
  let ragged = 0;
  const rowData: RowItem[] = new Array(Math.max(0, recs.length - dataStart));
  for (let r = dataStart; r < recs.length; r++) {
    const len = recs[r].length;
    if (len > ncols) ncols = len;
    if (len !== expected) ragged++;
    rowData[r - dataStart] = { i: r, c: recs[r] };
  }
  ncols = Math.max(ncols, expected, 1);

  return {
    dataStart,
    hasHeader,
    headerRow: hr,
    cols: inferColumns(recs, dataStart, ncols, headers),
    expectedFields: expected,
    rowData,
    raggedCount: ragged,
  };
}
