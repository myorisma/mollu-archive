import { describe, expect, it } from 'vitest';
import type { RankingSeason } from './api';
import {
  approxText,
  axisFor,
  bandAt,
  type Curve,
  canZoomIn,
  clampRange,
  manDigits,
  manText,
  pointerAt,
  rankTick,
  scoreAt,
  scoresIn,
  stepPointer,
  wholeRange,
  zoomIn,
} from './rankingCurve';

// Made-up seasons and curves (direction.md 88.13; plan 7).

const season = (changes: Partial<RankingSeason>): RankingSeason => ({
  seasonId: 1,
  content: 'total_assault',
  source: 'plana',
  runs: 60_000,
  teamRuns: 0,
  teamsCompleteToRank: 0,
  platinumRank: 20_000,
  cut: 39_000_000,
  difficulties: [],
  importedAt: '2026-12-28T00:00:00Z',
  armorCuts: [],
  platinumTeamClears: [],
  top1000TeamClears: [],
  ...changes,
});

const band = (
  difficulty: 'torment' | 'insane',
  rankFrom: number,
  rankTo: number,
  scoreFrom: number,
  scoreTo: number,
) => ({
  armorType: null,
  difficulty,
  runs: rankTo - rankFrom + 1,
  teamClears: 0,
  rankFrom,
  rankTo,
  scoreFrom,
  scoreTo,
});

/** 1위 to 100위 each, a wide gap, then a drop at 25,870 and a tail. */
const CURVE: Curve = [
  ...Array.from({ length: 100 }, (_, at) => [at + 1, 40_000_000 - at * 1000] as const),
  [20_000, 39_000_000],
  [25_870, 38_900_000],
  [25_871, 30_000_000],
  [60_000, 1_000_000],
];

describe('the words', () => {
  it('writes scores in 만, ranks in full, and the rounded score', () => {
    expect(manText(39_366_880)).toBe('3,937만');
    expect(rankTick(1)).toBe('1위');
    expect(rankTick(10_000)).toBe('10,000위');
    expect(rankTick(100_000)).toBe('100,000위');
    expect(rankTick(124_000)).toBe('124,000위');
    expect(rankTick(284_374)).toBe('284,374위');
    // Under 1만 a score reads in full, not 「0만」 (the lowest band's start in 표로 보기).
    expect(manText(1_000)).toBe('1,000');
    expect(manText(0)).toBe('0');
    expect(approxText(39_366_880)).toBe('약 3,937만 점');
    expect(approxText(9_999)).toBe('1만 점 미만');
  });

  it('writes a finer bar’s score with the digits its width needs (88.17 "Steps")', () => {
    expect(manDigits(10_000)).toBe(0);
    expect(manDigits(5_000)).toBe(1);
    expect(manDigits(2_000)).toBe(1);
    expect(manDigits(200)).toBe(2);
    expect(manText(26_106_200, manDigits(200))).toBe('2,610.62만');
    expect(manText(26_106_000, manDigits(2_000))).toBe('2,610.6만');
  });
});

describe('the line', () => {
  it('passes the stored points and runs straight between them', () => {
    expect(scoreAt(CURVE, 20_000)).toBe(39_000_000);
    expect(scoreAt(CURVE, 22_935)).toBe(38_950_000);
    expect(scoreAt(CURVE, 1)).toBe(40_000_000);
  });

  it('gives the highest score over a span, at its sloped end, not its middle (a name clears it)', () => {
    const sloped: Curve = [
      [1, 40_000_000],
      [1_000, 30_000_000],
      [3_000, 10_000_000],
    ];
    expect(scoresIn(sloped, { from: 500, to: 2_000 }).hi).toBe(scoreAt(sloped, 500));
    expect(scoresIn(sloped, { from: 500, to: 2_000 }).hi).toBeGreaterThan(scoreAt(sloped, 1_250));
  });
});

describe('the views', () => {
  it('names the 총력전 band that holds a rank', () => {
    const total = season({
      difficulties: [
        band('torment', 1, 21_069, 37_210_000, 40_180_000),
        band('insane', 21_070, 60_000, 0, 30_000_000),
      ],
    });
    expect(bandAt(total, 20_000)).toBe('torment');
    expect(bandAt(total, 30_000)).toBe('insane');
  });

  it('runs 전체 over every rank, its scores from 0', () => {
    expect(wholeRange(CURVE)).toEqual({ from: 1, to: 60_000 });
    expect(axisFor(CURVE, wholeRange(CURVE), 20_000, true).lo).toBe(0);
  });
});

describe('the zoom', () => {
  const view = { from: 1, to: 60_000 };

  it('widens a pick under 100 ranks around its middle and keeps it inside the data', () => {
    expect(clampRange(5_000, 5_010, view)).toEqual({ from: 4_955, to: 5_055 });
    expect(clampRange(30, 1, view)).toEqual({ from: 1, to: 101 });
    expect(clampRange(59_990, 60_000, view)).toEqual({ from: 59_900, to: 60_000 });
  });

  it('fits the score axis, never narrower than 60,000 within twice the cut rank, else 300,000', () => {
    const near = axisFor(CURVE, { from: 1_000, to: 1_100 }, 20_000, false);
    expect(near.hi - near.lo).toBeGreaterThanOrEqual(60_000);
    const far = axisFor(CURVE, { from: 50_000, to: 50_100 }, 20_000, false);
    expect(far.hi - far.lo).toBeGreaterThanOrEqual(300_000);
    expect(near.ticks.every((tick) => tick % 10_000 === 0)).toBe(true);
  });

  it('halves around the pointer with + and stops at the limits', () => {
    expect(zoomIn({ from: 1, to: 20_001 }, 5_000, view)).toEqual({ from: 1, to: 10_001 });
    expect(zoomIn({ from: 1, to: 20_001 }, 15_000, view)).toEqual({ from: 10_000, to: 20_000 });
    expect(canZoomIn({ from: 1, to: 101 })).toBe(false);
    expect(canZoomIn({ from: 1, to: 102 })).toBe(true);
  });
});

describe('the pointer', () => {
  const range = { from: 1, to: 60_000 };

  it('takes the nearest stored point, or its own rank where the view holds none', () => {
    expect(pointerAt(CURVE, 21_000, range)).toEqual({
      rank: 20_000,
      score: 39_000_000,
      exact: true,
    });
    expect(pointerAt(CURVE, 40_100, { from: 40_000, to: 41_000 })).toEqual({
      rank: 40_100,
      score: scoreAt(CURVE, 40_100),
      exact: false,
    });
  });

  it('moves to the first stored point a step away and never sticks across a wide gap', () => {
    const from = { rank: 100, score: 39_901_000, exact: true };
    // A step is 1,200 ranks: 101 to 1,299 hold no point, so the next is 20,000.
    expect(stepPointer(CURVE, from, 1, range)).toEqual({
      rank: 20_000,
      score: 39_000_000,
      exact: true,
    });
    expect(
      stepPointer(CURVE, { rank: 20_000, score: 39_000_000, exact: true }, -1, range).rank,
    ).toBe(100);
    // Inside a gap: one step, with the rounded score, and no further than the edge.
    const gap = { from: 40_000, to: 41_000 };
    const moved = stepPointer(CURVE, { rank: 40_990, score: 0, exact: false }, 1, gap);
    expect(moved).toEqual({ rank: 41_000, score: scoreAt(CURVE, 41_000), exact: false });
  });
});
