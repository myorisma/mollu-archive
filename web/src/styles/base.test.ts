import { describe, expect, it } from 'vitest';
import { onlyRule } from '../testing/styleRules';

// direction.md 3.3, 3.4: six steps of type and two weights, and a slant only where it is
// asked for.
describe('the type', () => {
  it('gives controls the text tracking too', () => {
    // `font: inherit` leaves letter-spacing out, and the browser sets it to normal on controls: a
    // typed value would draw at 0, not at the body's step (direction.md 3.3).
    expect(onlyRule('button, input').get('letter-spacing')).toBe('inherit');
  });
});

describe('the links (direction.md 51.2b)', () => {
  it('have no underline and turn --link-hover under the pointer', () => {
    expect(onlyRule('a').get('text-decoration')).toBe('none');
    expect(onlyRule('a:hover').get('color')).toBe('var(--link-hover)');
  });

  it('draw the external-link icon at the text size, 4px before the words', () => {
    const icon = onlyRule('.external-icon');
    expect(['width', 'height', 'margin-inline-end'].map((n) => icon.get(n))).toEqual([
      '1em',
      '1em',
      '4px',
    ]);
  });
});
