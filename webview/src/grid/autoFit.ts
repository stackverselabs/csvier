import { AllCommunityModule, ColumnAutoSizeModule, type GridApi, type Module } from 'ag-grid-community';

/**
 * Every community module except ColumnAutoSize. With that module registered, AG Grid's React wrapper schedules a
 * setTimeout for every row whose data changes: replacing the rows of a 500k-row file (insert/delete rows, undo)
 * cost ~0.75 s in timers alone. Auto-fit is done here instead, measured the same way AG Grid measures.
 */
export const GRID_MODULES: Module[] = ((AllCommunityModule as Module & { dependsOn?: Module[] }).dependsOn ?? []).filter(
  (m) => m !== ColumnAutoSizeModule,
);

/** AG Grid's default autoSizePadding. */
const PADDING = 20;

/** Copies AG Grid's AutoWidthCalculator: a clone of the cell, in a parent carrying its row's classes. */
function cloneInto(el: HTMLElement, box: HTMLElement) {
  const clone = el.cloneNode(true) as HTMLElement;
  clone.style.width = '';
  clone.style.position = 'static';
  clone.style.left = '';
  clone.style.right = '';
  const parent = document.createElement('div');
  if (clone.classList.contains('ag-header-cell')) {
    parent.classList.add('ag-header', 'ag-header-row');
    parent.style.position = 'static';
  } else parent.classList.add('ag-row');
  const row = el.closest('.ag-header-row, .ag-row');
  if (row) for (const c of Array.from(row.classList)) if (c !== 'ag-row-position-absolute') parent.classList.add(c);
  parent.appendChild(clone);
  box.appendChild(parent);
}

/** Preferred width of a column: its header and every rendered cell, at their natural width, plus padding. */
function preferredWidth(root: HTMLElement, colId: string): number {
  const id = CSS.escape(colId);
  const header = root.querySelector<HTMLElement>(`.ag-header-cell[col-id="${id}"]`);
  if (!header) return -1; // not displayed
  // Measure inside the rows' own container, so the grid theme's cell padding and fonts apply.
  const viewport = root.querySelector<HTMLElement>('.ag-row')?.parentElement ?? root.querySelector<HTMLElement>('.ag-root') ?? root;
  const box = document.createElement('form');
  box.style.position = 'fixed';
  root.querySelectorAll<HTMLElement>(`.ag-row .ag-cell[col-id="${id}"]`).forEach((el) => cloneInto(el, box));
  cloneInto(header, box);
  viewport.appendChild(box);
  const w = box.offsetWidth;
  box.remove();
  return w + PADDING;
}

/**
 * Sizes columns to their content (the rendered rows and the header), like AG Grid's autoSizeColumns, capped at
 * `max` so long text does not produce enormous columns. All columns when `colIds` is omitted.
 */
export function autoFitColumns(api: GridApi, root: HTMLElement, colIds?: string[], max = 480): void {
  const ids = colIds ?? (api.getAllDisplayedColumns() ?? []).map((c) => c.getColId());
  const state: { colId: string; width: number }[] = [];
  for (const colId of ids) {
    const col = api.getColumn(colId);
    if (!col || col.getColDef().suppressAutoSize) continue;
    const w = preferredWidth(root, colId);
    if (w <= 0) continue;
    const min = col.getMinWidth();
    const colMax = col.getMaxWidth?.() ?? Infinity;
    state.push({ colId, width: Math.round(Math.min(max, colMax, Math.max(min, w))) });
  }
  if (state.length) api.applyColumnState({ state });
}
