/**
 * The score distribution of 일본 서버 순위 플래티넘 구간 (japan ranking stats plan 7 "The score
 * bars"): the season's clears counted in steps of one bar's width over every rank, turned into the
 * parts of a filled curve, and a score's rank read back from the same counts.
 */

/** The bars as the API gives them: `[from, count]`, lowest score first, only bars with a clear. */
export type ScoreBars = { width: number; bars: readonly (readonly number[])[] };

/** The bars with the runs at or above each bar's start. */
export type Tally = {
  width: number;
  from: readonly number[];
  count: readonly number[];
  above: readonly number[];
  total: number;
};

/** A range of scores, from a bar's start up to (not including) another's. */
export type Window = { lo: number; hi: number };

/**
 * A run of bars drawn as one piece of the curve: [counts] one per bar from [lo]; [name] and [runs]
 * the difficulty's word and its runs in the view, when the part is one.
 */
export type Part = {
  lo: number;
  hi: number;
  counts: number[];
  trimmed: boolean;
  name: string | null;
  runs: number;
};

/** A difficulty's scores and its runs in the view, highest first as the API gives them. */
export type BandScores = { name: string; scoreFrom: number; scoreTo: number; runs: number };

/** 플래티넘 구간 shows this many times the platinum rank, from 1위. */
export const PLATINUM_SHARE = 1.2;

/** The narrowest zoom, in bars. */
export const MIN_BARS = 20;

/** The narrowest part, in pixels. */
export const MIN_PART = 56;

export function tally({ width, bars }: ScoreBars): Tally {
  const from = bars.map((bar) => bar[0] ?? 0);
  const count = bars.map((bar) => bar[1] ?? 0);
  const above: number[] = new Array(from.length);
  let sum = 0;
  for (let at = from.length - 1; at >= 0; at--) {
    sum += count[at] ?? 0;
    above[at] = sum;
  }
  return { width, from, count, above, total: sum };
}

/** The first bar that starts at or above [score]. */
function firstFrom(tally: Tally, score: number): number {
  let lo = 0;
  let hi = tally.from.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((tally.from[mid] ?? 0) < score) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** The rank of [score], a bar's start: how many runs scored at least that. Exact. */
export const rankAt = (tally: Tally, score: number): number =>
  tally.above[firstFrom(tally, score)] ?? 0;

/**
 * The score of [rank] (1 = the best): the bar that holds that run, and inside it as if its runs
 * were spread evenly over the bar.
 */
export function scoreOfRank(tally: Tally, rank: number): number {
  let lo = 0;
  let hi = tally.from.length - 1;
  // The highest bar with at least [rank] runs at or above its start.
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((tally.above[mid] ?? 0) >= rank) lo = mid;
    else hi = mid - 1;
  }
  const count = tally.count[lo] ?? 1;
  const over = tally.above[lo + 1] ?? 0;
  const inside = Math.min(count, Math.max(1, rank - over));
  return (tally.from[lo] ?? 0) + tally.width * (1 - (inside - 0.5) / count);
}

/** The unzoomed window: from the bar of rank [limit] (or the last rank) to the top bar. */
export function baseWindow(tally: Tally, limit: number): Window {
  const low = scoreOfRank(tally, Math.min(limit, tally.total));
  return {
    lo: Math.floor(low / tally.width) * tally.width,
    hi: (tally.from.at(-1) ?? 0) + tally.width,
  };
}

/**
 * Every bar of [window] with its runs, empty ones too; only the runs of the best [limit] ranks
 * count (the bar that holds rank [limit] keeps part of its runs).
 */
export function barsIn(tally: Tally, window: Window, limit: number): number[] {
  const counts: number[] = [];
  for (let lo = window.lo; lo < window.hi; lo += tally.width)
    counts.push(
      Math.min(rankAt(tally, lo), limit) - Math.min(rankAt(tally, lo + tally.width), limit),
    );
  return counts;
}

const newPart = (
  lo: number,
  counts: number[],
  width: number,
  name: string | null,
  runs: number,
): Part => ({ lo, hi: lo + counts.length * width, counts, trimmed: false, name, runs });

/**
 * One part a difficulty (총력전): its bars from its lowest to its highest with a run, or all of
 * them in [window] when [keepEmpty] (a zoom). A bar two difficulties share goes to the higher one.
 */
export function bandParts(
  counts: readonly number[],
  window: Window,
  width: number,
  bands: readonly BandScores[],
  keepEmpty: boolean,
): Part[] {
  const parts: Part[] = [];
  let below = window.hi;
  for (const band of bands) {
    const lo = Math.max(window.lo, Math.floor(band.scoreFrom / width) * width);
    const hi = Math.min(below, Math.floor(band.scoreTo / width) * width + width);
    if (hi <= lo) continue;
    below = lo;
    const own = counts.slice((lo - window.lo) / width, (hi - window.lo) / width);
    const first = own.findIndex((count) => count > 0);
    if (first < 0) continue;
    const last = own.findLastIndex((count) => count > 0);
    parts.unshift(
      keepEmpty
        ? newPart(lo, own, width, band.name, band.runs)
        : newPart(lo + first * width, own.slice(first, last + 1), width, band.name, band.runs),
    );
  }
  return parts;
}

/**
 * Without difficulties (대결전): the bars with clears, split where [split] points or more in a row
 * have none (the gap drawn as ≈). Empty bars at either end of a part are left out.
 */
export function splitParts(
  counts: readonly number[],
  window: Window,
  width: number,
  split: number,
): Part[] {
  const parts: Part[] = [];
  let current: Part | null = null;
  let pending: number[] = [];
  counts.forEach((count, at) => {
    if (count > 0) {
      if (!current || pending.length * width >= split) {
        current = newPart(window.lo + at * width, [], width, null, 0);
        parts.push(current);
      } else current.counts.push(...pending);
      pending = [];
      current.counts.push(count);
      current.hi = current.lo + current.counts.length * width;
      current.runs += count;
    } else if (current) pending.push(count);
  });
  return parts;
}

/** 대결전's split: 5만, or 2% of the window's scores when that is more. */
export const splitFor = (window: Window) => Math.max(50_000, (window.hi - window.lo) * 0.02);

/**
 * A thin tail at the low end of a part goes (drawn as ≈, its runs still counted): the leading bars
 * below [cut] while ten bars around (i−5 … i+4) hold under 2% of the part's busiest ten.
 */
export function trimTail(part: Part, cut: number | null, width: number): Part {
  const around = (at: number) =>
    part.counts.slice(Math.max(0, at - 5), at + 5).reduce((sum, count) => sum + count, 0) / 10;
  const peak = Math.max(...part.counts.map((_, at) => around(at)));
  let at = 0;
  while (
    at < part.counts.length - 1 &&
    around(at) < peak * 0.02 &&
    (cut === null || part.lo + (at + 1) * width <= cut)
  )
    at++;
  if (at === 0) return part;
  return { ...part, lo: part.lo + at * width, counts: part.counts.slice(at), trimmed: true };
}

const runsIn = (part: Part) => part.counts.reduce((sum, count) => sum + count, 0);

/** Whether [score] falls in [part]. */
export const holds = (part: Part, score: number | null) =>
  score !== null && score >= part.lo && score < part.hi;

/**
 * A part with under 0.2% of the view's runs is not drawn, unless it holds a score of [keep] (the
 * cut, the top); its runs stay in every count and rank.
 */
export function dropStrays(parts: readonly Part[], keep: readonly (number | null)[]): Part[] {
  const all = parts.reduce((sum, each) => sum + runsIn(each), 0);
  return parts.filter(
    (each) => keep.some((score) => holds(each, score)) || runsIn(each) >= all * 0.002,
  );
}

/**
 * Too many parts for [room] pixels at [MIN_PART] each with [gap] between: the two lowest fold into
 * one, again and again, named 「{upper} 이하」 with both runs.
 */
export function foldParts(
  parts: readonly Part[],
  room: number,
  gap: number,
  width: number,
): Part[] {
  const out = [...parts];
  while (out.length > 2 && out.length * MIN_PART + gap * (out.length - 1) > room) {
    const [low, high] = out as [Part, Part];
    const between: number[] = Array((high.lo - low.hi) / width).fill(0);
    out.splice(0, 2, {
      lo: low.lo,
      hi: high.hi,
      counts: [...low.counts, ...between, ...high.counts],
      trimmed: low.trimmed,
      name: high.name && low.name ? `${high.name.replace(/ 이하$/, '')} 이하` : null,
      runs: low.runs + high.runs,
    });
  }
  return out;
}

/**
 * Each part's share of [usable] pixels: one part all of it. [byBars] (a zoom, or no cut), by bars, each at least
 * [MIN_PART]. Otherwise the cut's part ([main]) takes what the others leave, each other part
 * `clamp(max(12%, MIN_PART), 38% × its bars / the others', 20%)`, together scaled down to 50%.
 */
export function partShares(
  parts: readonly Part[],
  main: number,
  usable: number,
  byBars: boolean,
): number[] {
  if (parts.length <= 1) return parts.map(() => 1);
  const least = MIN_PART / Math.max(1, usable);
  if (byBars) {
    // Parts under the minimum get it; the rest share what is left by bars, again until none is under.
    const small = new Set<number>();
    for (;;) {
      const free = 1 - small.size * least;
      const bars = parts.reduce(
        (sum, each, at) => (small.has(at) ? sum : sum + each.counts.length),
        0,
      );
      const shares = parts.map((each, at) =>
        small.has(at) ? least : (free * each.counts.length) / Math.max(1, bars),
      );
      const under = shares.findIndex((share, at) => !small.has(at) && share < least);
      if (under < 0 || small.size === parts.length - 1) return shares;
      small.add(under);
    }
  }
  const others = parts.reduce((sum, each, at) => (at === main ? sum : sum + each.counts.length), 0);
  let shares = parts.map((each, at) =>
    at === main
      ? 0
      : Math.max(least, Math.min(0.2, Math.max(0.12, (0.38 * each.counts.length) / others))),
  );
  const rest = shares.reduce((sum, share) => sum + share, 0);
  if (rest > 0.5)
    shares = shares.map((share, at) => (at === main ? 0 : Math.max(least, (share * 0.5) / rest)));
  const taken = shares.reduce((sum, share) => sum + share, 0);
  return shares.map((share, at) => (at === main ? 1 - taken : share));
}

/**
 * The part's counts smoothed with a Gaussian of [sigma] bars at [u], bars from the part's start:
 * inside the part only, the width narrowing toward its ends, so nothing spreads past the scores
 * that exist and an end stays as steep as its counts.
 */
export function smoothAt(counts: readonly number[], sigma: number, u: number): number {
  const own = Math.max(0.35, Math.min(sigma, u, counts.length - u));
  const reach = Math.ceil(own * 3);
  let sum = 0;
  let weights = 0;
  const from = Math.max(0, Math.floor(u - 0.5) - reach);
  const to = Math.min(counts.length - 1, Math.ceil(u - 0.5) + reach);
  for (let j = from; j <= to; j++) {
    const weight = Math.exp(-((j + 0.5 - u) ** 2) / (2 * own * own));
    sum += weight * (counts[j] ?? 0);
    weights += weight;
  }
  return weights ? sum / weights : 0;
}

/** σ in bars for a part of [bars] drawn [w] pixels wide: one bar or 10px, whichever is larger. */
const sigmaFor = (bars: number, w: number) => Math.max(1, 10 / (w / bars));

/**
 * The smoothed curve of a part [w] pixels wide as a continuous line: `[u, value]` every 2px or every
 * half bar, whichever is finer, u in bars from 0 to the part's length.
 */
export function sampleCurve(counts: readonly number[], w: number): [number, number][] {
  const bars = counts.length;
  const sigma = sigmaFor(bars, w);
  const step = Math.min(0.5, 2 / (w / bars));
  const edge = 0.5 * Math.min(1, bars);
  const out: [number, number][] = [];
  for (let u = 0; u < bars + step / 2; u += step) {
    const at = Math.min(u, bars);
    out.push([at, smoothAt(counts, sigma, Math.max(edge, Math.min(bars - edge, at)))]);
  }
  return out;
}

/** The curve's value at [score], a bar's start in [part] [w] pixels wide. */
export function curveAt(part: Part, w: number, score: number, width: number): number {
  const bars = part.counts.length;
  const u = (score - part.lo) / width;
  return smoothAt(part.counts, sigmaFor(bars, w), Math.max(0.5, Math.min(bars - 0.5, u)));
}

/** A picked window of scores: whole bars, at least [MIN_BARS] wide around its middle, inside [base]. */
export function clampWindow(a: number, b: number, base: Window, width: number): Window {
  let [lo, hi] = a <= b ? [a, b] : [b, a];
  const least = Math.min(MIN_BARS * width, base.hi - base.lo);
  if (hi - lo < least) {
    const middle = (lo + hi) / 2;
    [lo, hi] = [middle - least / 2, middle + least / 2];
  }
  if (lo < base.lo) [lo, hi] = [base.lo, hi + (base.lo - lo)];
  if (hi > base.hi) [lo, hi] = [Math.max(base.lo, lo - (hi - base.hi)), base.hi];
  return {
    lo: Math.max(base.lo, Math.round(lo / width) * width),
    hi: Math.min(base.hi, Math.round(hi / width) * width),
  };
}

/**
 * The middle clear of [window] among the best [limit] ranks: its bar's start. 「+」 with nothing
 * picked zooms around it, not around the middle score, which may be an empty gap.
 */
export function middleClear(tally: Tally, window: Window, limit: number): number {
  const above = rankAt(tally, window.hi);
  const below = Math.min(rankAt(tally, window.lo), limit);
  const score = scoreOfRank(tally, Math.max(1, Math.round((above + 1 + below) / 2)));
  return Math.floor(score / tally.width) * tally.width;
}

/** Whether [window] holds a clear among the best [limit] ranks: a zoom always does. */
export const holdsClear = (tally: Tally, window: Window, limit: number) =>
  Math.min(rankAt(tally, window.lo), limit) > rankAt(tally, window.hi);

/**
 * [window] if it holds a clear among the best [limit] ranks; else as wide, moved onto the nearest
 * bar with one inside [base] (88.13: a zoom always holds a clear).
 */
export function withClear(tally: Tally, window: Window, base: Window, limit: number): Window {
  if (holdsClear(tally, window, limit)) return window;
  const middle = (window.lo + window.hi) / 2;
  const at = firstFrom(tally, middle);
  const near = [tally.from[at - 1], tally.from[at]]
    .filter((from): from is number => from !== undefined && from >= base.lo && from < base.hi)
    .sort(
      (a, b) => Math.abs(a + tally.width / 2 - middle) - Math.abs(b + tally.width / 2 - middle),
    )[0];
  if (near === undefined) return window;
  const half = (window.hi - window.lo) / 2;
  const center = near + tally.width / 2;
  return clampWindow(center - half, center + half, base, tally.width);
}

/** 「+」: half the shown scores around [around]. */
export function zoomIn(window: Window, around: number, base: Window, width: number): Window {
  const quarter = (window.hi - window.lo) / 4;
  return clampWindow(around - quarter, around + quarter, base, width);
}

/** 「+」 is off at [MIN_BARS] bars. */
export const canZoomIn = (window: Window, width: number) =>
  window.hi - window.lo > MIN_BARS * width;
