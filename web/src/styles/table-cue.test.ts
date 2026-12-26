import { describe, expect, it } from 'vitest';
import { onlyRule } from '../testing/styleRules';

describe('the 성장 표 cells (direction.md 5.8 "성장 표")', () => {
  it('keep a line at both sides in forced colors, which drop the shades and the shadow lines', () => {
    const forced = ['@media (forced-colors: active)'];
    const start = onlyRule('.table-cue:is(.has-start, .has-end)::before', forced);
    expect(start.get('border-left')).toBe('2px solid var(--line-strong)');
    expect(start.get('left')).toBe('calc(var(--edge) - 2px)');
    expect(start.get('background')).toBe('none');
    expect(onlyRule('.table-cue.has-end::after', forced)).toEqual(
      new Map([['background', 'none']]),
    );
  });
});
