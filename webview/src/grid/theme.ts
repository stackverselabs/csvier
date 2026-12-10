import { themeQuartz } from 'ag-grid-community';

/** AG Grid theme driven by VS Code's theme variables, so light/dark/high-contrast follow automatically. */
export const gridTheme = themeQuartz.withParams({
  backgroundColor: 'var(--vscode-editor-background)',
  foregroundColor: 'var(--vscode-editor-foreground)',
  headerBackgroundColor: 'var(--vscode-sideBar-background, var(--vscode-editor-background))',
  headerTextColor: 'var(--vscode-foreground)',
  borderColor: 'var(--vscode-editorGroup-border, var(--vscode-panel-border))',
  accentColor: 'var(--vscode-focusBorder)',
  rowHoverColor: 'var(--vscode-list-hoverBackground)',
  selectedRowBackgroundColor: 'var(--vscode-list-inactiveSelectionBackground)',
  oddRowBackgroundColor: 'color-mix(in srgb, var(--vscode-editor-foreground) 3%, transparent)',
  fontFamily: 'var(--vscode-font-family)',
  fontSize: 13,
  headerFontWeight: 600,
  rowHeight: 26,
  headerHeight: 30,
  spacing: 6,
  wrapperBorderRadius: 0,
  borderRadius: 2,
  inputBackgroundColor: 'var(--vscode-input-background)',
  inputTextColor: 'var(--vscode-input-foreground)',
  menuBackgroundColor: 'var(--vscode-editorWidget-background)',
  menuTextColor: 'var(--vscode-editorWidget-foreground, var(--vscode-foreground))',
  tooltipBackgroundColor: 'var(--vscode-editorHoverWidget-background)',
  tooltipTextColor: 'var(--vscode-editorHoverWidget-foreground, var(--vscode-foreground))',
  browserColorScheme: 'inherit',
});
