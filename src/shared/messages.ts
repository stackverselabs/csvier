/** Message protocol between the extension host and the csvier webview. */

export interface WireEdit {
  start: number;
  end: number;
  text: string;
}

export interface Settings {
  allowRemoteImages: boolean;
  wrapLongText: boolean;
  /** Tint each column with its own color (Table mode) and color fields in the text editor (File mode). */
  columnColors: boolean;
  /** Thin lines between grid columns (default for files without their own choice in View → Column lines). */
  columnLines: boolean;
  /** Open files locked (view-only) unless unlocked per file. */
  readOnlyByDefault: boolean;
}

/** Per-file view state, persisted by the extension in workspaceState. */
export interface ViewState {
  hasHeader?: boolean;
  headerRow?: number;
  delimiter?: string; // '' = auto
  quote?: string;
  /** Which columns wrap text: none, only long-text columns, or all. Per-column overrides in wrapCols. */
  wrapMode?: 'none' | 'long' | 'all';
  wrapCols?: Record<string, boolean>;
  density?: 'compact' | 'normal' | 'comfortable';
  floatingFilters?: boolean;
  /** Lines between columns; undefined = follow csvier.columnLines. */
  columnLines?: boolean;
  panelOpen?: boolean;
  panelTab?: 'overview' | 'inspector' | 'record' | 'columns' | 'profile' | 'checks';
  panelWidth?: number;
  renderModes?: Record<string, string>;
  /** Values filters: only rows whose value is in the list are shown. */
  valueFilters?: Record<string, string[]>;
  /** Exclusions: rows whose value is in the list are hidden. */
  excludeFilters?: Record<string, string[]>;
  columnState?: unknown[];
  filterModel?: Record<string, unknown>;
  /** Column id whose values color the rows ("Color rows by this column"). */
  colorBy?: string;
  /** Number columns colored by their values (display only): a color scale or data bars. */
  valueScales?: Record<string, 'scale' | 'bars'>;
  /** Key columns for the "Duplicate keys" check ([] = none chosen; undefined = suggest one). */
  checkKeys?: number[];
  /** Last choices in the Export dialog. */
  exportPrefs?: ExportPrefs;
  /** Locked (view-only) in CSVier by the user; undefined = follow csvier.readOnlyByDefault. */
  locked?: boolean;
}

/** How the file's bytes were decoded. */
export interface EncodingInfo {
  /** VS Code's encoding id (utf8, utf8bom, windows1252, …). */
  id: string;
  label: string;
  /** The file starts with a byte-order mark. */
  bom: boolean;
  /** Reported by VS Code or proven by a BOM (otherwise taken from files.encoding). */
  exact: boolean;
  /** files.autoGuessEncoding is on, so VS Code may have guessed another encoding. */
  guessed: boolean;
}

export interface ExportPrefs {
  scope?: 'selection' | 'shown' | 'all';
  format?: 'csv' | 'tsv' | 'markdown' | 'json';
  /** '' = same as the file. */
  delimiter?: string;
  quoteAll?: boolean;
  /** '' = same as the file. */
  eol?: '' | '\n' | '\r\n';
  bom?: boolean;
  header?: boolean;
}

export type ToWebview =
  | {
      type: 'init';
      text: string;
      version: number;
      fileName: string;
      state: ViewState;
      settings: Settings;
      focusOffset?: number;
      /** Why VS Code treats this file as read-only (it cannot be unlocked in CSVier), or null. */
      readOnly: string | null;
      encoding: EncodingInfo | null;
      /**
       * FEATURE: web-host. Who hosts the grid: VS Code (default when absent) or the website's browser version,
       * which has no File view and decodes the file itself (changeEncoding then opens the page's encoding picker).
       */
      host?: 'vscode' | 'web';
    }
  /** The file was reopened or saved with another encoding. */
  | { type: 'encoding'; encoding: EncodingInfo }
  /** The file's read-only state changed (files.readonlyInclude and similar settings). */
  | { type: 'readOnly'; reason: string | null }
  | { type: 'update'; text: string; version: number }
  | { type: 'ack'; id: number; version: number }
  | { type: 'reject'; id: number; text: string; version: number; reason: string }
  | { type: 'settings'; settings: Settings }
  | { type: 'clipboard'; id: number; text: string }
  /** VS Code asked to switch to File mode (title bar, keybinding): reply with switchMode + the cursor offset. */
  | { type: 'requestSwitch' }


export type FromWebview =
  | { type: 'ready' }
  | { type: 'edit'; id: number; baseVersion: number; edits: WireEdit[]; label: string }
  | { type: 'saveState'; state: ViewState }
  | { type: 'copy'; text: string; label: string }
  | { type: 'readClipboard'; id: number }
  | { type: 'openLink'; href: string }
  | { type: 'popout'; title: string; html: string }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'notify'; level: 'info' | 'warn' | 'error'; message: string }
  /** Reopen this file in VS Code's text editor, with the cursor at `offset`. */
  | { type: 'switchMode'; offset?: number }
  | { type: 'setColumnColors'; on: boolean }
  /** Show exported text in a new untitled editor tab. */
  | { type: 'openDocument'; content: string; language: 'csv' | 'tsv' | 'markdown' | 'json' }
  /** Ask where to save exported text, then write it as UTF-8 (optionally with a BOM). */
  | { type: 'saveFile'; content: string; bom: boolean; fileName: string; ext: string }
  /** Open VS Code's Reopen/Save with Encoding picker (it needs the text editor: File view, cursor at `offset`). */
  | { type: 'changeEncoding'; offset?: number }
  /** Convert every line break in the file (one undo step). */
  | { type: 'setEol'; eol: '\n' | '\r\n' };
