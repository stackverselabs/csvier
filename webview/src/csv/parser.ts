/**
 * RFC 4180-style CSV parser that also records the text offsets of every record.
 *
 * Offsets are UTF-16 indices into the source string, which match VS Code
 * TextDocument offsets, so a record can be patched in place without touching
 * the rest of the file.
 *
 * - `starts[i]` is the index of the first character of record i.
 * - `ends[i]` is the index just past the record's content (before its line break).
 *
 * The parser is lenient: unterminated quotes run to EOF, and stray characters
 * after a closing quote are appended to the field.
 */
export interface ParseResult {
  records: string[][];
  starts: number[];
  ends: number[];
}

/**
 * `from` must be the start of a record (offset 0, or just after a record's line break). `stopAt` is asked before
 * each record with its start offset; returning true ends the parse there (used to re-parse only a changed part).
 */
export function parseCsv(
  text: string,
  delimiter: string,
  quote = '"',
  limit = Infinity,
  from = 0,
  stopAt?: (recordStart: number) => boolean,
): ParseResult {
  const D = delimiter.charCodeAt(0);
  const Q = quote.charCodeAt(0);
  const CR = 13;
  const LF = 10;
  const n = text.length;
  const records: string[][] = [];
  const starts: number[] = [];
  const ends: number[] = [];
  let i = from;

  while (i < n && records.length < limit) {
    if (stopAt !== undefined && stopAt(i)) break;
    const recStart = i;
    const fields: string[] = [];
    let recEnd: number;

    for (;;) {
      if (i < n && text.charCodeAt(i) === Q) {
        // Quoted field
        i++;
        let val = '';
        let segStart = i;
        for (;;) {
          const q = text.indexOf(quote, i);
          if (q === -1) {
            val += text.slice(segStart);
            i = n;
            break;
          }
          if (text.charCodeAt(q + 1) === Q) {
            // Escaped quote ("")
            val += text.slice(segStart, q + 1);
            i = q + 2;
            segStart = i;
            continue;
          }
          val += text.slice(segStart, q);
          i = q + 1;
          break;
        }
        // Lenient: keep anything between the closing quote and the next delimiter.
        const extraStart = i;
        while (i < n) {
          const c = text.charCodeAt(i);
          if (c === D || c === CR || c === LF) break;
          i++;
        }
        if (i > extraStart) val += text.slice(extraStart, i);
        fields.push(val);
      } else {
        const s = i;
        while (i < n) {
          const c = text.charCodeAt(i);
          if (c === D || c === CR || c === LF) break;
          i++;
        }
        fields.push(text.slice(s, i));
      }

      if (i >= n) {
        recEnd = n;
        break;
      }
      const c = text.charCodeAt(i);
      if (c === D) {
        i++;
        continue;
      }
      recEnd = i;
      i += c === CR && text.charCodeAt(i + 1) === LF ? 2 : 1;
      break;
    }

    records.push(fields);
    starts.push(recStart);
    ends.push(recEnd);
  }

  return { records, starts, ends };
}
