export type RenderMode = 'raw' | 'markdown' | 'html' | 'json';
export type ColumnRenderMode = RenderMode | 'auto';

const HTML_TAG = /<\/?(p|div|span|br|hr|ul|ol|li|table|thead|tbody|tr|td|th|h[1-6]|a|b|strong|em|i|u|img|pre|code|blockquote|section|article)\b[^>]*>/i;
const MD_PATTERNS = [
  /^#{1,6}\s+\S/m, // heading
  /\*\*[^*\n]+\*\*/, // bold
  /__[^_\n]+__/, // bold
  /^\s*[-*+]\s+\S/m, // bullet list
  /^\s*\d+\.\s+\S/m, // numbered list
  /\[[^\]\n]+\]\([^)\s]+\)/, // link
  /```[\s\S]*```/, // fenced code
  /^>\s+\S/m, // blockquote
  /^\|.+\|\s*$\n^\|?\s*:?-{3,}/m, // table
];

export function isJson(v: string): boolean {
  const t = v.trim();
  if (!((t.startsWith('{') && t.endsWith('}')) || (t.startsWith('[') && t.endsWith(']')))) return false;
  try {
    JSON.parse(t);
    return true;
  } catch {
    return false;
  }
}

/** Guesses how a cell's text is best displayed. */
export function detectFormat(v: string): RenderMode {
  if (!v || v.trim().length < 2) return 'raw';
  if (isJson(v)) return 'json';
  if (HTML_TAG.test(v)) return 'html';
  const hits = MD_PATTERNS.filter((re) => re.test(v)).length;
  // A single "- item" line is common in plain text; require a stronger signal for short values.
  if (hits >= 2 || (hits === 1 && (v.includes('\n') || /^#{1,6}\s|\*\*|\]\(/.test(v)))) return 'markdown';
  return 'raw';
}
