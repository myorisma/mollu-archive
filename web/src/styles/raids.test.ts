import { describe, expect, it } from 'vitest';
import { onlyRule } from '../testing/styleRules';

describe('the design follow-ups of 2026-12-24', () => {
  it("puts a raid card's links at its foot, the hero's right under its facts (after PR 455)", () => {
    const row = onlyRule('.raid-row');
    expect([row.get('display'), row.get('flex-direction')]).toEqual(['flex', 'column']);
    expect(onlyRule('.raid-actions').get('margin')).toBe('auto 0 0 -12px');
    expect(
      onlyRule('.raid-list.is-single > .raid-row > .raid-actions', [
        '@container raids (inline-size >= 68rem)',
      ]).get('margin-top'),
    ).toBe('0');
  });

  it("lays the boss page's dated list out as a grid from 46.125rem, at design's column minimums (PR 504)", () => {
    const grid = onlyRule('.raid-dated-head, .raid-dated-row', [
      '@container seasons (inline-size >= 46.125rem)',
    ]);
    expect([grid.get('display'), grid.get('grid-template-columns')]).toEqual([
      'grid',
      '8.5rem 4.5rem 6rem minmax(12rem, 1fr) minmax(14.25rem, 1.15fr)',
    ]);
  });
});

describe('the phone toggles', () => {
  it('keeps 12px beside each word, at its own width, on /raids and the boss page', () => {
    const phone = ['@media (width < 40rem)'];
    const plate = onlyRule(
      '.raid-filters .segments.is-plate, .raid-seasons .segments.is-plate',
      phone,
    );
    expect(plate.get('display')).toBe('inline-flex');
    const part = onlyRule(
      '.raid-filters .segments.is-plate > .segment, .raid-seasons .segments.is-plate > .segment',
      phone,
    );
    expect(part.get('padding-inline')).toBe('var(--space-3)');
  });
});
