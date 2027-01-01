import { describe, expect, it } from 'vitest';
import { onlyRule } from '../testing/styleRules';

// The name links (68.4, rules 2): painted over the picture above them, so the 2px ring 2px out is
// whole on every side.
describe('the student name links', () => {
  it('give the 편성 card name a press area of 44px both ways, centred on the name', () => {
    const area = onlyRule('.fcard-name-link::after');
    expect(area.get('width')).toBe('max(100%, 44px)');
    expect(area.get('height')).toBe('max(100%, 44px)');
    expect(area.get('left')).toBe('50%');
    expect(area.get('transform')).toBe('translatex(-50%)');
  });

  it('stack over the picture', () => {
    for (const selector of ['.fcard-name-link', '.mys-card-name']) {
      const rule = onlyRule(selector);
      expect(rule.get('position'), selector).toBe('relative');
      expect(rule.get('z-index'), selector).toBe('1');
    }
  });
});
