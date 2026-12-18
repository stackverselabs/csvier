// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { clipboardKeyOwner, dropTextCursor } from '../webview/src/gridKeys';
import { SEL_IN, SEL_ONE, selFlags, toRange } from '../webview/src/grid/selection';

function page() {
  document.body.innerHTML = `
    <div class="toolbar"><input id="search" /></div>
    <div class="grid-wrap" tabindex="-1">
      <div class="ag-floating-filter"><input id="filter" /></div>
      <div class="ag-cell" tabindex="-1" id="cell"><span id="text">Alice</span></div>
    </div>
    <div class="statusbar"><span id="status">5 rows</span></div>`;
  return (id: string) => document.getElementById(id)!;
}

const sel = { hasSelection: true, textSelected: false };

describe('clipboardKeyOwner', () => {
  it('leaves clipboard keys to a focused text field, in the grid or out of it', () => {
    const $ = page();
    for (const key of ['c', 'x', 'v', 'a']) {
      expect(clipboardKeyOwner($('filter'), key, sel)).toBe('field');
      expect(clipboardKeyOwner($('search'), key, sel)).toBe('field');
    }
  });

  it('handles them in the grid when a cell or the grid itself has focus', () => {
    const $ = page();
    expect(clipboardKeyOwner($('cell'), 'v', sel)).toBe('grid');
    expect(clipboardKeyOwner($('text'), 'v', sel)).toBe('grid');
    expect(clipboardKeyOwner(document.querySelector('.grid-wrap'), 'v', sel)).toBe('grid');
  });

  // The bug: after typing in a column filter, a click on empty space left focus on <body>; VS Code then re-focused
  // the filter for its paste command and the text went there instead of into the selected cell.
  it('takes focus back to the grid when nothing has focus and a cell is selected', () => {
    page();
    expect(clipboardKeyOwner(document.body, 'v', sel)).toBe('refocus-grid');
    expect(clipboardKeyOwner(document.documentElement, 'c', sel)).toBe('refocus-grid');
    expect(clipboardKeyOwner(null, 'x', sel)).toBe('refocus-grid');
  });

  it('does nothing without a selection, for Ctrl+A, or when copying text selected outside the grid', () => {
    const $ = page();
    expect(clipboardKeyOwner(document.body, 'v', { hasSelection: false, textSelected: false })).toBe('none');
    expect(clipboardKeyOwner(document.body, 'a', sel)).toBe('none');
    expect(clipboardKeyOwner(document.body, 'c', { hasSelection: true, textSelected: true })).toBe('none');
    expect(clipboardKeyOwner($('cell'), 'c', { hasSelection: true, textSelected: true })).toBe('none');
    // Focus on something else that is not a text field (a toolbar button) is left alone.
    const btn = document.createElement('button');
    document.querySelector('.toolbar')!.append(btn);
    expect(clipboardKeyOwner(btn, 'v', sel)).toBe('none');
  });
});

describe('dropTextCursor', () => {
  // VS Code pastes at the document's text cursor, which stayed in the filter box after a click on the grid.
  it('clears the document selection when the grid has focus', () => {
    const $ = page();
    const range = document.createRange();
    range.selectNodeContents($('text'));
    document.getSelection()!.addRange(range);
    ($('cell') as HTMLElement).focus();
    dropTextCursor();
    expect(document.getSelection()!.rangeCount).toBe(0);
  });

  it('leaves a focused text field alone', () => {
    const $ = page();
    const range = document.createRange();
    range.selectNodeContents($('text'));
    document.getSelection()!.addRange(range);
    ($('filter') as HTMLInputElement).focus();
    dropTextCursor();
    expect(document.getSelection()!.rangeCount).toBe(1);
  });
});

describe('selFlags', () => {
  it('marks a single selected cell with SEL_ONE (so it keeps a border without focus), not range edges', () => {
    const one = toRange({ row: 2, col: 1 }, { row: 2, col: 1 });
    expect(selFlags(one, 2, 1)).toBe(SEL_ONE);
    expect(selFlags(one, 2, 2)).toBe(0);
    const block = toRange({ row: 0, col: 0 }, { row: 1, col: 1 });
    expect(selFlags(block, 0, 0) & SEL_IN).toBe(SEL_IN);
    expect(selFlags(block, 0, 0) & SEL_ONE).toBe(0);
  });
});
