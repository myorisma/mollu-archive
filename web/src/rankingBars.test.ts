import { describe, expect, it } from 'vitest';
import {
  bandParts,
  barsIn,
  baseWindow,
  canZoomIn,
  clampWindow,
  curveAt,
  dropStrays,
  foldParts,
  holdsClear,
  middleClear,
  type Part,
  partShares,
  rankAt,
  sampleCurve,
  scoreOfRank,
  smoothAt,
  splitFor,
  splitParts,
  tally,
  trimTail,
  withClear,
  zoomIn,
} from './rankingBars';

// Made-up score bars (japan ranking stats plan 7 "The score bars"; direction.md 88.13).

/** 10 runs: 3 in 10만, none in 11만, 2 in 12만, 5 in 13만. */
const BARS = tally({
  width: 10_000,
  bars: [
    [100_000, 3],
    [120_000, 2],
    [130_000, 5],
  ],
});

const part = (lo: number, counts: number[], name: string | null = null): Part => ({
  lo,
  hi: lo + counts.length,
  counts,
  trimmed: false,
  name,
  runs: counts.reduce((sum, count) => sum + count, 0),
});

describe('the rank of a score', () => {
  it('counts the runs at or above a bar start, exactly', () => {
    expect(BARS.total).toBe(10);
    expect(rankAt(BARS, 140_000)).toBe(0);
    expect(rankAt(BARS, 130_000)).toBe(5);
    expect(rankAt(BARS, 120_000)).toBe(7);
    // An empty bar inside the scores reads the runs above it.
    expect(rankAt(BARS, 110_000)).toBe(7);
    expect(rankAt(BARS, 100_000)).toBe(10);
    expect(rankAt(BARS, 0)).toBe(10);
  });

  it('puts a rank inside the bar that holds it, its runs spread evenly', () => {
    expect(scoreOfRank(BARS, 1)).toBe(139_000);
    expect(scoreOfRank(BARS, 5)).toBe(131_000);
    expect(scoreOfRank(BARS, 6)).toBe(127_500);
    expect(scoreOfRank(BARS, 10)).toBeCloseTo(101_667, 0);
    // Ranks and scores agree: the bar of rank r has r runs or more at or above its start.
    for (let rank = 1; rank <= 10; rank++) {
      const from = Math.floor(scoreOfRank(BARS, rank) / 10_000) * 10_000;
      expect(rankAt(BARS, from)).toBeGreaterThanOrEqual(rank);
      expect(rankAt(BARS, from + 10_000)).toBeLessThan(rank);
    }
  });
});

describe('the bars of 플래티넘 구간', () => {
  it('runs from the bar of its last rank to the top bar, never past the last rank', () => {
    expect(baseWindow(BARS, 6)).toEqual({ lo: 120_000, hi: 140_000 });
    expect(baseWindow(BARS, 99)).toEqual({ lo: 100_000, hi: 140_000 });
  });

  it('counts each bar, empty ones too, the lowest only with the runs inside the range', () => {
    const all = { lo: 100_000, hi: 140_000 };
    expect(barsIn(BARS, all, 10)).toEqual([3, 0, 2, 5]);
    // Rank 6 is in the 12만 bar: it keeps one of its two runs.
    expect(barsIn(BARS, all, 6)).toEqual([0, 0, 1, 5]);
  });
});

describe('the parts of the curve', () => {
  const window = { lo: 100_000, hi: 140_000 };

  it('makes one part a difficulty, from its lowest to its highest bar with a run', () => {
    const bands = [
      { name: 'TORMENT', scoreFrom: 125_000, scoreTo: 139_000, runs: 7 },
      { name: 'INSANE', scoreFrom: 100_000, scoreTo: 121_000, runs: 3 },
    ];
    // The 12만 bar holds TORMENT's lowest score: it goes to TORMENT.
    expect(bandParts([3, 0, 2, 5], window, 10_000, bands, false)).toEqual([
      { lo: 100_000, hi: 110_000, counts: [3], trimmed: false, name: 'INSANE', runs: 3 },
      { lo: 120_000, hi: 140_000, counts: [2, 5], trimmed: false, name: 'TORMENT', runs: 7 },
    ]);
    // In a zoom a part keeps its empty bars.
    expect(bandParts([3, 0, 2, 5], window, 10_000, bands, true)[0]?.counts).toEqual([3, 0]);
  });

  it('splits 대결전 where a run of empty bars reaches the split, and drops empty ends', () => {
    expect(splitFor({ lo: 0, hi: 1_000_000 })).toBe(50_000);
    expect(splitFor({ lo: 0, hi: 10_000_000 })).toBe(200_000);
    expect(splitParts([3, 0, 2, 5], window, 10_000, 20_000)).toEqual([
      { lo: 100_000, hi: 140_000, counts: [3, 0, 2, 5], trimmed: false, name: null, runs: 10 },
    ]);
    expect(splitParts([3, 0, 2, 5], window, 10_000, 10_000).map((each) => each.lo)).toEqual([
      100_000, 120_000,
    ]);
    expect(splitParts([0, 3, 0, 0], window, 10_000, 50_000)).toEqual([
      { lo: 110_000, hi: 120_000, counts: [3], trimmed: false, name: null, runs: 3 },
    ]);
  });

  it('trims a thin low end, never at or above the cut', () => {
    const tailed = part(0, [...Array(30).fill(1), ...Array(30).fill(500)]);
    // Ten bars around 26 (21 … 30) reach the busy bars: the low end stops there.
    const trimmed = trimTail(tailed, null, 1);
    expect(trimmed).toMatchObject({ lo: 26, hi: 60, trimmed: true, runs: tailed.runs });
    expect(trimmed.counts).toHaveLength(34);
    expect(trimTail(tailed, 20, 1).lo).toBe(20);
    const even = part(0, [5, 5, 5, 5, 5]);
    expect(trimTail(even, null, 1)).toBe(even);
  });

  it('leaves out a part under 0.2% of the runs, unless it holds the cut or 1위', () => {
    const big = part(0, [1000]);
    const stray = part(10, [1]);
    expect(dropStrays([stray, big], [null])).toEqual([big]);
    expect(dropStrays([stray, big], [10])).toEqual([stray, big]);
  });

  it('folds the two lowest parts while they do not fit, as 「… 이하」', () => {
    const parts = [part(0, [1], 'HARD'), part(2, [2], 'EXTREME'), part(4, [3], 'INSANE')];
    // 3 × 56 + 2 × 16 = 200px: it fits in 200, not in 199.
    expect(foldParts(parts, 200, 16, 1)).toHaveLength(3);
    const folded = foldParts(parts, 199, 16, 1);
    expect(folded.map((each) => [each.name, each.runs, each.counts])).toEqual([
      ['EXTREME 이하', 3, [1, 0, 2]],
      ['INSANE', 3, [3]],
    ]);
  });

  it('gives the cut part what the others leave, the others 12% to 20% by their bars', () => {
    expect(partShares([part(0, [1])], 0, 1000, false)).toEqual([1]);
    const shares = partShares(
      [part(0, Array(10).fill(1)), part(0, Array(100).fill(1)), part(0, Array(30).fill(1))],
      1,
      1000,
      false,
    );
    expect(shares.reduce((sum, share) => sum + share, 0)).toBeCloseTo(1, 9);
    expect(shares[0]).toBeCloseTo(0.12, 9);
    expect(shares[2]).toBeCloseTo(0.2, 9);
    // Others over 50% together are scaled down to 50%, each still at least 56px.
    const many = partShares(
      Array.from({ length: 7 }, () => part(0, Array(10).fill(1))),
      0,
      1000,
      false,
    );
    expect(many[0]).toBeCloseTo(0.5, 9);
    // Zoomed or without a cut, by bars, at least 56px.
    const zoomed = partShares([part(0, [1]), part(0, Array(99).fill(1))], 1, 1000, true);
    expect(zoomed[0]).toBeCloseTo(0.056, 9);
    expect(zoomed.reduce((sum, share) => sum + share, 0)).toBeCloseTo(1, 9);
  });

  it('keeps every part at least 56px on a narrow plot, the cap and the by-bars split too', () => {
    // 320 wide: 56px is over 20% of the usable width, so the minimum wins over the cap.
    const narrow = partShares(
      [part(0, Array(10).fill(1)), part(0, Array(10).fill(1)), part(0, Array(100).fill(1))],
      2,
      260,
      false,
    );
    for (const share of narrow.slice(0, 2)) expect(share * 260).toBeGreaterThanOrEqual(56 - 1e-9);
    expect(narrow.reduce((sum, share) => sum + share, 0)).toBeCloseTo(1, 9);
    // By bars, taking from the larger parts never pushes one of them under 56px.
    const byBars = partShares(
      [part(0, Array(5).fill(1)), part(0, Array(30).fill(1)), part(0, Array(65).fill(1))],
      2,
      210,
      true,
    );
    for (const share of byBars) expect(share * 210).toBeGreaterThanOrEqual(56 - 1e-9);
    expect(byBars.reduce((sum, share) => sum + share, 0)).toBeCloseTo(1, 9);
  });
});

describe('the smooth curve', () => {
  it('keeps a flat part flat and spreads a spike evenly both ways, inside the part', () => {
    for (let u = 0.5; u <= 3.5; u += 0.25) expect(smoothAt([5, 5, 5, 5], 3, u)).toBeCloseTo(5, 9);
    const spike = [0, 0, 0, 10, 0, 0, 0];
    expect(smoothAt(spike, 1, 2.5)).toBeCloseTo(smoothAt(spike, 1, 4.5), 9);
    expect(smoothAt(spike, 1, 3.5)).toBeGreaterThan(smoothAt(spike, 1, 2.5));
    expect(smoothAt(spike, 1, 3.5)).toBeLessThan(10);
  });

  it('samples every 2px or half bar, whichever is finer, over the whole part', () => {
    // 10 bars over 100px: 10px a bar, a point every 2px (0.2 bars).
    const wide = sampleCurve(Array(10).fill(1), 100);
    expect(wide).toHaveLength(51);
    expect(wide[1]?.[0]).toBeCloseTo(0.2, 9);
    expect(wide.at(-1)?.[0]).toBeCloseTo(10, 9);
    // 10 bars over 10px: a point every half bar.
    expect(sampleCurve(Array(10).fill(1), 10)).toHaveLength(21);
  });

  it('reads the pick on the drawn curve', () => {
    const p = { ...part(0, [1, 4, 9, 4, 1]), hi: 50 };
    expect(curveAt(p, 100, 20, 10)).toBeCloseTo(smoothAt(p.counts, 1, 2), 9);
  });
});

describe('the zoom', () => {
  const base = { lo: 0, hi: 1_000_000 };

  it('widens a pick under 20 bars around its middle, on whole bars, inside the view', () => {
    expect(clampWindow(500_000, 510_000, base, 10_000)).toEqual({ lo: 410_000, hi: 610_000 });
    expect(clampWindow(995_000, 990_000, base, 10_000)).toEqual({ lo: 800_000, hi: 1_000_000 });
  });

  it('zooms around the middle clear, not the middle score, and always onto a clear', () => {
    // Runs at 1만 and 100만 with an empty gap between: the middle score 50만 holds none.
    const gapped = tally({
      width: 10_000,
      bars: [
        [10_000, 3],
        [1_000_000, 5],
      ],
    });
    const all = { lo: 10_000, hi: 1_010_000 };
    expect(middleClear(gapped, all, 8)).toBe(1_000_000);
    // Only the best 4: the middle of those.
    expect(middleClear(BARS, { lo: 100_000, hi: 140_000 }, 4)).toBe(130_000);
    expect(holdsClear(gapped, { lo: 400_000, hi: 600_000 }, 8)).toBe(false);
    expect(holdsClear(gapped, { lo: 0, hi: 20_000 }, 8)).toBe(true);
    // The best 3 are all at 100만: the 1만 bar holds no clear of the range.
    expect(holdsClear(gapped, { lo: 0, hi: 20_000 }, 3)).toBe(false);
  });

  it('moves a window with no clear onto the nearest clear, keeping its width', () => {
    const gapped = tally({
      width: 10_000,
      bars: [
        [10_000, 3],
        [1_000_000, 5],
      ],
    });
    const all = { lo: 10_000, hi: 1_010_000 };
    const held = { lo: 0, hi: 200_000 };
    expect(withClear(gapped, held, all, 8)).toBe(held);
    // Nearer 100만 than 1만: moved up to hold the 100만 bar, as wide as before, inside the view.
    const moved = withClear(gapped, { lo: 700_000, hi: 900_000 }, all, 8);
    expect(moved).toEqual({ lo: 810_000, hi: 1_010_000 });
    expect(holdsClear(gapped, moved, 8)).toBe(true);
    // Nearer 1만: moved down.
    const down = withClear(gapped, { lo: 200_000, hi: 400_000 }, all, 8);
    expect(down).toEqual({ lo: 10_000, hi: 210_000 });
    expect(holdsClear(gapped, down, 8)).toBe(true);
  });

  it('halves with + around the pick, and stops at 20 bars', () => {
    const half = zoomIn(base, 500_000, base, 10_000);
    expect(half).toEqual({ lo: 250_000, hi: 750_000 });
    expect(zoomIn(half, 300_000, base, 10_000)).toEqual({ lo: 180_000, hi: 430_000 });
    expect(canZoomIn({ lo: 0, hi: 200_000 }, 10_000)).toBe(false);
    expect(canZoomIn({ lo: 0, hi: 210_000 }, 10_000)).toBe(true);
  });
});
