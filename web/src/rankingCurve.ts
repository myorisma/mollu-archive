import type { Difficulty, RankingSeason } from './api';

/**
 * The rank curve of 일본 서버 순위 (direction.md 88.13; japan ranking stats plan 7): the views, the
 * axes, the zoom's limits and the pointer's moves, on the stored `[rank, score]` points by rank.
 */

export type Point = readonly [rank: number, score: number];
export type Curve = readonly Point[];

/** A range of ranks and the score axis over it. */
export type Range = { from: number; to: number };
export type Axis = { lo: number; hi: number; ticks: number[] };

/** The pointer: a stored point ([exact]), or its own rank on the line with a rounded score. */
export type Pointer = { rank: number; score: number; exact: boolean };

const NUMBER = new Intl.NumberFormat('ko-KR');
export const numberText = (value: number) => NUMBER.format(value);

/**
 * 「4,000만」: a score in 만, for the ticks and the cut's label; under 1만 in full. [digits] after the
 * point for bars finer than 1만 (「2,610.62만」, 88.17 "Steps").
 */
export const manText = (score: number, digits = 0) =>
  score < 10_000
    ? numberText(score)
    : digits > 0
      ? `${(score / 10_000).toLocaleString('ko-KR', { maximumFractionDigits: digits })}만`
      : `${numberText(Math.round(score / 10_000))}만`;

/** The digits after the point a bar of [width] points needs in 만: 0 for 1만, 1 for 2,000, 2 for 200. */
export const manDigits = (width: number) =>
  width >= 10_000 ? 0 : Math.ceil(Math.log10(10_000 / width) - 1e-9);

/** 「1위」, 「100,000위」: a rank on a scale, always in full with commas (88.13). */
export const rankTick = (rank: number) => `${numberText(rank)}위`;

/** The score of a point the line passes without a stored one there: 「약 3,937만 점」 (plan 7). */
export const approxText = (score: number) =>
  score < 10_000 ? '1만 점 미만' : `약 ${manText(score)} 점`;

/** A round step that cuts [span] into about [count] parts: 1, 2 or 5 times a power of ten. */
export function niceStep(span: number, count: number): number {
  const raw = Math.max(span, 1) / Math.max(count, 1);
  const power = 10 ** Math.floor(Math.log10(raw));
  return ([1, 2, 5, 10].find((m) => m * power >= raw) ?? 10) * power;
}

/** The first stored point at or after [rank]: binary search. */
function firstAtOrAfter(curve: Curve, rank: number): number {
  let lo = 0;
  let hi = curve.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((curve[mid]?.[0] ?? 0) < rank) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** The score the line gives [rank]: a stored one, or straight between its two neighbours. */
export function scoreAt(curve: Curve, rank: number): number {
  const at = firstAtOrAfter(curve, rank);
  const after = curve[at];
  const before = curve[at - 1];
  if (!after) return before?.[1] ?? 0;
  if (after[0] === rank || !before) return after[1];
  const share = (rank - before[0]) / (after[0] - before[0]);
  return Math.round(before[1] + (after[1] - before[1]) * share);
}

/** The stored points inside [range], ends included. */
export function pointsIn(curve: Curve, range: Range): Curve {
  return curve.slice(firstAtOrAfter(curve, range.from), firstAtOrAfter(curve, range.to + 1));
}

/** The points the line is drawn through: those in [range] and one past each end (88.13 "The line"). */
export function lineThrough(curve: Curve, range: Range): Curve {
  return curve.slice(
    Math.max(0, firstAtOrAfter(curve, range.from) - 1),
    firstAtOrAfter(curve, range.to + 1) + 1,
  );
}

/** The lowest and highest score the line reaches over [range]. */
export function scoresIn(curve: Curve, range: Range): { lo: number; hi: number } {
  const scores = [
    scoreAt(curve, range.from),
    scoreAt(curve, range.to),
    ...pointsIn(curve, range).map((point) => point[1]),
  ];
  return { lo: Math.min(...scores), hi: Math.max(...scores) };
}

/**
 * A score axis over [lo, hi], out to round ticks, at least [minSpan] wide around its middle (plan 7:
 * the deepest zoom), never under 0. Ticks are whole 만.
 */
export function scoreAxis(lo: number, hi: number, minSpan = 0, count = 4): Axis {
  let [low, high] = [lo, hi];
  if (high - low < minSpan) {
    const middle = (low + high) / 2;
    [low, high] = [middle - minSpan / 2, middle + minSpan / 2];
  }
  if (low < 0) [low, high] = [0, high - low];
  const step = Math.max(niceStep(high - low, count), 10_000);
  const axis = { lo: Math.floor(low / step) * step, hi: Math.ceil(high / step) * step };
  if (axis.hi === axis.lo) axis.hi += step;
  const ticks: number[] = [];
  for (let tick = axis.lo; tick <= axis.hi + step / 2; tick += step) ticks.push(tick);
  return { ...axis, ticks };
}

/** The 총력전 difficulty rows that have a rank range, highest first as the API gives them. */
export function bands(season: RankingSeason) {
  return season.difficulties.flatMap((each) =>
    !each.armorType && each.difficulty && each.rankFrom != null && each.rankTo != null
      ? [
          {
            difficulty: each.difficulty,
            from: each.rankFrom,
            to: each.rankTo,
            scoreFrom: each.scoreFrom ?? null,
            scoreTo: each.scoreTo ?? null,
          },
        ]
      : [],
  );
}

/** The band that holds [rank], if the season has bands. */
export function bandAt(season: RankingSeason, rank: number): Difficulty | null {
  return bands(season).find((band) => band.from <= rank && rank <= band.to)?.difficulty ?? null;
}

/** 전체: every rank. */
export const wholeRange = (curve: Curve): Range => ({ from: 1, to: curve.at(-1)?.[0] ?? 1 });

/** The fewest ranks across a zoom (plan 7). */
export const MIN_RANKS = 100;

/** The narrowest score axis of a zoom (plan 7): 60,000 within twice the platinum rank, else 300,000. */
export const minScoreSpan = (range: Range, platinumRank: number) =>
  range.to <= platinumRank * 2 ? 60_000 : 300_000;

/** The score axis of a shown range: 전체 from 0; otherwise fitted to the line in it (축 맞춤). */
export function axisFor(curve: Curve, range: Range, platinumRank: number, fromZero: boolean): Axis {
  const { lo, hi } = scoresIn(curve, range);
  return scoreAxis(fromZero ? 0 : lo, hi, fromZero ? 0 : minScoreSpan(range, platinumRank));
}

/** A picked range, at least [MIN_RANKS] wide around its middle and inside [view]. */
export function clampRange(from: number, to: number, view: Range): Range {
  let [low, high] = from <= to ? [from, to] : [to, from];
  const min = Math.min(MIN_RANKS, view.to - view.from);
  if (high - low < min) {
    const middle = (low + high) / 2;
    [low, high] = [middle - min / 2, middle + min / 2];
  }
  if (low < view.from) [low, high] = [view.from, high + (view.from - low)];
  if (high > view.to) [low, high] = [Math.max(view.from, low - (high - view.to)), view.to];
  return { from: Math.round(low), to: Math.round(high) };
}

/** 「+」: half the shown ranks around [around] (the pointer's rank, or the middle). */
export function zoomIn(range: Range, around: number, view: Range): Range {
  const half = (range.to - range.from) / 4;
  return clampRange(around - half, around + half, view);
}

export const canZoomIn = (range: Range) => range.to - range.from > MIN_RANKS;

/** The pointer for [rank]: the nearest stored point in [range]; with none there, its own rank. */
export function pointerAt(curve: Curve, rank: number, range: Range): Pointer {
  const shown = pointsIn(curve, range);
  if (shown.length === 0) {
    const own = Math.min(range.to, Math.max(range.from, Math.round(rank)));
    return { rank: own, score: scoreAt(curve, own), exact: false };
  }
  let best = shown[0] as Point;
  for (const point of shown) if (Math.abs(point[0] - rank) < Math.abs(best[0] - rank)) best = point;
  return { rank: best[0], score: best[1], exact: true };
}

/**
 * ← and → (plan 7): the first stored point that way at least one step (1/50 of [range]) away;
 * with none in view, one step, at most to the edge, with the rounded score.
 */
export function stepPointer(curve: Curve, from: Pointer, direction: -1 | 1, range: Range): Pointer {
  const step = Math.max(1, (range.to - range.from) / 50);
  const shown = pointsIn(curve, range);
  const ahead =
    direction > 0
      ? shown.find((point) => point[0] >= from.rank + step)
      : shown.findLast((point) => point[0] <= from.rank - step);
  if (ahead) return { rank: ahead[0], score: ahead[1], exact: true };
  const rank = Math.round(Math.min(range.to, Math.max(range.from, from.rank + direction * step)));
  const stored = shown.find((point) => point[0] === rank);
  return stored
    ? { rank, score: stored[1], exact: true }
    : { rank, score: scoreAt(curve, rank), exact: false };
}
