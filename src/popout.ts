import * as vscode from 'vscode';

let panel: vscode.WebviewPanel | undefined;

/**
 * Shows already-sanitized HTML in a side tab. Scripts are disabled entirely,
 * so this is a static, read-only view.
 */
export function showPopout(title: string, html: string, allowRemoteImages: boolean, iconPath?: vscode.Uri): void {
  if (!panel) {
    panel = vscode.window.createWebviewPanel('csvier.popout', title, { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, {
      enableScripts: false,
      localResourceRoots: [],
    });
    panel.onDidDispose(() => (panel = undefined));
    if (iconPath) panel.iconPath = iconPath;
  } else {
    panel.reveal(vscode.ViewColumn.Beside, true);
  }
  panel.title = title;
  const csp = `default-src 'none'; style-src 'unsafe-inline'; img-src data:${allowRemoteImages ? ' https:' : ''};`;
  panel.webview.html = `<!DOCTYPE html>
<html><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="${csp}">
<style>
  body { font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); background: var(--vscode-editor-background); padding: 12px 24px; line-height: 1.55; max-width: 980px; }
  pre, code { font-family: var(--vscode-editor-font-family); background: var(--vscode-textCodeBlock-background); }
  pre { padding: 10px; overflow: auto; white-space: pre-wrap; word-break: break-word; }
  a { color: var(--vscode-textLink-foreground); }
  table { border-collapse: collapse; } td, th { border: 1px solid var(--vscode-panel-border); padding: 4px 8px; }
  blockquote { border-left: 3px solid var(--vscode-textBlockQuote-border); margin: 0; padding-left: 12px; color: var(--vscode-textBlockQuote-foreground, inherit); }
  img { max-width: 100%; }
  .blocked-img { opacity: .7; font-style: italic; }
</style></head><body>${html}</body></html>`;
}
