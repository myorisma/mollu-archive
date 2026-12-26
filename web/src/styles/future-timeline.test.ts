import { describe, expect, it } from 'vitest';
import { onlyRule } from '../testing/styleRules';

describe('the 미래시 kind colour', () => {
  it('builds a lane from its sub-rows: the lane and the bar (43.5 item 5)', () => {
    expect(onlyRule('.future-lane').get('height')).toBe('calc(var(--rows) * 1.75rem)');
    const bar = onlyRule('.future-bar');
    expect(bar.get('top')).toBe('calc(var(--row) * 1.75rem + 3px)');
    expect(bar.get('height')).toBe('calc(1.75rem - 6px)');
    expect(onlyRule('.future-lane-name').get('line-height')).toBe('1.75rem');
    // No padding on the bar: it would floor the width of a one-day bar and cover its neighbour.
    expect(bar.has('padding')).toBe(false);
    // clip, not hidden: a scroll container would hold its label's sticky to the bar.
    expect(bar.get('overflow')).toBe('clip');
    const label = onlyRule('.future-bar-label');
    expect([label.get('position'), label.get('left'), label.get('padding-left')]).toEqual([
      'sticky',
      'var(--lane-name)',
      '4px',
    ]);
  });

  it('lays the 8 weeks at least 5.5rem each past the 5rem names, so it scrolls only when narrow', () => {
    // 5rem: "총력전·대결전" (70px) on one line (2026-12-22).
    expect(onlyRule('.future-htl').get('--lane-name')).toBe('5rem');
    expect(onlyRule('.future-htl').get('--week')).toBe(
      'max(5.5rem, (100cqi - var(--lane-name)) / 8)',
    );
    expect(onlyRule('.future-htl').get('overflow-x')).toBe('auto');
    expect(onlyRule('.future-weeks').get('width')).toBe('calc(var(--lane-name) + 8 * var(--week))');
    expect(onlyRule('.future-timeline').get('container-type')).toBe('inline-size');
  });
});
