import { describe, expect, it } from 'vitest';
import { contrast, onlyRule, tokens } from '../testing/styleRules';

describe('the frame, the home and 제안/문의 after the 2026-12-24 drift pass', () => {
  it('draws the toast glyph in --paper, 3:1 or more on both discs in both themes (H6)', () => {
    expect(onlyRule('.toast-mark::before').get('background-color')).toBe('var(--paper)');
    for (const theme of ['light', 'dark'] as const) {
      const values = tokens(theme);
      for (const disc of ['--link', '--error']) {
        const ratio = contrast(values.get('--paper') ?? '', values.get(disc) ?? '');
        expect(ratio, `${theme} ${disc}`).toBeGreaterThanOrEqual(3);
      }
    }
  });
});
