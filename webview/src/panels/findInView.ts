/**
 * Find-in-view for the Inspector: locate regex matches in whatever a view rendered (Raw, Markdown, HTML,
 * JSON tree) and paint them with the CSS Custom Highlight API. Nothing is inserted into the DOM, so React
 * and the sanitized HTML are left alone.
 */

/** Text under these is UI (counts, placeholders, errors), not cell content. */
const SKIP = 'script, style, template, [data-nofind]';

/** Elements that stay on the same line as their neighbours; a match may run across them. */
const INLINE = new Set([
  'A', 'ABBR', 'B', 'BDI', 'BDO', 'CITE', 'CODE', 'DATA', 'DEL', 'DFN', 'EM', 'I', 'INS', 'KBD', 'LABEL', 'MARK',
  'Q', 'S', 'SAMP', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'U', 'VAR',
]);

const MAX_HITS = 5000;
const ALL = 'csvier-find';
const CURRENT = 'csvier-find-current';

interface Segment {
  node: Text;
  start: number;
  end: number;
}

function blockOf(node: Node, root: Element): Element {
  let el = node.parentElement;
  while (el && el !== root && INLINE.has(el.tagName)) el = el.parentElement;
  return el ?? root;
}

/**
 * The view's visible text as one string. Text in different blocks (paragraphs, list items, JSON rows) is
 * joined with a line break, so a match never runs from one paragraph into the next.
 */
export function collectText(root: Element): { text: string; segments: Segment[] } {
  const segments: Segment[] = [];
  let text = '';
  let lastBlock: Element | null = null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n as Text;
    if (!t.data) continue;
    const block = blockOf(t, root);
    if (lastBlock && block !== lastBlock) text += '\n';
    lastBlock = block;
    segments.push({ node: t, start: text.length, end: text.length + t.data.length });
    text += t.data;
  }
  return { text, segments };
}

/** The segment holding text offset `pos`; at a segment boundary, the one starting there (or ending, for an end). */
function locate(segments: Segment[], pos: number, isEnd: boolean): { node: Text; offset: number } | null {
  let lo = 0;
  let hi = segments.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const s = segments[mid];
    if (isEnd ? pos <= s.start : pos < s.start) hi = mid - 1;
    else if (isEnd ? pos > s.end : pos >= s.end) lo = mid + 1;
    else return { node: s.node, offset: pos - s.start };
  }
  // On a block separator: move to the nearest real text.
  if (isEnd) {
    const s = segments[hi];
    return s ? { node: s.node, offset: s.node.data.length } : null;
  }
  const s = segments[lo];
  return s ? { node: s.node, offset: 0 } : null;
}

/** Ranges for every match of `re` (must have the g flag) in the rendered view, in document order. */
export function findRanges(root: Element, re: RegExp): Range[] {
  const { text, segments } = collectText(root);
  const out: Range[] = [];
  if (!segments.length) return out;
  re.lastIndex = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m[0] === '') {
      re.lastIndex++;
      continue;
    }
    const a = locate(segments, m.index, false);
    const b = locate(segments, m.index + m[0].length, true);
    if (!a || !b) continue;
    const r = document.createRange();
    r.setStart(a.node, a.offset);
    r.setEnd(b.node, b.offset);
    if (r.collapsed) continue;
    out.push(r);
    if (out.length >= MAX_HITS) break;
  }
  re.lastIndex = 0;
  return out;
}

/** Number of matches in plain text (for "matches only in the source" hints). */
export function countMatches(text: string, re: RegExp, cap = MAX_HITS): number {
  let n = 0;
  re.lastIndex = 0;
  for (let m = re.exec(text); m && n < cap; m = re.exec(text)) {
    if (m[0] === '') re.lastIndex++;
    else n++;
  }
  re.lastIndex = 0;
  return n;
}

/** Opens collapsed JSON nodes (or any <details>) that hide a match. */
export function openAncestors(ranges: Range[], root: Element): void {
  for (const r of ranges) {
    for (let el = r.startContainer.parentElement; el && el !== root; el = el.parentElement) {
      if (el instanceof HTMLDetailsElement && !el.open) el.open = true;
    }
  }
}

type Registry = { set(name: string, h: unknown): void; delete(name: string): void };
type HighlightCtor = new (...ranges: Range[]) => unknown;

function registry(): { reg: Registry; Ctor: HighlightCtor } | null {
  const reg = (globalThis as { CSS?: { highlights?: Registry } }).CSS?.highlights;
  const Ctor = (globalThis as { Highlight?: HighlightCtor }).Highlight;
  return reg && Ctor ? { reg, Ctor } : null;
}

export function paintHits(ranges: Range[], current: number): void {
  const h = registry();
  if (!h) return;
  const rest = current >= 0 ? ranges.filter((_, k) => k !== current) : ranges;
  if (rest.length) h.reg.set(ALL, new h.Ctor(...rest));
  else h.reg.delete(ALL);
  if (current >= 0 && ranges[current]) h.reg.set(CURRENT, new h.Ctor(ranges[current]));
  else h.reg.delete(CURRENT);
}

export function clearHits(): void {
  const h = registry();
  h?.reg.delete(ALL);
  h?.reg.delete(CURRENT);
}

/** Scrolls `container` so the range sits about a third of the way down (and into view sideways). */
export function revealRange(range: Range, container: HTMLElement): void {
  for (let el = range.startContainer.parentElement; el && el !== container; el = el.parentElement) {
    if (el instanceof HTMLDetailsElement && !el.open) el.open = true;
  }
  const r = range.getBoundingClientRect();
  const c = container.getBoundingClientRect();
  if (r.top < c.top + 8 || r.bottom > c.bottom - 8) container.scrollTop += r.top - c.top - c.height / 3;
  // Wide content (a long JSON string, a table) scrolls inside its own box.
  const box = range.startContainer.parentElement?.closest('pre, table, .json-view');
  if (box instanceof HTMLElement && box.scrollWidth > box.clientWidth) {
    const b = box.getBoundingClientRect();
    if (r.left < b.left || r.right > b.right) box.scrollLeft += r.left - b.left - b.width / 3;
  }
}
