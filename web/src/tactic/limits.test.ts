import { describe, expect, it } from 'vitest';
import { TACTIC_LIMITS, textLength } from './limits';

describe('limits', () => {
  it('counts code points, as the server does', () => {
    expect(textLength('가나')).toBe(2);
    expect(textLength('😀')).toBe(1);
    expect('😀'.length).toBe(2);
  });

  it('keeps the first start skills in hand within the start order', () => {
    expect(TACTIC_LIMITS.START_SKILLS_IN_HAND).toBeLessThan(TACTIC_LIMITS.START_SKILLS);
  });
});
