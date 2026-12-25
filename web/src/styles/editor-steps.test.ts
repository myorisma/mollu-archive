import { describe, expect, it } from 'vitest';
import { onlyRule, RULES } from '../testing/styleRules';

describe('the editor card side layout (direction.md 37.2, 37.4)', () => {
  it('takes the cap off the steps box and makes the list an inline-size container', () => {
    expect(onlyRule('.steps-box').has('max-width')).toBe(false);
    expect(
      RULES.find(
        (rule) => rule.selector === '.edit-steps' && rule.declarations.has('container'),
      )?.declarations.get('container'),
    ).toBe('steps / inline-size');
  });
});

describe('the editor card band beside the corner tools (T2, T6)', () => {
  it('measures its room from the whole card, closed cards too', () => {
    // A shrink-to-fit button would give the band a percentage of itself, and cut it to nothing.
    expect(onlyRule('.edit-steps .card-toggle').get('width')).toBe('100%');
    expect(
      onlyRule('.edit-steps .tactic-card:not(.is-editing) .timing-band').get('max-width'),
    ).toBe('calc(100% + 2 * var(--space-4) - 40px)');
  });
});

describe('the disabled policy (direction.md 51.4)', () => {
  it('hides a move button at the first or the last place, its place kept, unless it has the focus', () => {
    const rule = onlyRule('.card-move-button[aria-disabled="true"]:not(:focus)');
    expect([rule.get('opacity'), rule.get('pointer-events')]).toEqual(['0', 'none']);
  });
});

describe('the editor drift fixes of 2026-12-24 (rules.md §2-§5, §9)', () => {
  it('keeps the 시점 value width off the read band, and puts it on the editor box only (B1, F1)', () => {
    // The read band's value (span.timing-value) stays as wide as its text.
    expect(
      RULES.filter((rule) => rule.selector === '.timing-value' && rule.declarations.has('width')),
    ).toEqual([]);
    expect(onlyRule('.timing-editor .timing-value-box').get('width')).toBe('7rem');
    // The steps list's clip belongs to the band's value, never to the editor's ig-field.
    expect(onlyRule('.edit-steps .timing-value').get('overflow')).toBe('hidden');
    expect(
      RULES.some(
        (rule) => rule.selector.includes('.timing-value-box') && rule.declarations.has('overflow'),
      ),
    ).toBe(false);
  });
});
