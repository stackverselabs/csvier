import * as vscode from 'vscode';
import type { ViewState } from './shared/messages';
import { stateKey } from './csvEditorProvider';
import { detectDelimiter } from '../webview/src/csv/dialect';
import { lineStates, scanFields } from '../webview/src/csv/fields';

/**
 * Column colors in VS Code's text editor (File mode): every field gets its
 * column's color, the same palette the grid uses, so a column keeps its color
 * when switching between Table and File mode.
 *
 * One pass per document version records the field/quote state at each line
 * start (so multi-line quoted fields color correctly); only the visible lines
 * are then tokenized and decorated.
 */

/** Must match --cc0…--cc7 in webview/src/ui.css. */
export const PALETTE = [
  'terminal.ansiBlue',
  'terminal.ansiGreen',
  'terminal.ansiYellow',
  'terminal.ansiMagenta',
  'terminal.ansiCyan',
  'terminal.ansiRed',
  'terminal.ansiBrightBlue',
  'terminal.ansiBrightGreen',
];

const CSV_FILE = /\.(csv|tsv|tab|psv)$/i;
const MAX_FILE_CHARS = 50 * 1024 * 1024;
/** Lines this long (minified exports, giant cells) are left uncolored to keep scrolling smooth. */
const MAX_LINE_CHARS = 20_000;
/** Extra lines decorated above and below the viewport, so short scrolls need no repaint. */
const MARGIN = 40;

interface Analysis {
  version: number;
  /** Delimiter/quote override from the grid's Header menu, when this analysis was made. */
  override: string;
  delimiter: string;
  quote: string;
  text: string;
  states: { field: Int32Array; inQuote: Uint8Array };
}

const isCsv = (doc: vscode.TextDocument) => CSV_FILE.test(doc.uri.path);

export function registerRainbow(context: vscode.ExtensionContext): void {
  const decorations = PALETTE.map((c) => vscode.window.createTextEditorDecorationType({ color: new vscode.ThemeColor(c) }));
  const cache = new Map<string, Analysis>();
  const warnedLarge = new Set<string>();
  const timers = new Map<vscode.TextEditor, ReturnType<typeof setTimeout>>();
  let enabled = vscode.workspace.getConfiguration('csvier').get<boolean>('columnColors', false);

  const analyze = (doc: vscode.TextDocument): Analysis | null => {
    const key = doc.uri.toString();
    // Honour a delimiter/quote chosen in the grid's Header menu for this file.
    const ov = context.workspaceState.get<ViewState>(stateKey(doc.uri), {});
    const override = `${ov.delimiter ?? ''}|${ov.quote ?? ''}`;
    const hit = cache.get(key);
    if (hit && hit.version === doc.version && hit.override === override) return hit;
    const text = doc.getText();
    if (text.length > MAX_FILE_CHARS) {
      if (!warnedLarge.has(key)) {
        warnedLarge.add(key);
        vscode.window.setStatusBarMessage('CSVier: column colors are off for files over 50 MB', 6000);
      }
      return null;
    }
    const quote = ov.quote || '"';
    const delimiter = ov.delimiter || detectDelimiter(text, quote, doc.uri.path.split('/').pop());
    const a: Analysis = { version: doc.version, override, delimiter, quote, text, states: lineStates(text, delimiter, quote) };
    cache.set(key, a);
    return a;
  };

  const clear = (editor: vscode.TextEditor) => decorations.forEach((d) => editor.setDecorations(d, []));

  const paint = (editor: vscode.TextEditor) => {
    const doc = editor.document;
    if (!isCsv(doc)) return;
    if (!enabled) return clear(editor);
    const a = analyze(doc);
    if (!a) return clear(editor);
    const ranges: vscode.Range[][] = PALETTE.map(() => []);
    const done = new Set<number>();
    for (const vr of editor.visibleRanges) {
      const first = Math.max(0, vr.start.line - MARGIN);
      const last = Math.min(doc.lineCount - 1, vr.end.line + MARGIN);
      for (let line = first; line <= last; line++) {
        if (done.has(line)) continue;
        done.add(line);
        const tl = doc.lineAt(line);
        if (tl.text.length === 0 || tl.text.length > MAX_LINE_CHARS) continue;
        const from = doc.offsetAt(tl.range.start);
        const state = { field: a.states.field[line] ?? 0, inQuote: a.states.inQuote[line] === 1 };
        scanFields(a.text, from, from + tl.text.length, a.delimiter, a.quote, state, (s, e, k) => {
          if (e > s) ranges[k % PALETTE.length].push(new vscode.Range(line, s - from, line, e - from));
        });
      }
    }
    decorations.forEach((d, k) => editor.setDecorations(d, ranges[k]));
  };

  const schedule = (editor: vscode.TextEditor, ms: number) => {
    clearTimeout(timers.get(editor));
    timers.set(
      editor,
      setTimeout(() => {
        timers.delete(editor);
        paint(editor);
      }, ms),
    );
  };

  const paintAll = () => {
    // Only keep the analysis (which holds a copy of the text) for files that are on screen.
    const shown = new Set(vscode.window.visibleTextEditors.map((e) => e.document.uri.toString()));
    for (const k of cache.keys()) if (!shown.has(k)) cache.delete(k);
    vscode.window.visibleTextEditors.forEach(paint);
  };

  context.subscriptions.push(
    ...decorations,
    vscode.window.onDidChangeVisibleTextEditors(paintAll),
    vscode.window.onDidChangeTextEditorVisibleRanges((e) => isCsv(e.textEditor.document) && enabled && schedule(e.textEditor, 30)),
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (!enabled || !isCsv(e.document) || e.contentChanges.length === 0) return;
      for (const ed of vscode.window.visibleTextEditors) if (ed.document === e.document) schedule(ed, 150);
    }),
    vscode.workspace.onDidCloseTextDocument((doc) => cache.delete(doc.uri.toString())),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration('csvier.columnColors')) return;
      enabled = vscode.workspace.getConfiguration('csvier').get<boolean>('columnColors', false);
      if (!enabled) cache.clear();
      paintAll();
    }),
    vscode.commands.registerCommand('csvier.toggleColumnColors', async () => {
      const cfg = vscode.workspace.getConfiguration('csvier');
      await cfg.update('columnColors', !cfg.get<boolean>('columnColors', false), vscode.ConfigurationTarget.Global);
    }),
    { dispose: () => timers.forEach((t) => clearTimeout(t)) },
  );

  paintAll();
}
