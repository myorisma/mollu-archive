import { describe, expect, it } from 'vitest';
import { onlyRule, tokens } from '../testing/styleRules';

// The shared tag's tones (direction.md 69): 한정 pink, 통상 blue, the yellow 페스 with its brown word.
describe('the shared tag tones', () => {
  it('draws the banner kind rims of the record card from the kind colours (63.4)', () => {
    expect(tokens('light').get('--rim-regular-top')).toBe('color-mix(in srgb, #1a72c9 55%, #fff)');
    expect(tokens('dark').get('--rim-regular-top')).toBe('color-mix(in srgb, #1a72c9 85%, #fff)');
    expect(tokens('light').get('--rim-limited-foot')).toBe('color-mix(in srgb, #c8346f 80%, #000)');
    expect(tokens('dark').get('--rim-archive-foot')).toBe('color-mix(in srgb, #8a4fb0 60%, #000)');
    expect(tokens('light').get('--rim-fes-top')).toBe('#fff3b0');
    expect(tokens('dark').get('--rim-fes-foot')).toBe('#b38c00');
    expect(
      onlyRule(
        '.portrait:is(.is-rim-regular, .is-rim-limited, .is-rim-fes, .is-rim-archive) .portrait-frame',
      ).get('inset'),
    ).toBe('3px');
  });

  // 101 B: on a rimmed portrait the band sits 3px inside the rim, so the rim shows on all four sides.
  it('keeps the band of a rimmed portrait 3px inside its rim (101)', () => {
    expect(onlyRule('.portrait.is-rim-limited').get('--rim-top')).toBe('var(--rim-limited-top)');
    const band = onlyRule(
      '.portrait:is(.is-rim-regular, .is-rim-limited, .is-rim-fes, .is-rim-archive) .portrait-badge',
    );
    expect([band.get('left'), band.get('right'), band.get('bottom')]).toEqual([
      '3px',
      '3px',
      'calc(5px + 2 * 1.25 * var(--size-2xs) + 3px)',
    ]);
  });
});

describe('the portrait link (68.4)', () => {
  it('keeps its words in their own colours on hover, only the name turning --link-hover', () => {
    expect(onlyRule('.portrait-link:hover').get('color')).toBe('inherit');
    expect(onlyRule('.portrait-link:hover .portrait-base').get('color')).toBe('var(--link-hover)');
  });
});
