import type { IFilterOptionDef } from 'ag-grid-community';

const cache = new Map<string, RegExp | null>();

function compile(src: string): RegExp | null {
  if (!cache.has(src)) {
    let re: RegExp | null = null;
    try {
      re = new RegExp(src, 'iu');
    } catch {
      re = null;
    }
    if (cache.size > 200) cache.clear();
    cache.set(src, re);
  }
  return cache.get(src)!;
}

/** Extra options for AG Grid's built-in text filter. */
export const regexFilterOption: IFilterOptionDef = {
  displayKey: 'regex',
  displayName: 'Matches regex',
  numberOfInputs: 1,
  predicate: ([pattern], cellValue) => {
    if (pattern == null || pattern === '') return true;
    const re = compile(String(pattern));
    return re ? re.test(cellValue == null ? '' : String(cellValue)) : false;
  },
};

export const notRegexFilterOption: IFilterOptionDef = {
  displayKey: 'notRegex',
  displayName: 'Does not match regex',
  numberOfInputs: 1,
  predicate: ([pattern], cellValue) => {
    if (pattern == null || pattern === '') return true;
    const re = compile(String(pattern));
    return re ? !re.test(cellValue == null ? '' : String(cellValue)) : true;
  },
};

export const TEXT_FILTER_OPTIONS = [
  'contains',
  'notContains',
  'equals',
  'notEqual',
  'startsWith',
  'endsWith',
  regexFilterOption,
  notRegexFilterOption,
  'blank',
  'notBlank',
] as const;
