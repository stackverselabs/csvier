import * as vscode from 'vscode';
import type { FromWebview, Settings, ToWebview, ViewState } from './shared/messages';
import { showPopout } from './popout';
import { documentEncoding, sameEncoding } from './encoding';
import type { EncodingInfo } from './shared/messages';

export const VIEW_TYPE = 'csvier.editor';

function nonce(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let s = '';
  for (let i = 0; i < 32; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
  return s;
}

export function readSettings(): Settings {
  const cfg = vscode.workspace.getConfiguration('csvier');
  return {
    allowRemoteImages: cfg.get<boolean>('allowRemoteImages', false),
    wrapLongText: cfg.get<boolean>('wrapLongText', false),
    columnColors: cfg.get<boolean>('columnColors', false),
    columnLines: cfg.get<boolean>('columnLines', true),
    readOnlyByDefault: cfg.get<boolean>('readOnlyByDefault', false),
  };
}

/** Whether a files.readonlyInclude/Exclude glob covers the document (relative globs are per workspace folder). */
function globCovers(doc: vscode.TextDocument, glob: string): boolean {
  const absolute = glob.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(glob);
  const folder = vscode.workspace.getWorkspaceFolder(doc.uri);
  const pattern = absolute || !folder ? glob : new vscode.RelativePattern(folder, glob);
  return vscode.languages.match({ pattern }, doc) > 0;
}

/** Why VS Code treats the file as read-only, or null if it can be edited. */
export async function systemReadOnly(doc: vscode.TextDocument): Promise<string | null> {
  const uri = doc.uri;
  if (vscode.workspace.fs.isWritableFileSystem(uri.scheme) === false) {
    return 'This file comes from a read-only source (for example an older version from git).';
  }
  const files = vscode.workspace.getConfiguration('files', uri);
  const covered = (globs: Record<string, boolean> | undefined) => Object.entries(globs ?? {}).some(([g, on]) => on && globCovers(doc, g));
  if (covered(files.get('readonlyInclude')) && !covered(files.get('readonlyExclude'))) {
    return 'Marked read-only by the files.readonlyInclude setting.';
  }
  if (files.get<boolean>('readonlyFromPermissions', false) && uri.scheme === 'file') {
    try {
      const st = await vscode.workspace.fs.stat(uri);
      if ((st.permissions ?? 0) & vscode.FilePermission.Readonly) return 'The file is read-only on disk.';
    } catch {
      // Missing or unreadable: leave it to the normal save error.
    }
  }
  return null;
}

export function stateKey(uri: vscode.Uri): string {
  return `csvier.view:${uri.toString()}`;
}

/** Text-editor cursor to restore when the grid for a file opens next (File → Table). Expires quickly. */
const pendingFocus = new Map<string, { offset: number; at: number }>();
export function setPendingFocus(uri: vscode.Uri, offset: number): void {
  pendingFocus.set(uri.toString(), { offset, at: Date.now() });
}
function takePendingFocus(uri: vscode.Uri): number | undefined {
  const p = pendingFocus.get(uri.toString());
  pendingFocus.delete(uri.toString());
  return p && Date.now() - p.at < 10_000 ? p.offset : undefined;
}

/** Open CSVier panels per file, so VS Code commands can talk to the grid. */
const livePanels = new Map<string, { panel: vscode.WebviewPanel; post: (m: ToWebview) => void }[]>();

/**
 * Asks the grid showing `uri` to switch to File mode (it replies with its cursor position).
 * Returns false if no grid is open for that file.
 */
export function requestSwitchToText(uri: vscode.Uri): boolean {
  const list = livePanels.get(uri.toString());
  if (!list?.length) return false;
  (list.find((p) => p.panel.active) ?? list[0]).post({ type: 'requestSwitch' });
  return true;
}

/** Opens the file in VS Code's text editor (same tab) with the cursor at `offset`. */
export async function openAsText(uri: vscode.Uri, offset?: number, viewColumn?: vscode.ViewColumn): Promise<void> {
  await vscode.commands.executeCommand('vscode.openWith', uri, 'default', viewColumn);
  if (offset === undefined) return;
  const key = uri.toString();
  const ed =
    vscode.window.visibleTextEditors.find((e) => e.document.uri.toString() === key && (viewColumn === undefined || e.viewColumn === viewColumn)) ??
    (vscode.window.activeTextEditor?.document.uri.toString() === key ? vscode.window.activeTextEditor : undefined);
  if (!ed) return;
  const pos = ed.document.positionAt(offset);
  ed.selection = new vscode.Selection(pos, pos);
  ed.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
}

/** Exported text in a new untitled tab, in its language when VS Code knows it (CSVier itself defines CSV and TSV). */
async function openUntitled(content: string, language: string): Promise<void> {
  const known = await vscode.languages.getLanguages();
  const doc = await vscode.workspace.openTextDocument({ content, language: known.includes(language) ? language : 'plaintext' });
  await vscode.window.showTextDocument(doc, { preview: false });
}

/** Asks where to save, next to the source file by default, and writes the exact text as UTF-8. */
async function saveExport(source: vscode.Uri, msg: Extract<FromWebview, { type: 'saveFile' }>): Promise<void> {
  const label = msg.ext === 'md' ? 'Markdown' : msg.ext.toUpperCase();
  const target = await vscode.window.showSaveDialog({
    defaultUri: source.scheme === 'untitled' ? undefined : vscode.Uri.joinPath(source, '..', msg.fileName),
    filters: { [label]: [msg.ext], 'All files': ['*'] },
    saveLabel: 'Export',
    title: 'CSVier: export to file',
  });
  if (!target) return;
  if (target.toString() === source.toString()) {
    void vscode.window.showErrorMessage('CSVier: choose another file name. This file is open in CSVier and would be overwritten.');
    return;
  }
  try {
    await vscode.workspace.fs.writeFile(target, new TextEncoder().encode((msg.bom ? '﻿' : '') + msg.content));
  } catch (e) {
    void vscode.window.showErrorMessage(`CSVier: could not save ${target.fsPath}: ${(e as Error).message}`);
    return;
  }
  const name = target.path.split('/').pop() ?? '';
  if ((await vscode.window.showInformationMessage(`CSVier: exported to ${name}`, 'Open')) === 'Open') {
    await vscode.commands.executeCommand('vscode.open', target);
  }
}

/**
 * Custom text editor: the TextDocument is the source of truth, so save, dirty
 * state, undo/redo, git diff and "Reopen as text" all work as normal.
 */
export class CsvEditorProvider implements vscode.CustomTextEditorProvider {
  constructor(private readonly context: vscode.ExtensionContext) {}

  static register(context: vscode.ExtensionContext): vscode.Disposable {
    return vscode.window.registerCustomEditorProvider(VIEW_TYPE, new CsvEditorProvider(context), {
      webviewOptions: { retainContextWhenHidden: true },
      supportsMultipleEditorsPerDocument: true,
    });
  }

  private stateKey(doc: vscode.TextDocument): string {
    return stateKey(doc.uri);
  }

  async resolveCustomTextEditor(
    document: vscode.TextDocument,
    panel: vscode.WebviewPanel,
    _token: vscode.CancellationToken,
  ): Promise<void> {
    const webview = panel.webview;
    // Tab icon (VS Code may still prefer the file-icon theme's icon for the file type).
    panel.iconPath = vscode.Uri.joinPath(this.context.extensionUri, 'media', 'icon-tab.png');
    const distRoot = vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview');
    webview.options = { enableScripts: true, localResourceRoots: [distRoot] };

    const render = () => {
      webview.html = this.html(webview, distRoot, readSettings());
    };
    render();

    const post = (msg: ToWebview) => void webview.postMessage(msg);
    /** >0 while we apply our own edit, so the resulting change event is not echoed back. */
    let applyingOwnEdit = 0;
    let updateTimer: ReturnType<typeof setTimeout> | undefined;

    const sendUpdate = () => {
      clearTimeout(updateTimer);
      updateTimer = setTimeout(() => {
        post({ type: 'update', text: document.getText(), version: document.version });
        void refreshEncoding();
      }, 60);
    };

    const key = document.uri.toString();
    const entry = { panel, post };
    livePanels.set(key, [...(livePanels.get(key) ?? []), entry]);

    let readOnly = await systemReadOnly(document);
    let encoding: EncodingInfo | null = null;
    /** Re-reads the encoding (after a reopen or a save with another encoding) and tells the grid if it changed. */
    const refreshEncoding = async () => {
      const e = await documentEncoding(document);
      if (sameEncoding(encoding, e)) return;
      encoding = e;
      post({ type: 'encoding', encoding: e });
    };

    const subs: vscode.Disposable[] = [];
    subs.push(
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document.uri.toString() !== document.uri.toString()) return;
        if (e.contentChanges.length === 0 || applyingOwnEdit > 0) return;
        sendUpdate();
      }),
      vscode.workspace.onDidSaveTextDocument((d) => {
        if (d.uri.toString() === document.uri.toString()) void refreshEncoding();
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('files.encoding', document.uri) || e.affectsConfiguration('files.autoGuessEncoding', document.uri)) void refreshEncoding();
        if (e.affectsConfiguration('csvier.allowRemoteImages')) render(); // CSP changes → reload webview
        else if (e.affectsConfiguration('csvier')) post({ type: 'settings', settings: readSettings() });
        if (['files.readonlyInclude', 'files.readonlyExclude', 'files.readonlyFromPermissions'].some((k) => e.affectsConfiguration(k, document.uri))) {
          void systemReadOnly(document).then((r) => {
            readOnly = r;
            post({ type: 'readOnly', reason: r });
          });
        }
      }),
    );

    // Edits from the webview are applied strictly in order.
    let queue: Promise<void> = Promise.resolve();

    subs.push(
      webview.onDidReceiveMessage((msg: FromWebview) => {
        switch (msg.type) {
          case 'ready':
            void documentEncoding(document).then((e) => {
              encoding = e;
              post({ type: 'encoding', encoding: e });
            });
            post({
              type: 'init',
              text: document.getText(),
              version: document.version,
              fileName: document.uri.path.split('/').pop() ?? '',
              state: this.context.workspaceState.get<ViewState>(this.stateKey(document), {}),
              settings: readSettings(),
              focusOffset: takePendingFocus(document.uri),
              readOnly,
              encoding,
              host: 'vscode', // FEATURE: web-host
            });
            break;
          case 'edit':
            queue = queue.then(async () => {
              if (readOnly) {
                post({ type: 'reject', id: msg.id, text: document.getText(), version: document.version, reason: `Read-only: ${readOnly}` });
                return;
              }
              if (document.version !== msg.baseVersion) {
                post({ type: 'reject', id: msg.id, text: document.getText(), version: document.version, reason: 'The file changed outside the grid; reloaded.' });
                return;
              }
              const we = new vscode.WorkspaceEdit();
              for (const e of msg.edits) {
                we.replace(document.uri, new vscode.Range(document.positionAt(e.start), document.positionAt(e.end)), e.text);
              }
              applyingOwnEdit++;
              let ok = false;
              try {
                ok = await vscode.workspace.applyEdit(we);
              } finally {
                applyingOwnEdit--;
              }
              if (ok) post({ type: 'ack', id: msg.id, version: document.version });
              else post({ type: 'reject', id: msg.id, text: document.getText(), version: document.version, reason: 'VS Code rejected the edit.' });
            });
            break;
          case 'saveState':
            void this.context.workspaceState.update(this.stateKey(document), msg.state);
            break;
          case 'copy':
            void vscode.env.clipboard.writeText(msg.text);
            vscode.window.setStatusBarMessage(`CSVier: copied ${msg.label}`, 2500);
            break;
          case 'readClipboard':
            void vscode.env.clipboard.readText().then((text) => post({ type: 'clipboard', id: msg.id, text }));
            break;
          case 'openLink':
            if (/^(https?:|mailto:)/i.test(msg.href)) void vscode.env.openExternal(vscode.Uri.parse(msg.href));
            break;
          case 'popout':
            showPopout(msg.title, msg.html, readSettings().allowRemoteImages, panel.iconPath as vscode.Uri);
            break;
          case 'undo':
            void vscode.commands.executeCommand('undo');
            break;
          case 'redo':
            void vscode.commands.executeCommand('redo');
            break;
          case 'switchMode':
            void openAsText(document.uri, msg.offset, panel.viewColumn);
            break;
          case 'changeEncoding':
            // VS Code's encoding picker works on text editors only.
            void openAsText(document.uri, msg.offset, panel.viewColumn).then(() => vscode.commands.executeCommand('workbench.action.editor.changeEncoding'));
            break;
          case 'setEol':
            queue = queue.then(async () => {
              if (readOnly) return;
              const we = new vscode.WorkspaceEdit();
              we.set(document.uri, [vscode.TextEdit.setEndOfLine(msg.eol === '\r\n' ? vscode.EndOfLine.CRLF : vscode.EndOfLine.LF)]);
              if (!(await vscode.workspace.applyEdit(we))) void vscode.window.showWarningMessage('CSVier: VS Code did not change the line endings.');
            });
            break;
          case 'setColumnColors':
            void vscode.workspace.getConfiguration('csvier').update('columnColors', msg.on, vscode.ConfigurationTarget.Global);
            break;
          case 'openDocument':
            void openUntitled(msg.content, msg.language);
            break;
          case 'saveFile':
            void saveExport(document.uri, msg);
            break;
          case 'notify': {
            const fn =
              msg.level === 'error' ? vscode.window.showErrorMessage : msg.level === 'warn' ? vscode.window.showWarningMessage : vscode.window.showInformationMessage;
            void fn(msg.message);
            break;
          }
        }
      }),
    );

    panel.onDidDispose(() => {
      const rest = (livePanels.get(key) ?? []).filter((p) => p !== entry);
      if (rest.length) livePanels.set(key, rest);
      else livePanels.delete(key);
      clearTimeout(updateTimer);
      subs.forEach((d) => d.dispose());
    });
  }

  private html(webview: vscode.Webview, distRoot: vscode.Uri, settings: Settings): string {
    const n = nonce();
    const script = webview.asWebviewUri(vscode.Uri.joinPath(distRoot, 'main.js'));
    const style = webview.asWebviewUri(vscode.Uri.joinPath(distRoot, 'main.css'));
    const img = `${webview.cspSource} data:${settings.allowRemoteImages ? ' https:' : ''}`;
    const csp = [
      `default-src 'none'`,
      `img-src ${img}`,
      `style-src ${webview.cspSource} 'unsafe-inline'`,
      `font-src ${webview.cspSource} data:`,
      `script-src 'nonce-${n}'`,
    ].join('; ');
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${style}">
<title>csvier</title>
</head>
<body>
<div id="root"></div>
<script nonce="${n}" type="module" src="${script}"></script>
</body>
</html>`;
  }
}
