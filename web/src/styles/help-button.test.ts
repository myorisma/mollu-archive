import { describe, expect, it } from 'vitest';
import { onlyRule, RULES } from '../testing/styleRules';

describe('the shared help button (2026-12-22, direction A "버튼 판")', () => {
  it('is a 44px target that keeps its row, a slanted 30 by 28 plate, blue while open', () => {
    const button = onlyRule('.help-button');
    expect([button.get('width'), button.get('height'), button.get('margin-block')]).toEqual([
      '44px',
      '44px',
      '-6px',
    ]);
    const face = onlyRule('.help-button-face');
    expect([face.get('width'), face.get('height')]).toEqual(['30px', '28px']);
    expect(onlyRule('.help-button-face::before, .help-button-face::after').get('transform')).toBe(
      'skewx(-10deg)',
    );
    expect(
      onlyRule('.help-button[aria-expanded="true"] .help-button-face::before').get('background'),
    ).toContain('#6fddff');
    // The plate stays light in dark, so the hover ring is its fixed ink, not the theme's --link.
    const hover = onlyRule('.help-button:hover .help-button-face::before').get('box-shadow');
    expect(hover).not.toContain('var(--link)');
    expect(hover).toContain('var(--sub-ink)');
    // The retired 20px plate (size s) is gone (direction.md 70).
    expect(
      RULES.some(
        (rule) => rule.selector.includes('.is-s') && rule.selector.includes('help-button'),
      ),
    ).toBe(false);
  });

  it('draws inline help as a thin 20px circle in a 28px target, 44px under a 40rem window (70)', () => {
    const inline = onlyRule('.help-button.is-inline');
    expect([inline.get('width'), inline.get('height'), inline.get('margin-block')]).toEqual([
      '28px',
      '28px',
      '-4px',
    ]);
    const phone = onlyRule('.help-button.is-inline', ['@media (width < 40rem)']);
    expect([
      phone.get('width'),
      phone.get('height'),
      phone.get('margin-block'),
      phone.get('margin-inline'),
    ]).toEqual(['44px', '44px', '-12px', '-8px']);
    const face = onlyRule('.help-button.is-inline .help-button-face');
    expect([face.get('width'), face.get('height'), face.get('border-radius')]).toEqual([
      '20px',
      '20px',
      '50%',
    ]);
    expect(face.get('box-shadow')).toBe('inset 0 0 0 1.5px currentcolor');
    // No plate, facet or foot in any state.
    expect(
      onlyRule(
        '.help-button.is-inline .help-button-face::before, .help-button.is-inline .help-button-face::after',
      ).get('content'),
    ).toBe('none');
    expect(
      onlyRule('.help-button.is-inline[aria-expanded="true"] .help-button-face').get('background'),
    ).toBe('color-mix(in srgb, var(--link) 14%, transparent)');
  });
});
