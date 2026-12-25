import { describe, expect, it } from 'vitest';
import { onlyRule } from '../testing/styleRules';

describe('the 성장 표 cells (direction.md 5.8 "성장 표")', () => {
  it('hide the empty "–" while a cell that takes typing has the focus, and only its color', () => {
    expect(onlyRule('.growth-input::placeholder').get('color')).toBe('var(--ink-muted)');
    const focused = onlyRule('.growth-input:not([readonly]):focus::placeholder');
    expect([...focused]).toEqual([['color', 'transparent']]);
  });

  it('scroll a focused cell clear of the sticky columns, as wide as measured, and of the shade', () => {
    expect(onlyRule('.table-cue > [role="group"]').get('scroll-padding-inline')).toBe(
      'var(--edge) 1rem',
    );
    expect(onlyRule('.table-cue.has-start::before').get('left')).toBe('var(--edge)');
    const scroller = onlyRule('.growth-scroll');
    expect(scroller.get('--growth-perfect')).toBe(
      'calc(var(--growth-switch) + 2 * var(--space-2) + 1px)',
    );
    const perfect = onlyRule('.growth-table .growth-perfect-cell');
    expect(perfect.get('left')).toBe('var(--growth-who)');
    expect(perfect.get('width')).toBe('var(--growth-perfect)');
    expect(onlyRule('.growth-table .growth-who').get('width')).toBe('var(--growth-who)');
    expect(onlyRule('.growth-switch').get('width')).toBe('var(--growth-switch)');
  });

  // direction.md 32.2: the student's name never wraps and the column keeps its width.
  it('keeps each line of a student name on one line, in the column widths it had', () => {
    expect(onlyRule('.growth-table .growth-who').get('white-space')).toBe('nowrap');
    expect(onlyRule('.growth-scroll').get('--growth-who')).toBe('10rem');
    expect(onlyRule('.growth-scroll', ['@media (width < 48rem)']).get('--growth-who')).toBe(
      '8.5rem',
    );
    expect(onlyRule('.growth-who-in').get('min-height')).toBe('2.75rem');
    expect(onlyRule('.growth-name').get('min-width')).toBe('0');
    const line = onlyRule('.growth-name-base, .growth-name-variant');
    expect(line.get('white-space')).toBe('nowrap');
    expect(line.get('overflow')).toBe('hidden');
    expect(line.get('text-overflow')).toBe('ellipsis');
    expect(line.get('min-width')).toBe('0');
  });

  it('sets line 1 at 16px Bold, 14px when long, line 2 at 12px Medium muted', () => {
    expect(onlyRule('.growth-who-in').get('font-size')).toBe('var(--size-sm)');
    expect(onlyRule('.growth-who-in').get('font-weight')).toBe('700');
    expect(onlyRule('.growth-name-base.is-long').get('font-size')).toBe('var(--size-xs)');
    const variant = onlyRule('.growth-name-variant');
    expect(variant.get('font-size')).toBe('var(--size-2xs)');
    expect(variant.get('font-weight')).toBe('500');
    expect(variant.get('color')).toBe('var(--ink-muted)');
  });

  it('draws the 조력자 badge 16 by 18px', () => {
    const badge = onlyRule('.growth-assist');
    expect(badge.get('width')).toBe('16px');
    expect(badge.get('height')).toBe('18px');
    expect(badge.get('flex')).toBe('none');
  });
});
