import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AgGridReact, type CustomHeaderProps } from 'ag-grid-react';
import {
  ModuleRegistry,
  type CellContextMenuEvent,
  type CellEditRequestEvent,
  type CellFocusedEvent,
  type CellMouseDownEvent,
  type CellMouseOverEvent,
  type ColDef,
  type ColumnResizedEvent,
  type ColumnState,
  type GetRowIdParams,
  type GridApi,
  type GridReadyEvent,
  type IRowNode,
  type ModelUpdatedEvent,
  type PostSortRowsParams,
  type RowClassParams,
  type RowClassRules,
  type SuppressKeyboardEventParams,
  type NavigateToNextCellParams,
  type CellPosition,
} from 'ag-grid-community';
import type { EncodingInfo, ExportPrefs, Settings, ViewState } from '../../src/shared/messages';
import { DocSync, onMessage, post } from './bridge';
import { CsvModel, type TextEdit } from './csv/model';
import { delimiterLabel, detectDelimiter, detectHeaderRow } from './csv/dialect';
import { toTsv } from './csv/serialize';
import { cellAtOffset, fieldOffset } from './csv/fields';
import { inRange, isMulti, rangeCols, rangeRows, selFlags, toRange, type CellPos, type CellRange, type SelectionAccess } from './grid/selection';
import { parseDate, parseNumber, type ColumnInfo } from './csv/inferTypes';
import { computeView, type RowItem } from './view';
import { autoFitColumns, GRID_MODULES } from './grid/autoFit';
import { buildColumnDefs, PALETTE_SIZE, ROW_COL_ID, SortKeyCache, sortRowNodes, type GridContext } from './grid/columnDefs';
import { gridTheme } from './grid/theme';
import { columnRange, type ScaleMode, type ValueScale } from './grid/valueScale';
import { ValuesFilter } from './grid/filters/ValuesFilter';
import { buildRegex, emptySearch, type SearchState } from './search';
import { reorderFields } from './csv/reorder';
import { DELIMITER_NAME, pasteBlock, type PasteMode } from './csv/pasteSplit';
import { clipboardKeyOwner, dropTextCursor, isTypingTarget } from './gridKeys';
import { SearchBar, type ReplaceRequest } from './toolbar/SearchBar';
import { HeaderSettings } from './toolbar/HeaderSettings';
import { FilterChips, describeFilter, describeValues, type Chip, type RowLegend, type ScaleLegend } from './toolbar/FilterChips';
import { Inspector, type FindArrival, type InspectorFind } from './panels/Inspector';
import { RecordView } from './panels/RecordView';
import { ColumnsPanel, type ColState } from './panels/ColumnsPanel';
import { Overview } from './panels/Overview';
import { ChecksPanel, type CheckRef } from './panels/ChecksPanel';
import { ProfilePanel, type ProfileScope } from './panels/ProfilePanel';
import { PROFILE_ENABLED } from './features';
import { profileColumn, type Bin, type ColumnProfile } from './csv/profile';
import type { ColumnRenderMode } from './panels/render/detectFormat';
import { CHECKS, isHit, rowsFor, runChecksSliced, suggestKeyColumn, type CheckResult } from './checks';
import { exportText, FORMAT_EXT, writeSqlInList, type ExportTable } from './csv/exportFormats';
import { ExportDialog, type ExportScope, type ResolvedExport } from './toolbar/ExportDialog';
import { CleanupDialog, CLEANUP_LABEL } from './toolbar/CleanupDialog';
import { DEFAULT_CLEANUP, planCleanup, type CleanupOptions, type CleanupPlan } from './csv/cleanup';
import { Menu, Popover, type ActionItem, type MenuItem, type MenuState } from './ui/Menu';
import { ShortcutsHelp } from './ui/ShortcutsHelp';
import { Icon } from './icons';

ModuleRegistry.registerModules(GRID_MODULES);

type PanelTab = NonNullable<ViewState['panelTab']>;
type WrapMode = NonNullable<ViewState['wrapMode']>;
type Density = NonNullable<ViewState['density']>;

const ROW_HEIGHT: Record<Density, number> = { compact: 22, normal: 26, comfortable: 34 };
/** Below this editor width the side panel becomes an icon rail with an overlay drawer. */
const COMPACT_WIDTH = 900;
const PANEL_TABS: { id: PanelTab; label: string; icon: string }[] = [
  { id: 'overview', label: 'Overview', icon: 'overview' },
  { id: 'inspector', label: 'Inspector', icon: 'paragraph' },
  { id: 'record', label: 'Record', icon: 'record' },
  { id: 'columns', label: 'Columns', icon: 'columns' },
  // FEATURE: profile — the Profile tab (see webview/src/features.ts).
  ...(PROFILE_ENABLED ? [{ id: 'profile' as const, label: 'Profile', icon: 'profile' }] : []),
  { id: 'checks', label: 'Checks', icon: 'checks' },
];
/** How column positions change in the file: `to` maps an old position to its new one (null = deleted). */
/**
 * auto: tab-separated (Excel), or split at commas/semicolons when the text is clearly a table;
 * split: always split at the detected delimiter; lines: one line per cell (no splitting); cell: all of it in one cell.
 */

interface ColumnRemap {
  to: (old: number) => number | null;
  /** Number of columns afterwards. */
  count: number;
  /** Show the columns in file order afterwards, or keep the current (dragged) order. */
  order: 'file' | 'keep';
}

const EMPTY_PREFS: ExportPrefs = {};
const FORMAT_LABEL = { csv: 'CSV', tsv: 'TSV', markdown: 'Markdown', json: 'JSON' } as const;
const VIEW_MODES: { id: ColumnRenderMode; label: string }[] = [
  { id: 'auto', label: 'Auto-detect' },
  { id: 'raw', label: 'Raw' },
  { id: 'markdown', label: 'Markdown' },
  { id: 'html', label: 'HTML' },
  { id: 'json', label: 'JSON' },
];

// Stable empty fallbacks: a fresh {} each render would re-trigger filtering (and cancel edits).
const EMPTY_MODES: Record<string, string> = {};
const EMPTY_FILTERS: Record<string, string[]> = {};
const EMPTY_BOOLS: Record<string, boolean> = {};

const getRowId = (p: GetRowIdParams<RowItem>) => String(p.data.i);

const short = (v: string, n = 28) => (v.length > n ? v.slice(0, n) + '…' : v);
const fmtNum = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 4 });

function toSets(rec: Record<string, string[]>): Map<number, Set<string>> {
  const m = new Map<number, Set<string>>();
  for (const [k, v] of Object.entries(rec)) m.set(Number(k), new Set(v));
  return m;
}

interface PendingEdit {
  r: number;
  c: number;
  value: string;
  caret: number;
}

/**
 * Shift+Enter or Alt+Enter while editing a cell inserts a line break (Alt+Enter as in Excel).
 * - Multi-line editor (textarea): AG Grid already lets Shift+Enter through; Alt+Enter is inserted here.
 * - One-line editor (input): it cannot hold a line break, so the cell re-opens in the multi-line editor with the
 *   typed text plus the line break (via GridContext.pendingEdit). Cancel + re-open adds no undo step.
 * Returns true when the key was handled (AG Grid then must not treat it as "save").
 */
function newLineInEditor(
  p: SuppressKeyboardEventParams<RowItem>,
  e: KeyboardEvent,
  pending: { current: PendingEdit | null },
): boolean {
  if (e.key !== 'Enter' || !(e.shiftKey || e.altKey) || e.ctrlKey || e.metaKey) return false;
  const t = e.target;
  if (t instanceof HTMLTextAreaElement) {
    if (e.shiftKey) return false; // the textarea inserts it itself
    e.preventDefault();
    t.setRangeText('\n', t.selectionStart, t.selectionEnd, 'end');
    t.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
  if (!(t instanceof HTMLInputElement) || !p.data || p.node.rowIndex == null) return true;
  e.preventDefault();
  const start = t.selectionStart ?? t.value.length;
  const end = t.selectionEnd ?? start;
  const colKey = p.column.getColId();
  const rowIndex = p.node.rowIndex;
  pending.current = { r: p.data.i, c: Number(colKey), value: t.value.slice(0, start) + '\n' + t.value.slice(end), caret: start + 1 };
  // Outside AG Grid's key handling: cancel the one-line editor, wait until React has removed it (AG Grid would
  // otherwise reuse it), then re-open the cell in the multi-line editor (F2 = no select-all).
  const { api } = p;
  const caret = start + 1;
  setTimeout(() => {
    api.stopEditing(true);
    let frames = 0;
    const reopen = () => {
      if (document.querySelector('.ag-cell-edit-wrapper') && ++frames < 30) return void requestAnimationFrame(reopen);
      api.startEditingCell({ rowIndex, colKey, key: 'F2' });
      requestAnimationFrame(() => {
        pending.current = null;
        const ta = document.querySelector<HTMLTextAreaElement>('.ag-large-text textarea');
        if (!ta) return;
        ta.focus();
        ta.setSelectionRange(caret, caret);
      });
    };
    requestAnimationFrame(reopen);
  });
  return true;
}

export function App() {
  const sync = useRef(new DocSync()).current;
  const modelRef = useRef<CsvModel | null>(null);
  const fileNameRef = useRef('');
  const apiRef = useRef<GridApi<RowItem> | null>(null);

  const [loaded, setLoaded] = useState(false);
  const [structRev, setStructRev] = useState(0);
  const [dataRev, setDataRev] = useState(0);
  const [vs, setVs] = useState<ViewState>({});
  const vsRef = useRef(vs);
  vsRef.current = vs;
  const [settings, setSettings] = useState<Settings>({ allowRemoteImages: false, wrapLongText: false, columnColors: false, columnLines: true, readOnlyByDefault: false });
  /** Why VS Code treats the file as read-only (cannot be unlocked here), or null. */
  const [systemReadOnly, setSystemReadOnly] = useState<string | null>(null);
  const [encoding, setEncoding] = useState<EncodingInfo | null>(null);
  /** FEATURE: web-host. 'web' in the website's browser version: no File view; encoding is picked by the page. */
  const [host, setHost] = useState<'vscode' | 'web'>('vscode');
  const inBrowser = host === 'web';

  const [focus, setFocus] = useState<{ r: number; c: number } | null>(null);
  const focusRef = useRef(focus);
  focusRef.current = focus;
  // Narrow editor: panel shown as a drawer over the grid (not persisted, so widening restores the docked panel).
  const appRef = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [search, setSearch] = useState<SearchState>(emptySearch);
  const [debounced, setDebounced] = useState<SearchState>(emptySearch);
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [shownCount, setShownCount] = useState(0);
  const [matchRows, setMatchRows] = useState<number | null>(null);
  const [status, setStatus] = useState('');
  /** A one-click follow-up shown next to the status message (e.g. paste the other way). */
  const [statusAction, setStatusAction] = useState<{ label: string; title: string; run: () => void } | null>(null);
  const [colState, setColState] = useState<ColState[]>([]);
  const [filterModel, setFilterModel] = useState<Record<string, Record<string, unknown>>>({});
  // Excel-style selection (display coordinates). Lives in a ref so cell class rules can read it; selTick re-renders React.
  const selRef = useRef<{ anchor: CellPos | null; head: CellPos | null; rowMode: boolean }>({ anchor: null, head: null, rowMode: false });
  const [selTick, setSelTick] = useState(0);
  const dragRef = useRef<{ rowMode: boolean } | null>(null);
  const mouseDownAtRef = useRef(0);
  const mouseIsDownRef = useRef(false);
  const colPosRef = useRef(new Map<string, number>());
  const pasteReq = useRef<{ id: number; done: boolean; mode: PasteMode } | null>(null);
  const pasteSeq = useRef(0);
  const lastPasteAt = useRef(0);
  const pasteRef = useRef<(text: string, mode?: PasteMode) => void>(() => {});
  /** "Paste without splitting" / "Split at commas": undo the paste, then paste again this way. */
  const repasteRef = useRef<{ text: string; mode: PasteMode; before: string; anchor: CellPos; head: CellPos; ready: boolean } | null>(null);
  const pendingSelRef = useRef<{ anchor: CellPos; head: CellPos } | null>(null);
  const gridKeyRef = useRef<(e: KeyboardEvent) => boolean>(() => false);
  /** A cell re-opening in the multi-line editor after Shift/Alt+Enter in the one-line editor (see newLineInEditor). */
  const pendingEditRef = useRef<PendingEdit | null>(null);

  const [menu, setMenu] = useState<MenuState | null>(null);
  const [valuesPop, setValuesPop] = useState<{ c: number; x: number; y: number } | null>(null);
  const [renamePop, setRenamePop] = useState<{ c: number; x: number; y: number } | null>(null);
  const [gotoPop, setGotoPop] = useState<{ x: number; y: number } | null>(null);
  const [exportPop, setExportPop] = useState<{ x: number; y: number } | null>(null);
  const [cleanupPop, setCleanupPop] = useState<{ x: number; y: number } | null>(null);
  const [cleanupOpts, setCleanupOpts] = useState<CleanupOptions>(DEFAULT_CLEANUP);
  const [helpOpen, setHelpOpen] = useState(false);
  // Checks panel: results, the check highlighted in the grid, and the check the rows are filtered to.
  const [checkResults, setCheckResults] = useState<CheckResult[] | null>(null);
  const [activeCheck, setActiveCheck] = useState<CheckRef | null>(null);
  const [checkFilter, setCheckFilter] = useState<(CheckRef & { label: string; rows: Set<number> }) | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const switchRef = useRef<() => void>(() => {});
  const restoredRef = useRef(false);
  const autoSwitchedRef = useRef(false);
  const pendingFocusRef = useRef<{ r: number; c: number } | null>(null);
  const remapRef = useRef<((plan: ColumnRemap) => void) | null>(null);
  const visibleColsRef = useRef<number[]>([]);

  const hasHeader = vs.hasHeader ?? false;
  const headerRow = vs.headerRow ?? 0;
  const wrapMode: WrapMode = vs.wrapMode ?? (settings.wrapLongText ? 'long' : 'none');
  const wrapCols = vs.wrapCols ?? EMPTY_BOOLS;
  const density: Density = vs.density ?? 'normal';
  const floatingFilters = vs.floatingFilters ?? true;
  const columnLines = vs.columnLines ?? settings.columnLines;
  const panelOpen = vs.panelOpen ?? true;
  // A saved tab that is no longer offered (a switched-off or removed feature) falls back to the Overview.
  const panelTab: PanelTab = PANEL_TABS.some((t) => t.id === vs.panelTab) ? vs.panelTab! : 'overview';
  const panelWidth = vs.panelWidth ?? 380;
  const renderModes = vs.renderModes ?? EMPTY_MODES;
  const valueFilters = vs.valueFilters ?? EMPTY_FILTERS;
  const excludeFilters = vs.excludeFilters ?? EMPTY_FILTERS;
  const colorBy = vs.colorBy;
  const valueScales = vs.valueScales;
  // Read-only: forced by VS Code, or locked by the user (per file, default from csvier.readOnlyByDefault).
  const locked = !!systemReadOnly || (vs.locked ?? settings.readOnlyByDefault);
  const lockedMsg = systemReadOnly ? `Read-only: ${systemReadOnly}` : 'Read-only: click the lock in the toolbar to allow editing.';
  const lockedRef = useRef({ locked, msg: lockedMsg });
  lockedRef.current = { locked, msg: lockedMsg };
  /** Edit commands in menus: greyed out while the file is locked. */
  const whenEditable = useCallback(
    (item: MenuItem): MenuItem => (lockedRef.current.locked ? { ...(item as ActionItem), disabled: true, title: lockedRef.current.msg } : item),
    [],
  );

  const updateVs = useCallback((patch: Partial<ViewState>) => setVs((v) => ({ ...v, ...patch })), []);
  const closeMenu = useCallback(() => setMenu(null), []);

  // ---------- Loading & sync with the extension ----------

  const loadText = useCallback(
    (text: string, version: number, state: ViewState) => {
      // A new version of the open file (undo, redo, File view edits) re-parses only what changed.
      const m = CsvModel.fromNewText(modelRef.current, text, fileNameRef.current, { delimiter: state.delimiter || undefined, quote: state.quote || undefined });
      modelRef.current = m;
      sync.reset(version);
      setStructRev((x) => x + 1);
    },
    [sync],
  );

  useEffect(() => {
    const off = onMessage((msg) => {
      switch (msg.type) {
        case 'init': {
          fileNameRef.current = msg.fileName;
          setHost(msg.host ?? 'vscode'); // FEATURE: web-host
          setSettings(msg.settings);
          setSystemReadOnly(msg.readOnly ?? null);
          if (msg.encoding) setEncoding(msg.encoding);
          const st: ViewState = { ...(msg.state ?? {}) };
          loadText(msg.text, msg.version, st);
          if (st.hasHeader === undefined) Object.assign(st, detectHeaderRow(modelRef.current!.records));
          restoredRef.current = false;
          // Coming from File mode: focus the cell under the text cursor.
          if (msg.focusOffset !== undefined) {
            const m = modelRef.current!;
            const cell = cellAtOffset(m.text, m.starts, m.ends, msg.focusOffset, m.dialect.delimiter, m.dialect.quote);
            const dataStart = st.hasHeader ? (st.headerRow ?? 0) + 1 : 0;
            if (cell) pendingFocusRef.current = { r: Math.max(cell.record, dataStart), c: cell.field };
          }
          setVs(st);
          setLoaded(true);
          break;
        }
        case 'requestSwitch':
          switchRef.current();
          break;
        case 'update': {
          const rp = repasteRef.current;
          if (rp) {
            if (msg.text === rp.before) rp.ready = true;
            else repasteRef.current = null;
          }
          // Undo/redo of the last column change: its settings go back (or forth) with it.
          const lc = lastColChangeRef.current;
          if (lc?.applied === 'redo' && msg.text === lc.before) {
            remapRef.current?.(lc.undo);
            lc.applied = 'undo';
          } else if (lc?.applied === 'undo' && msg.text === lc.after) {
            remapRef.current?.(lc.redo);
            lc.applied = 'redo';
          }
          loadText(msg.text, msg.version, vsRef.current);
          break;
        }
        case 'reject':
          loadText(msg.text, msg.version, vsRef.current);
          setStatus(msg.reason);
          break;
        case 'ack':
          sync.ack(msg.id, msg.version);
          break;
        case 'readOnly':
          setSystemReadOnly(msg.reason);
          break;
        case 'encoding':
          setEncoding(msg.encoding);
          break;
        case 'settings':
          setSettings(msg.settings);
          break;
        case 'clipboard': {
          const req = pasteReq.current;
          if (req && req.id === msg.id && !req.done) {
            req.done = true;
            lastPasteAt.current = Date.now();
            pasteRef.current(msg.text, req.mode);
          }
          break;
        }
      }
    });
    post({ type: 'ready' });
    return off;
  }, [loadText, sync]);

  const model = modelRef.current;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const view = useMemo(() => (model ? computeView(model, hasHeader, headerRow) : null), [structRev, hasHeader, headerRow]);
  // A new view means re-parsed records, so start with a fresh sort-key cache.
  const sortKeys = useMemo(() => new SortKeyCache(() => modelRef.current?.records ?? []), [view]);
  // The real sort (AG Grid's comparators are no-ops; see sortRowNodes).
  const postSortRows = useCallback(
    (p: PostSortRowsParams<RowItem>) => {
      if (!view) return;
      const specs = p.api
        .getColumnState()
        .filter((s) => s.sort)
        .sort((a, b) => (a.sortIndex ?? 0) - (b.sortIndex ?? 0))
        .map((s) => ({ colId: s.colId, desc: s.sort === 'desc' }));
      sortRowNodes(p.nodes, specs, view.cols, sortKeys);
    },
    [view, sortKeys],
  );

  const isWrapped = useCallback(
    (col: ColumnInfo) => wrapCols[String(col.index)] ?? (wrapMode === 'all' || (wrapMode === 'long' && col.longText)),
    [wrapCols, wrapMode],
  );
  // ---------- Selection (Excel-style ranges) ----------

  const getRange = useCallback((): CellRange | null => {
    const { anchor, head } = selRef.current;
    return anchor && head ? toRange(anchor, head) : null;
  }, []);

  const selAccess = useMemo<SelectionAccess>(
    () => ({
      flags: (rowIndex, colId) => {
        const r = getRange();
        if (!r) return 0;
        const col = colPosRef.current.get(colId);
        return col === undefined ? 0 : selFlags(r, rowIndex, col);
      },
      rowSelected: (rowIndex) => {
        const r = getRange();
        return isMulti(r) && rowIndex >= r.r1 && rowIndex <= r.r2;
      },
    }),
    [getRange],
  );

  const setSelection = useCallback((anchor: CellPos | null, head: CellPos | null, rowMode = false) => {
    const prev = selRef.current;
    if (prev.anchor?.row === anchor?.row && prev.anchor?.col === anchor?.col && prev.head?.row === head?.row && prev.head?.col === head?.col && prev.rowMode === rowMode) return;
    selRef.current = { anchor, head, rowMode };
    apiRef.current?.refreshCells(); // re-applies cell class rules only (no re-render)
    setSelTick((t) => t + 1);
  }, []);

  const lastCol = () => Math.max(0, visibleColsRef.current.length - 1);

  const colDefs = useMemo<ColDef<RowItem>[]>(
    () => (view ? buildColumnDefs(view.cols, isWrapped, sortKeys, view.dataStart, selAccess) : []),
    [view, isWrapped, sortKeys, selAccess],
  );

  const rowLabel = useCallback((r: number) => r - (view?.dataStart ?? 0) + 1, [view]);

  useEffect(() => {
    if (view) setVisibleCols(view.cols.map((c) => c.index));
    const api = apiRef.current;
    if (api && view) refreshVisibleCols(api);
    // Rows/columns were rebuilt: keep a selection requested by the edit (e.g. a paste), else drop it.
    const pending = pendingSelRef.current;
    pendingSelRef.current = null;
    if (pending) setSelection(pending.anchor, pending.head);
    else {
      const { head } = selRef.current;
      setSelection(head, head);
    }
    // The paste was undone: paste it again the other way, at the same place.
    const rp = repasteRef.current;
    if (rp?.ready) {
      repasteRef.current = null;
      setSelection(rp.anchor, rp.head);
      pasteRef.current(rp.text, rp.mode);
    }
  }, [view]);

  // ---------- Persisting view state ----------

  const persistTimer = useRef<number | undefined>(undefined);
  const schedulePersist = useCallback(() => {
    window.clearTimeout(persistTimer.current);
    persistTimer.current = window.setTimeout(() => {
      const api = apiRef.current;
      const state: ViewState = { ...vsRef.current };
      if (api && restoredRef.current) {
        state.columnState = api.getColumnState();
        state.filterModel = api.getFilterModel();
      }
      post({ type: 'saveState', state });
    }, 400);
  }, []);

  useEffect(() => {
    if (loaded) schedulePersist();
  }, [vs, loaded, schedulePersist]);

  // ---------- Filtering & search ----------

  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(search), 150);
    return () => window.clearTimeout(t);
  }, [search]);

  const searchRe = useMemo(
    () => buildRegex(debounced),
    [debounced.query, debounced.regex, debounced.caseSensitive, debounced.wholeWord], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const searchError = searchRe instanceof Error ? searchRe.message : null;
  const testRe = searchRe instanceof RegExp ? searchRe : null;
  const highlightRe = useMemo(() => (testRe ? new RegExp(testRe.source, testRe.flags + 'g') : null), [testRe]);

  const filterRef = useRef<{ search: RegExp | null; values: Map<number, Set<string>>; exclude: Map<number, Set<string>>; rows: Set<number> | null }>({
    search: null,
    values: new Map(),
    exclude: new Map(),
    rows: null,
  });

  const valueFilterMap = useMemo(() => toSets(valueFilters), [valueFilters]);
  const excludeFilterMap = useMemo(() => toSets(excludeFilters), [excludeFilters]);

  const isExternalFilterPresent = useCallback(() => {
    const f = filterRef.current;
    return !!f.search || f.values.size > 0 || f.exclude.size > 0 || !!f.rows;
  }, []);
  const doesExternalFilterPass = useCallback((node: IRowNode<RowItem>) => {
    const f = filterRef.current;
    if (f.rows && !f.rows.has(node.data!.i)) return false;
    const c = node.data!.c;
    for (const [ci, allowed] of f.values) if (!allowed.has(c[ci] ?? '')) return false;
    for (const [ci, banned] of f.exclude) if (banned.has(c[ci] ?? '')) return false;
    if (f.search) {
      const re = f.search;
      for (const ci of visibleColsRef.current) if (re.test(c[ci] ?? '')) return true;
      return false;
    }
    return true;
  }, []);

  const countMatchRows = useCallback(() => {
    const api = apiRef.current;
    if (!api || !testRe) return setMatchRows(null);
    if (debounced.filterRows) return setMatchRows(api.getDisplayedRowCount());
    let n = 0;
    api.forEachNodeAfterFilterAndSort((node) => {
      const c = node.data!.c;
      for (const ci of visibleColsRef.current)
        if (testRe.test(c[ci] ?? '')) {
          n++;
          break;
        }
    });
    setMatchRows(n);
  }, [testRe, debounced.filterRows]);

  useEffect(() => {
    filterRef.current = { search: debounced.filterRows ? testRe : null, values: valueFilterMap, exclude: excludeFilterMap, rows: checkFilter?.rows ?? null };
    const api = apiRef.current;
    if (!api) return;
    api.onFilterChanged();
    api.refreshHeader();
    countMatchRows();
  }, [testRe, debounced.filterRows, valueFilterMap, excludeFilterMap, countMatchRows, checkFilter]);

  // ---------- Grid context (shared with header & cell components) ----------

  // Context functions are stable wrappers around the latest handlers.
  const ctxHandlers = useRef<Pick<GridContext, 'isColFiltered' | 'openHeaderMenu' | 'inspect'>>({
    isColFiltered: () => false,
    openHeaderMenu: () => {},
    inspect: () => {},
  });
  /** The check highlighted in the grid (read by cell class rules). */
  const issueRef = useRef<{ res: CheckResult | null; part?: string }>({ res: null });
  /** "Color by value" per column, with the column's range (read by cell styles). */
  const scaleRef = useRef<Map<number, ValueScale>>(new Map());
  const ctxFns = useMemo(
    () => ({
      isColFiltered: (id: string) => ctxHandlers.current.isColFiltered(id),
      openHeaderMenu: (...a: Parameters<GridContext['openHeaderMenu']>) => ctxHandlers.current.openHeaderMenu(...a),
      inspect: (r: number, c: number) => ctxHandlers.current.inspect(r, c),
      isIssue: (r: number, c: number) => {
        const { res, part } = issueRef.current;
        if (!res) return false;
        if (c !== -1) return isHit(res, r, c, part);
        const list = res.hits.get(r);
        return !!list && (!part || list.some((h) => h.part === part));
      },
      scaleOf: (c: number) => scaleRef.current.get(c) ?? null,
      pendingEdit: (r: number, c: number) => {
        const p = pendingEditRef.current;
        return p && p.r === r && p.c === c ? p.value : undefined;
      },
    }),
    [],
  );
  const gridContext = useMemo<GridContext>(
    () => ({
      ...ctxFns,
      highlight: highlightRe,
      expectedFields: view?.expectedFields ?? 0,
      dataStart: view?.dataStart ?? 0,
      cols: view?.cols ?? [],
    }),
    [ctxFns, highlightRe, view],
  );
  useEffect(() => {
    apiRef.current?.refreshCells({ force: true });
    apiRef.current?.refreshHeader();
  }, [gridContext]);

  const defaultColDef = useMemo<ColDef<RowItem>>(
    () => ({
      sortable: true,
      resizable: true,
      editable: !locked,
      floatingFilter: floatingFilters,
      minWidth: 48,
      // Selection keys (Shift+arrows, Delete, …) are handled by CSVier, not AG Grid.
      // While editing, Shift+Enter / Alt+Enter insert a line break (see newLineInEditor).
      suppressKeyboardEvent: (p: SuppressKeyboardEventParams<RowItem>) =>
        p.event.type === 'keydown' &&
        (p.editing
          ? newLineInEditor(p, p.event as KeyboardEvent, pendingEditRef)
          : gridKeyRef.current(p.event as KeyboardEvent)),
    }),
    [floatingFilters, locked],
  );

  // ---------- Grid helpers ----------

  function setVisibleCols(cols: number[]) {
    visibleColsRef.current = cols;
    colPosRef.current = new Map(cols.map((c, i) => [String(c), i]));
  }

  function refreshVisibleCols(api: GridApi<RowItem>) {
    setVisibleCols(
      api
        .getAllDisplayedColumns()
        .map((c) => c.getColId())
        .filter((id) => id !== ROW_COL_ID)
        .map(Number),
    );
  }

  const refreshColState = useCallback(() => {
    const api = apiRef.current;
    if (!api) return;
    setColState(api.getColumnState().map((s) => ({ colId: s.colId, hide: s.hide, pinned: s.pinned })));
    setFilterModel((api.getFilterModel() ?? {}) as Record<string, Record<string, unknown>>);
  }, []);

  /**
   * Gives DOM focus back to the grid at the selected cell (the grid itself if that cell is not rendered), so the
   * paste VS Code delivers next lands in the grid and not in a text field it re-focuses (see gridKeys.ts).
   */
  const refocusGrid = useCallback(() => {
    const api = apiRef.current;
    const { head } = selRef.current;
    const c = head ? visibleColsRef.current[head.col] : undefined;
    if (api && head && c !== undefined) api.setFocusedCell(head.row, String(c));
    const active = document.activeElement;
    if (!active?.closest('.grid-wrap')) gridWrapRef.current?.focus({ preventScroll: true });
  }, []);

  const focusCell = useCallback((displayIndex: number, c: number) => {
    const api = apiRef.current;
    if (!api || displayIndex < 0) return;
    api.ensureIndexVisible(displayIndex, 'middle');
    api.ensureColumnVisible(String(c));
    api.setFocusedCell(displayIndex, String(c));
  }, []);

  const openPanel = useCallback(
    (tab: PanelTab) => {
      if (compact) {
        updateVs({ panelTab: tab });
        setDrawerOpen(true);
      } else updateVs({ panelOpen: true, panelTab: tab });
    },
    [updateVs, compact],
  );

  // ---------- Table ⇄ File mode, column colors, row colors ----------

  /** Reopens the file in VS Code's text editor, with the cursor on the focused cell. */
  /** Text offset of the focused cell, so the text editor opens on it. */
  const focusOffset = (): number | undefined => {
    const m = modelRef.current;
    const f = focusRef.current;
    return m && f && f.r < m.starts.length ? fieldOffset(m.text, m.starts[f.r], m.ends[f.r], f.c, m.dialect.delimiter, m.dialect.quote) : undefined;
  };
  const switchToFile = useCallback(() => post({ type: 'switchMode', offset: focusOffset() }), []); // eslint-disable-line react-hooks/exhaustive-deps
  switchRef.current = switchToFile;

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  /** Global setting, shared with File mode; applied here right away, VS Code echoes it back. */
  const toggleColumnColors = useCallback(() => {
    const on = !settingsRef.current.columnColors;
    setSettings((s) => ({ ...s, columnColors: on }));
    post({ type: 'setColumnColors', on });
  }, []);

  /** "Color rows by this column": the most common values get a palette color each. */
  const rowColors = useMemo(() => {
    if (!view || colorBy === undefined) return null;
    const col = Number(colorBy);
    if (!view.cols[col]) return null;
    const counts = new Map<string, number>();
    for (const r of view.rowData) {
      const v = r.c[col] ?? '';
      counts.set(v, (counts.get(v) ?? 0) + 1);
    }
    const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, PALETTE_SIZE);
    return {
      col,
      map: new Map(top.map(([v], k) => [v, k])),
      items: top.map(([value, count], color) => ({ value, count, color })),
      others: counts.size - top.length,
      key: `${col}\u0000${top.map(([v]) => v).join('\u0000')}`,
    };
  }, [view, colorBy, dataRev]); // eslint-disable-line react-hooks/exhaustive-deps
  const rowColorsRef = useRef(rowColors);
  rowColorsRef.current = rowColors;
  // Stable rules (read the latest colors through the ref); re-evaluated by AG Grid when row data changes.
  const rowClassRules = useMemo<RowClassRules<RowItem>>(() => {
    const rules: RowClassRules<RowItem> = {};
    for (let k = 0; k < PALETTE_SIZE; k++) {
      rules[`rc-${k}`] = (p: RowClassParams<RowItem>) => {
        const rc = rowColorsRef.current;
        return !!rc && !!p.data && rc.map.get(p.data.c[rc.col] ?? '') === k;
      };
    }
    return rules;
  }, []);
  const rowColorKey = rowColors?.key ?? '';
  useEffect(() => {
    apiRef.current?.redrawRows();
  }, [rowColorKey]);

  const setColorBy = useCallback((c: number | null) => updateVs({ colorBy: c === null ? undefined : String(c) }), [updateVs]);

  /** "Color by value": each chosen number column with its smallest and largest value (all data rows, not just shown). */
  const scales = useMemo(() => {
    const out = new Map<number, ValueScale>();
    if (!view || !valueScales) return out;
    for (const [k, mode] of Object.entries(valueScales)) {
      const c = Number(k);
      if (view.cols[c]?.type !== 'number') continue;
      const range = columnRange(sortKeys.get(c, parseNumber).subarray(view.dataStart));
      if (range) out.set(c, { mode, ...range });
    }
    return out;
  }, [view, valueScales, dataRev, sortKeys]); // eslint-disable-line react-hooks/exhaustive-deps
  scaleRef.current = scales;
  const scalesKey = [...scales].map(([c, s]) => `${c}:${s.mode}:${s.min}:${s.max}`).join('|');
  useEffect(() => {
    apiRef.current?.refreshCells({ force: true });
  }, [scalesKey]);
  const setValueScale = useCallback(
    (c: number, mode: ScaleMode | null) => {
      const next = { ...vsRef.current.valueScales };
      if (mode) next[String(c)] = mode;
      else delete next[String(c)];
      updateVs({ valueScales: Object.keys(next).length ? next : undefined });
    },
    [updateVs],
  );

  // Responsive: switch to the rail + drawer layout when the editor is narrow.
  useEffect(() => {
    const el = appRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setCompact(e.contentRect.width < COMPACT_WIDTH));
    ro.observe(el);
    return () => ro.disconnect();
  }, [loaded]);
  useEffect(() => {
    if (!compact) setDrawerOpen(false);
  }, [compact]);

  const gridWrapRef = useRef<HTMLDivElement>(null);
  // Fit to content (capped at 480 px so long text does not produce enormous columns); see grid/autoFit.ts.
  const autoFit = useCallback((ids?: string[]) => {
    const api = apiRef.current;
    const root = gridWrapRef.current;
    if (api && root) autoFitColumns(api, root, ids);
  }, []);

  // Search and the Inspector: with the Inspector showing, Enter / F3 first steps through the matches inside
  // the shown cell, then moves on to the next cell, which opens at its first match (last, going back).
  const inspectorFindRef = useRef<InspectorFind | null>(null);
  const inspectorShownRef = useRef(false);
  const [findArrival, setFindArrival] = useState<FindArrival | null>(null);

  const onNext = useCallback(
    (dir: 1 | -1) => {
      const api = apiRef.current;
      const re = buildRegex(search);
      if (!api || !(re instanceof RegExp)) return;
      if (inspectorShownRef.current && inspectorFindRef.current?.step(dir)) return;
      const cols = api.getAllDisplayedColumns().map((c) => c.getColId()).filter((id) => id !== ROW_COL_ID);
      const nodes: IRowNode<RowItem>[] = [];
      api.forEachNodeAfterFilterAndSort((n) => nodes.push(n));
      if (!nodes.length || !cols.length) return;
      const fc = api.getFocusedCell();
      const startR = fc?.rowIndex ?? (dir === 1 ? 0 : nodes.length - 1);
      const fcId = fc ? fc.column.getColId() : null;
      const startC = fcId ? Math.max(-1, cols.indexOf(fcId)) : dir === 1 ? -1 : cols.length;
      const total = nodes.length * cols.length;
      const start = startR * cols.length + startC;
      for (let step = 1; step <= total; step++) {
        const p = (((start + dir * step) % total) + total) % total;
        const r = Math.floor(p / cols.length);
        const ci = cols[p % cols.length];
        if (re.test(nodes[r].data!.c[Number(ci)] ?? '')) {
          focusCell(r, Number(ci));
          setFindArrival((a) => ({ key: `${nodes[r].data!.i}:${ci}`, edge: dir === 1 ? 'first' : 'last', seq: (a?.seq ?? 0) + 1 }));
          return;
        }
      }
      setStatus('No matches');
    },
    [search, focusCell],
  );

  // ---------- Editing ----------

  const commit = useCallback(
    /**
     * Applies a change to the model and sends it to the file. `change` mutates the model, so it only runs once the
     * file is known to be editable; when locked, nothing changes and false comes back (message in the status bar).
     */
    (change: () => TextEdit[], label: string, structural: boolean, changedRows?: number[]): boolean => {
      if (lockedRef.current.locked) {
        setStatus(lockedRef.current.msg);
        return false;
      }
      const edits = change();
      if (!edits.length) return true;
      setStatusAction(null);
      sync.send(edits, label);
      const m = modelRef.current!;
      if (structural || !view || !apiRef.current) {
        setStructRev((x) => x + 1);
        return true;
      }
      sortKeys.clear(); // cell values changed
      const items = (changedRows ?? []).map((r) => {
        const item = { i: r, c: m.records[r] };
        view.rowData[r - view.dataStart] = item;
        return item;
      });
      apiRef.current.applyTransaction({ update: items });
      setDataRev((x) => x + 1);
      return true;
    },
    [sync, view, sortKeys],
  );

  const editCell = useCallback(
    (r: number, c: number, value: string) => {
      const m = modelRef.current;
      if (!m || !view) return;
      if ((m.records[r]?.[c] ?? '') === value) return;
      const isHeader = view.hasHeader && r === view.headerRow;
      commit(() => m.setCell(r, c, value), isHeader ? 'Rename column' : 'Edit cell', isHeader, [r]);
    },
    [commit, view],
  );

  const insertRow = useCallback(
    (where: 'above' | 'below', at?: number) => {
      const m = modelRef.current;
      if (!m || !view) return;
      const ref = at ?? focus?.r ?? m.records.length - 1;
      let after = where === 'above' ? ref - 1 : ref;
      if (after < view.dataStart - 1) after = view.dataStart - 1;
      if (!commit(() => m.insertRecords(after, [new Array(Math.max(view.expectedFields, 1)).fill('')]), 'Insert row', true)) return;
      pendingFocusRef.current = { r: after + 1, c: focus?.c ?? 0 };
      setStatus(`Inserted row ${after + 2 - view.dataStart}`);
    },
    [commit, focus, view],
  );

  const deleteRows = useCallback(() => {
    const m = modelRef.current;
    const api = apiRef.current;
    if (!m || !view || !api) return;
    const selected = selectedRecords();
    const idx = selected.length ? selected : focus ? [focus.r] : [];
    if (!idx.length) return setStatus('Select rows (click the # column, Shift+click to extend) or a cell first');
    if (!commit(() => m.deleteRecords(idx), 'Delete rows', true)) return;
    setStatus(`Deleted ${idx.length.toLocaleString()} row${idx.length === 1 ? '' : 's'} (Ctrl+Z to undo)`);
  }, [commit, focus, view]);

  const reshapeColumns = useCallback(
    (fn: (fields: string[], isHeader: boolean) => string[] | null, label: string): boolean => {
      const m = modelRef.current;
      if (!m || !view) return false;
      const first = view.hasHeader ? view.headerRow : view.dataStart;
      const changes = new Map<number, string[]>();
      for (let r = first; r < m.records.length; r++) {
        const rec = m.records[r];
        if (rec.length === 1 && rec[0] === '' && view.expectedFields > 1) continue; // blank line
        const next = fn([...rec], view.hasHeader && r === view.headerRow);
        if (next) changes.set(r, next);
      }
      return commit(() => m.replaceRecords(changes), label, true);
    },
    [commit, view],
  );

  // ---------- Columns that change position in the file ----------
  // Column ids are file positions, so when columns are inserted, deleted or moved, each column's settings
  // (width, pinning, hiding, sort, filters, view mode, wrap, row colors, check keys) must move with it.

  /** Column settings to apply once the grid has the rebuilt columns. */
  const pendingColsRef = useRef<{ state: ColumnState[]; fresh: Set<string>; filter: Record<string, unknown> } | null>(null);
  /** The last column change, so VS Code's undo/redo of it can carry the settings back (and forth). */
  const lastColChangeRef = useRef<{ before: string; after: string; undo: ColumnRemap; redo: ColumnRemap; applied: 'undo' | 'redo' } | null>(null);

  /** Moves every per-column setting from old to new positions. Call only once the file change is made. */
  const remapColumns = useCallback(
    (plan: ColumnRemap) => {
      const api = apiRef.current;
      if (!api) return;
      const rekey = <T,>(rec: Record<string, T> | undefined): Record<string, T> | undefined => {
        if (!rec) return rec;
        const out: Record<string, T> = {};
        for (const [k, v] of Object.entries(rec)) {
          const n = plan.to(Number(k));
          if (n !== null) out[String(n)] = v;
        }
        return out;
      };
      const old = api.getColumnState();
      const moved = new Map<number, ColumnState>();
      for (const st of old) {
        if (st.colId === ROW_COL_ID) continue;
        const n = plan.to(Number(st.colId));
        if (n !== null && n < plan.count) moved.set(n, { ...st, colId: String(n) });
      }
      let ids: number[];
      if (plan.order === 'file') ids = Array.from({ length: plan.count }, (_, i) => i);
      else {
        // Keep the current display order; a new column goes right after its left neighbour in the file.
        ids = old.filter((st) => st.colId !== ROW_COL_ID).map((st) => plan.to(Number(st.colId))).filter((n): n is number => n !== null && n < plan.count);
        for (let i = 0; i < plan.count; i++) if (!ids.includes(i)) ids.splice(i === 0 ? 0 : ids.indexOf(i - 1) + 1, 0, i);
      }
      const fresh = new Set<string>();
      const state = ids.map((i) => {
        const st = moved.get(i);
        if (st) return st;
        fresh.add(String(i));
        return { colId: String(i), hide: false, pinned: null, sort: null, sortIndex: null, flex: null } as ColumnState;
      });
      const rowCol = old.find((st) => st.colId === ROW_COL_ID);
      pendingColsRef.current = { state: rowCol ? [rowCol, ...state] : state, fresh, filter: rekey(api.getFilterModel() ?? {}) ?? {} };
      const v = vsRef.current;
      const colorTo = v.colorBy === undefined ? null : plan.to(Number(v.colorBy));
      updateVs({
        valueFilters: rekey(v.valueFilters),
        excludeFilters: rekey(v.excludeFilters),
        renderModes: rekey(v.renderModes),
        wrapCols: rekey(v.wrapCols),
        colorBy: colorTo === null ? undefined : String(colorTo),
        valueScales: rekey(v.valueScales),
        checkKeys: v.checkKeys?.map(plan.to).filter((n): n is number => n !== null),
      });
      setActiveCheck(null);
    },
    [updateVs],
  );

  // After the rebuild (the grid's own effect has taken the new column defs): put the settings back.
  useEffect(() => {
    const api = apiRef.current;
    const p = pendingColsRef.current;
    if (!api || !p) return;
    pendingColsRef.current = null;
    const state = p.state.map((st) => (p.fresh.has(st.colId) ? { ...st, width: api.getColumnDef(st.colId)?.width } : st));
    api.applyColumnState({ state, applyOrder: true });
    api.setFilterModel(p.filter);
    refreshVisibleCols(api);
    refreshColState();
    schedulePersist();
  }, [colDefs]); // eslint-disable-line react-hooks/exhaustive-deps

  /** A column change in the file (one undo step) with its settings carried along; false if refused (locked). */
  const changeColumns = useCallback(
    (fn: (fields: string[], isHeader: boolean) => string[] | null, label: string, redo: ColumnRemap, undo: ColumnRemap): boolean => {
      const before = modelRef.current?.text ?? '';
      if (!reshapeColumns(fn, label)) return false;
      remapColumns(redo);
      const after = modelRef.current?.text ?? '';
      // Holding both texts lets undo/redo be recognised; skip it for very large files.
      lastColChangeRef.current = before.length < 20_000_000 ? { before, after, undo, redo, applied: 'redo' } : null;
      return true;
    },
    [reshapeColumns, remapColumns],
  );
  remapRef.current = remapColumns;

  const insertColumnAt = useCallback(
    (at: number) => {
      if (!view) return;
      const n = view.cols.length;
      const ok = changeColumns(
        (f, isHeader) => {
          while (f.length < at) f.push('');
          f.splice(at, 0, isHeader ? `New column ${at + 1}` : '');
          return f;
        },
        'Insert column',
        { to: (i) => (i >= at ? i + 1 : i), count: n + 1, order: 'keep' },
        { to: (j) => (j === at ? null : j > at ? j - 1 : j), count: n, order: 'keep' },
      );
      if (!ok) return;
      pendingFocusRef.current = focus ? { r: focus.r, c: at } : null;
      setStatus(`Inserted column ${at + 1}`);
    },
    [focus, changeColumns, view],
  );

  const deleteColumnAt = useCallback(
    (c: number) => {
      if (!view) return;
      const n = view.cols.length;
      const name = view.cols[c]?.name ?? `Column ${c + 1}`;
      const ok = changeColumns(
        (f) => {
          if (f.length <= c) return null;
          f.splice(c, 1);
          return f;
        },
        'Delete column',
        { to: (i) => (i === c ? null : i > c ? i - 1 : i), count: Math.max(0, n - 1), order: 'keep' },
        { to: (j) => (j >= c ? j + 1 : j), count: n, order: 'keep' },
      );
      if (!ok) return;
      setStatus(`Deleted column "${name}" (Ctrl+Z to undo)`);
    },
    [changeColumns, view],
  );

  /**
   * Rewrites the file with its columns in `order` (old positions, new order). Fields past the known columns stay
   * at the end, and a short (ragged) row keeps its field count. One undo step; the grid then shows file order.
   */
  const writeColumnOrder = useCallback(
    (order: number[], label: string, focusCol?: number): boolean => {
      if (!view) return false;
      const n = order.length;
      if (order.every((o, i) => o === i)) {
        setStatus('The file already has this column order');
        return false;
      }
      const newPos = new Map(order.map((o, i) => [o, i]));
      const ok = changeColumns(
        (f) => reorderFields(f, order),
        label,
        { to: (i) => newPos.get(i) ?? i, count: n, order: 'file' },
        { to: (j) => order[j] ?? j, count: n, order: 'file' },
      );
      if (!ok) return false;
      if (focus && focusCol !== undefined) pendingFocusRef.current = { r: focus.r, c: focusCol };
      return true;
    },
    [changeColumns, focus, view],
  );

  const moveColumn = useCallback(
    (from: number, to: number) => {
      if (!view) return;
      const n = view.cols.length;
      to = Math.max(0, Math.min(n - 1, to));
      if (from === to) return;
      const order = Array.from({ length: n }, (_, i) => i);
      order.splice(from, 1);
      order.splice(to, 0, from);
      const name = view.cols[from]?.name ?? `Column ${from + 1}`;
      if (writeColumnOrder(order, 'Move column', to)) setStatus(`Moved "${short(name, 24)}" to position ${to + 1} in the file (Ctrl+Z to undo)`);
    },
    [view, writeColumnOrder],
  );

  /** The grid's column order (as dragged), hidden columns included, when it differs from the file's. */
  const displayOrder = (): number[] | null => {
    const api = apiRef.current;
    if (!api || !view) return null;
    const ids = api
      .getColumnState()
      .map((st) => st.colId)
      .filter((id) => id !== ROW_COL_ID)
      .map(Number)
      .filter((i) => i < view.cols.length);
    if (ids.length !== view.cols.length || ids.every((o, i) => o === i)) return null;
    return ids;
  };

  const saveColumnOrder = () => {
    const order = displayOrder();
    if (order && writeColumnOrder(order, 'Reorder columns')) setStatus('Saved the column order to the file (Ctrl+Z to undo)');
  };

  const renameColumn = useCallback(
    (c: number, name: string) => {
      if (!view?.hasHeader) return;
      editCell(view.headerRow, c, name);
    },
    [editCell, view],
  );

  const replaceAll = useCallback(
    (req: ReplaceRequest) => {
      const m = modelRef.current;
      const api = apiRef.current;
      const re = buildRegex(search, 'g');
      if (!m || !view || !api || !(re instanceof RegExp)) return;
      const cols = req.scope === 'all' ? visibleColsRef.current : [req.scope];
      let rows: RowItem[];
      if (req.onlyShown) {
        rows = [];
        api.forEachNodeAfterFilterAndSort((n) => rows.push(n.data!));
      } else rows = view.rowData;
      const rep = search.regex ? req.replacement : req.replacement.replace(/\$/g, '$$$$');
      let count = 0;
      const changes = new Map<number, string[]>();
      for (const row of rows) {
        let f: string[] | null = null;
        for (const ci of cols) {
          const v = row.c[ci] ?? '';
          const hits = v.match(re);
          if (!hits) continue;
          const nv = v.replace(re, rep);
          if (nv === v) continue;
          count += hits.length;
          f ??= [...row.c];
          while (f.length <= ci) f.push('');
          f[ci] = nv;
        }
        if (f) changes.set(row.i, f);
      }
      if (!changes.size) return setStatus('Nothing to replace');
      if (!commit(() => m.replaceRecords(changes), 'Replace all', false, [...changes.keys()])) return;
      setStatus(`Replaced ${count.toLocaleString()} occurrence${count === 1 ? '' : 's'} in ${changes.size.toLocaleString()} row${changes.size === 1 ? '' : 's'} (Ctrl+Z to undo)`);
    },
    [commit, search, view],
  );

  // ---------- Selection helpers: copy / cut / clear / paste ----------

  /** The current range, or the focused cell as a 1×1 range. */
  const effectiveRange = useCallback((): CellRange | null => {
    const r = getRange();
    if (r) return r;
    const fc = apiRef.current?.getFocusedCell();
    if (!fc || fc.rowIndex == null) return null;
    const col = colPosRef.current.get(fc.column.getColId());
    return col === undefined ? null : { r1: fc.rowIndex, r2: fc.rowIndex, c1: col, c2: col };
  }, [getRange]);

  /** Record indices (file order) of the rows covered by a multi-cell selection. */
  function selectedRecords(): number[] {
    const api = apiRef.current;
    const r = getRange();
    if (!api || !isMulti(r)) return [];
    const out: number[] = [];
    for (let row = r.r1; row <= r.r2; row++) {
      const d = api.getDisplayedRowAtIndex(row)?.data;
      if (d) out.push(d.i);
    }
    return out;
  }

  const rangeMatrix = useCallback(
    (r: CellRange, withHeader: boolean): string[][] => {
      const api = apiRef.current;
      if (!api || !view) return [];
      const cols = visibleColsRef.current.slice(r.c1, r.c2 + 1);
      const rows: string[][] = [];
      if (withHeader) rows.push(cols.map((ci) => view.cols[ci]?.name ?? ''));
      for (let row = r.r1; row <= r.r2; row++) {
        const d = api.getDisplayedRowAtIndex(row)?.data;
        if (d) rows.push(cols.map((ci) => d.c[ci] ?? ''));
      }
      return rows;
    },
    [view],
  );

  const copySelection = useCallback(
    (withHeader: boolean, wholeRows = false) => {
      let r = effectiveRange();
      if (!r) return;
      if (wholeRows) r = { ...r, c1: 0, c2: lastCol() };
      const matrix = rangeMatrix(r, withHeader);
      const cells = rangeRows(r) * rangeCols(r);
      // A single cell is copied as its raw value (no TSV quoting), like Excel.
      const text = cells === 1 && !withHeader ? (matrix[0]?.[0] ?? '') : toTsv(matrix);
      const label =
        cells === 1 && !withHeader ? 'cell' : `${rangeRows(r).toLocaleString()} × ${rangeCols(r).toLocaleString()} cells${withHeader ? ' with header' : ''}`;
      post({ type: 'copy', text, label });
      setStatus(`Copied ${label}`);
    },
    [effectiveRange, rangeMatrix],
  );

  /** Writes values into display rows/cols; rows past the end are appended to the file. One undo step. */
  const writeCells = useCallback(
    (top: number, left: number, values: string[][], label: string): 'none' | 'rows' | 'structural' => {
      const api = apiRef.current;
      const m = modelRef.current;
      if (!api || !m || !view) return 'none';
      const cols = visibleColsRef.current;
      const shown = api.getDisplayedRowCount();
      const width = Math.max(view.expectedFields, cols.length ? Math.max(...cols) + 1 : 1);
      const changes = new Map<number, string[]>();
      const append: string[][] = [];
      let clipped = 0;
      values.forEach((vals, i) => {
        const row = top + i;
        let fields: string[];
        if (row < shown) {
          const d = api.getDisplayedRowAtIndex(row)!.data!;
          fields = changes.get(d.i) ?? [...d.c];
          changes.set(d.i, fields);
        } else {
          fields = new Array(width).fill('');
          append.push(fields);
        }
        vals.forEach((v, j) => {
          const pos = left + j;
          if (pos >= cols.length) {
            clipped++;
            return;
          }
          const ci = cols[pos];
          while (fields.length <= ci) fields.push('');
          fields[ci] = v;
        });
      });
      // Drop rows whose values did not actually change.
      for (const [r, f] of changes) {
        const old = m.records[r];
        if (old && old.length === f.length && old.every((v, k) => v === f[k])) changes.delete(r);
      }
      if (!changes.size && !append.length) {
        setStatus('Nothing changed');
        return 'none';
      }
      if (!commit(() => m.patchRows(changes, append), label, append.length > 0, [...changes.keys()])) return 'none';
      const msg = [`${label}: ${values.length.toLocaleString()} × ${Math.max(...values.map((v) => v.length)).toLocaleString()} cells`];
      if (append.length) msg.push(`${append.length.toLocaleString()} new row${append.length === 1 ? '' : 's'}`);
      if (clipped) msg.push(`${clipped.toLocaleString()} value${clipped === 1 ? '' : 's'} beyond the last column skipped`);
      setStatus(msg.join(' · ') + ' (Ctrl+Z to undo)');
      return append.length ? 'structural' : 'rows';
    },
    [commit, view],
  );

  const clearSelection = useCallback(
    (label = 'Clear cells') => {
      const r = effectiveRange();
      if (!r) return;
      const blank = Array.from({ length: rangeRows(r) }, () => new Array(rangeCols(r)).fill(''));
      writeCells(r.r1, r.c1, blank, label);
    },
    [effectiveRange, writeCells],
  );

  const cutSelection = useCallback(() => {
    copySelection(false);
    clearSelection('Cut');
  }, [copySelection, clearSelection]);

  /** Excel-style paste: one value fills the selection; a block is tiled if the selection is a multiple of it. */
  const pasteText = useCallback(
    (text: string, mode: PasteMode = 'auto') => {
      const r = effectiveRange();
      if (!r) return setStatus('Select a cell to paste into');
      const { block: pasted, label, split, didSplit: doSplit } = pasteBlock(text, mode);
      let block = pasted;
      const bh = block.length;
      const bw = Math.max(...block.map((row) => row.length));
      block = block.map((row) => (row.length < bw ? [...row, ...new Array(bw - row.length).fill('')] : row));
      const rh = rangeRows(r);
      const rw = rangeCols(r);
      if ((rh > 1 || rw > 1) && rh % bh === 0 && rw % bw === 0) {
        block = Array.from({ length: rh }, (_, i) => Array.from({ length: rw }, (_, j) => block[i % bh][j % bw]));
      }
      const head = { row: r.r1 + block.length - 1, col: Math.min(lastCol(), r.c1 + block[0].length - 1) };
      const anchor = { row: r.r1, col: r.c1 };
      const before = modelRef.current?.text ?? '';
      // Appending rows rebuilds the view; the selection is then applied after the rebuild.
      pendingSelRef.current = { anchor, head };
      const result = writeCells(r.r1, r.c1, block, label);
      if (result !== 'structural') {
        pendingSelRef.current = null;
        setSelection(anchor, head);
      }
      // Offer the other way when the guess could be wrong.
      if (result !== 'none' && split && mode === 'auto') {
        const other: PasteMode = doSplit ? 'lines' : 'split';
        const sel = { anchor: { row: r.r1, col: r.c1 }, head: { row: r.r2, col: r.c2 } };
        setStatusAction({
          label: doSplit ? 'Paste without splitting' : `Split at ${DELIMITER_NAME[split.delimiter]}`,
          title: doSplit ? 'Undo this paste and put each line in one cell instead' : 'Undo this paste and split the text into columns instead',
          run: () => {
            setStatusAction(null);
            repasteRef.current = { text, mode: other, before, ...sel, ready: false };
            post({ type: 'undo' });
          },
        });
      }
    },
    [effectiveRange, writeCells, setSelection],
  );
  pasteRef.current = pasteText;

  /** Asks VS Code for the clipboard (reliable in webviews); a DOM paste event may also arrive — only one is used. */
  const requestPaste = useCallback((mode: PasteMode = 'auto') => {
    const id = ++pasteSeq.current;
    pasteReq.current = { id, done: false, mode };
    post({ type: 'readClipboard', id });
  }, []);

  /** "Paste as plain text" (Ctrl+Shift+V) and the "Paste special" submenu, for the cell and Edit menus. */
  const pasteSpecialItems = (enabled: boolean): MenuItem[] =>
    (
      [
        {
          label: 'Paste as plain text',
          icon: 'paste',
          shortcut: 'Ctrl+Shift+V',
          disabled: !enabled,
          title: 'Put the copied text into the selected cell exactly as copied: nothing split, line breaks kept',
          onClick: () => requestPaste('cell'),
        },
        {
          label: 'Paste special',
          icon: 'paste',
          disabled: !enabled,
          submenu: [
            { label: 'Split at tabs', onClick: () => requestPaste('sep:\t') },
            { label: 'Split at commas', onClick: () => requestPaste('sep:,') },
            { label: 'Split at semicolons', onClick: () => requestPaste('sep:;') },
            { label: 'Split at pipes', onClick: () => requestPaste('sep:|') },
            { kind: 'sep' },
            { label: 'One line per row', title: 'Each line of the copied text in one cell, down the column; nothing split', onClick: () => requestPaste('lines') },
            { label: 'Whole text in one cell', title: 'Same as Paste as plain text (Ctrl+Shift+V)', onClick: () => requestPaste('cell') },
          ],
        },
      ] as MenuItem[]
    ).map(whenEditable);

  const selectAll = useCallback(() => {
    const api = apiRef.current;
    if (!api) return;
    const n = api.getDisplayedRowCount();
    if (!n) return;
    setSelection({ row: 0, col: 0 }, { row: n - 1, col: lastCol() }, true);
  }, [setSelection]);

  const selectColumn = useCallback(
    (c: number) => {
      const api = apiRef.current;
      const col = colPosRef.current.get(String(c));
      if (!api || col === undefined) return;
      const n = api.getDisplayedRowCount();
      if (n) setSelection({ row: 0, col }, { row: n - 1, col });
    },
    [setSelection],
  );

  // ---------- Checks panel ----------

  const checksVisible = panelTab === 'checks' && (compact ? drawerOpen : panelOpen);
  inspectorShownRef.current = panelTab === 'inspector' && (compact ? drawerOpen : panelOpen);

  // ---------- Column profile ----------

  const [profileCol, setProfileCol] = useState<number | null>(null);
  const [profileScope, setProfileScope] = useState<ProfileScope>('all');
  /** Bumped when the shown rows change while the profile of the shown rows is on screen. */
  const [profileRev, setProfileRev] = useState(0);
  // FEATURE: profile — never computed while switched off.
  const profileVisible = PROFILE_ENABLED && panelTab === 'profile' && (compact ? drawerOpen : panelOpen);
  const profileShownRef = useRef(false);
  profileShownRef.current = profileVisible && profileScope === 'shown';
  // The profile follows the focused cell's column (after a pause when on screen, so arrowing across stays smooth).
  useEffect(() => {
    if (!focus) return;
    const c = focus.c;
    const t = window.setTimeout(() => setProfileCol(c), profileVisible ? 250 : 0);
    return () => window.clearTimeout(t);
  }, [focus?.c]); // eslint-disable-line react-hooks/exhaustive-deps
  const profileOf = profileCol !== null && view?.cols[profileCol] ? profileCol : null;
  /** Profiles already computed for this view and these values (going back to a column is instant). */
  const profileCacheRef = useRef<{ view: unknown; dataRev: number; map: Map<string, ColumnProfile> }>({ view: null, dataRev: -1, map: new Map() });
  const profile = useMemo(() => {
    const m = modelRef.current;
    if (!profileVisible || !view || !m || profileOf === null) return null;
    const cache = profileCacheRef.current;
    if (cache.view !== view || cache.dataRev !== dataRev) profileCacheRef.current = { view, dataRev, map: new Map() };
    const key = profileScope === 'shown' ? `${profileOf}:shown:${profileRev}` : `${profileOf}:all`;
    const hit = profileCacheRef.current.map.get(key);
    if (hit) return hit;
    const col = view.cols[profileOf];
    const keys = col.type === 'number' ? sortKeys.get(profileOf, parseNumber) : col.type === 'date' ? sortKeys.get(profileOf, parseDate) : undefined;
    let rows: Iterable<number>;
    const api = apiRef.current;
    if (profileScope === 'shown' && api) {
      const list: number[] = [];
      api.forEachNodeAfterFilter((node) => node.data && list.push(node.data.i));
      rows = list;
    } else rows = view.rowData.map((r) => r.i);
    const res = profileColumn(m.records, profileOf, rows, col.type, keys);
    const map = profileCacheRef.current.map;
    // Shown-rows profiles go stale as filters change: keep only the latest of each column.
    if (profileScope === 'shown') for (const k of map.keys()) if (k.startsWith(`${profileOf}:shown:`)) map.delete(k);
    map.set(key, res);
    return res;
  }, [profileVisible, view, profileOf, profileScope, dataRev, profileRev, sortKeys]); // eslint-disable-line react-hooks/exhaustive-deps
  const keyCols = useMemo(() => {
    if (vs.checkKeys) return vs.checkKeys;
    const k = view ? suggestKeyColumn(view.cols) : null;
    return k === null ? [] : [k];
  }, [vs.checkKeys, view]);
  const keyColsKey = keyCols.join(',');

  const checksWanted = checksVisible || !!activeCheck || !!checkFilter;

  // Runs after paint so the panel can show "Checking…"; reruns after edits while the panel or a highlight is in use.
  // On large files the checks run in slices (the grid stays responsive); a newer edit cancels a run in progress.
  useEffect(() => {
    if (!view || !checksWanted) return;
    let cancel: (() => void) | null = null;
    const t = window.setTimeout(() => {
      cancel = runChecksSliced({ rows: view.rowData, cols: view.cols, expectedFields: view.expectedFields, keyCols }, setCheckResults);
    }, 30);
    return () => {
      window.clearTimeout(t);
      cancel?.();
    };
  }, [view, dataRev, keyColsKey, checksWanted]); // eslint-disable-line react-hooks/exhaustive-deps

  // A structural edit (rows inserted/deleted) shifts record indices: refresh the filtered rows from the new results.
  const checkFilterViewRef = useRef(view);
  useEffect(() => {
    if (!checkFilter || !checkResults || checkFilterViewRef.current === view) return;
    checkFilterViewRef.current = view;
    const res = checkResults.find((r) => r.id === checkFilter.id);
    setCheckFilter(res ? { ...checkFilter, rows: new Set(rowsFor(res, checkFilter.part)) } : null);
  }, [checkResults]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const res = activeCheck ? (checkResults?.find((r) => r.id === activeCheck.id) ?? null) : null;
    issueRef.current = { res, part: activeCheck?.part };
    apiRef.current?.refreshCells();
  }, [activeCheck, checkResults]);

  const checkLabel = useCallback(
    (ref: CheckRef) => {
      const title = CHECKS.find((m) => m.id === ref.id)?.title ?? ref.id;
      const part = ref.part ? checkResults?.find((r) => r.id === ref.id)?.parts.find((p) => p.key === ref.part) : undefined;
      return part && part.col !== null ? `${title}: ${part.label}` : title;
    },
    [checkResults],
  );

  const showCheckRows = useCallback(
    (ref: CheckRef) => {
      setActiveCheck(ref);
      if (checkFilter && checkFilter.id === ref.id && checkFilter.part === ref.part) return setCheckFilter(null);
      const res = checkResults?.find((r) => r.id === ref.id);
      if (!res) return;
      checkFilterViewRef.current = view;
      setCheckFilter({ ...ref, label: checkLabel(ref), rows: new Set(rowsFor(res, ref.part)) });
    },
    [checkFilter, checkResults, checkLabel, view],
  );

  /** Focuses the next flagged cell after the focused one, in display order (wraps around). */
  const nextCheckHit = useCallback(
    (ref: CheckRef) => {
      setActiveCheck(ref);
      const api = apiRef.current;
      const res = checkResults?.find((r) => r.id === ref.id);
      if (!api || !res) return;
      const n = api.getDisplayedRowCount();
      const vis = visibleColsRef.current;
      const fc = api.getFocusedCell();
      const cur = fc?.rowIndex ?? -1;
      const curCol = fc ? (colPosRef.current.get(fc.column.getColId()) ?? -1) : -1;
      for (let k = 0; k <= n; k++) {
        if (cur < 0 && k === n) break;
        const idx = cur < 0 ? k : (cur + k) % n;
        const d = api.getDisplayedRowAtIndex(idx)?.data;
        const list = d && res.hits.get(d.i);
        if (!list) continue;
        // Display positions of the hits in this row (-1 = the whole row); hidden columns are skipped.
        const positions = list
          .filter((h) => !ref.part || h.part === ref.part)
          .map((h) => (h.col === -1 ? -1 : (colPosRef.current.get(String(h.col)) ?? -2)))
          .filter((p) => p !== -2);
        const candidates = k === 0 && cur >= 0 ? positions.filter((p) => p > curCol) : positions;
        if (!candidates.length) continue;
        const cells = candidates.filter((p) => p >= 0);
        const pos = cells.length ? Math.min(...cells) : Math.max(curCol, 0); // whole-row hit: stay in the current column
        focusCell(idx, vis[pos] ?? vis[0] ?? 0);
        return;
      }
      setStatus('None of these are in the shown rows or visible columns');
    },
    [checkResults, focusCell],
  );

  // ---------- Export & copy as ----------

  const exportPrefs = vs.exportPrefs ?? EMPTY_PREFS;

  /** The cells an export covers: the selection, the shown rows and visible columns, or the whole file. */
  const exportTable = useCallback(
    (scope: ExportScope, limit = Infinity): ExportTable | null => {
      const api = apiRef.current;
      if (!api || !view) return null;
      const headerOf = (c: number) => (view.hasHeader ? view.cols[c]?.rawName : '') || view.cols[c]?.name || `Column ${c + 1}`;
      const rows: string[][] = [];
      let cols: number[];
      if (scope === 'all') {
        cols = view.cols.map((c) => c.index);
        // Records as they are in the file (rows with too few or too many fields stay that way).
        for (const r of view.rowData) {
          if (rows.length >= limit) break;
          rows.push(r.c);
        }
      } else if (scope === 'selection') {
        const range = effectiveRange();
        if (!range) return null;
        cols = visibleColsRef.current.slice(range.c1, range.c2 + 1);
        for (let row = range.r1; row <= range.r2 && rows.length < limit; row++) {
          const d = api.getDisplayedRowAtIndex(row)?.data;
          if (d) rows.push(cols.map((ci) => d.c[ci] ?? ''));
        }
      } else {
        cols = visibleColsRef.current;
        api.forEachNodeAfterFilterAndSort((node) => {
          if (rows.length < limit) rows.push(cols.map((ci) => node.data!.c[ci] ?? ''));
        });
      }
      return { header: cols.map(headerOf), rows, numeric: cols.map((c) => view.cols[c]?.type === 'number') };
    },
    [view, effectiveRange],
  );

  const exportString = useCallback(
    (r: ResolvedExport, limit?: number): { text: string; rows: number } | null => {
      const t = exportTable(r.scope, limit);
      const m = modelRef.current;
      if (!t || !m) return null;
      const text = exportText(t, { format: r.format, header: r.header, csv: { delimiter: r.delimiter, quote: m.dialect.quote, quoteAll: r.quoteAll, eol: r.eol } });
      return { text, rows: t.rows.length };
    },
    [exportTable],
  );

  const previewExport = useCallback(
    (r: ResolvedExport) => {
      const out = exportString(r, 8);
      if (!out) return '';
      const lines = out.text.replace(/\r?\n$/, '').split(/\r?\n/);
      const shown = lines.slice(0, 12).map((l) => (l.length > 140 ? l.slice(0, 140) + '…' : l));
      return shown.join('\n') + (lines.length > 12 || out.rows === 8 ? '\n…' : '');
    },
    [exportString, shownCount, dataRev], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const runExport = useCallback(
    (r: ResolvedExport, action: 'copy' | 'open' | 'save') => {
      const out = exportString(r);
      if (!out) return;
      const what = `${out.rows.toLocaleString()} row${out.rows === 1 ? '' : 's'} as ${FORMAT_LABEL[r.format]}`;
      if (action === 'copy') {
        post({ type: 'copy', text: out.text, label: what });
        setStatus(`Copied ${what}`);
      } else if (action === 'open') {
        post({ type: 'openDocument', content: out.text, language: r.format });
      } else {
        const ext = FORMAT_EXT[r.format];
        const base = fileNameRef.current.replace(/\.[^.]+$/, '') || 'export';
        const suffix = r.scope === 'shown' ? ' (shown rows)' : r.scope === 'selection' ? ' (selection)' : ' (export)';
        post({ type: 'saveFile', content: out.text, bom: r.bom && (r.format === 'csv' || r.format === 'tsv'), fileName: `${base}${suffix}.${ext}`, ext });
      }
      setExportPop(null);
    },
    [exportString],
  );

  /** "Copy as" on the selection (or the focused cell); CSV, Markdown and JSON include the header. */
  const copyAs = useCallback(
    (format: 'csv' | 'markdown' | 'json' | 'sql') => {
      const t = exportTable('selection');
      const m = modelRef.current;
      if (!t || !m) return;
      const text =
        format === 'sql'
          ? writeSqlInList(t.rows.flat())
          : exportText(t, { format, header: true, csv: { delimiter: m.dialect.delimiter, quote: m.dialect.quote, quoteAll: m.dialect.quoteAll, eol: '\n' } });
      const label = format === 'sql' ? 'SQL IN list' : FORMAT_LABEL[format];
      const what = `${t.rows.length.toLocaleString()} row${t.rows.length === 1 ? '' : 's'} as ${label}`;
      post({ type: 'copy', text, label: what });
      setStatus(`Copied ${what}`);
    },
    [exportTable],
  );

  const copyAsMenu = (disabled = false): MenuItem => ({
    label: 'Copy as',
    icon: 'copy',
    disabled,
    submenu: [
      { label: 'CSV (with header)', onClick: () => copyAs('csv') },
      { label: 'Markdown table', onClick: () => copyAs('markdown') },
      { label: 'JSON', title: 'An array of objects keyed by the column names', onClick: () => copyAs('json') },
      { label: 'SQL IN list', title: "Distinct values as ('a', 'b', …) for a WHERE … IN clause", onClick: () => copyAs('sql') },
    ],
  });

  // ---------- Filters (values / exclusions) ----------

  const setValueFilter = useCallback(
    (c: number, allowed: string[] | undefined) => {
      const next = { ...vsRef.current.valueFilters };
      if (allowed) next[String(c)] = allowed;
      else delete next[String(c)];
      updateVs({ valueFilters: next });
    },
    [updateVs],
  );

  const addExclusion = useCallback(
    (c: number, value: string) => {
      const next = { ...vsRef.current.excludeFilters };
      next[String(c)] = [...new Set([...(next[String(c)] ?? []), value])];
      updateVs({ excludeFilters: next });
    },
    [updateVs],
  );

  const clearColumnFilters = useCallback(
    (c: number) => {
      const id = String(c);
      const v = { ...vsRef.current.valueFilters };
      const x = { ...vsRef.current.excludeFilters };
      delete v[id];
      delete x[id];
      updateVs({ valueFilters: v, excludeFilters: x });
      apiRef.current?.setColumnFilterModel(id, null).then(() => apiRef.current?.onFilterChanged());
    },
    [updateVs],
  );

  const clearAllFilters = useCallback(() => {
    apiRef.current?.setFilterModel(null);
    updateVs({ valueFilters: {}, excludeFilters: {} });
    setSearch((s) => ({ ...s, query: '' }));
    setCheckFilter(null);
  }, [updateVs]);

  const setRenderMode = useCallback(
    (c: number, mode: ColumnRenderMode) => {
      const next = { ...vsRef.current.renderModes };
      if (mode === 'auto') delete next[String(c)];
      else next[String(c)] = mode;
      updateVs({ renderModes: next });
    },
    [updateVs],
  );

  // ---------- Menus ----------

  const showProfile = useCallback(
    (c: number) => {
      setProfileCol(c);
      apiRef.current?.ensureColumnVisible(String(c));
      openPanel('profile');
    },
    [openPanel],
  );

  /**
   * Histogram bar → a condition filter on the column (shows as a chip like any other filter). A text column that is
   * mostly numbers or dates has a text filter, so there the bar becomes a values filter of the values in the bin.
   */
  const filterToBin = useCallback(
    (c: number, bin: Bin, last: boolean, kind: 'number' | 'date') => {
      const api = apiRef.current;
      const col = view?.cols[c];
      if (!api || !col) return;
      if (col.type !== kind) {
        const parse = kind === 'number' ? parseNumber : parseDate;
        const values = new Set<string>();
        for (const r of view.rowData) {
          const v = r.c[c] ?? '';
          const x = parse(v);
          if (x === null) continue;
          const inBin =
            bin.outlier === 'low' ? x < bin.hi : bin.outlier === 'high' ? x > bin.lo : x >= bin.lo && (x < bin.hi || (last && x <= bin.hi));
          if (inBin) values.add(v);
        }
        setValueFilter(c, [...values]);
        setStatus(`Showing rows where ${col.name} is ${bin.label}`);
        return;
      }
      const pad = (x: number) => String(x).padStart(2, '0');
      const day = (ms: number) => {
        const d = new Date(ms);
        return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} 00:00:00`;
      };
      let model: Record<string, unknown>;
      if (col.type === 'date') {
        const from = day(bin.lo);
        const to = day(bin.hi - 1);
        model = from === to ? { filterType: 'date', type: 'equals', dateFrom: from } : { filterType: 'date', type: 'inRange', dateFrom: from, dateTo: to };
      } else if (bin.outlier) {
        model = bin.outlier === 'low' ? { filterType: 'number', type: 'lessThan', filter: bin.hi } : { filterType: 'number', type: 'greaterThan', filter: bin.lo };
      } else if (bin.single) {
        model = { filterType: 'number', type: 'equals', filter: bin.lo };
      } else {
        model = {
          filterType: 'number',
          operator: 'AND',
          conditions: [
            { filterType: 'number', type: 'greaterThanOrEqual', filter: bin.lo },
            { filterType: 'number', type: last ? 'lessThanOrEqual' : 'lessThan', filter: bin.hi },
          ],
        };
      }
      void api.setColumnFilterModel(String(c), model).then(() => api.onFilterChanged());
      setStatus(`Showing rows where ${col.name} is ${bin.label}`);
    },
    [view, setValueFilter],
  );

  // ---------- Clean up ----------

  const openCleanup = useCallback(
    (at: { x: number; y: number }, patch?: Partial<CleanupOptions>) => {
      const c = focus?.c ?? 0;
      setCleanupOpts((o) => ({ ...o, cols: focus ? [c] : [], col: c, name: '', ...patch }));
      setCleanupPop(at);
    },
    [focus],
  );

  /** What a cleanup would change, against the file as it is now (also re-run when applying). */
  const computeCleanup = useCallback(
    (o: CleanupOptions): CleanupPlan => {
      const m = modelRef.current;
      const api = apiRef.current;
      if (!m || !view || !api) return { kind: 'none', reason: '' };
      const shown: number[] = [];
      api.forEachNodeAfterFilter((node) => node.data && shown.push(node.data.i));
      shown.sort((a, b) => a - b);
      return planCleanup(o, {
        records: m.records,
        headerRow: view.hasHeader ? view.headerRow : -1,
        rows: view.rowData.map((r) => r.i),
        shown,
        names: view.cols.map((col) => col.name),
      });
    },
    [view],
  );
  const cleanupPlan = useMemo(
    () => (cleanupPop ? computeCleanup(cleanupOpts) : null),
    [cleanupPop, cleanupOpts, computeCleanup, dataRev, shownCount], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const applyCleanup = useCallback(() => {
    const m = modelRef.current;
    if (!m) return;
    const o = cleanupOpts;
    const plan = computeCleanup(o);
    const label = CLEANUP_LABEL[o.kind];
    const plural = (n: number, w: string) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
    if (plan.kind === 'none') return setStatus(plan.reason);
    if (plan.kind === 'cells') {
      if (!commit(() => m.replaceRecords(plan.changes), label, false, [...plan.changes.keys()])) return;
      setStatus(`${label}: ${plural(plan.cells, 'cell')} changed (Ctrl+Z to undo)`);
    } else if (plan.kind === 'rows') {
      if (!commit(() => m.deleteRecords(plan.remove), label, true)) return;
      setStatus(`${label}: ${plural(plan.remove.length, 'row')} deleted (Ctrl+Z to undo)`);
    } else {
      if (!changeColumns(plan.reshape(), label, plan.redo, plan.undo)) return;
      setStatus(`${label}: ${plural(plan.added, 'column')} added${plan.removed ? `, ${plural(plan.removed, 'column')} removed` : ''} (Ctrl+Z to undo)`);
    }
    setCleanupPop(null);
  }, [cleanupOpts, computeCleanup, commit, changeColumns]);

  const openHeaderMenu = useCallback(
    (c: number, anchor: HTMLElement, hp: CustomHeaderProps, at?: { x: number; y: number }) => {
      const api = apiRef.current;
      if (!api || !view) return;
      const col = view.cols[c];
      const id = String(c);
      const st = api.getColumnState().find((s) => s.colId === id);
      const pinned = st?.pinned === true ? 'left' : (st?.pinned ?? null);
      const sort = hp.column.getSort();
      const anyFilter = hp.column.isFilterActive() || !!valueFilters[id] || !!excludeFilters[id];
      const wrapped = isWrapped(col);
      const mode = (renderModes[id] as ColumnRenderMode) ?? 'auto';
      const scaleMode = valueScales?.[id];
      const rect = anchor.getBoundingClientRect();
      const x = at?.x ?? rect.left;
      const y = at?.y ?? rect.bottom + 2;
      const pin = (p: 'left' | 'right' | null) => api.setColumnsPinned([id], p);
      setMenu({
        x,
        y,
        items: [
          {
            kind: 'header',
            label: (
              <span className="menu-col-title">
                <span>{col.name}</span>
                <span className="menu-col-meta">
                  {col.longText && col.type === 'text' ? 'long text' : col.type} · {col.blanks.toLocaleString()} blank · {col.distinct.toLocaleString()} distinct
                </span>
              </span>
            ),
          },
          // FEATURE: profile — the header menu entry.
          ...(PROFILE_ENABLED
            ? [{ label: 'Profile column', icon: 'profile', title: 'Counts, spread and most common values of this column', onClick: () => showProfile(c) }]
            : []),
          { kind: 'sep' },
          { label: 'Sort ascending', icon: 'sortAsc', onClick: () => hp.setSort('asc') },
          { label: 'Sort descending', icon: 'sortDesc', onClick: () => hp.setSort('desc') },
          { label: 'Clear sort', disabled: !sort, onClick: () => hp.setSort(null) },
          { kind: 'sep' },
          { label: 'Filter by condition…', icon: 'filter', onClick: () => hp.showFilter(hp.eGridHeader) },
          { label: 'Filter by values…', icon: 'list', onClick: () => setValuesPop({ c, x: rect.left, y: rect.bottom + 2 }) },
          { label: 'Clear column filters', icon: 'filterOff', disabled: !anyFilter, onClick: () => clearColumnFilters(c) },
          { kind: 'sep' },
          { label: 'Wrap text', checked: wrapped, onClick: () => updateVs({ wrapCols: { ...vsRef.current.wrapCols, [id]: !wrapped } }) },
          {
            label: 'Long-text view',
            icon: 'inspect',
            submenu: VIEW_MODES.map((m) => ({ label: m.label, radio: true, checked: mode === m.id, onClick: () => setRenderMode(c, m.id) })),
          },
          {
            label: 'Color rows by this column',
            icon: 'rowColor',
            checked: colorBy === id,
            title: 'Give each of the most common values its own row color, with a legend',
            onClick: () => setColorBy(colorBy === id ? null : c),
          },
          ...(col.type === 'number'
            ? [
                {
                  label: 'Color by value',
                  icon: 'scale',
                  title: 'Shade each number by its size (display only: the file is not changed)',
                  submenu: [
                    { label: 'Off', radio: true, checked: !scaleMode, onClick: () => setValueScale(c, null) },
                    {
                      label: 'Color scale',
                      radio: true,
                      checked: scaleMode === 'scale',
                      title: 'Light for small values, strong for large ones; red below zero',
                      onClick: () => setValueScale(c, 'scale'),
                    },
                    {
                      label: 'Data bars',
                      radio: true,
                      checked: scaleMode === 'bars',
                      title: 'A bar from zero to the value; red bars for negative values',
                      onClick: () => setValueScale(c, 'bars'),
                    },
                  ],
                } satisfies ActionItem,
              ]
            : []),
          { label: 'Select column', icon: 'selectAll', onClick: () => selectColumn(c) },
          { label: 'Auto-fit width', icon: 'fit', onClick: () => autoFit([id]) },
          {
            label: 'Pin',
            icon: 'pin',
            submenu: [
              { label: 'Pin left', radio: true, checked: pinned === 'left', onClick: () => pin('left') },
              { label: 'Pin right', radio: true, checked: pinned === 'right', onClick: () => pin('right') },
              { label: 'Not pinned', radio: true, checked: !pinned, onClick: () => pin(null) },
            ],
          },
          { label: 'Hide column', icon: 'eyeOff', onClick: () => api.setColumnsVisible([id], false) },
          { kind: 'sep' },
          whenEditable({
            label: 'Rename…',
            icon: 'edit',
            disabled: !view.hasHeader,
            title: view.hasHeader ? undefined : 'Turn on the header row (Header menu) to rename columns',
            onClick: () => setRenamePop({ c, x: rect.left, y: rect.bottom + 2 }),
          }),
          whenEditable({
            label: 'Clean up…',
            icon: 'clean',
            title: 'Trim, change case, fill blanks, split, merge, find duplicates in this column',
            onClick: () => openCleanup({ x: rect.left, y: rect.bottom + 2 }, { cols: [c], col: c }),
          }),
          whenEditable({
            label: 'Move in file',
            icon: 'move',
            title: 'Changes the column order in the file itself (dragging a header only changes this view)',
            submenu: [
              { label: 'Move left', icon: 'left', disabled: c === 0, onClick: () => moveColumn(c, c - 1) },
              { label: 'Move right', icon: 'right', disabled: c >= view.cols.length - 1, onClick: () => moveColumn(c, c + 1) },
              { label: 'Move to first', disabled: c === 0, onClick: () => moveColumn(c, 0) },
              { label: 'Move to last', disabled: c >= view.cols.length - 1, onClick: () => moveColumn(c, view.cols.length - 1) },
            ],
          }),
          whenEditable({ label: 'Insert column left', icon: 'colAdd', onClick: () => insertColumnAt(c) }),
          whenEditable({ label: 'Insert column right', icon: 'colAdd', onClick: () => insertColumnAt(c + 1) }),
          whenEditable({ label: 'Delete column', icon: 'trash', danger: true, onClick: () => deleteColumnAt(c) }),
        ],
      });
    },
    [view, valueFilters, excludeFilters, isWrapped, renderModes, clearColumnFilters, updateVs, setRenderMode, autoFit, insertColumnAt, deleteColumnAt, moveColumn, selectColumn, colorBy, setColorBy, valueScales, setValueScale, showProfile, openCleanup],
  );

  const onCellContextMenu = useCallback(
    (e: CellContextMenuEvent<RowItem>) => {
      const ev = e.event as MouseEvent | undefined;
      const api = apiRef.current;
      if (!ev || !api || !e.data || !view || e.rowIndex == null) return;
      ev.preventDefault();
      const colId = e.column.getColId();
      const isRowCol = colId === ROW_COL_ID;
      const c = isRowCol ? (focus?.c ?? 0) : Number(colId);
      const r = e.data.i;
      // The selection itself was updated on mousedown (kept when right-clicking inside it).
      if (!isRowCol && !isMulti(getRange())) api.setFocusedCell(e.rowIndex, colId);
      const range = effectiveRange();
      const nRows = range ? rangeRows(range) : 1;
      const multi = isMulti(range);
      const value = e.data.c[c] ?? '';
      const colName = view.cols[c]?.name ?? `Column ${c + 1}`;
      const shown = value === '' ? 'is blank' : `= "${short(value)}"`;
      const rows = nRows > 1 ? `${nRows.toLocaleString()} rows` : 'row';
      const what = multi ? 'selection' : 'cell';
      setMenu({
        x: ev.clientX,
        y: ev.clientY,
        items: [
          whenEditable({ label: `Cut ${what}`, icon: 'cut', shortcut: 'Ctrl+X', onClick: cutSelection }),
          { label: `Copy ${what}`, icon: 'copy', shortcut: 'Ctrl+C', onClick: () => copySelection(false) },
          { label: `Copy ${what} with header`, icon: 'copy', shortcut: 'Ctrl+Shift+C', onClick: () => copySelection(true) },
          { label: `Copy entire ${rows}`, icon: 'copy', onClick: () => copySelection(true, true) },
          copyAsMenu(isRowCol && !multi),
          whenEditable({ label: 'Paste', icon: 'paste', shortcut: 'Ctrl+V', onClick: () => requestPaste() }),
          ...pasteSpecialItems(true),
          whenEditable({ label: `Clear ${multi ? 'selected cells' : 'cell'}`, icon: 'clear', shortcut: 'Delete', onClick: () => clearSelection() }),
          { kind: 'sep' },
          { label: `Show only rows where ${short(colName, 18)} ${shown}`, icon: 'filter', disabled: isRowCol, onClick: () => setValueFilter(c, [value]) },
          { label: `Hide rows where ${short(colName, 18)} ${shown}`, icon: 'eyeOff', disabled: isRowCol, onClick: () => addExclusion(c, value) },
          colorBy === String(c)
            ? { label: 'Stop coloring rows', icon: 'rowColor', onClick: () => setColorBy(null) }
            : { label: `Color rows by ${short(colName, 18)}`, icon: 'rowColor', disabled: isRowCol, onClick: () => setColorBy(c) },
          { kind: 'sep' },
          {
            label: 'Inspect cell',
            icon: 'inspect',
            disabled: isRowCol,
            onClick: () => {
              setFocus({ r, c });
              openPanel('inspector');
            },
          },
          {
            label: 'Show as record',
            icon: 'record',
            onClick: () => {
              setFocus({ r, c });
              openPanel('record');
            },
          },
          { kind: 'sep' },
          whenEditable({ label: 'Insert row above', icon: 'rowAdd', onClick: () => insertRow('above', r) }),
          whenEditable({ label: 'Insert row below', icon: 'rowAdd', onClick: () => insertRow('below', r) }),
          whenEditable({ label: `Delete ${rows}`, icon: 'trash', danger: true, onClick: deleteRows }),
        ],
      });
    },
    [view, focus, getRange, effectiveRange, cutSelection, copySelection, requestPaste, clearSelection, setValueFilter, addExclusion, openPanel, insertRow, deleteRows, colorBy, setColorBy, copyAs], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const menuAt = (e: React.MouseEvent, items: MenuItem[]) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setMenu({ x: r.left, y: r.bottom + 2, items });
  };

  const openViewMenu = (e: React.MouseEvent) => {
    const api = apiRef.current;
    const hidden = colState.filter((s) => s.hide && s.colId !== ROW_COL_ID).map((s) => s.colId);
    menuAt(e, [
      { kind: 'header', label: 'Row height' },
      ...(['compact', 'normal', 'comfortable'] as Density[]).map((d) => ({
        label: d[0].toUpperCase() + d.slice(1),
        radio: true,
        checked: density === d,
        onClick: () => updateVs({ density: d }),
      })),
      { kind: 'sep' },
      { kind: 'header', label: 'Wrap text' },
      { label: 'No wrapping', radio: true, checked: wrapMode === 'none', onClick: () => updateVs({ wrapMode: 'none', wrapCols: {} }) },
      { label: 'Long-text columns', radio: true, checked: wrapMode === 'long', onClick: () => updateVs({ wrapMode: 'long', wrapCols: {} }) },
      { label: 'All columns', radio: true, checked: wrapMode === 'all', onClick: () => updateVs({ wrapMode: 'all', wrapCols: {} }) },
      { kind: 'sep' },
      { kind: 'header', label: 'Colors' },
      { label: 'Column colors', icon: 'palette', checked: settings.columnColors, onClick: toggleColumnColors },
      {
        label: colorBy !== undefined ? `Stop coloring rows (by ${short(view?.cols[Number(colorBy)]?.name ?? '', 16)})` : 'Color rows by focused column',
        icon: 'rowColor',
        disabled: colorBy === undefined && !focus,
        title: colorBy === undefined ? 'Tip: right-click a column header → Color rows by this column' : undefined,
        onClick: () => setColorBy(colorBy !== undefined ? null : (focus?.c ?? null)),
      },
      { kind: 'sep' },
      { label: 'Filter row under headers', checked: floatingFilters, onClick: () => updateVs({ floatingFilters: !floatingFilters }) },
      { label: 'Column lines', checked: columnLines, title: 'Thin lines between columns (default: csvier.columnLines)', onClick: () => updateVs({ columnLines: !columnLines }) },
      { label: 'Auto-fit all columns', icon: 'fit', onClick: () => autoFit() },
      {
        label: hidden.length ? `Show ${hidden.length} hidden column${hidden.length === 1 ? '' : 's'}` : 'Show hidden columns',
        icon: 'eye',
        disabled: !hidden.length,
        onClick: () => api?.setColumnsVisible(hidden, true),
      },
      { label: 'Reset column layout', icon: 'reset', onClick: () => api?.resetColumnState() },
      whenEditable({
        label: 'Save column order to file',
        icon: 'move',
        disabled: !displayOrder(),
        title: displayOrder() ? 'Rewrite the file with the columns in the order shown (one undo step)' : 'Drag column headers to reorder them first',
        onClick: saveColumnOrder,
      }),
    ]);
  };

  const openEditMenu = (e: React.MouseEvent) => {
    const anchor = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const name = focus && view ? (view.cols[focus.c]?.name ?? '') : '';
    const range = getRange();
    const sel = isMulti(range) ? rangeRows(range) : 0;
    const hasCell = !!effectiveRange();
    menuAt(e, [
      whenEditable({ label: 'Cut', icon: 'cut', shortcut: 'Ctrl+X', disabled: !hasCell, onClick: cutSelection }),
      { label: 'Copy', icon: 'copy', shortcut: 'Ctrl+C', disabled: !hasCell, onClick: () => copySelection(false) },
      { label: 'Copy with header', icon: 'copy', shortcut: 'Ctrl+Shift+C', disabled: !hasCell, onClick: () => copySelection(true) },
      copyAsMenu(!hasCell),
      whenEditable({ label: 'Paste', icon: 'paste', shortcut: 'Ctrl+V', disabled: !hasCell, onClick: () => requestPaste() }),
      ...pasteSpecialItems(hasCell),
      whenEditable({ label: 'Clear contents', icon: 'clear', shortcut: 'Delete', disabled: !hasCell, onClick: () => clearSelection() }),
      { label: 'Select all', icon: 'selectAll', shortcut: 'Ctrl+A', onClick: selectAll },
      { kind: 'sep' },
      whenEditable({ label: 'Insert row above', icon: 'rowAdd', onClick: () => insertRow('above') }),
      whenEditable({ label: 'Insert row below', icon: 'rowAdd', onClick: () => insertRow('below') }),
      whenEditable({
        label: sel > 1 ? `Delete ${sel.toLocaleString()} selected rows` : 'Delete row',
        icon: 'rowDel',
        danger: true,
        disabled: !focus && !sel,
        onClick: deleteRows,
      }),
      { kind: 'sep' },
      whenEditable({ label: 'Insert column left', icon: 'colAdd', disabled: !focus, onClick: () => focus && insertColumnAt(focus.c) }),
      whenEditable({ label: 'Insert column right', icon: 'colAdd', onClick: () => insertColumnAt(focus ? focus.c + 1 : (view?.cols.length ?? 0)) }),
      whenEditable({
        label: focus ? `Delete column "${short(name, 20)}"` : 'Delete column',
        icon: 'colDel',
        danger: true,
        disabled: !focus,
        onClick: () => focus && deleteColumnAt(focus.c),
      }),
      { kind: 'sep' },
      whenEditable({
        label: 'Find & replace…',
        icon: 'replace',
        shortcut: 'Ctrl+H',
        onClick: () => {
          setReplaceOpen(true);
          searchInputRef.current?.focus();
        },
      }),
      whenEditable({
        label: 'Clean up…',
        icon: 'clean',
        title: 'Trim, change case, fill blanks, split or merge columns, number rows, remove duplicate or empty rows',
        onClick: () => openCleanup({ x: anchor.left, y: anchor.bottom + 2 }),
      }),
      { label: 'Go to row…', icon: 'goto', shortcut: 'Ctrl+G', onClick: () => openGoto() },
      { label: 'Export…', icon: 'export', onClick: () => setExportPop({ x: e.clientX, y: e.clientY }) },
    ]);
  };

  /** Changes how the file is read (header row, delimiter, quote): never its contents. */
  const applyReadPatch = (patch: Partial<ViewState>) => {
    const m = modelRef.current;
    const next = { ...vsRef.current, ...patch };
    setVs(next);
    if (m && (patch.delimiter !== undefined || patch.quote !== undefined)) loadText(m.text, sync.version, next);
  };

  // ---------- Status bar: delimiter, line endings, encoding ----------

  const openDelimiterMenu = (e: React.MouseEvent) => {
    const cur = vs.delimiter ?? '';
    const opts: [string, string][] = [
      [',', 'Comma (,)'],
      [';', 'Semicolon (;)'],
      ['\t', 'Tab'],
      ['|', 'Pipe (|)'],
    ];
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setMenu({
      x: r.left,
      y: r.top,
      items: [
        { kind: 'header', label: 'Read the file with delimiter' },
        { label: `Auto-detect (${delimiterLabel(detectedDelimiter)})`, radio: true, checked: cur === '', onClick: () => applyReadPatch({ delimiter: '' }) },
        ...opts.map(([dl, label]) => ({ label, radio: true, checked: cur === dl, onClick: () => applyReadPatch({ delimiter: dl }) })),
        { kind: 'sep' },
        { kind: 'header', label: 'Only changes how the file is read, not its contents' },
      ],
    });
  };

  const openEolMenu = (e: React.MouseEvent) => {
    const m = modelRef.current;
    if (!m) return;
    const cur = m.dialect.eol;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const setEol = (eol: '\n' | '\r\n') => {
      if (eol === cur) return;
      post({ type: 'setEol', eol });
      setStatus(`Line endings changed to ${eol === '\n' ? 'LF' : 'CRLF'} (Ctrl+Z to undo)`);
    };
    setMenu({
      x: r.left,
      y: r.top,
      items: [
        { kind: 'header', label: 'Line endings (changes the file)' },
        whenEditable({ label: 'LF: Linux, macOS, git', radio: true, checked: cur === '\n', onClick: () => setEol('\n') }),
        whenEditable({ label: 'CRLF: Windows, Excel', radio: true, checked: cur === '\r\n', onClick: () => setEol('\r\n') }),
      ],
    });
  };

  const openEncodingMenu = (e: React.MouseEvent) => {
    if (!encoding) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    // FEATURE: web-host: in the browser the page decodes the file itself and has its own encoding picker.
    const how = encoding.exact
      ? encoding.bom
        ? 'Starts with a byte-order mark (BOM); Excel reads it as UTF-8'
        : inBrowser
          ? 'Chosen when the file was opened'
          : 'As reported by VS Code'
      : inBrowser
        ? 'Guessed from the bytes; pick another if accented letters look wrong'
        : `From the files.encoding setting${encoding.guessed ? '; with auto-guess on, VS Code may have picked another' : ''}`;
    setMenu({
      x: r.left,
      y: r.top,
      items: [
        { kind: 'header', label: `Read as ${encoding.label}` },
        { kind: 'header', label: how },
        { kind: 'sep' },
        {
          label: inBrowser ? 'Reopen with another encoding…' : 'Reopen or save with another encoding…',
          icon: 'file',
          title: inBrowser
            ? 'Reads the original file again with the encoding you pick'
            : "Opens the File view and VS Code's encoding picker (Ctrl+Alt+M brings the grid back)",
          onClick: () => post({ type: 'changeEncoding', offset: focusOffset() }),
        },
      ],
    });
  };

  const openExport = (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setExportPop({ x: r.left, y: r.bottom + 2 });
  };

  const openGoto = () => setGotoPop({ x: Math.max(8, window.innerWidth / 2 - 140), y: 44 });

  const goToRow = (n: number) => {
    const api = apiRef.current;
    if (!api || !view) return;
    const r = view.dataStart + n - 1;
    const node = api.getRowNode(String(r));
    if (!node) return setStatus(`Row ${n} does not exist (${view.rowData.length.toLocaleString()} rows)`);
    if (node.rowIndex == null) return setStatus(`Row ${n} is hidden by the current filters`);
    focusCell(node.rowIndex, focus?.c ?? visibleColsRef.current[0] ?? 0);
    setGotoPop(null);
  };

  const jumpIrregular = () => {
    const api = apiRef.current;
    if (!api || !view) return;
    const start = focus ? (api.getRowNode(String(focus.r))?.rowIndex ?? -1) : -1;
    const n = api.getDisplayedRowCount();
    for (let k = 1; k <= n; k++) {
      const idx = (start + k) % n;
      const node = api.getDisplayedRowAtIndex(idx);
      if (node?.data && node.data.c.length !== view.expectedFields) {
        focusCell(idx, focus?.c ?? 0);
        return;
      }
    }
    setStatus('No irregular rows among the shown rows');
  };

  // Keep context handlers current.
  ctxHandlers.current = {
    isColFiltered: (id) => !!valueFilters[id] || !!excludeFilters[id],
    openHeaderMenu,
    inspect: (r, c) => {
      const node = apiRef.current?.getRowNode(String(r));
      if (node?.rowIndex != null) apiRef.current?.setFocusedCell(node.rowIndex, String(c));
      setFocus({ r, c });
      openPanel('inspector');
    },
  };

  // ---------- Filter row ↔ cells (keyboard) ----------

  // ↑ on the first row stays there, like a spreadsheet: AG Grid would move focus into the filter row and headers,
  // leaving the cell outline on row 1 while keys act elsewhere. Alt+↓ reaches the column's filter instead.
  const navigateToNextCell = useCallback(
    (p: NavigateToNextCellParams<RowItem>): CellPosition | null => (p.nextCellPosition && p.nextCellPosition.rowIndex < 0 ? null : p.nextCellPosition),
    [],
  );

  /** Alt+↓ in a cell: type into this column's filter (the filter row, or the filter popup when that row is hidden). */
  const focusColumnFilter = () => {
    const api = apiRef.current;
    const fc = api?.getFocusedCell();
    if (!api || !fc) return;
    const colId = fc.column.getColId();
    if (colId === ROW_COL_ID) return;
    api.ensureColumnVisible(colId);
    const input = document.querySelector<HTMLInputElement>(`.ag-floating-filter[col-id="${CSS.escape(colId)}"] input:not([disabled]):not([readonly])`);
    if (input) {
      input.focus();
      input.select();
    } else api.showColumnFilter(colId);
  };

  /** Enter or Esc in the filter row: back to the selected cell (still shown after filtering), else the column's first row. */
  const returnFromFilter = (colId: string) => {
    const api = apiRef.current;
    if (!api) return;
    const n = api.getDisplayedRowCount();
    const { head } = selRef.current;
    const col = head?.col ?? colPosRef.current.get(colId) ?? 0;
    const c = visibleColsRef.current[col];
    if (n > 0 && c !== undefined) {
      const row = Math.min(head?.row ?? 0, n - 1);
      api.ensureIndexVisible(row);
      api.setFocusedCell(row, String(c));
    }
    if (!document.activeElement?.classList.contains('ag-cell')) gridWrapRef.current?.focus({ preventScroll: true });
  };
  const returnFromFilterRef = useRef(returnFromFilter);
  returnFromFilterRef.current = returnFromFilter;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== 'Enter' && e.key !== 'Escape') || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const t = e.target as HTMLElement;
      const ff = t.tagName === 'INPUT' ? t.closest('.ag-floating-filter') : null;
      const colId = ff?.getAttribute('col-id');
      // After AG Grid's own handling (Enter applies the filter; Esc would focus the header).
      if (colId != null) setTimeout(() => returnFromFilterRef.current(colId));
    };
    // On the window (capture): the grid is not rendered yet when this runs on mount.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // ---------- Grid events ----------

  const onCellFocused = useCallback(
    (e: CellFocusedEvent<RowItem>) => {
      const api = apiRef.current;
      if (!api || e.rowIndex == null || !e.column || e.rowPinned) return;
      const node = api.getDisplayedRowAtIndex(e.rowIndex);
      if (!node?.data) return;
      const colId = typeof e.column === 'string' ? e.column : e.column.getColId();
      setFocus((prev) => ({ r: node.data!.i, c: colId === ROW_COL_ID ? (prev?.c ?? 0) : Number(colId) }));
      // Plain keyboard navigation collapses the selection to the focused cell (mouse/Shift handling set it already).
      const sel = selRef.current;
      const fromMouse = Date.now() - mouseDownAtRef.current < 400;
      if (colId !== ROW_COL_ID && !mouseIsDownRef.current && !fromMouse) {
        const pos = { row: e.rowIndex, col: colPosRef.current.get(colId) ?? 0 };
        const onEdge = (p: CellPos | null) => p && p.row === pos.row && p.col === pos.col;
        if (!onEdge(sel.head) && !onEdge(sel.anchor)) setSelection(pos, pos);
      }
      // The panel opens on the file overview; the first selection switches it to the Inspector.
      if (!autoSwitchedRef.current) {
        autoSwitchedRef.current = true;
        if ((vsRef.current.panelTab ?? 'overview') === 'overview') updateVs({ panelTab: 'inspector' });
      }
    },
    [updateVs, setSelection],
  );

  const onCellEditRequest = useCallback(
    (e: CellEditRequestEvent<RowItem>) => {
      if (!e.data || e.colDef.colId == null || e.colDef.colId === ROW_COL_ID) return;
      editCell(e.data.i, Number(e.colDef.colId), e.newValue == null ? '' : String(e.newValue));
    },
    [editCell],
  );

  // Mouse: click selects a cell, Shift+click extends, drag selects a block; the # column selects whole rows.
  const onCellMouseDown = useCallback(
    (e: CellMouseDownEvent<RowItem>) => {
      const ev = e.event as MouseEvent | undefined;
      if (!ev || e.rowIndex == null) return;
      mouseDownAtRef.current = Date.now(); // the focus change that follows is mouse-driven
      const colId = e.column.getColId();
      const isRowCol = colId === ROW_COL_ID;
      const col = isRowCol ? 0 : colPosRef.current.get(colId);
      if (col === undefined) return;
      const pos = { row: e.rowIndex, col };
      const cur = getRange();
      if (ev.button === 2) {
        // Right-click inside the selection keeps it (so the menu acts on it).
        if (cur && inRange(cur, pos.row, isRowCol ? cur.c1 : pos.col) && (!isRowCol || selRef.current.rowMode)) return;
      } else if (ev.button !== 0) return;
      const { anchor } = selRef.current;
      if (isRowCol) {
        const from = ev.shiftKey && anchor ? anchor.row : pos.row;
        setSelection({ row: from, col: 0 }, { row: pos.row, col: lastCol() }, true);
      } else if (ev.shiftKey && anchor && ev.button === 0) {
        setSelection(anchor, pos, false);
      } else {
        setSelection(pos, pos);
      }
      if (ev.button === 0 && mouseIsDownRef.current) dragRef.current = { rowMode: isRowCol };
    },
    [getRange, setSelection],
  );

  const onCellMouseOver = useCallback(
    (e: CellMouseOverEvent<RowItem>) => {
      const drag = dragRef.current;
      const ev = e.event as MouseEvent | undefined;
      if (!drag || e.rowIndex == null || !ev) return;
      if ((ev.buttons & 1) === 0) {
        dragRef.current = null;
        return;
      }
      const colId = e.column.getColId();
      const { anchor, rowMode } = selRef.current;
      if (!anchor) return;
      if (drag.rowMode) setSelection(anchor, { row: e.rowIndex, col: lastCol() }, true);
      else {
        const col = colId === ROW_COL_ID ? 0 : colPosRef.current.get(colId);
        if (col !== undefined) setSelection(anchor, { row: e.rowIndex, col }, rowMode && drag.rowMode);
      }
    },
    [setSelection],
  );

  // AG Grid may deliver cellMouseDown after the button is already released, so track the real button state here.
  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (e.button === 0) mouseIsDownRef.current = true;
    };
    const up = () => {
      mouseIsDownRef.current = false;
      dragRef.current = null;
    };
    window.addEventListener('mousedown', down, true);
    window.addEventListener('mouseup', up, true);
    return () => {
      window.removeEventListener('mousedown', down, true);
      window.removeEventListener('mouseup', up, true);
    };
  }, []);

  // Keys the grid hands to CSVier (see suppressKeyboardEvent): Shift+arrows extend, Delete clears, Esc collapses.
  gridKeyRef.current = (ev: KeyboardEvent) => {
    const api = apiRef.current;
    if (!api) return false;
    if (ev.key === 'ArrowDown' && ev.altKey && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey) {
      ev.preventDefault();
      focusColumnFilter();
      return true;
    }
    if (ev.key === 'Delete') {
      clearSelection();
      return true;
    }
    if (ev.key === 'Escape') {
      const { head, anchor } = selRef.current;
      const fc = api.getFocusedCell();
      const pos = fc && fc.rowIndex != null ? { row: fc.rowIndex, col: colPosRef.current.get(fc.column.getColId()) ?? 0 } : (anchor ?? head);
      setSelection(pos, pos);
      return false;
    }
    const arrows: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    const dir = arrows[ev.key];
    if (!dir || !ev.shiftKey) return false;
    const fc = api.getFocusedCell();
    const start = fc && fc.rowIndex != null ? { row: fc.rowIndex, col: colPosRef.current.get(fc.column.getColId()) ?? 0 } : null;
    const anchor = selRef.current.anchor ?? start;
    const head = selRef.current.head ?? start;
    if (!anchor || !head) return false;
    const maxRow = api.getDisplayedRowCount() - 1;
    const ctrl = ev.ctrlKey || ev.metaKey;
    const next = {
      row: dir[0] === 0 ? head.row : ctrl ? (dir[0] < 0 ? 0 : maxRow) : Math.max(0, Math.min(maxRow, head.row + dir[0])),
      col: dir[1] === 0 ? head.col : ctrl ? (dir[1] < 0 ? 0 : lastCol()) : Math.max(0, Math.min(lastCol(), head.col + dir[1])),
    };
    setSelection(anchor, next, selRef.current.rowMode && dir[1] === 0);
    api.ensureIndexVisible(next.row);
    api.ensureColumnVisible(String(visibleColsRef.current[next.col]));
    return true;
  };

  const onFirstDataRendered = useCallback(() => {
    const api = apiRef.current;
    if (!api || restoredRef.current) return;
    const st = vsRef.current;
    if (st.columnState?.length) api.applyColumnState({ state: st.columnState as ColumnState[], applyOrder: true });
    if (st.filterModel) api.setFilterModel(st.filterModel);
    restoredRef.current = true;
    refreshVisibleCols(api);
    refreshColState();
    setShownCount(api.getDisplayedRowCount());
    applyPendingFocus(api);
  }, [refreshColState]); // eslint-disable-line react-hooks/exhaustive-deps

  const onRowDataUpdated = useCallback(() => {
    const api = apiRef.current;
    if (!api) return;
    setShownCount(api.getDisplayedRowCount());
    if (restoredRef.current) applyPendingFocus(api);
  }, [focusCell]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Focuses the cell requested by an edit (inserted row/column) or by the File → Table switch. */
  function applyPendingFocus(api: GridApi<RowItem>) {
    const pf = pendingFocusRef.current;
    if (!pf) return;
    pendingFocusRef.current = null;
    const node = api.getRowNode(String(pf.r));
    const c = colPosRef.current.has(String(pf.c)) ? pf.c : (visibleColsRef.current[visibleColsRef.current.length - 1] ?? 0);
    if (node?.rowIndex != null) focusCell(node.rowIndex, c);
    else if (node) setStatus('That row is hidden by the current filters');
  }

  const onColumnsChanged = useCallback(() => {
    const api = apiRef.current;
    if (!api) return;
    refreshVisibleCols(api);
    refreshColState();
    schedulePersist();
    const { anchor } = selRef.current; // column positions changed
    setSelection(anchor, anchor);
  }, [refreshColState, schedulePersist, setSelection]);

  // Grid callbacks must be stable: a changed prop is pushed into the grid as an option update.
  const onGridReady = useCallback((e: GridReadyEvent<RowItem>) => {
    apiRef.current = e.api;
    // Test harness only (webview/dev/mock.ts defines __mock); never present inside VS Code.
    const w = window as unknown as { __mock?: unknown; __gridApi?: unknown };
    if (w.__mock) w.__gridApi = e.api;
  }, []);
  const countRef = useRef(countMatchRows);
  countRef.current = countMatchRows;
  const onModelUpdated = useCallback((e: ModelUpdatedEvent<RowItem>) => {
    setShownCount(e.api.getDisplayedRowCount());
    if (profileShownRef.current) setProfileRev((x) => x + 1);
    countRef.current(); // data edits (e.g. Replace all) change which rows match
  }, []);
  // Sorting/filtering moves rows, so a selection in display coordinates no longer means the same cells.
  const collapseSelection = useCallback(() => {
    const { anchor } = selRef.current;
    setSelection(anchor, anchor);
    // Filtering/sorting moves rows to new indexes without re-running cell class rules: repaint the selection.
    apiRef.current?.refreshCells();
  }, [setSelection]);
  const onFilterChanged = useCallback(() => {
    refreshColState();
    countRef.current();
    schedulePersist();
    collapseSelection();
  }, [refreshColState, schedulePersist, collapseSelection]);
  const onSortChanged = useCallback(() => {
    schedulePersist();
    collapseSelection();
  }, [schedulePersist, collapseSelection]);
  const onColumnResized = useCallback((e: ColumnResizedEvent<RowItem>) => e.finished && schedulePersist(), [schedulePersist]);
  const contextMenuRef = useRef(onCellContextMenu);
  contextMenuRef.current = onCellContextMenu;
  const onCellContextMenuStable = useCallback((e: CellContextMenuEvent<RowItem>) => contextMenuRef.current(e), []);

  // ---------- Keyboard shortcuts ----------

  const keysRef = useRef({ onNext, copySelection, cutSelection, requestPaste, selectAll, openGoto, refocusGrid });
  keysRef.current = { onNext, copySelection, cutSelection, requestPaste, selectAll, openGoto, refocusGrid };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const typing = isTypingTarget(e.target);
      const key = e.key.toLowerCase();
      if (mod && key === 'f') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (mod && key === 'h') {
        e.preventDefault();
        setReplaceOpen(true);
        searchInputRef.current?.focus();
      } else if (mod && key === 'g') {
        e.preventDefault();
        keysRef.current.openGoto();
      } else if (e.key === 'F3') {
        e.preventDefault();
        keysRef.current.onNext(e.shiftKey ? -1 : 1);
      } else if (e.key === '?' && !typing && !apiRef.current?.getEditingCells().length) {
        e.preventDefault();
        setHelpOpen(true);
      } else if (mod && (key === 'c' || key === 'x' || key === 'v' || key === 'a')) {
        // The grid handles these when it has focus, or when nothing has: then focus goes back to the grid first, else
        // VS Code would re-focus the last text field (e.g. a column filter) and paste there. See gridKeys.ts.
        const owner = clipboardKeyOwner(e.target, key, {
          hasSelection: !!selRef.current.head,
          textSelected: !!window.getSelection()?.toString(),
        });
        if (owner === 'field' || owner === 'none') return;
        if (owner === 'refocus-grid') keysRef.current.refocusGrid();
        // VS Code's copy/paste command acts at the text cursor, which can still sit in a filter box: clear it.
        dropTextCursor();
        e.preventDefault();
        if (key === 'c') keysRef.current.copySelection(e.shiftKey);
        else if (key === 'x') keysRef.current.cutSelection();
        else if (key === 'v') keysRef.current.requestPaste(e.shiftKey ? 'cell' : 'auto');
        else keysRef.current.selectAll();
      }
    };
    // VS Code may also deliver a native paste event; use whichever arrives first, never both.
    const onPaste = (e: ClipboardEvent) => {
      if (isTypingTarget(e.target) || !(e.target as HTMLElement | null)?.closest?.('.grid-wrap')) return;
      e.preventDefault();
      const text = e.clipboardData?.getData('text/plain') ?? '';
      const req = pasteReq.current;
      const mode = req && !req.done ? req.mode : 'auto';
      if (req && !req.done) req.done = true;
      else if (Date.now() - lastPasteAt.current < 1000) return;
      lastPasteAt.current = Date.now();
      pasteRef.current(text, mode);
    };
    // Clicking the grid (user-select: none) does not move the text cursor out of a filter box it left: do it here.
    const onFocusIn = (e: FocusEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('.grid-wrap') && !isTypingTarget(t)) dropTextCursor();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('paste', onPaste);
    window.addEventListener('focusin', onFocusIn);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('focusin', onFocusIn);
    };
  }, []);

  // ---------- Side panel resize ----------

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = panelWidth;
    let w = startW;
    const move = (ev: MouseEvent) => {
      w = Math.max(260, Math.min(window.innerWidth - 240, startW + (startX - ev.clientX)));
      document.documentElement.style.setProperty('--panel-w', `${w}px`);
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      updateVs({ panelWidth: w });
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };
  useEffect(() => {
    document.documentElement.style.setProperty('--panel-w', `${panelWidth}px`);
  }, [panelWidth]);

  // ---------- Derived panel / status data ----------

  const inspectorCell = useMemo(() => {
    if (!focus || !model || !view) return null;
    return {
      r: focus.r,
      c: focus.c,
      row: rowLabel(focus.r),
      colName: view.cols[focus.c]?.name ?? `Column ${focus.c + 1}`,
      value: model.records[focus.r]?.[focus.c] ?? '',
    };
  }, [focus, model, view, dataRev, rowLabel]); // eslint-disable-line react-hooks/exhaustive-deps

  const recordInfo = useMemo(() => {
    if (!focus || !model) return null;
    const node = apiRef.current?.getRowNode(String(focus.r));
    return {
      r: focus.r,
      row: rowLabel(focus.r),
      fields: model.records[focus.r] ?? [],
      displayIndex: node?.rowIndex ?? -1,
      displayCount: shownCount,
    };
  }, [focus, model, shownCount, dataRev, structRev, rowLabel]); // eslint-disable-line react-hooks/exhaustive-deps

  const selRange = useMemo(() => getRange(), [selTick, getRange]); // eslint-disable-line react-hooks/exhaustive-deps
  const selMulti = isMulti(selRange) ? selRange : null;

  /**
   * Excel-style status summary. With several cells selected: count, sum, average, min, max of those cells.
   * Otherwise: the focused number/date column over all shown rows.
   */
  const colStats = useMemo(() => {
    const api = apiRef.current;
    if (!api || !view) return null;
    if (selMulti) {
      const cols = visibleColsRef.current.slice(selMulti.c1, selMulti.c2 + 1);
      const cells = rangeRows(selMulti) * cols.length;
      if (cells > 2_000_000) return { scope: 'selected', text: '' };
      let count = 0;
      let nums = 0;
      let sum = 0;
      let min = Infinity;
      let max = -Infinity;
      for (let row = selMulti.r1; row <= selMulti.r2; row++) {
        const d = api.getDisplayedRowAtIndex(row)?.data;
        if (!d) continue;
        for (const ci of cols) {
          const v = d.c[ci] ?? '';
          if (v === '') continue;
          count++;
          const n = parseNumber(v);
          if (n === null) continue;
          nums++;
          sum += n;
          if (n < min) min = n;
          if (n > max) max = n;
        }
      }
      const parts = [`Count ${count.toLocaleString()}`];
      if (nums) parts.push(`Sum ${fmtNum(sum)}`, `Avg ${fmtNum(sum / nums)}`, `Min ${fmtNum(min)}`, `Max ${fmtNum(max)}`);
      return { scope: 'selected', text: parts.join(' · ') };
    }
    if (!focus) return null;
    const col = view.cols[focus.c];
    if (!col || (col.type !== 'number' && col.type !== 'date')) return null;
    const scope = 'shown';
    const keys = sortKeys.get(col.index, col.type === 'number' ? parseNumber : parseDate);
    let n = 0;
    let sum = 0;
    let min = Infinity;
    let max = -Infinity;
    const add = (node: IRowNode<RowItem>) => {
      const v = keys[node.data!.i];
      if (v !== v) return;
      n++;
      sum += v;
      if (v < min) min = v;
      if (v > max) max = v;
    };
    api.forEachNodeAfterFilterAndSort(add);
    if (!n) return null;
    if (col.type === 'date') {
      const d = (ms: number) => new Date(ms).toISOString().slice(0, 10);
      return { scope, text: `${col.name}: ${n.toLocaleString()} dates · ${d(min)} → ${d(max)}` };
    }
    return {
      scope,
      text: `${col.name}: Σ ${fmtNum(sum)} · avg ${fmtNum(sum / n)} · min ${fmtNum(min)} · max ${fmtNum(max)} · ${n.toLocaleString()} values`,
    };
  }, [focus?.c, selMulti, shownCount, dataRev, structRev, view, sortKeys]); // eslint-disable-line react-hooks/exhaustive-deps

  const detectedDelimiter = useMemo(
    () => (model ? detectDelimiter(model.text, vs.quote || '"', fileNameRef.current) : ','),
    [structRev, vs.quote], // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    if (!status) return;
    const t = window.setTimeout(
      () => {
        setStatus('');
        setStatusAction(null);
      },
      statusAction ? 15000 : 6000,
    );
    return () => window.clearTimeout(t);
  }, [status, statusAction]);

  const chips = useMemo<Chip[]>(() => {
    if (!view) return [];
    const name = (id: string) => view.cols[Number(id)]?.name ?? `Column ${Number(id) + 1}`;
    const out: Chip[] = [];
    if (debounced.filterRows && testRe) {
      out.push({ key: 'search', kind: 'search', label: `Search: ${short(debounced.query, 24)}`, onRemove: () => setSearch((s) => ({ ...s, query: '' })) });
    }
    if (checkFilter) {
      out.push({
        key: 'check',
        kind: 'check',
        label: `Check: ${short(checkFilter.label, 48)} (${checkFilter.rows.size.toLocaleString()} rows)`,
        title: `${checkFilter.label}\nRows as of when the filter was applied; fixed rows stay until you remove the filter.`,
        onRemove: () => setCheckFilter(null),
      });
    }
    for (const [id, m] of Object.entries(filterModel)) {
      out.push({
        key: `f${id}`,
        kind: 'column',
        label: `${name(id)} ${describeFilter(m)}`,
        onRemove: () => apiRef.current?.setColumnFilterModel(id, null).then(() => apiRef.current?.onFilterChanged()),
      });
    }
    for (const [id, vals] of Object.entries(valueFilters)) {
      out.push({ key: `v${id}`, kind: 'values', label: `${name(id)} ${describeValues(vals, false)}`, title: vals.join('\n'), onRemove: () => setValueFilter(Number(id), undefined) });
    }
    for (const [id, vals] of Object.entries(excludeFilters)) {
      out.push({
        key: `x${id}`,
        kind: 'exclude',
        label: `${name(id)} ${describeValues(vals, true)}`,
        title: vals.join('\n'),
        onRemove: () => {
          const next = { ...vsRef.current.excludeFilters };
          delete next[id];
          updateVs({ excludeFilters: next });
        },
      });
    }
    return out;
  }, [view, debounced, testRe, filterModel, valueFilters, excludeFilters, setValueFilter, updateVs, checkFilter]);

  // ---------- Render ----------

  // Narrow panel: the tab strip scrolls, so bring the chosen tab into view.
  useEffect(() => {
    document.querySelector('.side-tabs .side-tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [panelTab, panelOpen]);

  if (!loaded || !model || !view) {
    return <div className="loading">Loading…</div>;
  }

  const d = model.dialect;
  const totalRows = view.rowData.length;
  const preamble = view.hasHeader ? view.headerRow : 0;
  const focusColName = focus ? (view.cols[focus.c]?.name ?? `Column ${focus.c + 1}`) : '';

  const legend: RowLegend | null = rowColors
    ? {
        column: view.cols[rowColors.col]?.name ?? `Column ${rowColors.col + 1}`,
        items: rowColors.items,
        others: rowColors.others,
        onPick: (v) => setValueFilter(rowColors.col, [v]),
        onClear: () => setColorBy(null),
      }
    : null;
  const scaleLegends: ScaleLegend[] = [...scales].map(([c, s]) => ({
    key: String(c),
    column: view.cols[c]?.name ?? `Column ${c + 1}`,
    scale: s,
    onClear: () => setValueScale(c, null),
  }));

  const panelTabs = (onClose: () => void, closeTitle: string) => (
    <div className="side-tabs" role="tablist">
      {PANEL_TABS.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={panelTab === t.id}
          className={panelTab === t.id ? 'side-tab active' : 'side-tab'}
          onClick={() => updateVs({ panelTab: t.id })}
        >
          {t.label}
        </button>
      ))}
      <span className="spacer" />
      <button className="icon-btn" title={closeTitle} onClick={onClose}>
        <Icon name="collapse" />
      </button>
    </div>
  );

  const railButtons = (activeTab: PanelTab | null, onPick: (t: PanelTab) => void) => (
    <nav className="side-rail" aria-label="Panels">
      {PANEL_TABS.map((t) => (
        <button
          key={t.id}
          className={activeTab === t.id ? 'icon-btn active' : 'icon-btn'}
          title={t.label}
          aria-label={t.label}
          aria-pressed={activeTab === t.id}
          onClick={() => onPick(t.id)}
        >
          <Icon name={t.icon} />
        </button>
      ))}
    </nav>
  );

  const sideBody = (
          <div className="side-body">
            {panelTab === 'overview' && (
              <Overview
                fileName={fileNameRef.current}
                dialect={d}
                totalRows={totalRows}
                shownRows={shownCount}
                cols={view.cols}
                hasHeader={view.hasHeader}
                headerRow={view.headerRow}
                raggedCount={view.raggedCount}
                expectedFields={view.expectedFields}
                parseMs={model.parseMs}
                onJumpIrregular={jumpIrregular}
                // FEATURE: profile — clicking a column in the Overview opens its profile.
                onPickColumn={PROFILE_ENABLED ? showProfile : undefined}
                onShowShortcuts={() => setHelpOpen(true)}
              />
            )}
            {panelTab === 'inspector' && (
              <Inspector
                cell={inspectorCell}
                columnMode={(inspectorCell && (renderModes[String(inspectorCell.c)] as ColumnRenderMode)) || 'auto'}
                allowRemoteImages={settings.allowRemoteImages}
                editable={!locked}
                onSave={(v) => inspectorCell && editCell(inspectorCell.r, inspectorCell.c, v)}
                onSetColumnMode={(mode) => inspectorCell && setRenderMode(inspectorCell.c, mode)}
                find={highlightRe}
                findArrival={findArrival}
                findRef={inspectorFindRef}
                onFindNext={onNext}
              />
            )}
            {panelTab === 'record' && (
              <RecordView
                record={recordInfo}
                cols={view.cols}
                activeCol={focus?.c ?? null}
                onMove={(delta) => {
                  const api = apiRef.current;
                  if (!api || !recordInfo || !focus) return;
                  const target = recordInfo.displayIndex + delta;
                  if (target < 0 || target >= api.getDisplayedRowCount()) return;
                  focusCell(target, focus.c);
                }}
                onPickField={(c) => {
                  if (recordInfo && recordInfo.displayIndex >= 0) focusCell(recordInfo.displayIndex, c);
                  updateVs({ panelTab: 'inspector' });
                }}
              />
            )}
            {panelTab === 'columns' && (
              <ColumnsPanel
                cols={view.cols}
                colState={colState}
                hasHeader={view.hasHeader}
                locked={locked}
                activeCol={focus?.c ?? null}
                renderModes={renderModes}
                valueFilters={valueFilters}
                columnFilterActive={(id) => id in filterModel || id in excludeFilters}
                getValues={(c) => view.rowData.map((r) => r.c[c] ?? '')}
                onVisible={(ids, visible) => apiRef.current?.setColumnsVisible(ids, visible)}
                onPin={(id, pinned) => apiRef.current?.setColumnsPinned([id], pinned)}
                onRename={renameColumn}
                onRenderMode={setRenderMode}
                onValueFilter={setValueFilter}
                onAutoFit={() => autoFit()}
                onResetLayout={() => {
                  apiRef.current?.resetColumnState();
                  refreshColState();
                }}
              />
            )}
            {/* FEATURE: profile — the panel. */}
            {PROFILE_ENABLED && panelTab === 'profile' && (
              <ProfilePanel
                cols={view.cols}
                col={profileOf}
                profile={profile}
                scope={profileScope}
                totalRows={totalRows}
                shownRows={shownCount}
                allowed={profileOf === null ? undefined : valueFilters[String(profileOf)]}
                onScope={setProfileScope}
                onPickColumn={(c) => {
                  setProfileCol(c);
                  apiRef.current?.ensureColumnVisible(String(c));
                }}
                onShowValue={(v) => profileOf !== null && setValueFilter(profileOf, [v])}
                onExcludeValue={(v) => profileOf !== null && addExclusion(profileOf, v)}
                onFilterBin={(bin, last, kind) => profileOf !== null && filterToBin(profileOf, bin, last, kind)}
                onCopyValues={(text, count) => {
                  post({ type: 'copy', text, label: `${count} values with counts` });
                  setStatus(`Copied ${count.toLocaleString()} values with their counts`);
                }}
              />
            )}
            {panelTab === 'checks' && (
              <ChecksPanel
                results={checkResults}
                cols={view.cols}
                rowsChecked={totalRows}
                keyCols={keyCols}
                onKeyCols={(cols) => updateVs({ checkKeys: cols })}
                active={activeCheck}
                filtered={checkFilter}
                sylk={model.text.startsWith('ID')}
                onSelect={setActiveCheck}
                onShow={showCheckRows}
                onNext={nextCheckHit}
                onFix={
                  locked
                    ? undefined
                    : (id, el) => {
                        const r = el.getBoundingClientRect();
                        const at = { x: Math.max(8, r.right - 520), y: r.bottom + 2 };
                        const spaces = checkResults?.find((x) => x.id === 'spaces');
                        const patch: Partial<CleanupOptions> =
                          id === 'emptyRows'
                            ? { kind: 'removeEmpty' }
                            : id === 'dupRows'
                              ? { kind: 'dedupe', cols: [], loose: false }
                              : id === 'dupKeys'
                                ? { kind: 'dedupe', cols: keyCols, loose: false }
                                : { kind: 'trim', scope: 'all', inner: false, cols: (spaces?.parts ?? []).flatMap((pt) => (pt.col === null ? [] : [pt.col])) };
                        openCleanup(at, patch);
                      }
                }
              />
            )}
          </div>
  );

  const closeDrawer = () => {
    setDrawerOpen(false);
    apiRef.current?.getFocusedCell() && (document.querySelector('.ag-cell-focus') as HTMLElement | null)?.focus();
  };

  return (
    <div className={`app${settings.columnColors ? ' colors-on' : ''}${columnLines ? ' col-lines' : ''}`} ref={appRef}>
      <div className="toolbar">
        <SearchBar
          search={search}
          onChange={setSearch}
          error={searchError}
          matchRows={matchRows}
          onNext={onNext}
          inputRef={searchInputRef}
          replaceOpen={replaceOpen}
          onToggleReplace={() => setReplaceOpen(!replaceOpen)}
          cols={view.cols}
          onReplaceAll={replaceAll}
          readOnly={locked ? lockedMsg : null}
        />
        <div className="tb-group">
          <HeaderSettings
            hasHeader={hasHeader}
            headerRow={view.headerRow}
            maxRow={model.records.length}
            delimiterOverride={vs.delimiter ?? ''}
            quoteOverride={vs.quote ?? ''}
            detectedDelimiter={detectedDelimiter}
            onChange={applyReadPatch}
            onRedetect={() => {
              const next = { ...vsRef.current, delimiter: '', quote: '' };
              loadText(model.text, sync.version, next);
              Object.assign(next, detectHeaderRow(modelRef.current!.records));
              setVs(next);
            }}
          />
          <button className="tb-btn" title="Row height, text wrapping, filter row, column layout" onClick={openViewMenu}>
            <Icon name="view" />
            <span className="tb-label">View</span>
            <Icon name="more" size={12} />
          </button>
          <button className="tb-btn" title="Insert or delete rows and columns, find & replace, go to row" onClick={openEditMenu}>
            <Icon name="edit" />
            <span className="tb-label">Edit</span>
            <Icon name="more" size={12} />
          </button>
          <button className="tb-btn" title="Copy, open or save the selection, shown rows or whole file as CSV, TSV, Markdown or JSON" onClick={openExport}>
            <Icon name="export" />
            <span className="tb-label">Export</span>
          </button>
          <span className="sep" />
          <button className="icon-btn" title="Undo (Ctrl+Z)" disabled={locked} onClick={() => post({ type: 'undo' })}>
            <Icon name="undo" />
          </button>
          <button className="icon-btn" title="Redo (Ctrl+Y)" disabled={locked} onClick={() => post({ type: 'redo' })}>
            <Icon name="redo" />
          </button>
          <button
            className={locked ? 'icon-btn on lock-btn' : 'icon-btn lock-btn'}
            title={
              systemReadOnly
                ? `Read-only: ${systemReadOnly}`
                : locked
                  ? 'Locked: this file is view-only in CSVier. Click to allow editing.'
                  : 'Lock: make this file view-only in CSVier (no accidental edits)'
            }
            aria-pressed={locked}
            disabled={!!systemReadOnly}
            onClick={() => {
              updateVs({ locked: !locked });
              setStatus(locked ? 'Editing allowed' : 'Locked: view-only');
            }}
          >
            <Icon name={locked ? 'lock' : 'unlock'} />
          </button>
        </div>
        <div className="tb-group right">
          <button
            className={settings.columnColors ? 'icon-btn on' : 'icon-btn'}
            title={`Column colors: ${settings.columnColors ? 'on' : 'off'} — give each column its own color${inBrowser ? '' : ' (also in File view)'}`}
            aria-pressed={settings.columnColors}
            onClick={toggleColumnColors}
          >
            <Icon name="palette" />
          </button>
          {/* FEATURE: web-host: the browser version has no File view (VS Code's text editor). */}
          {!inBrowser && (
            <>
              <span className="sep" />
              <div className="seg" role="group" aria-label="View mode">
                <button className="seg-btn on" aria-pressed="true" title="Table view (this grid)">
                  <Icon name="table" />
                  <span className="tb-label">Table</span>
                </button>
                <button className="seg-btn" aria-pressed="false" title="File view: edit the raw text in VS Code's editor, at this cell (Ctrl+Alt+M)" onClick={switchToFile}>
                  <Icon name="file" />
                  <span className="tb-label">File</span>
                </button>
              </div>
            </>
          )}
          <button className="icon-btn" title="Keyboard shortcuts (?)" onClick={() => setHelpOpen(true)}>
            <Icon name="help" />
          </button>
        </div>
      </div>

      <FilterChips chips={chips} onClearAll={clearAllFilters} shown={shownCount} total={totalRows} legend={legend} scales={scaleLegends} />

      <div className="main">
        <div
          className="grid-wrap"
          ref={gridWrapRef}
          // Focusable, so a click on empty grid space keeps focus in the grid rather than on <body> (see gridKeys.ts).
          tabIndex={-1}
          onContextMenu={(e) => e.preventDefault()}
          // Double-click a column's resize handle: fit it to its content (AG Grid's own needs its auto-size module).
          onDoubleClick={(e) => {
            const handle = (e.target as HTMLElement).closest('.ag-header-cell-resize');
            const id = handle?.closest('.ag-header-cell')?.getAttribute('col-id');
            if (id) autoFit([id]);
          }}
          // Capture phase: runs before AG Grid focuses the clicked cell, so that focus change is known to be mouse-driven.
          onMouseDownCapture={() => (mouseDownAtRef.current = Date.now())}
          onKeyDownCapture={() => (mouseDownAtRef.current = 0)}
        >
          <AgGridReact<RowItem>
            theme={gridTheme}
            rowData={view.rowData}
            columnDefs={colDefs}
            defaultColDef={defaultColDef}
            getRowId={getRowId}
            context={gridContext}
            rowHeight={ROW_HEIGHT[density]}
            readOnlyEdit
            postSortRows={postSortRows}
            maintainColumnOrder
            animateRows={false}
            tooltipShowDelay={500}
            tooltipInteraction
            stopEditingWhenCellsLoseFocus
            enterNavigatesVerticallyAfterEdit
            suppressDragLeaveHidesColumns
            preventDefaultOnContextMenu
            isExternalFilterPresent={isExternalFilterPresent}
            doesExternalFilterPass={doesExternalFilterPass}
            onGridReady={onGridReady}
            onFirstDataRendered={onFirstDataRendered}
            onRowDataUpdated={onRowDataUpdated}
            onCellFocused={onCellFocused}
            navigateToNextCell={navigateToNextCell}
            onCellEditRequest={onCellEditRequest}
            onCellMouseDown={onCellMouseDown}
            onCellMouseOver={onCellMouseOver}
            onCellContextMenu={onCellContextMenuStable}
            onModelUpdated={onModelUpdated}
            onFilterChanged={onFilterChanged}
            onSortChanged={onSortChanged}
            onColumnMoved={onColumnsChanged}
            onColumnVisible={onColumnsChanged}
            onColumnPinned={onColumnsChanged}
            onColumnResized={onColumnResized}
            rowClassRules={rowClassRules}
          />
        </div>

        {compact ? (
          <>
            {drawerOpen && (
              <aside
                className="side drawer"
                aria-label="Side panel"
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && !isTypingTarget(e.target)) {
                    e.stopPropagation();
                    closeDrawer();
                  }
                }}
              >
                {panelTabs(closeDrawer, 'Close panel (Esc)')}
                {sideBody}
              </aside>
            )}
            {railButtons(drawerOpen ? panelTab : null, (t) => {
              if (drawerOpen && panelTab === t) setDrawerOpen(false);
              else {
                updateVs({ panelTab: t });
                setDrawerOpen(true);
              }
            })}
          </>
        ) : panelOpen ? (
          <>
            <div className="resizer" onMouseDown={startResize} title="Drag to resize" />
            <aside className="side">
              {panelTabs(() => updateVs({ panelOpen: false }), 'Collapse panel')}
              {sideBody}
            </aside>
          </>
        ) : (
          railButtons(null, (t) => openPanel(t))
        )}
      </div>

      <div className="statusbar">
        {encoding && (
          <button
            className="status-link st-enc"
            title={`Encoding: ${encoding.label}${encoding.exact ? '' : ' (from files.encoding)'}. Click to reopen or save with another encoding.`}
            onClick={openEncodingMenu}
          >
            {encoding.label}
            {encoding.guessed ? '?' : ''}
          </button>
        )}
        <button className="status-link st-delim" title="Delimiter used to split fields. Click to choose another." onClick={openDelimiterMenu}>
          {delimiterLabel(d.delimiter)}
        </button>
        <button className="status-link st-eol" title="Line endings. Click to convert them." onClick={openEolMenu}>
          {d.eol === '\r\n' ? 'CRLF' : d.eol === '\r' ? 'CR' : 'LF'}
        </button>
        <span>
          {shownCount === totalRows ? `${totalRows.toLocaleString()} rows` : `${shownCount.toLocaleString()} of ${totalRows.toLocaleString()} rows`}
        </span>
        <span className="st-cols">{view.cols.length.toLocaleString()} columns</span>
        {locked && (
          <span className="st-ro" title={lockedMsg}>
            <Icon name="lock" size={12} /> Read-only
          </span>
        )}
        {selMulti && (
          <span className="sel-size" title="Selected cells (rows × columns)">
            {rangeRows(selMulti).toLocaleString()} × {rangeCols(selMulti).toLocaleString()} selected
          </span>
        )}
        {preamble > 0 && <span className="muted">{preamble} preamble row{preamble === 1 ? '' : 's'} hidden</span>}
        {view.raggedCount > 0 && (
          <button className="status-link warn-text" title="Jump to the next row whose field count is unusual" onClick={jumpIrregular}>
            ⚠ {view.raggedCount.toLocaleString()} irregular row{view.raggedCount === 1 ? '' : 's'}
          </button>
        )}
        {colStats?.text && (
          <span className="stats" title={colStats.scope === 'selected' ? 'Over the selected cells' : 'Over all shown rows'}>
            {colStats.text}
            {colStats.scope === 'shown' && <span className="muted"> (shown rows)</span>}
          </span>
        )}
        <span className="spacer" />
        {status && <span className="status-msg">{status}</span>}
        {status && statusAction && (
          <button className="status-link status-action" title={statusAction.title} onClick={statusAction.run}>
            {statusAction.label}
          </button>
        )}
        {focus && (
          <button className="status-link muted" title="Go to row (Ctrl+G)" onClick={openGoto}>
            Row {rowLabel(focus.r).toLocaleString()}, {focusColName}
          </button>
        )}
      </div>

      {menu && <Menu state={menu} onClose={closeMenu} />}

      {valuesPop && (
        <Popover x={valuesPop.x} y={valuesPop.y} onClose={() => setValuesPop(null)} className="values-pop">
          <div className="pop-title">Filter "{view.cols[valuesPop.c]?.name}" by values</div>
          <ValuesFilter
            values={() => view.rowData.map((r) => r.c[valuesPop.c] ?? '')}
            current={valueFilters[String(valuesPop.c)]}
            onApply={(allowed) => {
              setValueFilter(valuesPop.c, allowed);
              setValuesPop(null);
            }}
          />
        </Popover>
      )}

      {renamePop && (
        <Popover x={renamePop.x} y={renamePop.y} onClose={() => setRenamePop(null)} className="small-pop">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const v = (new FormData(e.currentTarget).get('name') as string) ?? '';
              renameColumn(renamePop.c, v);
              setRenamePop(null);
            }}
          >
            <label className="pop-title" htmlFor="rename-input">
              Rename column
            </label>
            <div className="pop-row">
              <input id="rename-input" name="name" className="input" autoFocus defaultValue={view.cols[renamePop.c]?.rawName ?? ''} onFocus={(e) => e.target.select()} />
              <button className="btn primary" type="submit">
                Rename
              </button>
            </div>
          </form>
        </Popover>
      )}

      {gotoPop && (
        <Popover x={gotoPop.x} y={gotoPop.y} onClose={() => setGotoPop(null)} className="small-pop">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const n = Number(new FormData(e.currentTarget).get('row'));
              if (Number.isFinite(n) && n >= 1) goToRow(Math.floor(n));
            }}
          >
            <label className="pop-title" htmlFor="goto-input">
              Go to row (1–{totalRows.toLocaleString()})
            </label>
            <div className="pop-row">
              <input id="goto-input" name="row" type="number" min={1} max={totalRows} className="input" autoFocus />
              <button className="btn primary" type="submit">
                Go
              </button>
            </div>
          </form>
        </Popover>
      )}

      {exportPop && (
        <Popover x={exportPop.x} y={exportPop.y} onClose={() => setExportPop(null)} className="export-pop">
          <ExportDialog
            prefs={exportPrefs}
            fileBom={encoding?.bom ?? false}
            dialect={d}
            hasHeader={view.hasHeader}
            preamble={preamble}
            sizes={{
              selection: selMulti ? { rows: rangeRows(selMulti), cols: rangeCols(selMulti) } : null,
              shown: { rows: shownCount, cols: visibleColsRef.current.length },
              all: { rows: totalRows, cols: view.cols.length },
            }}
            preview={previewExport}
            onChange={(p) => updateVs({ exportPrefs: p })}
            onCopy={(r) => runExport(r, 'copy')}
            onOpen={(r) => runExport(r, 'open')}
            onSave={(r) => runExport(r, 'save')}
            onClose={() => setExportPop(null)}
          />
        </Popover>
      )}

      {cleanupPop && cleanupPlan && (
        <Popover x={cleanupPop.x} y={cleanupPop.y} onClose={() => setCleanupPop(null)} className="export-pop cleanup-pop">
          <CleanupDialog
            options={cleanupOpts}
            names={view.cols.map((col) => col.name)}
            totalRows={totalRows}
            shownRows={shownCount}
            plan={cleanupPlan}
            locked={locked ? lockedMsg : null}
            rowNo={(r) => r - view.dataStart + 1}
            rowText={(r) => {
              const t = (model.records[r] ?? []).join(' | ');
              return t.length > 140 ? t.slice(0, 140) + '…' : t;
            }}
            onChange={setCleanupOpts}
            onApply={applyCleanup}
            onClose={() => setCleanupPop(null)}
          />
        </Popover>
      )}

      {helpOpen && <ShortcutsHelp onClose={() => setHelpOpen(false)} />}
    </div>
  );
}
