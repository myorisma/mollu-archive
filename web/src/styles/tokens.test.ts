import { describe, expect, it } from 'vitest';
import {
  ALL_RULES,
  contrast,
  FALLBACK,
  luminance,
  onlyRule,
  pick,
  ROOT,
  TYPES,
  tokens,
} from '../testing/styleRules';

// An @font-face block holds descriptors of a font file, not properties of an element: its
// font-weight and font-style say which face the file is, so the checks of the style rules below
// leave them out.
const FONT_FACES = ALL_RULES.filter((rule) => rule.selector === '@font-face');

// The content area's ground and the raised surfaces on it carry the page's text too (direction.md 51.1).
const PAGE_BACKGROUNDS = ['--paper', '--fog', '--mist', '--ground', '--surface'];

/** direction.md 2.3: text on its backgrounds needs 4.5:1, lines and focus rings 3:1. */
const PAIRS: { foreground: string; backgrounds: string[]; minimum: number }[] = [
  { foreground: '--ink', backgrounds: [...PAGE_BACKGROUNDS, '--error-panel'], minimum: 4.5 },
  { foreground: '--text', backgrounds: [...PAGE_BACKGROUNDS, '--error-panel'], minimum: 4.5 },
  { foreground: '--ink-deep', backgrounds: PAGE_BACKGROUNDS, minimum: 4.5 },
  // The form badge's number: --paper on --ink (direction.md 5.8 "폼 번호").
  { foreground: '--paper', backgrounds: ['--ink'], minimum: 4.5 },
  { foreground: '--ink-muted', backgrounds: PAGE_BACKGROUNDS, minimum: 4.5 },
  // On --mist too: the EX block of the read screen (step 7) puts its tag on it.
  { foreground: '--tag', backgrounds: [...PAGE_BACKGROUNDS, '--error-panel'], minimum: 4.5 },
  { foreground: '--link', backgrounds: PAGE_BACKGROUNDS, minimum: 4.5 },
  { foreground: '--link-hover', backgrounds: PAGE_BACKGROUNDS, minimum: 4.5 },
  {
    foreground: '--error',
    backgrounds: ['--paper', '--fog', '--error-panel', '--ground', '--surface'],
    minimum: 4.5,
  },
  // The menu items sit on --band-hover while the pointer is on them.
  { foreground: '--on-band', backgrounds: ['--band', '--band-hover'], minimum: 4.5 },
  // The selected party tab and the timing band (the sky band left the buttons, direction.md 30).
  { foreground: '--on-sky', backgrounds: ['--sky'], minimum: 4.5 },
  { foreground: '--on-sun', backgrounds: ['--sun'], minimum: 4.5 },
  // The 3안 sidebar panel (direction.md 31.4): words on every stop of its ground, on the white
  // plates and the foot strip; the current group's head word on the ground; a tile's word on its
  // hover ground. The triangle fields over the ground are checked by measurement in the docs.
  {
    foreground: '--ink',
    backgrounds: [
      '--panel-ground',
      '--panel-top',
      '--panel-bottom',
      '--panel-plate',
      '--panel-foot',
      '--tile-hover',
    ],
    minimum: 4.5,
  },
  {
    foreground: '--ink-muted',
    backgrounds: ['--panel-ground', '--panel-top', '--panel-bottom', '--panel-foot'],
    minimum: 4.5,
  },
  {
    foreground: '--panel-head-current',
    backgrounds: ['--panel-ground', '--panel-top', '--panel-bottom'],
    minimum: 4.5,
  },
  // The drawer's × on its plate and on its hover ground.
  { foreground: '--on-band', backgrounds: ['--panel-plate', '--panel-foot-line'], minimum: 3 },
  // The drawer's 로그아웃 word on its hover ground.
  { foreground: '--ink', backgrounds: ['--panel-foot-line'], minimum: 4.5 },
  // A tile's drawing (not a word) on its plate.
  { foreground: '--tile-icon', backgrounds: ['--panel-plate', '--tile-hover'], minimum: 3 },
  // The popup button's word on every stop of its plate, and the white secondary's on its own
  // (direction.md 5.2).
  {
    foreground: '--popup-ink',
    backgrounds: ['--popup-top', '--popup-bottom', '--popup-top-hover', '--popup-bottom-hover'],
    minimum: 4.5,
  },
  { foreground: '--sub-ink', backgrounds: ['--sub-plate'], minimum: 4.5 },
  { foreground: '--line-strong', backgrounds: PAGE_BACKGROUNDS, minimum: 3 },
  // A field's words, its placeholder and its bottom edge on its fill (direction.md 51.2).
  { foreground: '--ink', backgrounds: ['--field'], minimum: 4.5 },
  { foreground: '--ink-muted', backgrounds: ['--field'], minimum: 4.5 },
  { foreground: '--line-strong', backgrounds: ['--field'], minimum: 3 },
  { foreground: '--focus', backgrounds: PAGE_BACKGROUNDS, minimum: 3 },
  { foreground: '--focus-on-band', backgrounds: ['--band', '--band-hover'], minimum: 3 },
  { foreground: '--error-edge', backgrounds: ['--paper', '--error-panel'], minimum: 3 },
  { foreground: '--sun-edge', backgrounds: ['--paper', '--fog'], minimum: 3 },
  // The class lettering (step 11d, direction.md 2.5): letters, so 4.5:1 on paper and fog.
  { foreground: '--class-striker', backgrounds: ['--paper', '--fog'], minimum: 4.5 },
  { foreground: '--class-special', backgrounds: ['--paper', '--fog'], minimum: 4.5 },
  // A skill piece's kind tab and tag: 12px Bold words on their fill (direction.md 2.6).
  { foreground: '--on-kind-basic', backgrounds: ['--kind-basic'], minimum: 4.5 },
  { foreground: '--on-kind-copy', backgrounds: ['--kind-copy'], minimum: 4.5 },
  // The game's type colours (direction.md 2.5): the white word on the fill, and a word on the page
  // surfaces it sits on (paper, surface, fog, ground; never mist, where marks keep 3:1).
  ...TYPES.map((type) => ({
    foreground: `--type-${type}-on`,
    backgrounds: [`--type-${type}`],
    minimum: 4.5,
  })),
  ...TYPES.map((type) => ({
    foreground: `--type-${type}-ink`,
    backgrounds: ['--paper', '--surface', '--fog', '--ground'],
    minimum: 4.5,
  })),
  ...TYPES.map((type) => ({
    foreground: `--type-${type}-ink`,
    backgrounds: PAGE_BACKGROUNDS,
    minimum: 3,
  })),
];

const CASES = (['light', 'dark'] as const).flatMap((theme) =>
  PAIRS.flatMap(({ foreground, backgrounds, minimum }) =>
    backgrounds.map((background) => ({ theme, foreground, background, minimum })),
  ),
);

describe('the color tokens', () => {
  it('repeat every light value in the fallback for browsers without light-dark()', () => {
    const lightDark = [...ROOT].filter(
      ([name, value]) => name.startsWith('--') && value.includes('light-dark('),
    );
    expect(lightDark.length).toBeGreaterThan(0);

    // Exactly these: a token left out would lose its color there, as it fails where it is used.
    expect(Object.fromEntries(FALLBACK)).toEqual({
      'color-scheme': 'only light',
      ...Object.fromEntries(lightDark.map(([name, value]) => [name, pick(value, 'light')])),
    });
  });

  it.each(CASES)(
    '$theme: $foreground on $background reaches $minimum:1',
    ({ theme, foreground, background, minimum }) => {
      const values = tokens(theme);
      const ratio = contrast(values.get(foreground) ?? '', values.get(background) ?? '');
      expect(ratio).toBeGreaterThanOrEqual(minimum);
    },
  );
});

// Light is the default for everyone; dark is only for the person who picks it (direction.md 2.2).
describe('the default theme', () => {
  it('is light, and the browser may not change it', () => {
    expect(ROOT.get('color-scheme')).toBe('only light');
  });
});

// direction.md 3.3, 3.4: six steps of type and two weights, and a slant only where it is
// asked for.
describe('the type', () => {
  it('has the six steps of direction.md 3.3, and the 12px of the names under faces', () => {
    const steps = Object.fromEntries([...ROOT].filter(([name]) => name.startsWith('--size-')));
    expect(steps).toEqual({
      // Below the six: only the name lines under faces and the like (direction.md 3.3, 4.2;
      // plan step 7, decision 12).
      '--size-2xs': '0.75rem',
      '--size-xs': '0.875rem',
      '--size-sm': '1rem',
      '--size-md': '1.125rem',
      '--size-lg': '1.3125rem',
      '--size-xl': '1.5rem',
      '--size-2xl': '1.875rem',
    });
  });
});

// direction.md 3.1, plan 14.4: GyeonggiTitle's two files, whole, ahead of Pretendard.
describe('the text font', () => {
  it('is GyeonggiTitle in two faces, 500 and 700, with swap and the 3.5 metric overrides', () => {
    expect(FONT_FACES.map((face) => Object.fromEntries(face.declarations))).toEqual([
      {
        'font-family': '"gyeonggititle"',
        src: 'url("../fonts/gyeonggi-title/gyeonggititle-medium.woff") format("woff")',
        'ascent-override': '83%',
        'descent-override': '17%',
        'line-gap-override': '0%',
        'font-weight': '500',
        'font-style': 'normal',
        'font-display': 'swap',
      },
      {
        'font-family': '"gyeonggititle"',
        src: 'url("../fonts/gyeonggi-title/gyeonggititle-bold.woff") format("woff")',
        'ascent-override': '83%',
        'descent-override': '17%',
        'line-gap-override': '0%',
        'font-weight': '700',
        'font-style': 'normal',
        'font-display': 'swap',
      },
    ]);
    // No unicode-range: the file's own cmap decides, and what it lacks falls to Pretendard.
    expect(FONT_FACES.every((face) => face.within.length === 0)).toBe(true);
  });

  it('comes first in the list, then Pretendard, then the device fonts', () => {
    expect(ROOT.get('--font-text')).toBe(
      '"gyeonggititle", "pretendard variable", pretendard, -apple-system, blinkmacsystemfont, ' +
        'system-ui, "apple sd gothic neo", "noto sans kr", "malgun gothic", sans-serif',
    );
  });
});

// direction.md 2.1, 2.2, 4.2 "얼굴 둘레와 바탕", 5.8, 16 (2026-11-30): the faces' ground, their
// edge, and the palette that keeps their colors when it is off.
describe('the student faces', () => {
  it('have their ground in both themes and in the fallback', () => {
    expect(tokens('light').get('--face-ground')).toBe('#c9d8ea');
    expect(tokens('dark').get('--face-ground')).toBe('#24426a');
    expect(FALLBACK.get('--face-ground')).toBe('#c9d8ea');
  });
});

describe('the scrollbar keeps its room on every page (direction.md 33.2)', () => {
  it('reserves the gutter at the root, so the content width never flips', () => {
    expect(onlyRule(':root').get('scrollbar-gutter')).toBe('stable');
  });
});

describe('the page ground and the raised surfaces (direction.md 51.1)', () => {
  it.each([
    ['light', '#e8f0f8', '#ffffff', 'transparent'],
    ['dark', '#07121f', '#11233a', '#1d3452'],
  ] as const)('%s: the ground, the surface and its edge', (theme, ground, surface, edge) => {
    const values = tokens(theme);
    expect(['--ground', '--surface', '--surface-edge'].map((name) => values.get(name))).toEqual([
      ground,
      surface,
      edge,
    ]);
  });

  // One 1px ring, no blur and no second layer (A3, docs PR 330): a blurred shadow under the
  // sticky layers made WebKit's scrolling of the editor about 40% slower per step.
  it('rings a surface with one 1px hairline in light and none in dark, no blur', () => {
    expect(tokens('light').get('--shadow-surface')).toBe('0 0 0 1px rgb(16 40 72 / 0.08)');
    expect(tokens('dark').get('--shadow-surface')).toBe('0 0 0 1px transparent');
    for (const theme of ['light', 'dark'] as const) {
      const value = tokens(theme).get('--shadow-surface') ?? '';
      expect(value, theme).not.toContain(',');
      expect(value.split(' ').slice(0, 3), theme).toEqual(['0', '0', '0']);
    }
  });

  it('lifts the dark surface one step above the ground', () => {
    const dark = tokens('dark');
    expect(luminance(dark.get('--surface') ?? '')).toBeGreaterThan(
      luminance(dark.get('--ground') ?? ''),
    );
  });
});
