import { describe, expect, it } from 'vitest';
import type { IRowNode } from 'ag-grid-community';
import { ROW_COL_ID, SortKeyCache, sortRowNodes } from '../webview/src/grid/columnDefs';
import { inferColumns } from '../webview/src/csv/inferTypes';
import type { RowItem } from '../webview/src/view';

const records = [
  ['name', 'amount', 'when'],
  ['item 10', '5', '2024-03-01'],
  ['Item 2', '', '2024-01-15'],
  ['item 1', '-3.5', ''],
  ['apple', '5', '2023-12-31'],
  ['item 2', '1,200', '2024-01-15'],
];
const cols = inferColumns(records, 1, 3, records[0]);

function sorted(specs: { colId: string; desc: boolean }[], from = [1, 2, 3, 4, 5]): number[] {
  const nodes = from.map((i) => ({ data: { i, c: records[i] } }) as unknown as IRowNode<RowItem>);
  sortRowNodes(nodes, specs, cols, new SortKeyCache(() => records));
  return nodes.map((n) => n.data!.i);
}

describe('sortRowNodes', () => {
  it('sorts numbers by value, blanks last ascending and first descending (as before)', () => {
    expect(cols[1].type).toBe('number');
    expect(sorted([{ colId: '1', desc: false }])).toEqual([3, 1, 4, 5, 2]);
    expect(sorted([{ colId: '1', desc: true }])).toEqual([2, 5, 1, 4, 3]);
  });
  it('sorts dates by time', () => {
    expect(cols[2].type).toBe('date');
    expect(sorted([{ colId: '2', desc: false }])).toEqual([4, 2, 5, 1, 3]);
  });
  it('sorts text naturally and case-insensitively, keeping ties in their current order', () => {
    expect(sorted([{ colId: '0', desc: false }])).toEqual([4, 3, 2, 5, 1]);
    expect(sorted([{ colId: '0', desc: false }], [5, 4, 3, 2, 1])).toEqual([4, 3, 5, 2, 1]);
  });
  it('applies later columns to break ties, and sorts by row number', () => {
    expect(sorted([{ colId: '1', desc: false }, { colId: '2', desc: true }])).toEqual([3, 1, 4, 5, 2]);
    expect(sorted([{ colId: '1', desc: false }, { colId: '2', desc: false }])).toEqual([3, 4, 1, 5, 2]);
    expect(sorted([{ colId: ROW_COL_ID, desc: true }])).toEqual([5, 4, 3, 2, 1]);
  });
  it('leaves the order alone without a sort', () => {
    expect(sorted([], [3, 1, 2])).toEqual([3, 1, 2]);
  });
});
