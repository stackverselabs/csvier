import { describe, expect, it } from 'vitest';
import { columnRange, legendBackground, scaleBackground, type ValueScale } from '../webview/src/grid/valueScale';

const alpha = (bg: string) => Number(/ ([\d.]+)%, transparent\)/.exec(bg)?.[1]);
// Gradient stop positions, with the colors (which contain their own percentages) taken out first.
const stops = (bg: string) =>
  [...bg.replace(/color-mix\(in srgb, var\([^)]*\) [\d.]+%, transparent\)/g, 'C').matchAll(/ ([\d.]+)%/g)].map((m) => Number(m[1]));
const red = (bg: string) => bg.includes('charts-red');

describe('columnRange', () => {
  it('ignores blanks (NaN) and needs two numbers', () => {
    expect(columnRange(Float64Array.from([NaN, 3, -2, NaN, 10]))).toEqual({ min: -2, max: 10 });
    expect(columnRange(Float64Array.from([NaN, 3, NaN]))).toBeNull();
  });
  it('can look at some rows only', () => {
    expect(columnRange(Float64Array.from([1, 50, 7, 9]), [0, 2])).toEqual({ min: 1, max: 7 });
  });
});

describe('scaleBackground: color scale', () => {
  const pos: ValueScale = { mode: 'scale', min: 10, max: 30 };
  it('is light for the smallest value and strong for the largest', () => {
    expect(alpha(scaleBackground(10, pos))).toBe(6);
    expect(alpha(scaleBackground(20, pos))).toBe(27);
    expect(alpha(scaleBackground(30, pos))).toBe(48);
    expect(red(scaleBackground(30, pos))).toBe(false);
  });
  it('leaves blanks and non-numbers alone', () => {
    expect(scaleBackground(null, pos)).toBe('none');
    expect(scaleBackground(NaN, pos)).toBe('none');
  });
  it('runs red, strongest at the most negative, for a negative column', () => {
    const neg: ValueScale = { mode: 'scale', min: -40, max: -10 };
    expect(red(scaleBackground(-40, neg))).toBe(true);
    expect(alpha(scaleBackground(-40, neg))).toBe(48);
    expect(alpha(scaleBackground(-10, neg))).toBe(6);
  });
  it('splits at zero when both signs occur', () => {
    const mixed: ValueScale = { mode: 'scale', min: -5, max: 20 };
    expect(red(scaleBackground(-5, mixed))).toBe(true);
    expect(alpha(scaleBackground(-5, mixed))).toBe(48);
    expect(red(scaleBackground(10, mixed))).toBe(false);
    expect(alpha(scaleBackground(10, mixed))).toBe(27);
  });
  it('clamps values outside the range and handles a single value', () => {
    expect(alpha(scaleBackground(99, pos))).toBe(48);
    expect(alpha(scaleBackground(7, { mode: 'scale', min: 7, max: 7 }))).toBe(48);
    expect(scaleBackground(0, { mode: 'scale', min: 0, max: 0 })).toBe('none');
  });
});

describe('scaleBackground: data bars', () => {
  it('grows from the left edge for positive columns', () => {
    const s: ValueScale = { mode: 'bars', min: 5, max: 20 };
    expect(stops(scaleBackground(10, s))).toEqual([0, 0, 50, 50]);
    expect(stops(scaleBackground(20, s))).toEqual([0, 0, 100, 100]);
  });
  it('grows from the right edge for negative columns', () => {
    const s: ValueScale = { mode: 'bars', min: -20, max: -5 };
    expect(stops(scaleBackground(-20, s))).toEqual([0, 0, 100, 100]);
    expect(stops(scaleBackground(-5, s))).toEqual([75, 75, 100, 100]);
    expect(red(scaleBackground(-5, s))).toBe(true);
  });
  it('grows both ways from the zero line in mixed columns', () => {
    const s: ValueScale = { mode: 'bars', min: -10, max: 30 };
    expect(stops(scaleBackground(30, s))).toEqual([25, 25, 100, 100]);
    expect(stops(scaleBackground(-10, s))).toEqual([0, 0, 25, 25]);
    expect(scaleBackground(0, s)).toBe('none');
  });
  it('shows full bars when every value is the same', () => {
    expect(stops(scaleBackground(4, { mode: 'bars', min: 4, max: 4 }))).toEqual([0, 0, 100, 100]);
    expect(stops(scaleBackground(-4, { mode: 'bars', min: -4, max: -4 }))).toEqual([0, 0, 100, 100]);
  });
});

describe('legendBackground', () => {
  it('puts the zero line where it falls', () => {
    expect(legendBackground({ mode: 'scale', min: -10, max: 30 })).toContain(' 25.00%');
    expect(legendBackground({ mode: 'bars', min: -10, max: 30 })).toContain(' 25.00%');
    expect(red(legendBackground({ mode: 'scale', min: 1, max: 30 }))).toBe(false);
  });
});
