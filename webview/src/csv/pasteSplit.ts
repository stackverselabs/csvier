import { parseCsv } from './parser';
import { fromTsv } from './serialize';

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

/**
 * How a paste turns clipboard text into cells.
 * - `auto`: Ctrl+V. Tab-separated as Excel copies it; other text split when it is clearly a table (detectPasteSplit).
 * - `split`: split at the delimiter detectPasteSplit found (the "Split at …" offer after an auto paste).
 * - `sep:<d>`: Paste special → split at this delimiter (tab, comma, semicolon, pipe), quotes respected.
 * - `lines`: each line in one cell down the column, nothing split.
 * - `cell`: Ctrl+Shift+V / Paste as plain text: the whole text in one cell, exactly as copied (line breaks kept).
 */
export type PasteMode = 'auto' | 'split' | 'lines' | 'cell' | `sep:${string}`;

export interface PasteBlock {
  block: string[][];
  /** Undo label and status text. */
  label: string;
  /** The delimiter guess (auto / split modes), so the status bar can offer the other way. */
  split: PasteSplit | null;
  /** Whether the guess was used to split. */
  didSplit: boolean;
}

const LINE_BREAK = /\r\n|\n|\r/;
const TRAILING_BREAK = /(\r\n|\n|\r)$/;

export function pasteBlock(text: string, mode: PasteMode): PasteBlock {
  if (mode === 'cell') return { block: [[text.replace(TRAILING_BREAK, '')]], label: 'Paste as plain text', split: null, didSplit: false };
  if (mode === 'lines') {
    const lines = text.replace(TRAILING_BREAK, '').split(LINE_BREAK);
    return { block: lines.map((l) => [l]), label: 'Paste (one line per row)', split: null, didSplit: false };
  }
  if (mode.startsWith('sep:')) {
    const d = mode.slice(4);
    if (d === '\t') return { block: fromTsv(text), label: 'Paste (split at tabs)', split: null, didSplit: true };
    const rows = text === '' ? [] : parseCsv(text, d, '"').records.filter((r) => !(r.length === 1 && r[0] === ''));
    const block = rows.length ? rows.map((row) => row.map((v) => v.trim())) : [['']];
    return { block, label: `Paste (split at ${DELIMITER_NAME[d] ?? `"${d}"`})`, split: null, didSplit: true };
  }
  const split = detectPasteSplit(text);
  const didSplit = !!split && (mode === 'split' || split.auto);
  if (didSplit) return { block: split.rows.map((row) => row.map((v) => v.trim())), label: `Paste (split at ${DELIMITER_NAME[split.delimiter]})`, split, didSplit };
  return { block: fromTsv(text), label: 'Paste', split, didSplit: false };
}
