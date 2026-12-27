import { describe, expect, it } from 'vitest';
import { onlyRule, RULES } from '../testing/styleRules';

describe('the frame, the home and 제안/문의 after the 2026-12-24 drift pass', () => {
  it('places the rail name label 8px past the 72px rail, never over it (I2)', () => {
    const at = RULES.filter((rule) =>
      rule.selector.endsWith('> :is(.frame-word, .rail-tip, .theme-toggle-label)'),
    ).flatMap((rule) => rule.declarations.get('inset-inline-start') ?? []);
    expect(at).toEqual(['calc(4.5rem + 8px)']);
  });
});

// direction.md 31.1 "Account place, one height" and "More below, more above".
describe('the sidebar account place and the menu list cue', () => {
  const wide = ['@media (width >= 64rem)'];
  const forced = [...wide, '@media (forced-colors: active)'];
  const scroll = '.frame-side:not([data-collapsed]) .frame-nav-scroll';

  it('draws the cue over the rows, lets presses through, and keeps the line in forced colors', () => {
    const both = `${scroll}.has-start::before, ${scroll}.has-end::after`;
    expect(onlyRule(both, wide).get('pointer-events')).toBe('none');
    expect(onlyRule(both, wide).get('height')).toBe('1rem');
    expect(onlyRule(`${scroll}.has-start::before`, wide).get('border-top')).toBe(
      '2px solid var(--line-strong)',
    );
    expect(onlyRule(`${scroll}.has-end::after`, wide).get('border-bottom')).toBe(
      '2px solid var(--line-strong)',
    );
    expect([...onlyRule(both, forced)]).toEqual([['background', 'none']]);
  });

  it('scrolls the whole open sidebar, its foot at the end, where its parts do not fit', () => {
    expect(onlyRule('.site-frame > .frame-side', wide).get('overflow-y')).toBe('auto');
    expect(onlyRule('.frame-side .frame-foot', wide).has('position')).toBe(false);
    expect(onlyRule('.site-frame > .frame-side', wide).get('scrollbar-width')).toBe('thin');
    // On the sidebar, not its list: the wheel goes on from the list's end to the sidebar.
    expect(
      onlyRule('.site-frame > .frame-side:not([data-collapsed])', wide).get('overscroll-behavior'),
    ).toBe('contain');
    expect(
      onlyRule('.frame-side:not([data-collapsed]) .frame-nav-list', wide).has(
        'overscroll-behavior',
      ),
    ).toBe(false);
    // In px: a percentage basis would count the whole list into the menu's height.
    expect(onlyRule(scroll, wide).get('flex')).toBe('1 1 0px');
    expect(onlyRule(scroll, wide).get('min-height')).toBe('calc(6rem + 8px)');
    // The rail scrolls by the same rule, its foot at the end too (31.2).
    const rail = onlyRule('.site-frame > .frame-side[data-collapsed]', wide);
    expect(rail.has('overflow')).toBe(false);
    expect(rail.has('overflow-y')).toBe(false);
    expect(onlyRule('.frame-side[data-collapsed] .frame-foot', wide).has('position')).toBe(false);
  });

  it('keeps a row the focus scrolls to clear of the cue', () => {
    expect(
      onlyRule('.frame-side:not([data-collapsed]) .frame-nav-list', wide).get(
        'scroll-padding-block',
      ),
    ).toBe('1rem');
  });

  it('gives the list a thin scroll bar, so that it takes less of the rows', () => {
    expect(
      onlyRule('.frame-side:not([data-collapsed]) .frame-nav-list', wide).get('scrollbar-width'),
    ).toBe('thin');
  });
});

describe("the rail flyout's hover ground", () => {
  it('leaves the current item its sky plate', () => {
    const item = '.frame-side[data-collapsed] .frame-nav-group > ul a:not([aria-current="page"])';
    const rule = onlyRule(`${item}:hover::before`, ['@media (width >= 64rem)']);
    expect(rule.get('background')).toBe('var(--fog)');
  });
});

describe('the sidebar and drawer panel in forced colors', () => {
  it('drops the drawn ground, light and dark, for the plain Canvas', () => {
    const roots = ':is(.frame-side, .frame-drawer).panel';
    const both = `${roots}, :root[data-theme="dark"] ${roots}`;
    const rule = onlyRule(both, ['@media (forced-colors: active)']);
    expect([...rule]).toEqual([['background-image', 'none']]);
    expect([...onlyRule('.frame-drawer.panel', ['@media (forced-colors: active)'])]).toEqual([
      ['border-inline-end', '1px solid canvastext'],
    ]);
  });
});

describe("the sidebar's current mark and edge in forced colors", () => {
  const forced = ['@media (width >= 64rem)', '@media (forced-colors: active)'];
  const item = '.frame-side.panel .frame-nav a[aria-current="page"]';
  const head = '.frame-side.panel[data-collapsed] .frame-nav-group[data-current] > .frame-nav-head';

  it("is the pressed toggle's Highlight plate, on the item and on the rail's group icon", () => {
    expect([...onlyRule(`${item}, ${head}`, forced)]).toEqual([
      ['forced-color-adjust', 'none'],
      ['color', 'highlighttext'],
    ]);
    const plates = `${item}::before, ${head}::before`;
    expect(onlyRule(plates, forced).get('background')).toBe('highlight');
  });

  it('keeps the beta tag and the badge CanvasText on Canvas', () => {
    const rule = onlyRule(`${item} :is(.plate-tag, .nav-badge)`, forced);
    expect([rule.get('background'), rule.get('color')]).toEqual(['canvas', 'canvastext']);
  });

  it('outlines every shown rail name label, CanvasText on Canvas', () => {
    const labels =
      '.frame-side.panel[data-collapsed] :not([data-open]) > [data-tip]:is(:hover, :focus-visible) > :is(.frame-word, .rail-tip, .theme-toggle-label)';
    expect([...onlyRule(labels, forced)]).toEqual([
      ['border', '1px solid canvastext'],
      ['background', 'canvas'],
      ['color', 'canvastext'],
    ]);
  });

  it('draws the edge the lost shadow drew, inside the width of the sidebar', () => {
    expect([...onlyRule('.frame-side.panel', forced)]).toEqual([
      ['border-inline-end', '1px solid canvastext'],
    ]);
    expect(onlyRule('.site-frame > .frame-side', [forced[0] ?? '']).get('box-sizing')).toBe(
      'border-box',
    );
  });
});
