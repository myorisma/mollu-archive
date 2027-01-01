import { describe, expect, it } from 'vitest';
import { type Curve, scoreAt } from '../../rankingCurve';
import { nameBaseline } from './RankingGraph';

// Made-up curves on a made-up scale: 40,000,000 at y 60, 0 at y 260; the plot from y 30 to 234.
const y = (score: number) => 260 - score / 200_000;
const [TOP, FLOOR] = [30, 234];

describe('a difficulty name on 전체', () => {
  it('stands 7px over the highest point under the whole word, not over its middle', () => {
    const sloped: Curve = [
      [1, 40_000_000],
      [1_000, 30_000_000],
      [3_000, 10_000_000],
    ];
    const baseline = nameBaseline(sloped, { from: 500, to: 2_000 }, y, TOP, FLOOR);
    expect(baseline).toEqual({ y: y(scoreAt(sloped, 500)) - 7, inside: false });
    expect(baseline?.y).toBeLessThan(y(scoreAt(sloped, 1_250)) - 7);
  });

  it('goes inside the fill under the top step of a raid without LUNATIC, 16px under its lowest point', () => {
    // TORMENT on top, near the axis's top (1.06 × 1위): no room over the line under the rank row.
    const flat: Curve = [
      [1, 52_000_000],
      [20_000, 51_000_000],
      [30_000, 30_000_000],
    ];
    expect(nameBaseline(flat, { from: 1, to: 20_000 }, y, TOP, FLOOR)).toEqual({
      y: y(51_000_000) + 16,
      inside: true,
    });
  });

  it('is left out with room neither over the line nor inside the fill above the foot', () => {
    const steep: Curve = [
      [1, 52_000_000],
      [10, 0],
    ];
    expect(nameBaseline(steep, { from: 1, to: 10 }, y, TOP, FLOOR)).toBeNull();
  });
});
