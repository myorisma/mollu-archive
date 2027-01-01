import { describe, expect, it } from 'vitest';
import { battleGrowth } from './homeGrowth';

describe('battleGrowth (71.2)', () => {
  it('shares the extra height by three card rows, whole pixels, at most 48px', () => {
    expect(battleGrowth(1000, 845)).toBe(48);
    expect(battleGrowth(1000, 900)).toBe(33);
    expect(battleGrowth(1000, 1000)).toBe(0);
    // A short right stack: nothing changes.
    expect(battleGrowth(700, 900)).toBe(0);
  });
});
