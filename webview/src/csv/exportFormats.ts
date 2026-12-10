import type { Dialect, Eol } from './dialect';
import { serializeField } from './serialize';

export type ExportFormat = 'csv' | 'tsv' | 'markdown' | 'json';

export interface CsvWriteOptions {
  delimiter: string;
  quote: string;
  /** Quote every field (otherwise only fields that need it). */
  quoteAll: boolean;
  eol: Eol;
}

/** Rows as delimited text, one record per line, ending with a line break. Values are written exactly as given. */
export function writeCsv(rows: string[][], o: CsvWriteOptions): string {
  if (rows.length === 0) return '';
  const d: Dialect = { delimiter: o.delimiter, quote: o.quote, eol: o.eol, quoteAll: o.quoteAll, trailingNewline: true };
  return rows.map((r) => r.map((v) => serializeField(v, d)).join(o.delimiter)).join(o.eol) + o.eol;
}

/** Header names made unique and non-empty (JSON keys): "name", "name (2)", "Column 3". */
export function uniqueNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((n, i) => {
    const base = n.trim() || `Column ${i + 1}`;
    let k = base;
    for (let j = 2; used.has(k); j++) k = `${base} (${j})`;
    used.add(k);
    return k;
  });
}

const mdCell = (v: string) => v.replace(/\|/g, '\\|').replace(/\r\n|\n|\r/g, '<br>');

/** A GitHub-flavored Markdown table. `numeric` columns are right-aligned. */
export function writeMarkdown(header: string[], rows: string[][], numeric: boolean[] = []): string {
  const names = header.map((h, i) => mdCell(h.trim() || `Column ${i + 1}`));
  const lines = [
    `| ${names.join(' | ')} |`,
    `| ${names.map((_, i) => (numeric[i] ? '---:' : '---')).join(' | ')} |`,
    ...rows.map((r) => `| ${header.map((_, i) => mdCell(r[i] ?? '')).join(' | ')} |`),
  ];
  return lines.join('\n') + '\n';
}

/** An array of objects keyed by the header names. Values stay strings, exactly as in the file. */
export function writeJson(header: string[], rows: string[][]): string {
  const keys = uniqueNames(header);
  const objs = rows.map((r) => {
    const o: Record<string, string> = {};
    keys.forEach((k, i) => Object.defineProperty(o, k, { value: r[i] ?? '', enumerable: true, writable: true, configurable: true }));
    return o;
  });
  return JSON.stringify(objs, null, 2) + '\n';
}

const PLAIN_NUMBER = /^-?(0|[1-9]\d*)(\.\d+)?$/;

/**
 * Distinct non-blank values as a SQL `IN (…)` list. Numbers stay unquoted only if every value is
 * a plain number without leading zeros (so codes like 007 stay text); quotes are doubled.
 */
export function writeSqlInList(values: string[]): string {
  const uniq = [...new Set(values.filter((v) => v !== ''))];
  const numeric = uniq.length > 0 && uniq.every((v) => PLAIN_NUMBER.test(v));
  return `(${uniq.map((v) => (numeric ? v : `'${v.replace(/'/g, "''")}'`)).join(', ')})`;
}

export interface ExportTable {
  /** Header names, one per column. */
  header: string[];
  rows: string[][];
  numeric: boolean[];
}

export interface ExportOptions {
  format: ExportFormat;
  /** Write a header row (CSV/TSV only; Markdown and JSON always use the header). */
  header: boolean;
  csv: CsvWriteOptions;
}

export function exportText(t: ExportTable, o: ExportOptions): string {
  switch (o.format) {
    case 'markdown':
      return writeMarkdown(t.header, t.rows, t.numeric);
    case 'json':
      return writeJson(t.header, t.rows);
    case 'tsv':
      return writeCsv(o.header ? [t.header, ...t.rows] : t.rows, { delimiter: '\t', quote: '"', quoteAll: false, eol: o.csv.eol });
    default:
      return writeCsv(o.header ? [t.header, ...t.rows] : t.rows, o.csv);
  }
}

export const FORMAT_EXT: Record<ExportFormat, string> = { csv: 'csv', tsv: 'tsv', markdown: 'md', json: 'json' };
