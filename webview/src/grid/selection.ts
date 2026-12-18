/**
 * Excel-style rectangular cell selection, in *display* coordinates:
 * `row` = displayed row index (after sort/filter), `col` = position among the
 * displayed data columns (the # column excluded). AG Grid's own range
 * selection is Enterprise-only, so this is implemented here.
 */
export interface CellPos {
  row: number;
  col: number;
}

export interface CellRange {
  r1: number;
  r2: number;
  c1: number;
  c2: number;
}

export const SEL_IN = 1;
export const SEL_TOP = 2;
export const SEL_BOTTOM = 4;
export const SEL_LEFT = 8;
export const SEL_RIGHT = 16;
/** The one selected cell (a single-cell selection): keeps its border while focus is elsewhere. */
export const SEL_ONE = 32;

export function toRange(a: CellPos, b: CellPos): CellRange {
  return { r1: Math.min(a.row, b.row), r2: Math.max(a.row, b.row), c1: Math.min(a.col, b.col), c2: Math.max(a.col, b.col) };
}

export function rangeRows(r: CellRange): number {
  return r.r2 - r.r1 + 1;
}

export function rangeCols(r: CellRange): number {
  return r.c2 - r.c1 + 1;
}

export function isMulti(r: CellRange | null): r is CellRange {
  return !!r && (r.r1 !== r.r2 || r.c1 !== r.c2);
}

export function inRange(r: CellRange, row: number, col: number): boolean {
  return row >= r.r1 && row <= r.r2 && col >= r.c1 && col <= r.c2;
}

/** Bit flags for painting a cell: inside the range, and which outer edges it sits on; SEL_ONE for a single cell. */
export function selFlags(r: CellRange, row: number, col: number): number {
  if (!inRange(r, row, col)) return 0;
  if (!isMulti(r)) return SEL_ONE;
  let f = SEL_IN;
  if (row === r.r1) f |= SEL_TOP;
  if (row === r.r2) f |= SEL_BOTTOM;
  if (col === r.c1) f |= SEL_LEFT;
  if (col === r.c2) f |= SEL_RIGHT;
  return f;
}

/** Read access used by cell class rules (must be stable; reads live state through refs). */
export interface SelectionAccess {
  flags(rowIndex: number, colId: string): number;
  rowSelected(rowIndex: number): boolean;
}
