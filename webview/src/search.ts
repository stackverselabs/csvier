export interface SearchOptions {
  query: string;
  regex: boolean;
  caseSensitive: boolean;
  wholeWord: boolean;
}

export interface SearchState extends SearchOptions {
  /** Hide rows without a match (otherwise only highlight). */
  filterRows: boolean;
}

export const emptySearch: SearchState = { query: '', regex: false, caseSensitive: false, wholeWord: false, filterRows: true };

export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Builds a RegExp from search options; returns null for an empty query and an Error for invalid regex. */
export function buildRegex(o: SearchOptions, flags = ''): RegExp | null | Error {
  if (!o.query) return null;
  let src = o.regex ? o.query : escapeRegex(o.query);
  if (o.wholeWord) src = `\\b(?:${src})\\b`;
  try {
    return new RegExp(src, flags + (o.caseSensitive ? '' : 'i') + 'u');
  } catch (e) {
    return e as Error;
  }
}
