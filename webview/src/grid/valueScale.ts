/**
 * "Color by value" for number columns: display only, never written to the file. The cell background stays as it
 * is (selection, issues, row colors); the scale is a translucent background-image layer on top of it.
 */
export type ScaleMode = 'scale' | 'bars';

export interface ValueScale {
  mode: ScaleMode;
  min: number;
  max: number;
}

const POS = 'var(--vscode-charts-blue, #3794ff)';
const NEG = 'var(--vscode-charts-red, #f14c4c)';
const MIN_ALPHA = 6;
const MAX_ALPHA = 48;
const BAR_ALPHA = 40;

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const mix = (color: string, alpha: number) => `color-mix(in srgb, ${color} ${alpha.toFixed(1)}%, transparent)`;
const tint = (color: string, t: number) => mix(color, MIN_ALPHA + (MAX_ALPHA - MIN_ALPHA) * clamp01(t));
const solid = (c: string) => `linear-gradient(${c}, ${c})`;
const pct = (x: number) => `${(clamp01(x) * 100).toFixed(2)}%`;

/** Smallest and largest number in the column (NaN = blank or not a number). Null if fewer than two numbers. */
export function columnRange(values: ArrayLike<number>, rows?: Iterable<number>): { min: number; max: number } | null {
  let min = Infinity;
  let max = -Infinity;
  let n = 0;
  const visit = (v: number) => {
    if (v !== v) return;
    n++;
    if (v < min) min = v;
    if (v > max) max = v;
  };
  if (rows) for (const r of rows) visit(values[r]);
  else for (let r = 0; r < values.length; r++) visit(values[r]);
  return n >= 2 ? { min, max } : null;
}

/**
 * The background-image for one value, or 'none'.
 * Color scale: light → strong blue from the smallest to the largest value. A column of negative values runs red,
 * strongest at the most negative; with negative and positive values, red below zero and blue above, by distance from
 * zero. Data bars: a bar from zero to the value, the longest bar for the value farthest from zero; the zero line is
 * the left edge (positive columns), the right edge (negative columns) or in between (both).
 */
export function scaleBackground(v: number | null, s: ValueScale): string {
  if (v === null || v !== v) return 'none';
  const { min, max } = s;
  if (min === 0 && max === 0) return 'none';
  const span = max - min;
  const mixed = min < 0 && max > 0;
  const negative = max <= 0;
  if (s.mode === 'scale') {
    if (mixed) return v < 0 ? solid(tint(NEG, v / min)) : solid(tint(POS, v / max));
    const t = span === 0 ? 1 : negative ? (max - v) / span : (v - min) / span;
    return solid(tint(negative ? NEG : POS, t));
  }
  const zero = mixed ? -min / span : negative ? 1 : 0;
  const at = mixed ? (v - min) / span : negative ? 1 - v / min : v / max;
  const [a, b] = at >= zero ? [zero, at] : [at, zero];
  if (b - a < 1e-9) return 'none';
  const color = mix(v < 0 ? NEG : POS, BAR_ALPHA);
  return `linear-gradient(to right, transparent ${pct(a)}, ${color} ${pct(a)}, ${color} ${pct(b)}, transparent ${pct(b)})`;
}

/** A small left-to-right sample of the scale, for the legend. */
export function legendBackground(s: ValueScale): string {
  const { min, max } = s;
  const mixed = min < 0 && max > 0;
  const negative = max <= 0 && min < 0;
  if (s.mode === 'bars') {
    if (!mixed) return solid(mix(negative ? NEG : POS, BAR_ALPHA));
    const z = pct(-min / (max - min));
    return `linear-gradient(to right, ${mix(NEG, BAR_ALPHA)} ${z}, ${mix(POS, BAR_ALPHA)} ${z})`;
  }
  if (mixed) {
    const z = pct(-min / (max - min));
    return `linear-gradient(to right, ${tint(NEG, 1)}, ${tint(NEG, 0)} ${z}, ${tint(POS, 0)} ${z}, ${tint(POS, 1)})`;
  }
  if (negative) return `linear-gradient(to right, ${tint(NEG, 1)}, ${tint(NEG, 0)})`;
  return `linear-gradient(to right, ${tint(POS, 0)}, ${tint(POS, 1)})`;
}
