/**
 * Ctrl+Z / Ctrl+Y inside a text field (Inspector editor, cell editor, search box…) undo the typing in that field.
 *
 * VS Code's webview host listens for keydown on the webview's window: it blocks the browser's own undo/redo and
 * runs VS Code's Undo/Redo command instead, which undoes the last change to the file. That is right in the grid,
 * but in a text field it threw away the last cell edit instead of what was just typed. Stopping the event at the
 * document (before it reaches the window) keeps it away from VS Code, so the browser's native undo of the field runs.
 */

/** True for Ctrl/Cmd + Z or Y (with or without Shift), matched by keyCode the same way VS Code's webview does. */
export function isUndoRedoKey(e: Pick<KeyboardEvent, 'ctrlKey' | 'metaKey' | 'keyCode'>): boolean {
  return (e.ctrlKey || e.metaKey) && (e.keyCode === 90 || e.keyCode === 89);
}

/** An element whose text the user edits: a textarea, a text-like input, or contenteditable. */
export function isTextField(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
  if (el instanceof HTMLInputElement) {
    const textTypes = ['text', 'search', 'number', 'email', 'url', 'tel', 'password', ''];
    return textTypes.includes(el.type) && !el.readOnly && !el.disabled;
  }
  return el instanceof HTMLElement && el.isContentEditable;
}

export function keepUndoInTextFields(doc: Document = document): () => void {
  const onKeyDown = (e: KeyboardEvent) => {
    if (isUndoRedoKey(e) && isTextField(e.target as Element | null)) e.stopPropagation();
  };
  doc.addEventListener('keydown', onKeyDown);
  return () => doc.removeEventListener('keydown', onKeyDown);
}
