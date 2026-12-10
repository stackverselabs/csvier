import { parseCsv } from './parser';

/** How pasted text without tabs could be split into columns. */
export interface PasteSplit {
  delimiter: string;
  rows: string[][];
  /** Every line has the same number of fields (2 or more). */
  consistent: boolean;
  /** Split without asking: clearly a table (several lines, same field count, not just numbers like 1,200.50). */
  auto: boolean;
}

const CANDIDATES = [',', ';', '|'];
/** "1,200" or "-3,400.50": a number with thousands separators, not two fields. */
const GROUPED_NUMBER = /^\s*-?\d{1,3}(,\d{3})+(\.\d+)?\s*$/;

export const DELIMITER_NAME: Record<string, string> = { ',': 'commas', ';': 'semicolons', '|': 'pipes', '\t': 'tabs' };

/**
 * Text copied from a CSV file, an email or a web page arrives without tabs, so Excel-style (tab-separated) paste
 * would put each line in one cell. This finds the delimiter it most likely uses, or null if no line could be split.
 */
export function detectPasteSplit(text: string): PasteSplit | null {
  if (text.includes('\t') || text === '') return null;
  let best: PasteSplit | null = null;
  let bestScore = 0;
  for (const d of CANDIDATES) {
    if (!text.includes(d)) continue;
    const rows = parseCsv(text, d, '"').records.filter((r) => !(r.length === 1 && r[0] === ''));
    if (!rows.length) continue;
    // Every line must split, or this is not the delimiter.
    if (rows.some((r) => r.length < 2)) continue;
    const width = rows[0].length;
    const consistent = rows.every((r) => r.length === width);
    const score = (consistent ? 1000 : 0) + Math.min(...rows.map((r) => r.length));
    if (score > bestScore) {
      bestScore = score;
      const lines = text.split(/\r\n|\n|\r/).filter((l) => l !== '');
      const numbers = d === ',' && lines.every((l) => GROUPED_NUMBER.test(l));
      best = { delimiter: d, rows, consistent, auto: consistent && rows.length >= 2 && !numbers };
    }
  }
  return best;
}
