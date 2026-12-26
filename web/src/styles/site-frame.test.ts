import { describe, expect, it } from 'vitest';
import { onlyRule, tokens } from '../testing/styleRules';

// direction.md 2.1, 2.2, 5.1 (2026-11-27): the header is the page's paper in both themes, with a
// sky line under it. On sky the logo was lost, so the band must not drift back to it.
describe('the top bar (direction.md 31.3)', () => {
  it.each(['light', 'dark'] as const)('%s: is paper, with a sky line', (theme) => {
    const values = tokens(theme);
    expect(values.get('--band')).toBe(values.get('--paper'));
    expect(values.get('--band-hover')).toBe(values.get('--fog'));
    expect(values.get('--on-band')).toBe(values.get('--ink'));
    expect(values.get('--focus-on-band')).toBe(values.get('--focus'));
    expect(values.get('--band-edge')).toBe(values.get('--sky'));
  });

  it('draws the line as the 4px bottom edge of the bar', () => {
    expect(onlyRule('.frame-bar').get('border-block-end')).toBe('4px solid var(--band-edge)');
  });
});

describe('the sidebar "{이름} 선생님" (direction.md 5.1, 5.1a)', () => {
  it('stays on one line in the foot, with an ellipsis and a 12px step from 14 letters (31.4)', () => {
    const name = onlyRule('.frame-account .account-name');
    expect(name.get('white-space')).toBe('nowrap');
    expect(name.get('overflow-wrap')).toBe('normal');
    expect(name.get('min-width')).toBe('0');
    expect(name.get('overflow')).toBe('hidden');
    expect(name.get('text-overflow')).toBe('ellipsis');
    expect(onlyRule('.frame-account .account-name.is-long').get('font-size')).toBe(
      'var(--size-2xs)',
    );
  });
});

describe('the frame, the home and 제안/문의 after the 2026-12-24 drift pass', () => {
  it('leaves 3.5rem of scrim beside the drawer at every width (F6)', () => {
    expect(onlyRule('.frame-drawer-dialog').get('width')).toBe('min(100% - 3.5rem, 22.5rem)');
  });
});

describe("the drawer's current item in forced colors", () => {
  const forced = ['@media (forced-colors: active)'];
  const item = '.frame-drawer.panel .frame-nav a[aria-current="page"]';

  it('is the Highlight plate, with its icon and words HighlightText', () => {
    expect([...onlyRule(item, forced)]).toEqual([
      ['forced-color-adjust', 'none'],
      ['color', 'highlighttext'],
    ]);
    expect([...onlyRule(`${item}::before`, forced)]).toEqual([
      ['border-color', 'highlight'],
      ['background', 'highlight'],
      ['box-shadow', 'none'],
    ]);
    expect(onlyRule(`${item} .frame-nav-icon`, forced).get('color')).toBe('highlighttext');
  });

  it('keeps the focus ring CanvasText, and the beta tag and badge CanvasText on Canvas', () => {
    const ring = `${item}:focus-visible, ${item}:focus-visible::before`;
    expect(onlyRule(ring, forced).get('outline-color')).toBe('canvastext');
    const tags = onlyRule(`${item} :is(.plate-tag, .nav-badge)`, forced);
    expect([tags.get('background'), tags.get('color')]).toEqual(['canvas', 'canvastext']);
  });
});

// direction.md 31.1 "Account place, one height" and "More below, more above".
describe('the sidebar account place and the menu list cue', () => {
  const wide = ['@media (width >= 64rem)'];

  it("keeps the plate's height, two rows' when remembered, an icon's in the rail", () => {
    expect(onlyRule('.frame-account-place').get('min-height')).toBe('2.9375rem');
    expect(onlyRule('.frame-account-place[data-rows="2"]').get('min-height')).toBe('4.375rem');
    expect(
      onlyRule('.frame-side[data-collapsed] .frame-account-place', wide).get('min-height'),
    ).toBe('2.75rem');
  });
});
