import { parseDate, parseNumber, type ColumnType } from './inferTypes';

/** What one column holds: counts, most common values, and for number/date columns their spread. */
export interface ValueCount {
  value: string;
  count: number;
}

export interface Bin {
  /** Start (inclusive) and end (exclusive, except the last bin) as numbers or timestamps (ms). */
  lo: number;
  hi: number;
  count: number;
  label: string;
  /** The bin is one whole number (e.g. a rating of 4). */
  single?: boolean;
  /** Far-out values: below `hi` (low) or above `lo` (high), both ends exclusive. */
  outlier?: 'low' | 'high';
}

export interface Histogram {
  kind: 'number' | 'date';
  /** Each bin is one whole number (e.g. ratings 1–5). */
  whole: boolean;
  /** Date bins: day, month or one or more years. */
  unit?: 'day' | 'month' | 'year';
  bins: Bin[];
}

export interface NumberStats {
  count: number;
  min: number;
  max: number;
  sum: number;
  mean: number;
  /** Sample standard deviation (as Excel's STDEV.S); 0 with one value. */
  stdev: number;
  p25: number;
  median: number;
  p75: number;
  integers: boolean;
}

export interface ColumnProfile {
  rows: number;
  /** Empty or only spaces. */
  blanks: number;
  /** Distinct non-blank values. */
  distinct: number;
  /** Non-blank values that occur exactly once. */
  singles: number;
  /** The most common non-blank values, most common first (ties keep file order). */
  top: ValueCount[];
  length: { min: number; max: number; avg: number; shortest: string; longest: string } | null;
  /** Values with spaces at the start or end. */
  padded: number;
  numbers: NumberStats | null;
  /** Non-blank values that are not numbers (number columns only). */
  notNumbers: number;
  dates: { count: number; min: number; max: number } | null;
  /** Non-blank values that are not dates (date columns only). */
  notDates: number;
  histogram: Histogram | null;
  /** The column's type is text, but most of its values are numbers or dates, so it is profiled as those. */
  mostly: 'number' | 'date' | null;
}

/** Share of non-blank values that must parse before a text column is profiled as numbers or dates. */
const MOSTLY = 0.8;

const DAY = 86_400_000;

/**
 * Profiles column `c` over the given record indices. `keys` are the parsed numbers/dates per record (NaN = none),
 * as the grid already keeps them for sorting; without them the values are parsed here.
 */
export function profileColumn(
  records: string[][],
  c: number,
  rows: Iterable<number>,
  type: ColumnType,
  keys?: ArrayLike<number>,
  topN = 100,
): ColumnProfile {
  const counts = new Map<string, number>();
  let n = 0;
  let blanks = 0;
  let padded = 0;
  let minLen = Infinity;
  let maxLen = -1;
  let totalLen = 0;
  let shortest = '';
  let longest = '';
  const parse = type === 'number' ? parseNumber : type === 'date' ? parseDate : null;
  const nums: number[] = [];
  let notParsed = 0;
  for (const r of rows) {
    n++;
    const v = records[r]?.[c] ?? '';
    const t = v.trim();
    if (t === '') {
      blanks++;
      continue;
    }
    counts.set(v, (counts.get(v) ?? 0) + 1);
    if (t.length !== v.length) padded++;
    totalLen += v.length;
    if (v.length < minLen) {
      minLen = v.length;
      shortest = v;
    }
    if (v.length > maxLen) {
      maxLen = v.length;
      longest = v;
    }
    if (parse) {
      const k = keys ? keys[r] : (parse(v) ?? NaN);
      if (k === k) nums.push(k);
      else notParsed++;
    }
  }

  // Most common values: one pass, keeping a short sorted list.
  const top: ValueCount[] = [];
  let singles = 0;
  for (const [value, count] of counts) {
    if (count === 1) singles++;
    if (top.length === topN && count <= top[top.length - 1].count) continue;
    let at = top.length;
    while (at > 0 && top[at - 1].count < count) at--;
    top.splice(at, 0, { value, count });
    if (top.length > topN) top.pop();
  }

  const filled = n - blanks;
  // A text column that is mostly numbers (an amount with a few "N/A") or dates: profile it as such.
  let kind: 'number' | 'date' | null = type === 'number' || type === 'date' ? type : null;
  let mostly: ColumnProfile['mostly'] = null;
  if (!kind && filled >= 2) {
    // Count values that fail to parse; stop as soon as neither kind can reach the share (names, comments).
    const limit = filled - MOSTLY * filled;
    let numFail = 0;
    let dateFail = 0;
    for (const [v, k] of counts) {
      if (numFail <= limit && parseNumber(v) === null) numFail += k;
      if (dateFail <= limit && parseDate(v) === null) dateFail += k;
      if (numFail > limit && dateFail > limit) break;
    }
    mostly = numFail <= limit ? 'number' : dateFail <= limit ? 'date' : null;
    if (mostly) {
      kind = mostly;
      const p = mostly === 'number' ? parseNumber : parseDate;
      for (const [v, k] of counts) {
        const x = p(v);
        if (x === null) notParsed += k;
        else for (let j = 0; j < k; j++) nums.push(x);
      }
    }
  }
  const profile: ColumnProfile = {
    rows: n,
    blanks,
    distinct: counts.size,
    singles,
    top,
    length: filled ? { min: minLen, max: maxLen, avg: totalLen / filled, shortest, longest } : null,
    padded,
    numbers: null,
    notNumbers: kind === 'number' ? notParsed : 0,
    dates: null,
    notDates: kind === 'date' ? notParsed : 0,
    histogram: null,
    mostly,
  };
  if (!nums.length) return profile;
  const sorted = Float64Array.from(nums).sort();
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  if (kind === 'number') {
    let sum = 0;
    let integers = true;
    for (const x of sorted) {
      sum += x;
      if (integers && !Number.isInteger(x)) integers = false;
    }
    const mean = sum / sorted.length;
    let sq = 0;
    for (const x of sorted) sq += (x - mean) ** 2;
    profile.numbers = {
      count: sorted.length,
      min,
      max,
      sum,
      mean,
      stdev: sorted.length > 1 ? Math.sqrt(sq / (sorted.length - 1)) : 0,
      p25: percentile(sorted, 0.25),
      median: percentile(sorted, 0.5),
      p75: percentile(sorted, 0.75),
      integers,
    };
    profile.histogram = numberHistogram(sorted, integers);
  } else {
    profile.dates = { count: sorted.length, min, max };
    profile.histogram = dateHistogram(sorted);
  }
  return profile;
}

/** Percentile of sorted values with linear interpolation (Excel's PERCENTILE.INC). */
export function percentile(sorted: ArrayLike<number>, p: number): number {
  if (!sorted.length) return NaN;
  const pos = p * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(sorted.length - 1, lo + 1);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** 1, 2 or 5 × a power of ten, about `raw`. */
function niceStep(raw: number): number {
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  return (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
}

const TARGET_BINS = 24;

function numberHistogram(sorted: Float64Array, integers: boolean): Histogram {
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  // Far-out values (beyond 3 × the interquartile range) get a bar of their own at either end, so one huge
  // value does not squash every other value into the first bar.
  const q1 = percentile(sorted, 0.25);
  const q3 = percentile(sorted, 0.75);
  const iqr = q3 - q1;
  let a = 0;
  let z = sorted.length - 1;
  if (iqr > 0) {
    while (sorted[a] < q1 - 3 * iqr) a++;
    while (sorted[z] > q3 + 3 * iqr) z--;
  }
  // The regular bins span the values that are not far out.
  const lo = sorted[a];
  const hi = sorted[z];
  let step = hi > lo ? niceStep((hi - lo) / TARGET_BINS) : 1;
  if (integers && step < 1) step = 1;
  const dec = Math.max(0, -Math.floor(Math.log10(step)));
  const round = (x: number) => +x.toFixed(dec);
  const start = round(Math.floor(lo / step) * step);
  // Whole numbers: one bin per value step (1–5 gives five bins); otherwise the last bin also takes its end value.
  const nb = integers ? Math.floor((hi - start) / step) + 1 : Math.max(1, Math.ceil((hi - start) / step));
  const whole = integers && step === 1;
  const bins: Bin[] = [];
  for (let k = 0; k < nb; k++) {
    const a = round(start + k * step);
    const b = round(start + (k + 1) * step);
    bins.push(whole ? { lo: a, hi: b, count: 0, label: fmt(a), single: true } : { lo: a, hi: b, count: 0, label: `${fmt(a)} – ${fmt(b)}` });
  }
  for (let i = a; i <= z; i++) bins[Math.max(0, Math.min(nb - 1, Math.floor((sorted[i] - start) / step + 1e-9)))].count++;
  if (a > 0) bins.unshift({ lo: min, hi: lo, count: a, label: `< ${fmt(lo)}`, outlier: 'low' });
  if (z < sorted.length - 1) bins.push({ lo: hi, hi: max, count: sorted.length - 1 - z, label: `> ${fmt(hi)}`, outlier: 'high' });
  return { kind: 'number', whole, bins };
}

const fmt = (x: number) => x.toLocaleString(undefined, { maximumFractionDigits: 6 });
const pad = (x: number) => String(x).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function dateHistogram(sorted: Float64Array): Histogram {
  const a = new Date(sorted[0]);
  const b = new Date(sorted[sorted.length - 1]);
  // Whole days between the two local dates (UTC arithmetic avoids daylight-saving gaps).
  const dayNo = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY;
  const days = dayNo(b) - dayNo(a);
  const months = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth();
  const bins: Bin[] = [];
  let index: (d: Date) => number;
  let unit: Histogram['unit'];
  if (days <= 62) {
    unit = 'day';
    const d0 = dayNo(a);
    for (let k = 0; k <= days; k++) {
      const lo = new Date(a.getFullYear(), a.getMonth(), a.getDate() + k);
      const hi = new Date(a.getFullYear(), a.getMonth(), a.getDate() + k + 1);
      bins.push({ lo: lo.getTime(), hi: hi.getTime(), count: 0, label: ymd(lo) });
    }
    index = (d) => dayNo(d) - d0;
  } else if (months <= 60) {
    unit = 'month';
    for (let k = 0; k <= months; k++) {
      const lo = new Date(a.getFullYear(), a.getMonth() + k, 1);
      const hi = new Date(a.getFullYear(), a.getMonth() + k + 1, 1);
      bins.push({ lo: lo.getTime(), hi: hi.getTime(), count: 0, label: `${lo.getFullYear()}-${pad(lo.getMonth() + 1)}` });
    }
    index = (d) => (d.getFullYear() - a.getFullYear()) * 12 + d.getMonth() - a.getMonth();
  } else {
    unit = 'year';
    const years = b.getFullYear() - a.getFullYear() + 1;
    const step = Math.max(1, niceStep(years / TARGET_BINS));
    const y0 = Math.floor(a.getFullYear() / step) * step;
    const nb = Math.floor((b.getFullYear() - y0) / step) + 1;
    for (let k = 0; k < nb; k++) {
      const y = y0 + k * step;
      bins.push({
        lo: new Date(y, 0, 1).getTime(),
        hi: new Date(y + step, 0, 1).getTime(),
        count: 0,
        label: step === 1 ? String(y) : `${y}–${y + step - 1}`,
      });
    }
    index = (d) => Math.floor((d.getFullYear() - y0) / step);
  }
  for (const x of sorted) {
    const k = index(new Date(x));
    if (k >= 0 && k < bins.length) bins[k].count++;
  }
  return { kind: 'date', whole: false, unit, bins };
}
