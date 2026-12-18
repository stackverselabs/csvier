import type { ColDef, IRowNode, ValueGetterParams } from 'ag-grid-community';
import type { CustomHeaderProps } from 'ag-grid-react';
import type { ColumnInfo } from '../csv/inferTypes';
import { parseDate, parseNumber } from '../csv/inferTypes';
import type { RowItem } from '../view';
import { CellRenderer, RowNumberRenderer } from './CellRenderer';
import { HeaderCell } from './HeaderCell';
import { TEXT_FILTER_OPTIONS } from './filters/regexFilter';
import { SEL_BOTTOM, SEL_IN, SEL_LEFT, SEL_ONE, SEL_RIGHT, SEL_TOP, type SelectionAccess } from './selection';
import { scaleBackground, type ValueScale } from './valueScale';

/** Shared with cell/header components through AG Grid's `context`. Functions must be stable. */
export interface GridContext {
  highlight: RegExp | null;
  expectedFields: number;
  dataStart: number;
  cols: ColumnInfo[];
  /** Values/exclusion filters (outside AG Grid's own filter model). */
  isColFiltered: (colId: string) => boolean;
  openHeaderMenu: (c: number, anchor: HTMLElement, header: CustomHeaderProps, at?: { x: number; y: number }) => void;
  inspect: (r: number, c: number) => void;
  /** Is this cell flagged by the check highlighted in the Checks panel? (record index, column) */
  isIssue: (r: number, c: number) => boolean;
  /** "Color by value" for this column (number columns only), or null. */
  scaleOf: (c: number) => ValueScale | null;
  /**
   * Text to open this cell's editor with, when Shift+Enter / Alt+Enter in the one-line editor asked for a line break
   * (the cell re-opens in the multi-line editor carrying what was typed). Undefined otherwise. (record index, column)
   */
  pendingEdit: (r: number, c: number) => string | undefined;
}

export const ROW_COL_ID = '__row';

/** Colors in the column/row palette (--cc0…--cc7 in ui.css; same order as src/rainbow.ts). */
export const PALETTE_SIZE = 8;

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/**
 * Parsed number/date values per column, as a Float64Array indexed by record
 * index (NaN = blank or unparseable). Built once on first use, so sorting and
 * filtering 500k rows compare plain numbers instead of re-parsing strings.
 * Call clear() whenever cell values change.
 */
export class SortKeyCache {
  private cache = new Map<number, Float64Array>();
  /** Bumped by clear(), so per-column accessors know to refetch their array. */
  version = 0;
  constructor(private readonly records: () => string[][]) {}

  /** A fast per-column accessor: the array lookup is hoisted out of the comparator's hot path. */
  accessor(i: number, parse: (v: string) => number | null): (data: RowItem | undefined) => number {
    let arr: Float64Array | null = null;
    let ver = -1;
    return (data) => {
      if (!data) return NaN;
      if (ver !== this.version || arr === null) {
        arr = this.get(i, parse);
        ver = this.version;
      }
      return arr[data.i];
    };
  }

  get(i: number, parse: (v: string) => number | null): Float64Array {
    let keys = this.cache.get(i);
    if (!keys) {
      const recs = this.records();
      keys = new Float64Array(recs.length);
      for (let r = 0; r < recs.length; r++) {
        const v = parse(recs[r][i] ?? '');
        keys[r] = v === null ? NaN : v;
      }
      this.cache.set(i, keys);
    }
    return keys;
  }

  clear(): void {
    this.cache.clear();
    this.version++;
  }
}

/** Equal strings are common (repeated categories); skip the collator for them. */
function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return collator.compare(a, b);
}

/** Numeric compare with blanks (NaN) always last. */
const cmpNaNLast = (a: number, b: number) => {
  const an = a !== a;
  const bn = b !== b;
  if (an || bn) return an === bn ? 0 : an ? 1 : -1;
  return a - b;
};

/**
 * AG Grid's own sort compares through a per-call value lookup (≈2 s for 500k numbers). Every column therefore
 * reports "equal" to it (a stable sort of equal rows is one linear pass), and the real order is applied in the grid's
 * postSortRows hook by sortRowNodes: typed arrays and a tight comparator, ~10× faster.
 */
const NO_ORDER = () => 0;

export interface SortSpec {
  colId: string;
  desc: boolean;
}

/**
 * Sorts the grid's row nodes in place by the given columns (first = primary), with the same order AG Grid's
 * comparators gave: numbers and dates by value with blanks last (first when descending), text by a natural,
 * case-insensitive collation, '#' by row number; ties keep their current order.
 */
export function sortRowNodes(nodes: IRowNode<RowItem>[], specs: SortSpec[], cols: ColumnInfo[], keys: SortKeyCache): void {
  const n = nodes.length;
  if (n < 2 || specs.length === 0) return;
  const datas = nodes.map((x) => x.data);
  const byIndex = new Map(cols.map((c) => [String(c.index), c]));
  const cmps: ((a: number, b: number) => number)[] = [];
  for (const { colId, desc } of specs) {
    const sign = desc ? -1 : 1;
    if (colId === ROW_COL_ID) {
      const v = new Float64Array(n);
      for (let k = 0; k < n; k++) v[k] = datas[k]?.i ?? NaN;
      cmps.push((a, b) => sign * (v[a] - v[b]));
      continue;
    }
    const col = byIndex.get(colId);
    if (!col) continue;
    const i = col.index;
    if (col.type === 'number' || col.type === 'date') {
      const all = keys.get(i, col.type === 'number' ? parseNumber : parseDate);
      const v = new Float64Array(n);
      for (let k = 0; k < n; k++) {
        const d = datas[k];
        v[k] = d ? all[d.i] : NaN;
      }
      cmps.push((a, b) => sign * cmpNaNLast(v[a], v[b]));
    } else {
      const v: string[] = new Array(n);
      for (let k = 0; k < n; k++) v[k] = datas[k]?.c[i] ?? '';
      cmps.push((a, b) => sign * compareText(v[a], v[b]));
    }
  }
  if (!cmps.length) return;
  // A plain array: Array#sort is a TimSort, so already-ordered runs (common: ids, names in file order) are cheap.
  const order: number[] = new Array(n);
  for (let k = 0; k < n; k++) order[k] = k;
  const [first, ...rest] = cmps;
  order.sort(
    rest.length === 0
      ? (a, b) => first(a, b) || a - b
      : (a, b) => {
          let r = first(a, b);
          for (let j = 0; r === 0 && j < rest.length; j++) r = rest[j](a, b);
          return r || a - b;
        },
  );
  const before = nodes.slice();
  for (let k = 0; k < n; k++) nodes[k] = before[order[k]];
}

function tooltip(col: ColumnInfo): string {
  const sample = col.sampleSize ? ` (first ${col.sampleSize.toLocaleString()} rows)` : '';
  return `${col.name}\nType: ${col.type}${col.longText ? ' · long text' : ''}\nBlanks: ${col.blanks.toLocaleString()} · Distinct: ${col.distinct.toLocaleString()}${sample}`;
}

export function buildColumnDefs(
  cols: ColumnInfo[],
  isWrapped: (col: ColumnInfo) => boolean,
  keys: SortKeyCache,
  dataStart: number,
  sel: SelectionAccess,
): ColDef<RowItem>[] {
  const rowCol: ColDef<RowItem> = {
    colId: ROW_COL_ID,
    headerName: '#',
    headerTooltip: 'Data row number (hover a number to see its record in the file). Click to sort back to file order.',
    valueGetter: (p: ValueGetterParams<RowItem>) => (p.data ? p.data.i - dataStart + 1 : null),
    cellRenderer: RowNumberRenderer,
    pinned: 'left',
    lockPinned: true,
    lockPosition: 'left',
    suppressMovable: true,
    editable: false,
    filter: false,
    floatingFilter: false,
    resizable: true,
    width: 72,
    cellClass: 'rownum-cell',
    cellClassRules: {
      'sel-row': (p) => p.rowIndex != null && sel.rowSelected(p.rowIndex),
      // Column -1: the row has any cell (or the whole row) flagged by the highlighted check.
      issue: (p) => !!p.data && (p.context as GridContext).isIssue(p.data.i, -1),
    },
    comparator: NO_ORDER,
    tooltipValueGetter: () => undefined,
  };

  return [
    rowCol,
    ...cols.map((col): ColDef<RowItem> => {
      const i = col.index;
      const colId = String(i);
      const wrap = isWrapped(col);
      // Column color class: only visible when column colors are on (.colors-on), so toggling needs no rebuild.
      const cc = `cc cc-${i % PALETTE_SIZE}`;
      const def: ColDef<RowItem> = {
        colId: String(i),
        headerName: col.name,
        headerComponent: HeaderCell,
        headerComponentParams: { tooltip: tooltip(col) },
        valueGetter: (p) => p.data?.c[i] ?? '',
        width: col.width,
        wrapText: wrap,
        autoHeight: wrap,
        cellRenderer: CellRenderer,
        cellClass: col.type === 'number' ? `num ${cc}` : cc,
        headerClass: cc,
        cellClassRules: {
          sel: (p) => p.rowIndex != null && (sel.flags(p.rowIndex, colId) & SEL_IN) !== 0,
          'sel-t': (p) => p.rowIndex != null && (sel.flags(p.rowIndex, colId) & SEL_TOP) !== 0,
          'sel-b': (p) => p.rowIndex != null && (sel.flags(p.rowIndex, colId) & SEL_BOTTOM) !== 0,
          'sel-l': (p) => p.rowIndex != null && (sel.flags(p.rowIndex, colId) & SEL_LEFT) !== 0,
          'sel-r': (p) => p.rowIndex != null && (sel.flags(p.rowIndex, colId) & SEL_RIGHT) !== 0,
          'sel-one': (p) => p.rowIndex != null && (sel.flags(p.rowIndex, colId) & SEL_ONE) !== 0,
          issue: (p) => !!p.data && (p.context as GridContext).isIssue(p.data.i, i),
        },
        tooltipValueGetter: (p) => {
          const v = p.value == null ? '' : String(p.value);
          if (v.length <= 40 && !v.includes('\n')) return undefined;
          return v.length > 1500 ? v.slice(0, 1500) + '…' : v;
        },
        cellEditorSelector: (p) => {
          const pending = p.data ? (p.context as GridContext).pendingEdit(p.data.i, i) : undefined;
          const v = pending ?? (p.value == null ? '' : String(p.value));
          return v.length > 60 || v.includes('\n') || col.longText
            ? {
                component: 'agLargeTextCellEditor',
                popup: true,
                params: { maxLength: 10_000_000, rows: 12, cols: 70, ...(pending !== undefined && { value: pending }) },
              }
            : { component: 'agTextCellEditor' };
        },
      };

      if (col.type === 'number') {
        def.filter = 'agNumberColumnFilter';
        const key = keys.accessor(i, parseNumber);
        def.filterValueGetter = (p) => {
          const v = key(p.data);
          return v !== v ? null : v;
        };
        def.comparator = NO_ORDER;
        def.filterParams = { maxNumConditions: 4 };
        // "Color by value": the class switches the layer on and off (AG Grid never removes a style it has set).
        def.cellClassRules!.scaled = (p) => !!(p.context as GridContext).scaleOf(i);
        def.cellStyle = (p) => {
          const s = (p.context as GridContext).scaleOf(i);
          return s ? { '--cv-scale': scaleBackground(key(p.data), s), '--cv-scale-h': s.mode === 'bars' ? '62%' : '100%' } : undefined;
        };
      } else if (col.type === 'date') {
        def.filter = 'agDateColumnFilter';
        const key = keys.accessor(i, parseDate);
        def.filterValueGetter = (p) => {
          const ms = key(p.data);
          if (ms !== ms) return null;
          const d = new Date(ms);
          return new Date(d.getFullYear(), d.getMonth(), d.getDate());
        };
        def.comparator = NO_ORDER;
        // "Between 1 Jan and 31 Jan" includes both days (also used by the profile's histogram).
        def.filterParams = { maxNumConditions: 4, inRangeInclusive: true };
      } else {
        def.filter = 'agTextColumnFilter';
        def.filterParams = { filterOptions: [...TEXT_FILTER_OPTIONS], maxNumConditions: 4, trimInput: false };
        def.comparator = NO_ORDER;
      }
      return def;
    }),
  ];
}
