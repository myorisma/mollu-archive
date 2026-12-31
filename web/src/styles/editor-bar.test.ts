import { describe, expect, it } from 'vitest';
import { onlyRule } from '../testing/styleRules';

// direction.md 3.5: with the font's metric overrides the old per-place nudges are gone, and the
// values measured again in PR 130 stay put. A nudge coming back would set the text off again.
describe('text centring without nudges (direction.md 3.5)', () => {
  it('gives the 24px editor title its 2px at the bottom (rule 4)', () => {
    expect(onlyRule('.editor-title-input').get('padding')).toBe('0 0.75rem 2px');
  });
});

describe('the panel of a save that did not go through', () => {
  // WebKit scrolls the focused 다시 불러오기 to the very top: without the margin it and the panel's
  // words are behind the sticky bar, and Enter drops the edits unseen (e2e/editor.spec.ts).
  it('stops the scroll under the sticky bar, with room for the words above the focused button', () => {
    expect(onlyRule('.editor-panel').get('scroll-margin-top')).toBe('5.5rem');
    expect(onlyRule('.editor-panel [data-focus]').get('scroll-margin-top')).toBe('14rem');
  });
});

describe('the editor drift fixes of 2026-12-24 (rules.md §2-§5, §9)', () => {
  it('gives the small editor buttons a 44px press area out of the flow (G4)', () => {
    for (const [selector, drawn, inset] of [
      ['.lock-chip-go', '1.5rem', '-11px 0'],
      ['.editor-state .problems', '1.5rem', '-10px 0'],
    ] as const) {
      const button = onlyRule(selector);
      expect(button.get('min-height') ?? button.get('height')).toBe(drawn);
      const area = onlyRule(`${selector}::after`);
      expect(area.get('position')).toBe('absolute');
      expect(area.get('inset')).toBe(inset);
    }
  });

  // The card's 그림 is the in-game plate since 2026-12-28 (32.10): the 44px box is the button itself,
  // its 28px plate drawn inside by the family's inset.
  it("gives the read card's 그림 a 44px box around its 28px plate", () => {
    const button = onlyRule('.tactic-card > .card-picture.ig-sub');
    expect(button.get('height')).toBe('2.75rem');
    expect(button.get('--plate-inset')).toBe('8px');
    expect(button.get('top')).toBe('-6px');
  });
});
