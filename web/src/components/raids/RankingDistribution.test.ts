import { describe, expect, it } from 'vitest';
import { nameWords, placeLabels } from './RankingDistribution';

describe('the labels of 플래티넘 구간', () => {
  it('places the cut first, ending at its line when it stands near the right end', () => {
    // A narrow plot 300 wide with the cut 10px from its right end: neither start nor middle fits.
    const placed = placeLabels(
      [
        { x: 290, text: '3,937만', cut: true },
        { x: 270, text: '점수 →', word: true },
      ],
      8,
      300,
      true,
    );
    expect(placed[0]).toMatchObject({ text: '3,937만', anchor: 'end' });
  });
});

const span = (x: number, w: number, name: string) => ({
  x,
  w,
  part: { lo: 0, hi: 1, counts: [1], trimmed: false, name, runs: 20_247 },
});

describe('the difficulty names', () => {
  it('keeps 「이하」 on a folded part at 56px unless it runs into the next name', () => {
    const clear = nameWords([span(6, 56, 'INSANE 이하'), span(86, 228, 'TORMENT')], 320);
    expect(clear.map((each) => each.word)).toEqual(['INSANE 이하', 'TORMENT']);
    const close = nameWords([span(6, 56, 'INSANE 이하'), span(70, 40, 'TORMENT')], 320);
    expect(close.map((each) => each.word)).toEqual(['INSANE', 'TORMENT']);
  });
});
