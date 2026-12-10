// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isUndoRedoKey, keepUndoInTextFields } from '../webview/src/textUndo';

/** Stands in for VS Code's webview host: a keydown listener on the window. */
function hostListener() {
  const fn = vi.fn();
  window.addEventListener('keydown', fn);
  return { fn, off: () => window.removeEventListener('keydown', fn) };
}

function press(target: Element, keyCode: number, mods: KeyboardEventInit = { ctrlKey: true }) {
  target.dispatchEvent(new KeyboardEvent('keydown', { keyCode, bubbles: true, ...mods } as KeyboardEventInit));
}

describe('undo/redo in text fields', () => {
  let cleanup: (() => void)[] = [];
  afterEach(() => {
    cleanup.forEach((f) => f());
    cleanup = [];
    document.body.innerHTML = '';
  });

  it('matches Ctrl/Cmd+Z and Ctrl/Cmd+Y only', () => {
    expect(isUndoRedoKey({ ctrlKey: true, metaKey: false, keyCode: 90 })).toBe(true);
    expect(isUndoRedoKey({ ctrlKey: false, metaKey: true, keyCode: 89 })).toBe(true);
    expect(isUndoRedoKey({ ctrlKey: false, metaKey: false, keyCode: 90 })).toBe(false);
    expect(isUndoRedoKey({ ctrlKey: true, metaKey: false, keyCode: 67 })).toBe(false);
  });

  it('keeps Ctrl+Z/Y/Shift+Z in a textarea or input away from the host', () => {
    const host = hostListener();
    cleanup.push(host.off, keepUndoInTextFields());
    document.body.innerHTML = '<textarea></textarea><input type="text">';
    const ta = document.querySelector('textarea')!;
    const input = document.querySelector('input')!;
    press(ta, 90);
    press(ta, 89);
    press(ta, 90, { ctrlKey: true, shiftKey: true });
    press(input, 90);
    expect(host.fn).not.toHaveBeenCalled();
  });

  it('still sends undo to the host from the grid, from read-only fields, and for other keys', () => {
    const host = hostListener();
    cleanup.push(host.off, keepUndoInTextFields());
    document.body.innerHTML = '<div tabindex="0"></div><textarea readonly></textarea><input type="checkbox"><textarea id="t"></textarea>';
    press(document.querySelector('div')!, 90);
    press(document.querySelector('textarea[readonly]')!, 90);
    press(document.querySelector('input')!, 90);
    press(document.getElementById('t')!, 67); // Ctrl+C
    expect(host.fn).toHaveBeenCalledTimes(4);
  });
});
