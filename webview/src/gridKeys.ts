/**
 * Who handles Ctrl/Cmd + C, X, V and A in the webview.
 *
 * VS Code turns these keys into `execCommand('copy' | 'cut' | 'paste')` on the webview's document, a moment after
 * the keydown. If no element has focus at that moment (focus is on <body>), VS Code first re-focuses the element that
 * last had focus, which can be a text field the user left long ago, such as a column filter: the paste then lands in
 * that field. So focus must never be left on <body> while the grid shows a selection the key should act on.
 *
 * - `field`: a text field has focus and keeps its own clipboard keys.
 * - `grid`: focus is in the grid; the grid handles the key.
 * - `refocus-grid`: nothing has focus but the grid has a selection; move focus to the grid first, then handle it there.
 * - `none`: leave the key alone (e.g. Ctrl+C on text selected in the Inspector).
 */
export type ClipboardKeyOwner = 'field' | 'grid' | 'refocus-grid' | 'none';

/**
 * VS Code's `execCommand('paste' | 'copy' | 'cut')` acts at the document's text cursor (selection), not at the focused
 * element. Clicking the grid (user-select: none) moves focus but leaves that cursor in the filter box the user typed
 * in, so the paste landed there. Call this whenever the grid takes a clipboard key or gets focus.
 */
export function dropTextCursor(doc: Document = document): void {
  const active = doc.activeElement as HTMLInputElement | null;
  // A text field that has lost focus keeps its own caret; only the document's selection needs clearing.
  if (active && isTypingTarget(active)) return;
  doc.getSelection()?.removeAllRanges();
}

/** An element the user types into: input, textarea, select or contenteditable. */
export function isTypingTarget(el: EventTarget | null): boolean {
  const t = el as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}

export function clipboardKeyOwner(
  target: EventTarget | null,
  key: string,
  opts: { hasSelection: boolean; textSelected: boolean },
): ClipboardKeyOwner {
  if (isTypingTarget(target)) return 'field';
  const el = target as Element | null;
  const copyLike = key === 'c' || key === 'x';
  if (el?.closest?.('.grid-wrap')) return copyLike && opts.textSelected ? 'none' : 'grid';
  const doc = el?.ownerDocument;
  const nothingFocused = !el || !doc || el === doc.body || el === doc.documentElement;
  if (!nothingFocused || !opts.hasSelection) return 'none';
  // Ctrl+A with nothing focused keeps the browser's meaning; Ctrl+C/X keep a text selection made outside the grid.
  if (key === 'a' || (copyLike && opts.textSelected)) return 'none';
  return 'refocus-grid';
}
