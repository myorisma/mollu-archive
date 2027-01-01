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

/** 「4,000만」: a score in 만, for the ticks and the cut's label; under 1만 in full. */
export const manText = (score: number) =>
  score < 10_000 ? numberText(score) : `${numberText(Math.round(score / 10_000))}만`;

/** 「1위」, 「10,000위」, 「10만위」 (88.13 "Axes"): 만 only for a whole 만, so no two ticks read alike. */
export const rankTick = (rank: number) =>
  rank >= 100_000 && rank % 10_000 === 0
    ? `${numberText(Math.round(rank / 10_000))}만위`
    : `${numberText(rank)}위`;

/** The score of a point the line passes without a stored one there: 「약 3,937만 점」 (plan 7). */
export const approxText = (score: number) =>
  score < 10_000 ? '1만 점 미만' : `약 ${manText(score)} 점`;

/** The pointer's score: the real one, or the rounded one between stored points. */
export const pointerScoreText = (pointer: Pointer) =>
  pointer.exact ? `${numberText(pointer.score)}점` : approxText(pointer.score);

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

/** A drop this much of the cut between two neighbouring ranks ends 플래티넘 구간 of a 대결전. */
const DROP_SHARE = 0.01;

/**
 * 플래티넘 구간 (88.13 "Ranges"): from 1위 to the end of the band that holds the cut, the scores
 * from that band's lowest to the 1위 score. Without bands (대결전), to the rank just before the first
 * drop after the cut (a fall of [DROP_SHARE] of the cut between two neighbouring ranks), so the axis
 * fits 1위 to the cut and leaves the drop to 전체; with none, to twice the platinum rank. Never past
 * the last rank.
 */
export function platinumRange(season: RankingSeason, curve: Curve): Range {
  const last = curve.at(-1)?.[0] ?? 1;
  const band = bands(season).find(
    (each) => each.from <= season.platinumRank && season.platinumRank <= each.to,
  );
  if (band) return { from: 1, to: Math.min(band.to, last) };
  const cut = season.cut ?? 0;
  let end = season.platinumRank * 2;
  for (let at = firstAtOrAfter(curve, season.platinumRank); at + 1 < curve.length; at++) {
    const [here, next] = [curve[at], curve[at + 1]];
    if (here && next && next[0] - here[0] <= 1 && here[1] - next[1] >= cut * DROP_SHARE) {
      end = here[0];
      break;
    }
  }
  return { from: 1, to: Math.min(end, last) };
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

/**
 * The unzoomed 플래티넘 구간 axis of a 대결전 (88.13): 1위 on top and as far below the cut as the cut is below
 * 1위, out to round ticks, so 1위 to the cut fills about the upper half. Lower scores run off the
 * plot's bottom, clipped.
 */
export const platinumAxis = (top: number, cut: number): Axis => scoreAxis(cut - (top - cut), top);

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

/**
 * 「−」: twice the shown ranks around the middle; null once that reaches the whole view (88.13: at
 * most the whole view, and off there), a rank short from rounding included.
 */
export function zoomOut(range: Range, view: Range): Range | null {
  const span = range.to - range.from;
  const middle = (range.from + range.to) / 2;
  const next = clampRange(middle - span, middle + span, view);
  return next.to - next.from >= view.to - view.from - 2 ? null : next;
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

/** Rank ticks over [range]: its two ends and round steps between, none crowding an end. */
export function rankTicks(range: Range, count: number): number[] {
  const step = niceStep(range.to - range.from, Math.max(count, 1));
  const ticks = [range.from];
  for (let tick = Math.ceil(range.from / step) * step; tick < range.to; tick += step)
    if (tick - range.from > step / 2 && range.to - tick > step / 2) ticks.push(tick);
  ticks.push(range.to);
  return ticks;
}

/** A box on the plot, in pixels. */
export type Box = { x: number; y: number; w: number; h: number };

const crosses = (a: number, b: number, lo: number, hi: number) =>
  Math.max(a, b) >= lo && Math.min(a, b) <= hi;

/** Whether the segment from [p] to [q] touches [box]: clipped to the box's columns, then compared. */
export function segmentHits(
  p: readonly [number, number],
  q: readonly [number, number],
  box: Box,
): boolean {
  const [x0, x1] = [box.x, box.x + box.w];
  if (!crosses(p[0], q[0], x0, x1)) return false;
  const yAt = (x: number) =>
    q[0] === p[0] ? p[1] : p[1] + ((q[1] - p[1]) * (x - p[0])) / (q[0] - p[0]);
  const a = Math.max(Math.min(p[0], q[0]), x0);
  const b = Math.min(Math.max(p[0], q[0]), x1);
  const ys = q[0] === p[0] ? [p[1], q[1]] : [yAt(a), yAt(b)];
  return crosses(ys[0] as number, ys[1] as number, box.y, box.y + box.h);
}

/** Whether two boxes share any pixel. */
export const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * The value box's place (88.13 "Its place"): right and above the point, left and below it, the
 * plot's lower left corner, its top right corner; the first that stays inside the plot and touches
 * neither the line ([line], in pixels) nor [blocks] (the cut line and its labels). Null when none is
 * clear.
 */
export function placeBox(
  size: { w: number; h: number },
  point: readonly [number, number],
  plot: Box,
  line: readonly (readonly [number, number])[],
  blocks: readonly Box[],
): Box | null {
  const gap = 10;
  const inset = 4;
  const spots: Box[] = [
    { x: point[0] + gap, y: point[1] - gap - size.h, ...size },
    { x: point[0] - gap - size.w, y: point[1] + gap, ...size },
    { x: plot.x + inset, y: plot.y + plot.h - size.h - inset, ...size },
    { x: plot.x + plot.w - size.w - inset, y: plot.y + inset, ...size },
  ];
  return (
    spots.find(
      (box) =>
        box.x >= plot.x &&
        box.y >= plot.y &&
        box.x + box.w <= plot.x + plot.w &&
        box.y + box.h <= plot.y + plot.h &&
        !blocks.some((block) => overlaps(block, box)) &&
        !line.some((p, at) => {
          const q = line[at + 1];
          return q !== undefined && segmentHits(p, q, box);
        }),
    ) ?? null
  );
}
