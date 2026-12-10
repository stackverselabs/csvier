import * as vscode from 'vscode';
import { CsvEditorProvider, VIEW_TYPE, openAsText, requestSwitchToText, setPendingFocus } from './csvEditorProvider';
import { registerRainbow } from './rainbow';

const EXTS = ['.csv', '.tsv', '.tab', '.psv'];

/**
 * "Default editor" associations for local and remote files only. A pattern with a "/" is matched against
 * `scheme:path`, and a diff uses a custom editor only when both sides pick it, so git's "Open Changes"
 * (left side git:) stays a normal text diff.
 */
const SCHEMES = ['file', 'vscode-remote'];
const associationKeys = (ext: string) => SCHEMES.map((s) => `${s}:/**/*${ext}`);

/** VS Code does not hand extensions documents over 50 MB (characters), so the grid cannot open them. */
const SYNC_LIMIT = 50 * 1024 * 1024;

/** The file's size in bytes if it is too large for CSVier, else null. */
async function tooLarge(uri: vscode.Uri): Promise<number | null> {
  let size: number;
  try {
    size = (await vscode.workspace.fs.stat(uri)).size;
  } catch {
    return null;
  }
  if (size <= SYNC_LIMIT) return null;
  // Bytes over the limit can still be fewer characters (UTF-8 text): VS Code has the last word.
  try {
    await vscode.workspace.openTextDocument(uri);
    return null;
  } catch {
    return size;
  }
}

function explainTooLarge(uri: vscode.Uri, size: number): void {
  const name = uri.path.split('/').pop() ?? '';
  void vscode.window.showWarningMessage(
    `CSVier: "${name}" is ${(size / 1024 / 1024).toFixed(0)} MB. VS Code does not give extensions files over 50 MB, so it is open in the text editor instead.`,
  );
}

/** Too-large files opened with CSVier some other way (default editor, Open With…): swap the tab for the text editor. */
function watchTooLargeTabs(): vscode.Disposable {
  const handled = new Set<string>();
  const check = async (tab: vscode.Tab) => {
    const input = tab.input;
    if (!(input instanceof vscode.TabInputCustom) || input.viewType !== VIEW_TYPE) return;
    const key = input.uri.toString();
    if (handled.has(key)) return;
    handled.add(key);
    const size = await tooLarge(input.uri);
    if (size === null) {
      handled.delete(key);
      return;
    }
    setTimeout(() => handled.delete(key), 5000);
    await vscode.window.tabGroups.close(tab);
    await vscode.commands.executeCommand('vscode.openWith', input.uri, 'default', tab.group.viewColumn);
    explainTooLarge(input.uri, size);
  };
  // Tabs opened before the extension finished activating (it activates when such a tab opens).
  for (const g of vscode.window.tabGroups.all) for (const t of g.tabs) void check(t);
  return vscode.window.tabGroups.onDidChangeTabs((e) => {
    for (const t of e.opened) void check(t);
  });
}

function targetUri(arg?: unknown): vscode.Uri | undefined {
  if (arg instanceof vscode.Uri) return arg;
  const active = vscode.window.activeTextEditor?.document.uri;
  if (active) return active;
  // A custom editor is active: find its tab.
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input as { uri?: vscode.Uri } | undefined;
  return input?.uri;
}

/** File → Table: open the grid, focused on the cell under the text cursor. */
async function showTable(arg?: unknown): Promise<void> {
  const uri = targetUri(arg);
  if (!uri) return;
  const size = await tooLarge(uri);
  if (size !== null) {
    explainTooLarge(uri, size);
    if (vscode.window.activeTextEditor?.document.uri.toString() !== uri.toString()) await openAsText(uri);
    return;
  }
  const ed = vscode.window.activeTextEditor;
  if (ed && ed.document.uri.toString() === uri.toString()) setPendingFocus(uri, ed.document.offsetAt(ed.selection.active));
  void vscode.commands.executeCommand('vscode.openWith', uri, VIEW_TYPE, ed?.document.uri.toString() === uri.toString() ? ed.viewColumn : undefined);
}

/** Table → File: the grid replies with its cursor; without a grid, just open the text. */
function showText(arg?: unknown): void {
  const uri = targetUri(arg);
  if (uri && !requestSwitchToText(uri)) void openAsText(uri);
}

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    CsvEditorProvider.register(context),
    vscode.commands.registerCommand('csvier.openWith', showTable),
    vscode.commands.registerCommand('csvier.showTable', showTable),
    vscode.commands.registerCommand('csvier.reopenAsText', showText),
    vscode.commands.registerCommand('csvier.toggleMode', (arg?: unknown) => {
      const uri = targetUri(arg);
      if (!uri) return;
      const textActive = vscode.window.activeTextEditor?.document.uri.toString() === uri.toString();
      if (textActive) void showTable(uri);
      else showText(uri);
    }),
    vscode.commands.registerCommand('csvier.makeDefault', async () => {
      const cfg = vscode.workspace.getConfiguration('workbench');
      const current = { ...(cfg.get<Record<string, string>>('editorAssociations') ?? {}) };
      for (const ext of EXTS) {
        // Earlier versions wrote "*.csv", which also turned git diffs into two grids.
        if (current[`*${ext}`] === VIEW_TYPE) delete current[`*${ext}`];
        for (const k of associationKeys(ext)) current[k] = VIEW_TYPE;
      }
      await cfg.update('editorAssociations', current, vscode.ConfigurationTarget.Global);
      void vscode.window.showInformationMessage(
        'CSVier is now the default editor for CSV/TSV files. Git diffs stay text diffs. Use the Table | File switch (Ctrl+Alt+M) to see the raw text.',
      );
    }),
    vscode.commands.registerCommand('csvier.removeDefault', async () => {
      const cfg = vscode.workspace.getConfiguration('workbench');
      const current = { ...(cfg.get<Record<string, string>>('editorAssociations') ?? {}) };
      let removed = 0;
      for (const [k, v] of Object.entries(current)) {
        if (v === VIEW_TYPE) {
          delete current[k];
          removed++;
        }
      }
      await cfg.update('editorAssociations', current, vscode.ConfigurationTarget.Global);
      void vscode.window.showInformationMessage(
        removed ? 'CSV/TSV files open in the text editor again. Open one with CSVier from the title bar or "Edit with CSVier".' : 'CSVier was not the default editor.',
      );
    }),
    watchTooLargeTabs(),
  );
  registerRainbow(context);
}

export function deactivate(): void {}
