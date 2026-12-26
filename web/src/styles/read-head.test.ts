import { describe, expect, it } from 'vitest';
import { onlyRule } from '../testing/styleRules';

describe("the read row's plates (direction.md 5.10c)", () => {
  it('draws the two plates small enough for one line', () => {
    const words = onlyRule('.read-utilities :is(.ig-sub.is-compact, .text-action)');
    expect([words.get('gap'), words.get('font-size')]).toEqual(['6px', 'var(--size-xs)']);
    const plate = onlyRule('.read-utilities .ig-sub.is-compact');
    expect([plate.get('min-width'), plate.get('padding')]).toEqual(['0', '0 0.875rem']);
    // The row's own gap (--space-1) and this: 8px between the two.
    expect(onlyRule('.read-utilities .ig-sub + .ig-sub').get('margin-left')).toBe('var(--space-1)');
    const gone = (selector: string, media: string) => onlyRule(selector, [media]).get('display');
    expect(gone('.read-utilities .popup-button', '@media (width < 32rem)')).toBe('none');
    expect(gone('.read-utilities .ig-sub .tool-icon', '@media (width < 22.5rem)')).toBe('none');
  });
});
