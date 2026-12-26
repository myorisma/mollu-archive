import { describe, expect, it } from 'vitest';
import { onlyRule } from '../testing/styleRules';

describe('the detail tabs on the one control height (direction.md 96)', () => {
  it('draw 44px tall with 16px words and the selected line as an inset shadow', () => {
    const tab = onlyRule('.sd-tab');
    expect([tab.get('height'), tab.get('font-size'), tab.get('line-height')]).toEqual([
      'var(--control-hit)',
      'var(--size-sm)',
      '1.25rem',
    ]);
    expect(tab.get('border-bottom')).toBeUndefined();
    expect(onlyRule('.sd-tab[aria-selected="true"]').get('box-shadow')).toBe(
      'inset 0 -3px 0 var(--ink)',
    );
  });
});

describe('the student screens after the design audit of 2026-12-24', () => {
  it('marks the costume shown now with --sun and its 2px --sun-edge, not sky (G9)', () => {
    const current = onlyRule('.sd-costume.is-current');
    expect([current.get('border-color'), current.get('outline')]).toEqual([
      'var(--sun-edge)',
      '3px solid var(--sun)',
    ]);
  });
});
