/**
 * One record's fields in a new column order. `order` lists old positions in their new order. Fields past the
 * known columns stay at the end, and a short (ragged) row keeps its field count, so only the order changes.
 * Returns null when the record would not change.
 */
export function reorderFields(fields: string[], order: number[]): string[] | null {
  const next = order.map((o) => fields[o] ?? '');
  for (let k = order.length; k < fields.length; k++) next.push(fields[k]);
  while (next.length > fields.length && next[next.length - 1] === '') next.pop();
  return next.length === fields.length && next.every((v, k) => v === fields[k]) ? null : next;
}
