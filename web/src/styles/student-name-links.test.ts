import { describe, expect, it } from 'vitest';
import { onlyRule } from '../testing/styleRules';

// The name links (68.4, rules 2): painted over the picture above them, so the 2px ring 2px out is
// whole on every side.
describe('the student name links', () => {
  it('stack over the picture', () => {
    for (const selector of ['.fcard-name-link', '.mys-card-name']) {
      const rule = onlyRule(selector);
      expect(rule.get('position'), selector).toBe('relative');
      expect(rule.get('z-index'), selector).toBe('1');
    }
  });
});
