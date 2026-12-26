import { describe, expect, it } from 'vitest';
import { onlyRule } from '../testing/styleRules';

describe('the like heart and its count (direction.md 3.4, 5.9, 5.10)', () => {
  it('give the count a line as tall as the 16px heart, so their middles meet', () => {
    const heart = onlyRule('.like-heart');
    expect([heart.get('width'), heart.get('height')]).toEqual(['16px', '16px']);
    for (const selector of ['.react-button', '.mine-likes']) {
      const mark = onlyRule(selector);
      expect(mark.get('display')).toBe('inline-flex');
      expect(mark.get('align-items')).toBe('center');
      expect(mark.get('line-height')).toBe('16px');
    }
  });

  it('keep the heart picture in the middle of its own box', () => {
    const heart = onlyRule('.like-heart');
    expect(heart.get('background-position')).toBe('center');
    expect(heart.get('background-size')).toBe('contain');
    expect(heart.has('top')).toBe(false);
  });
});

describe("the read row's plates (direction.md 5.10c)", () => {
  it("draws the player's 영상 닫기 small enough for the bar, smaller in the dock", () => {
    const close = onlyRule('.video-bar .ig-sub.is-compact');
    expect(
      ['gap', 'min-width', 'padding', 'font-size'].map((property) => close.get(property)),
    ).toEqual(['4px', '0', '0 0.875rem', 'var(--size-xs)']);
    const docked = onlyRule('.read-player.is-dock .ig-sub.is-compact', ['@media (width < 40rem)']);
    expect(docked.get('padding')).toBe('0 0.625rem');
    const mark = onlyRule('.video-bar .ig-sub > span', ['@media (width < 22.5rem)']);
    expect(mark.get('display')).toBe('none');
  });
});
