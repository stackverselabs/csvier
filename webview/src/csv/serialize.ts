import type { Dialect } from './dialect';
import { parseCsv } from './parser';

/**
 * Parses clipboard text from Excel / Google Sheets / CSVier (tab-separated,
 * quotes around cells containing tabs, quotes or line breaks).
 */
export function fromTsv(text: string): string[][] {
  if (text === '') return [['']];
  // A single value copied from elsewhere (no tabs or line breaks inside quotes) is taken literally.
  if (!/[\t\r\n]/.test(text)) return [[text]];
  const rows = parseCsv(text, '\t', '"').records;
  return rows.length ? rows : [['']];
}

export function serializeField(v: string, d: Dialect): string {
  const q = d.quote;
  const needs =
    d.quoteAll ||
    v.includes(d.delimiter) ||
    v.includes(q) ||
    v.includes('\n') ||
    v.includes('\r') ||
    // Some tools trim unquoted whitespace; quoting preserves it.
    (v.length > 0 && (v.charCodeAt(0) === 32 || v.charCodeAt(v.length - 1) === 32));
  return needs ? q + v.split(q).join(q + q) + q : v;
}

export function serializeRecord(fields: string[], d: Dialect): string {
  // A lone empty field is written as an empty line; keep it explicit when quoteAll.
  return fields.map((f) => serializeField(f, d)).join(d.delimiter);
}

export function serializeAll(records: string[][], d: Dialect): string {
  if (records.length === 0) return '';
  return records.map((r) => serializeRecord(r, d)).join(d.eol) + (d.trailingNewline ? d.eol : '');
}

/** Tab-separated text that pastes cleanly into Excel / Google Sheets. */
export function toTsv(rows: string[][]): string {
  const cell = (v: string) => (/[\t\n\r"]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v);
  return rows.map((r) => r.map(cell).join('\t')).join('\r\n');
}
