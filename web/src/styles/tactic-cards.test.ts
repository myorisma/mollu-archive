import { describe, expect, it } from 'vitest';
import { onlyRule } from '../testing/styleRules';

// direction.md 2.1, 2.2, 4.2 "얼굴 둘레와 바탕", 5.8, 16 (2026-11-30): the faces' ground, their
// edge, and the palette that keeps their colors when it is off.
describe('the student faces', () => {
  it('sit on the ground inside a 2px --line-strong edge, as round squares', () => {
    const faces = onlyRule(
      '.student-face, .student-chip-image, .pal-face, .spec-face, ' +
        '.picker-row-face, .picker-picked-face',
    );
    expect(faces.get('border')).toBe('2px solid var(--line-strong)');
    expect(faces.get('background')).toBe('var(--face-ground)');
    expect(faces.get('border-radius')).toBe('6px');
    // A block's 44px tile is 8px round.
    const tile = onlyRule('.student-figure-44 .student-face');
    expect([tile.get('width'), tile.get('border-radius')]).toEqual(['2.75rem', 'var(--radius-m)']);
  });
});

describe('the framed plate (direction.md 4.2 "Frame spacing")', () => {
  it('is a 44px plate: no padding but 6px at the right, no border, an inset 1.5px line on fog', () => {
    const plate = onlyRule('.block.is-framed');
    expect(plate.get('padding')).toBe('0 6px 0 0');
    expect(plate.get('border')).toBe('0');
    expect(plate.get('background')).toBe('var(--fog)');
    expect(plate.get('border-radius')).toBe('var(--radius-m)');
    expect(plate.get('box-shadow')).toBe('inset 0 0 0 1.5px var(--plate-line)');
    expect(plate.get('--block-edge')).toBe('0px');
    expect(plate.get('align-items')).toBe('center');
    expect(plate.get('gap')).toBe('0 var(--space-1)');
  });

  it('draws the pale plate with the same shape, only the line in --line', () => {
    const pale = onlyRule('.block.is-framed.is-pale');
    expect([...pale]).toEqual([['--plate-line', 'var(--line)']]);
  });

  it('in forced colors swaps the shadow for a CanvasText border, the face lying over its edge', () => {
    const forced = ['@media (forced-colors: active)'];
    const plate = onlyRule('.block.is-framed', forced);
    expect(plate.get('border')).toBe('1px solid canvastext');
    expect(plate.get('box-shadow')).toBe('none');
    expect(plate.get('background')).toBe('canvas');
    expect(plate.has('outline')).toBe(false);
    expect(onlyRule('.block.is-framed > .block-press > :first-child', forced).get('margin')).toBe(
      '-1px 0 -1px -1px',
    );
  });
});

describe('the label tabs (direction.md 4.2 "Label tabs")', () => {
  it('takes the kind fill away in forced colors, as from the paper tabs', () => {
    // As specific as .label-tab.is-basic and .is-copy, and later, so it wins over their fill.
    const forced = onlyRule('.label-tab, .label-tab.is-basic, .label-tab.is-copy', [
      '@media (forced-colors: active)',
    ]);
    expect([forced.get('background'), forced.get('color')]).toEqual(['canvas', 'canvastext']);
  });
});
