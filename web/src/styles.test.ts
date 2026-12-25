import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BOSS_ATTACK_COLORS, TYPE_COLORS } from './labels';
import { readStyles } from './testing/styles';

// The color and type tokens of styles.css (docs/design/direction.md 2.6, 3.3, 3.4), and the type
// rules built on them, read as text: jsdom draws no CSS, and the browser tests (e2e/theme.spec.ts)
// see only the browser's own branch of each value. When a value changes here, change
// direction.md 2.1-2.3 or 3.3-3.4 with it.

const SOURCE = readStyles();

type Rule = { selector: string; declarations: Map<string, string> };
type Theme = 'light' | 'dark';

/** Whitespace and case as the comparisons below need them: one space, and one after a comma. */
function normalize(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(/\(\s/g, '(')
    .replace(/\s\)/g, ')')
    .replace(/\s*,\s*/g, ', ')
    .trim()
    .toLowerCase();
}

/** The blocks at the top level of [css]: the text before each `{`, and the text inside it. */
function blocksOf(css: string): { prelude: string; body: string }[] {
  const blocks: { prelude: string; body: string }[] = [];
  let depth = 0;
  let start = 0;
  let open = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === '{') {
      if (depth === 0) open = i;
      depth++;
    } else if (css[i] === '}') {
      depth--;
      if (depth === 0) {
        blocks.push({ prelude: normalize(css.slice(start, open)), body: css.slice(open + 1, i) });
        start = i + 1;
      }
    }
  }
  if (depth !== 0) throw new Error('styles.css has unbalanced braces');
  return blocks;
}

function declarationsOf(body: string): Map<string, string> {
  const declarations = new Map<string, string>();
  let depth = 0;
  let start = 0;
  for (let i = 0; i <= body.length; i++) {
    const c = body[i];
    if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (i === body.length || (c === ';' && depth === 0)) {
      const text = body.slice(start, i).trim();
      start = i + 1;
      if (!text) continue;
      const colon = text.indexOf(':');
      const name = text.slice(0, colon).trim();
      if (declarations.has(name)) throw new Error(`${name} twice in one rule`);
      declarations.set(name, normalize(text.slice(colon + 1)));
    }
  }
  return declarations;
}

/** Every style rule of [css] with the at-rules that hold them (@media, @supports) and their own. */
function rulesOf(css: string, within: string[] = []): (Rule & { within: string[] })[] {
  return blocksOf(css).flatMap(({ prelude, body }) =>
    body.includes('{')
      ? rulesOf(body, [...within, prelude])
      : [{ selector: prelude, declarations: declarationsOf(body), within }],
  );
}

/** [value] with every `light-dark(light, dark)` replaced by the branch for [theme]. */
function pick(value: string, theme: Theme): string {
  const name = 'light-dark(';
  let result = '';
  let from = 0;
  for (let at = value.indexOf(name); at >= 0; at = value.indexOf(name, from)) {
    let depth = 0;
    let comma = -1;
    let end = -1;
    for (let i = at + name.length; i < value.length && end < 0; i++) {
      const c = value[i];
      if (c === '(') depth++;
      else if (c === ')' && depth > 0) depth--;
      else if (c === ')') end = i;
      else if (c === ',' && depth === 0) comma = i;
    }
    if (comma < 0 || end < 0) throw new Error(`Cannot read ${value}`);
    const branch =
      theme === 'light' ? value.slice(at + name.length, comma) : value.slice(comma + 1, end);
    result += value.slice(from, at) + branch.trim();
    from = end + 1;
  }
  return normalize(result + value.slice(from));
}

// Comments may say anything about the rules; only the rules are read.
const ALL_RULES = rulesOf(SOURCE.replace(/\/\*[\s\S]*?\*\//g, ''));
// An @font-face block holds descriptors of a font file, not properties of an element: its
// font-weight and font-style say which face the file is, so the checks of the style rules below
// leave them out.
const FONT_FACES = ALL_RULES.filter((rule) => rule.selector === '@font-face');
const RULES = ALL_RULES.filter((rule) => rule.selector !== '@font-face');

/** The declarations of the one rule for [selector] inside the at-rules [within]. */
function onlyRule(selector: string, within: string[] = []): Map<string, string> {
  const found = RULES.filter(
    (rule) => rule.selector === selector && rule.within.join('\n') === within.join('\n'),
  );
  if (found.length !== 1) {
    throw new Error(`styles.css has ${found.length} rules for ${[...within, selector].join(' ')}`);
  }
  return found[0].declarations;
}

const ROOT = onlyRule(':root');
const FALLBACK = onlyRule(':root, :root[data-theme]', [
  '@supports not (color: light-dark(#fff, #000))',
]);

/** The value of each token in [theme], light-dark() resolved. */
function tokens(theme: Theme): Map<string, string> {
  return new Map(
    [...ROOT]
      .filter(([name]) => name.startsWith('--'))
      .map(([name, value]) => [name, pick(value, theme)]),
  );
}

/** WCAG 2.2 relative luminance of a #rrggbb color. */
function luminance(hex: string): number {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(hex);
  if (!match) throw new Error(`${hex} is not #rrggbb`);
  const [r, g, b] = match.slice(1).map((part) => {
    const c = Number.parseInt(part, 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

// The content area's ground and the raised surfaces on it carry the page's text too (direction.md 51.1).
const PAGE_BACKGROUNDS = ['--paper', '--fog', '--mist', '--ground', '--surface'];

const TYPES = ['red', 'amber', 'blue', 'purple', 'gray'] as const;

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

// --focus is a ring colour, held to 3:1; words in a link's blue take --link, held to 4.5:1 on every
// page background, --ground included (direction.md 2.3, 51.1: #0b6fd6 is 4.29:1 on the ground).
describe('the words in blue', () => {
  it('take --link, never the focus ring colour', () => {
    expect(
      RULES.filter((rule) => rule.declarations.get('color') === 'var(--focus)').map(
        (rule) => rule.selector,
      ),
    ).toEqual([]);
    for (const selector of ['.future-date small.is-now']) {
      expect(onlyRule(selector).get('color'), selector).toBe('var(--link)');
    }
  });
});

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

  it('is set by the .k-* class alone: no rule of equal weight sets --kc after it', () => {
    // A .future-bar or panel card that set --kc itself, after .k-event, would paint every bar grey.
    const setters = RULES.filter((rule) => rule.declarations.has('--kc')).map(
      (rule) => rule.selector,
    );
    expect(setters).not.toContain('.future-bar');
    expect(setters).not.toContain('.future-next > li');
  });

  it.each(['light', 'dark'] as const)(
    '%s: the text "New" is the page paper on --focus, at least 4.5:1',
    (theme) => {
      const rule = onlyRule('.pickup-new.is-text');
      expect(rule.get('background')).toBe('var(--focus)');
      expect(rule.get('color')).toBe('var(--paper)');
      const values = tokens(theme);
      expect(
        contrast(values.get('--paper') ?? '', values.get('--focus') ?? ''),
      ).toBeGreaterThanOrEqual(4.5);
    },
  );

  it('"Pick Up!" words are one shared .pickup-word class, its dark rule dropping the stroke', () => {
    // The 미래시 and 내 모집 기록 stand-ins share it (55.1 A, 63.4); each keeps only its size.
    expect(ROOT.get('--pickup-word')).toBe('#fff');
    expect(ROOT.get('--pickup-stroke')).toBe('#1c3d6b');
    const word = onlyRule('.pickup-word');
    expect(word.get('color')).toBe('var(--pickup-word)');
    expect(word.get('-webkit-text-stroke')).toBe('4px var(--pickup-stroke)');
    expect(word.get('paint-order')).toBe('stroke fill');
    expect(onlyRule(':root[data-theme="dark"] .pickup-word').get('-webkit-text-stroke')).toBe('0');
    const copies = RULES.filter(
      (rule) => rule.selector !== '.pickup-word' && rule.declarations.has('-webkit-text-stroke'),
    ).map((rule) => rule.selector);
    expect(copies).not.toContain('.pickup-tab.is-text');
    expect(copies).not.toContain('.rr-pu.is-text');
    expect(onlyRule('.rr-pu.is-text').get('-webkit-text-stroke-width')).toBe('3px');
  });

  // Review of PR 377: "전술 대회" has a space, and the kind word sits in a flex row (.future-kind);
  // it is the shared tag now (direction.md 69).
  it('keeps the kind word on one line', () => {
    expect(onlyRule('.plate-tag').get('white-space')).toBe('nowrap');
  });
});

describe('the color tokens', () => {
  it('are the only place that uses light-dark()', () => {
    // The fallback below repeats the tokens of :root only. A light-dark() anywhere else would
    // lose its color in browsers without it; a rule takes the token instead (var(--paper)).
    const isRootToken = (rule: Rule, name: string) =>
      rule.declarations === ROOT && name.startsWith('--');
    const elsewhere = RULES.flatMap((rule) =>
      [...rule.declarations]
        .filter(([name, value]) => value.includes('light-dark(') && !isRootToken(rule, name))
        .map(([name]) => [...rule.within, rule.selector, name].join(' ')),
    );
    expect(elsewhere).toEqual([]);
  });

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

// Light is the default for everyone; dark is only for the person who picks it (direction.md 2.2).
describe('the default theme', () => {
  it('is light, and the browser may not change it', () => {
    expect(ROOT.get('color-scheme')).toBe('only light');
  });

  it('turns dark only with data-theme="dark" on <html>', () => {
    // Every color-scheme of the sheet, in order. `dark` on any other rule would turn that part dark
    // for everyone, and `light dark` would let the OS choose inside it. A dark box of its own
    // (direction.md 2.6, step 7) changes this list.
    const schemes = RULES.filter((rule) => rule.declarations.has('color-scheme')).map((rule) =>
      [
        ...rule.within,
        `${rule.selector} { color-scheme: ${rule.declarations.get('color-scheme')} }`,
      ].join(' '),
    );
    expect(schemes).toEqual([
      ':root { color-scheme: only light }',
      ':root[data-theme="dark"] { color-scheme: dark }',
      '@supports not (color: light-dark(#fff, #000)) :root, :root[data-theme] { color-scheme: only light }',
    ]);
  });

  it('hides the mode button where the browser cannot draw dark, after its own rule', () => {
    const fallback = '@supports not (color: light-dark(#fff, #000))';
    const toggles = RULES.filter((rule) => rule.selector === '.theme-toggle').map((rule) =>
      [...rule.within, rule.declarations.get('display')].join(' '),
    );
    // The fallback rule must come after the one that shows it, which has the same specificity.
    expect(toggles.indexOf(`${fallback} none`)).toBeGreaterThan(toggles.indexOf('inline-flex'));
    expect(toggles.indexOf('inline-flex')).toBeGreaterThanOrEqual(0);
  });

  it('never follows the OS setting', () => {
    // Not even in a comment, so that nobody brings back a rule for one part of the page.
    expect(SOURCE).not.toContain('prefers-color-scheme');
  });
});

/** Every declaration of [property] in the sheet whose value passes [keep], as "at-rules selector: value". */
function declarationsNamed(
  property: string,
  keep: (value: string) => boolean = () => true,
): string[] {
  return RULES.flatMap((rule) => {
    const value = rule.declarations.get(property);
    return value !== undefined && keep(value)
      ? [`${[...rule.within, rule.selector].join(' ')}: ${value}`]
      : [];
  });
}

/** Every declaration of [property] whose value is not allowed, as "at-rules selector: value". */
function outside(property: string, allowed: (value: string) => boolean): string[] {
  return declarationsNamed(property, (value) => !allowed(value));
}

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

  it('uses only the weights 500 and 700', () => {
    // Not bold, normal or any other number: the font has these two (direction.md 3.3).
    expect(declarationsNamed('font-weight').length).toBeGreaterThan(0);
    expect(outside('font-weight', (value) => value === '500' || value === '700')).toEqual([]);
  });

  it('sets a size only with a step', () => {
    expect(declarationsNamed('font-size').length).toBeGreaterThan(0);
    // Nothing below the steps: the label tabs retired the 10px and 9px badges (direction.md 4.2
    // "Label tabs"). Off the steps, the formation card's star digit, a share of the card's height
    // (direction.md 27 "편성 card at 80%").
    expect(
      outside('font-size', (value) => /^var\(--size-(2xs|xs|sm|md|lg|xl|2xl)\)$/.test(value)),
    ).toEqual([
      // The label tab on a face, 11px so more of the face shows (direction.md 38.3).
      '.face-tab-layer > .label-tab: 11px',
      // The shared help button's "?" (direction.md 70): 17px Bold on the page help's 30 by 28 plate,
      // 13px Bold in the inline help's 20px circle.
      '.help-button-face: 17px',
      '.help-button.is-inline .help-button-face: 13px',
      '.fcard-digit: calc(20.8 * var(--fc-ch))',
      // The 명함 꾸미기 pill, 13px Bold, and the swatch names, 11px Bold (direction.md 5.10b).
      '.namecard-decorate > span: 13px',
      '.namecard-swatch-name: 11px',
      // The 명함's name, shrunk with the card so the longest name stays one line, and its 대표
      // 대사 at 15px (direction.md 5.10b "Name fit").
      '.namecard-name: min(var(--size-lg), (100cqi - 32px) / 17)',
      '.namecard-quote p: 15px',
      // The home's event hero: the name and the time left as a share of the content width, the
      // run 15px (13px on the scene at a phone) (direction.md 62.2).
      '.home-hero-name: clamp(1.25rem, 2.2cqi, 2rem)',
      '.home-hero-run: 15px',
      '.home-hero-left: clamp(1.25rem, 2cqi, 1.75rem)',
      '.home-hero.is-scene .home-hero-name: clamp(1.25rem, 2.4cqi, 2.25rem)',
      // The home's 13px titles, chips and links, and its 11px region tags and link marks
      // (direction.md 62.7, 62.8, 62.9).
      '.home-pickups-title: 13px',
      '.home-chip: 13px',
      '.home-story-original: 11px',
      '@container home (inline-size < 60rem) .home-hero.is-scene .home-hero-run: 13px',
      // The My tactics card's display words, the game's difficulty card at size 작게 2 (direction.md
      // 5.8 "내 택틱"): the faint boss name, the boss and the difficulty, the party count's number,
      // and on a phone both words and line 3.
      '.ig-none: 2.25rem',
      '.ig-boss-name: 1.375rem',
      '.ig-diff: 1.375rem',
      '.pc b: 1.25rem',
      '@media (width < 40rem) .ig-boss-name:where(:not(.future-card *)), .ig-diff: 1.125rem',
      '@media (width < 40rem) .ig-meta:where(:not(.future-card *)): 0.8125rem',
      // The 미래시 raid card's name, 20px, 18px on a phone (direction.md 52.1).
      '.future-card .ig-boss-name: 1.25rem',
      // The 미래시 pickup zone's text stand-ins for "Pick Up!" and "New", the pictures' size
      // (direction.md 55.2, 55.3).
      '.pickup-tab.is-text: 28px',
      '.pickup-new.is-text: 13px',
      '@container card-column (inline-size < 34rem) .future-card .ig-boss-name: 1.125rem',
      // The 미래시 timeline's lane names and bar names, 13px Bold (direction.md 43.5 item 5).
      '.future-lane-name: 13px',
      '.future-bar: 13px',
      '.future-mark: 13px',
      // The 관리 문의 count, 11px Bold (direction.md 66.6).
      '.nav-badge: 11px',
      // The record card's text stand-in for the Pick Up! picture, the picture's size (63.4).
      '.rr-pu.is-text: 18px',
      // 내 모집 기록's event line and the name on the event band, 13px Bold (direction.md 63.0).
      '.rr-event-line: 13px',
      '.rr-band-tab: 13px',
      // 통계 layout b: the summary values 17px, a card's name 15px, its rates 19px and the result
      // counts 18px, all Bold (direction.md 63.3).
      '.rr-stat-sum dd: 17px',
      '.rr-stat-head h3: 15px',
      '.rr-stat-figures strong: 19px',
      '.rr-stat-results dd: 18px',
    ]);
    // The 12px is for the faces' names and their bubble, a chip name's bracket, the form badge, the
    // palette's note on the boss's gimmicks, the editor's copy warning, the
    // specs' small lines, the labels and the rail flyout's group name, only (direction.md 3.3,
    // 4.2, 5.5, 5.8, 31.2).
    expect(declarationsNamed('font-size', (value) => value === 'var(--size-2xs)')).toEqual([
      '.student-chip .student-name-variant: var(--size-2xs)',
      '.form-badge: var(--size-2xs)',
      '.face-tile::after: var(--size-2xs)',
      // The label tabs on skill pieces and a palette row's kind tag (direction.md 4.2, 5.8).
      '.label-tab: var(--size-2xs)',
      // The shared tag's small size (components/Tag.tsx).
      '.plate-tag.is-s: var(--size-2xs)',
      // The formation card's variant line, its form plate, a small card's name and a phone's role box (direction.md
      // 5.8 "편성 카드").
      // The fallback text of a missing picture and the longest names under a card (direction.md 44.2).
      '.fcard-noface: var(--size-2xs)',
      '.fcard-variant: var(--size-2xs)',
      '.form-plate: var(--size-2xs)',
      '.fcard-mini .fcard-noface: var(--size-2xs)',
      '@media (width < 48rem) .fcard-base.is-long: var(--size-2xs)',
      '@media (width < 48rem) .fcard-role: var(--size-2xs)',
      '.spec-order: var(--size-2xs)',
      '.student-figure: var(--size-2xs)',
      // The editor's copy warning under a card's memo (direction.md 5.8).
      '.copy-warning: var(--size-2xs)',
      // The growth table's name: the variant line and the 조력자 badge's letter (direction.md 32.2).
      '.growth-name-variant: var(--size-2xs)',
      '.growth-assist: var(--size-2xs)',
      '.growth-error: var(--size-2xs)',
      // The chip on the locked editor's frame (direction.md 5.8 "Locked editor").
      '.lock-chip: var(--size-2xs)',
      // The tag's name under the student's name on a palette step-tag row (direction.md 36.3).
      '.pal-ex-tag-name: var(--size-2xs)',
      // The steps header's count and the digit keys' plates (direction.md 29.8).
      '.steps-count: var(--size-2xs)',
      // The steps header's key hint caps, so the adders and the hint keep one row at 320 (57.2).
      '.steps-keys kbd: var(--size-2xs)',
      '.keys-menu-list kbd, .pal-key: var(--size-2xs)',
      // The card picture slot's paste hint and its line for a picture not stored yet, inside the
      // 3.75rem slot (direction.md 3.3, 32.10).
      '.picture-pending: var(--size-2xs)',
      // The home's small lines: the hero's tag, the 예상 mark, the pickup run and costume, the main
      // story's date and link and the birthday tiles' three lines (direction.md 62.2–62.8).
      '.home-pickup-line small: var(--size-2xs)',
      '.home-chip small: var(--size-2xs)',
      // The 메인 스토리 plate's part and the 공지 게시판 link (direction.md 71.4, 71.5).
      '.home-story-plate small: var(--size-2xs)',
      '.home-story-title: var(--size-2xs)',
      '.home-story-text small: var(--size-2xs)',
      '.home-updates-board: var(--size-2xs)',
      // 업데이트 소식's open notice: the count, the 점검 plate, each row's top line and sub line,
      // and "공식 공지" (direction.md 71.6).
      '.home-note-count: var(--size-2xs)',
      '.home-note-maint-k: var(--size-2xs)',
      '.home-note-kind: var(--size-2xs)',
      '.home-note-until: var(--size-2xs)',
      '.home-note-sub: var(--size-2xs)',
      '.home-birthdays .portrait-name: var(--size-2xs)',
      '.birthday-date, .birthday-dday, .birthday-today: var(--size-2xs)',
      // The list's notes under its rows and a phone's picked conditions (direction.md 5.9).
      '.filter-note: var(--size-2xs)',
      '.cond: var(--size-2xs)',
      // The closed season box's small line (direction.md 29.2).
      '.season-picker .boss-picker-box .boss-row-tags: var(--size-2xs)',
      // The student portrait's name block and its 복각 strip (direction.md 5.15).
      '.portrait-name: var(--size-2xs)',
      '.portrait-badge: var(--size-2xs)',
      // The 미래시 row's small lines: the date cell's, the kind, the state, the notes and the links (direction.md 43.1).
      '.future-date small: var(--size-2xs)',
      '.future-hint: var(--size-2xs)',
      // The raid card's season chip, 12px Bold (direction.md 52.2).
      '.future-season: var(--size-2xs)',
      // Its line 2, 12px Bold (direction.md 52.1).
      '.future-card .ig-meta: var(--size-2xs)',
      '.future-tl-span: var(--size-2xs)',
      '.future-weeks: var(--size-2xs)',
      // 보물찾기: the legend swatch letter, the % sign, 「추천」 and a small cell's text (direction.md 92.3).
      '.tr-swatch.is-small: var(--size-2xs)',
      '.tr-pct small: var(--size-2xs)',
      '.tr-top-word: var(--size-2xs)',
      '@container (width < 2.5rem) .tr-pct, .tr-cell.is-hit .tr-face, .tr-cell.is-item .tr-face: var(--size-2xs)',
      // A report's note with its time on the admin's report list (direction.md 59.2).
      '.report-quote: var(--size-2xs)',
      // 제안/문의's body counter (direction.md 66.2).
      '.inquiry-counter: var(--size-2xs)',
      // The name under a new face in the Mollulog preview (direction.md 93.4).
      '.mys-import-face-name: var(--size-2xs)',
      '.mys-table-errors > p: var(--size-2xs)',
      // The student detail: a costume's name without its face, a skill's kind line (direction.md
      // 68.6, 68.7); a gift's name and grade word (68.8).
      // Redo 3 (68.18, 68.21): the terrain words, the 성장 단계 labels, and a 장비 tile's slot,
      // name, bonuses and 애용품 note.
      '.sd-terrain-word: var(--size-2xs)',
      '.sd-costume-name: var(--size-2xs)',
      '.sd-growth .sd-field-label, .sd-potential-label: var(--size-2xs)',
      '.sd-item-slot: var(--size-2xs)',
      '.sd-item-name: var(--size-2xs)',
      '.sd-item-stat: var(--size-2xs)',
      '.sd-gear-bond: var(--size-2xs)',
      '.sd-skill-kind: var(--size-2xs)',
      '.page .sd-gift-grade: var(--size-2xs)',
      '.sd-gift-name: var(--size-2xs)',
      // 내 모집 기록's small muted lines, ticks, chips and tags (direction.md 63.2 to 63.6).
      '.rr-quiet, .rr-count: var(--size-2xs)',
      '.rr-gauge-foot: var(--size-2xs)',
      '.rr-gauge-of: var(--size-2xs)',
      '.rr-ticks: var(--size-2xs)',
      '.rr-period-head: var(--size-2xs)',
      // 직접 고치기 at the period line's size (78.2 C part 5; design, 2026-12-24).
      '.rr-period-mileage .rr-period-fix: var(--size-2xs)',
      '.rr-card-meta: var(--size-2xs)',
      '.rr-pulls: var(--size-2xs)',
      '.rr-result: var(--size-2xs)',
      '.rr-recorded: var(--size-2xs)',
      '.rr-unit: var(--size-2xs)',
      '.rr-label-hint: var(--size-2xs)',
      '.rr-sum: var(--size-2xs)',
      '.rr-warning-check: var(--size-2xs)',
      '.rr-counter: var(--size-2xs)',
      '.rr-values dt: var(--size-2xs)',
      '.rr-values small: var(--size-2xs)',
      // 통계 card r2 (95.1): the value labels, the "{n}명 기준", and ★3's one label line.
      '.rr-stats .rr-stat-pair dt: var(--size-2xs)',
      '.rr-stats .rr-stat-basis: var(--size-2xs)',
      '.rr-stat-star dd::before: var(--size-2xs)',
      '.rr-new-slot: var(--size-2xs)',
      '.rr-spick-tag: var(--size-2xs)',
      // The marks of the 스택 bubble's drawn gauge (94.2), inside a picture named as a whole.
      '.rr-stack-picture-lens, .rr-stack-picture-slot: var(--size-2xs)',
      '.rr-stack-picture-mark: var(--size-2xs)',
      '.rr-old-rule .rr-quiet: var(--size-2xs)',
      '.rr-ask-note: var(--size-2xs)',
      // The guide page's meta line, and its track labels in a guide under 24rem (direction.md 72.8).
      '.guide-meta: var(--size-2xs)',
      '@container guide (inline-size < 24rem) .guide-track-zero, .guide-track-text: var(--size-2xs)',
      // The byline from 14 letters (direction.md 53).
      '.read-by.is-long: var(--size-2xs)',
      // The read screen head's 수정일 and the docked player's bar on a phone (direction.md 5.10c).
      '.read-changed: var(--size-2xs)',
      '@media (width < 40rem) .read-player.is-dock .video-bar: var(--size-2xs)',
      '@media (width < 40rem) .read-player.is-dock .ig-sub.is-compact: var(--size-2xs)',
      // 쿠폰: a code of 25 characters or more on a card about a 320 window wide (89.2).
      '@container cp-card (max-width: 19.99rem) .cp-code.is-long: var(--size-2xs)',
      // The rail flyout's group name (direction.md 31.2).
      // The foot's name from 14 letters (direction.md 31.4).
      '.frame-account .account-name.is-long: var(--size-2xs)',
      '@media (width >= 64rem) .frame-flyout-title: var(--size-2xs)',
    ]);
    // The shorthand would set a size and a weight past the two checks above; controls only take
    // the text's font.
    expect(outside('font', (value) => value === 'inherit')).toEqual([]);
  });

  it('gives controls the text tracking too', () => {
    // `font: inherit` leaves letter-spacing out, and the browser sets it to normal on controls: a
    // typed value would draw at 0, not at the body's step (direction.md 3.3).
    expect(onlyRule('button, input').get('letter-spacing')).toBe('inherit');
  });

  it('never fakes a bold, and slants only with .slant', () => {
    expect(ROOT.get('font-synthesis-weight')).toBe('none');
    expect(ROOT.get('font-synthesis-style')).toBe('none');
    expect(declarationsNamed('font-synthesis-weight')).toEqual([':root: none']);
    expect(declarationsNamed('font-synthesis-style')).toEqual([':root: none', '.slant: auto']);
    expect(declarationsNamed('font-style')).toEqual(['.slant: italic']);
    expect(declarationsNamed('font-synthesis')).toEqual([]);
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

  it('are never drawn in gray', () => {
    // Only the board card's like heart is grayed, when the viewer did not like the tactic
    // (direction.md 5.9 "Liked and not liked"), and the locked editor's 퍼펙트 적용 switch, which
    // holds no face (5.8 "Locked editor"); and the faces of 내 학생's 미보유 cards, grey by the
    // user's decision (67.2), with the drawn shape that stands in for a missing picture; and a new
    // face the Mollulog preview leaves out, as a 미보유 card (93.4); and a not-owned student in the
    // event page's bonus lists, the same look (90.3, user 2026-12-24). Nothing else, and no other face.
    expect(declarationsNamed('filter', (value) => value.includes('grayscale'))).toEqual([
      '.editor-lock.is-locked .growth-switch: grayscale(1)',
      '.mine-likes:not(.is-liked) .like-heart: grayscale(1) brightness(0.8)',
      '.portrait.is-missing :is(.portrait-face, .portrait-image, .portrait-shape): grayscale(1) contrast(0.85)',
      '.mys-card.is-missing :is(.portrait-face, .portrait-image, .portrait-shape): grayscale(1) contrast(0.85)',
      '.mys-import-face:has(> input:not(:checked)) .mys-import-face-pic: grayscale(1) contrast(0.85)',
    ]);
  });
});

describe('the formation card (direction.md 27 "편성 card at 80%")', () => {
  it('is 80% of the first card, its fixed parts now shares of the card', () => {
    const card = onlyRule('.fgroup, .fcard, .fcard-empty');
    expect(card.get('--fc-w')).toBe('5.9rem');
    expect(card.get('--fc-h')).toBe('5.5rem');
    const digit = onlyRule('.fcard-digit');
    expect(digit.get('font-size')).toBe('calc(20.8 * var(--fc-ch))');
    const win = onlyRule('.fcard-win');
    expect(win.get('border-radius')).toBe(
      'calc(7.6 * var(--fc-cw)) calc(6.8 * var(--fc-cw)) calc(0.85 * var(--fc-cw)) calc(10.2 * var(--fc-cw))',
    );
    expect(win.get('inset')).toBe(
      'calc(1.7 * var(--fc-cw)) calc(1.7 * var(--fc-cw)) calc(10% - 0.6px)',
    );
    // A phone never makes it bigger than that; the small cards keep their size.
    expect(
      onlyRule('.fgroup, .fcard, .fcard-empty', ['@media (width < 48rem)']).get('--fc-w'),
    ).toBe('clamp(3.75rem, calc((100vw - 6.5rem) / 4), 5.9rem)');
    expect(onlyRule('.fcard-mini').get('--fc-w')).toBe('4.5rem');
  });

  it("puts the group bar's ends on the outer card edges (direction.md 5.8)", () => {
    // The bar is the card row's, so it is as long as the slots, whatever the lettering's width.
    // The group gives it the card height, also where the board is scaled.
    expect(RULES.filter((rule) => rule.selector === '.fgroup-head::after')).toEqual([]);
    expect(onlyRule('.mine-party .fgroup, .mine-party .fcard').get('--fc-h')).toBe('5.5rem');
    const bar = onlyRule('.fcards::before');
    expect(bar.get('inset-inline')).toBe('0');
    expect(bar.get('bottom')).toBe('calc(100% + var(--space-3))');
    // Moved right by the height from the cards' middle to its own, times tan 10°, then leaned.
    expect(bar.get('transform')).toBe(
      'translatex(calc((var(--fg-rule) / 2 + var(--space-3) + var(--fc-h) / 2) * tan(10deg))) skewx(-10deg)',
    );
    expect(onlyRule('.fcard-card').get('transform')).toBe('skewx(-10deg)');
  });

  it('lays one sky ground under every attack type, the picture turned back by the lean', () => {
    // No per-type tint and no diamond: the type colors only the frame and the band.
    expect(RULES.filter((rule) => rule.declarations.has('--fc-tint'))).toEqual([]);
    expect(RULES.filter((rule) => rule.selector === '.fcard-win::before')).toEqual([]);
    for (const type of ['explosion', 'pierce', 'mystic', 'sonic', 'chemical']) {
      expect([...onlyRule(`.fcard[data-type="${type}"]`).keys()]).toEqual(['--fc-band']);
    }
    const ground = onlyRule('.fcard-win').get('background');
    expect(ground).toContain('linear-gradient(#cdeefa, #e4f5fb 55%, #fbfeff)');
    expect(ground).toContain('rgb(140 220 250 / 0.75)');
    const picture = onlyRule('.fcard-win.has-ground::before');
    // Its own name, not the page's --ground token (a url() where a colour is read).
    expect(picture.get('background')).toBe('var(--card-ground) center / 100% 100% no-repeat');
    expect(picture.get('transform')).toBe('skewx(10deg)');
    expect(picture.get('inset')).toBe('-9% -16%');
  });

  it("sizes the star and the role tab at the game's share of the card, with no phone floor (direction.md 38.4)", () => {
    const stars = onlyRule('.fcard-card .fcard-stars.has-sprite');
    expect([stars.get('width'), stars.get('height')]).toEqual([
      'calc(25.9 * var(--fc-cw))',
      'calc(26.7 * var(--fc-ch))',
    ]);
    const role = onlyRule('.fcard-role');
    expect([role.get('width'), role.get('height')]).toEqual([
      'calc(26.6 * var(--fc-cw))',
      'calc(25.2 * var(--fc-ch))',
    ]);
  });

  it('places the star digit like the game (direction.md 29.3)', () => {
    expect(onlyRule('.fcard-star.is-sprite').get('place-items')).toBe('start');
    const rim = (floor: string) =>
      [
        `drop-shadow(max(0.27 * var(--fc-ch), ${floor}) 0 0 #ffffff)`,
        `drop-shadow(calc(-1 * max(0.27 * var(--fc-ch), ${floor})) 0 0 #ffffff)`,
        `drop-shadow(0 max(0.27 * var(--fc-ch), ${floor}) 0 #ffffff)`,
        `drop-shadow(0 calc(-1 * max(0.27 * var(--fc-ch), ${floor})) 0 #ffffff)`,
      ].join(' ');
    // The picture digit and its text stand-in share the place; the stand-in's edge is wider.
    for (const [selector, floor] of [
      ['.fcard-digit-img', '0.6px'],
      ['.fcard-digit', '1px'],
    ]) {
      const digit = onlyRule(selector);
      expect(
        ['position', 'top', 'left', 'transform', 'filter'].map((name) => digit.get(name)),
      ).toEqual(['absolute', '54%', '49%', 'translate(-50%, -50%)', rim(floor)]);
    }
    // Room for the slanted digit's ends, which background-clip: text would cut at the box.
    expect(onlyRule('.fcard-digit').get('padding-inline')).toBe('0.2em');
    // The picture digit takes 62% of the star's height, not a share of the card (direction.md
    // 29.3 "Bigger digit").
    expect(onlyRule('.fcard-digit-img').get('height')).toBe('62%');
  });

  it('draws the read table star 27 by 26px, its CSS star 26px as 28 hundredths (direction.md 34.1)', () => {
    const star = onlyRule('.spec-star .fcard-stars');
    expect(['width', 'height', '--fc-ch'].map((name) => star.get(name))).toEqual([
      '27px',
      '26px',
      'calc(26px / 28)',
    ]);
  });

  it('hangs the assist badge a little above the card top, on a layer that is not clipped', () => {
    const badge = onlyRule('.fcard-assist');
    expect(['width', 'height', 'right', 'top'].map((name) => badge.get(name))).toEqual([
      'calc(20.4 * var(--fc-cw))',
      'calc(27.9 * var(--fc-ch))',
      'calc(11 * var(--fc-cw))',
      'calc(-1.9 * var(--fc-ch))',
    ]);
    const over = onlyRule('.fcard-over');
    expect(over.get('overflow')).toBeUndefined();
    expect(over.get('pointer-events')).toBe('none');
  });

  it("measures the card's parts in its hundredths, written out under the preview's zoom", () => {
    // Every share of the card goes through --fc-cw and --fc-ch: no other container query unit
    // but the home's and the 미래시's own (none of them zoomed).
    const units = RULES.flatMap((rule) =>
      [...rule.declarations]
        .filter(([, value]) => /\dcq(w|h|i|b|min|max)\b/.test(value))
        .map(([name, value]) => `${rule.selector} ${name}: ${value}`),
    );
    expect(units).toEqual([
      '.fcard-card, .fcard-over --fc-cw: 1cqw',
      '.fcard-card, .fcard-over --fc-ch: 1cqh',
      // The editor's phone cards, a quarter of their board's own width (never zoomed; F9).
      '.party-setup :where(.fgroup, .fcard, .fcard-empty) --fc-w: clamp(3.75rem, calc((100cqi - 38px) / 4), 5.9rem)',
      // The 명함's name, a share of its card's content box (direction.md 5.10b "Name fit").
      '.namecard-name font-size: min(var(--size-lg), (100cqi - 32px) / 17)',
      // The home's hero, shares of the home's content width (direction.md 62.2).
      '.home-hero-name font-size: clamp(1.25rem, 2.2cqi, 2rem)',
      '.home-hero-left font-size: clamp(1.25rem, 2cqi, 1.75rem)',
      '.home-hero.is-scene height: clamp(220px, 36cqi, 440px)',
      '.home-hero.is-scene .home-hero-name font-size: clamp(1.25rem, 2.4cqi, 2.25rem)',
      // A home pickup group line, at most its side scroller's width (62.7, 77).
      '.home-pickup-group > .home-pickup-line max-width: 100cqi',
      // The narrow 미래시 raid card's boss, sized and placed in its art box by the face point (52.1).
      '.future-card:not(.is-square-art) .ig-boss --h: calc(100cqh * var(--s, 1))',
      '.future-card:not(.is-square-art) .ig-boss top: max(100cqh - var(--h), min(0px, 50cqh - var(--fy) * var(--h) / 100))',
      '.future-card:not(.is-square-art) .ig-boss left: max(100cqw - var(--w), 75cqw - var(--fx) * var(--w) / 100)',
      // The 미래시 timeline's week, a share of its own box (never zoomed).
      '.future-htl --week: max(5.5rem, (100cqi - var(--lane-name)) / 8)',
      // The 보물찾기 board's cell, a share of the board's own box (never zoomed; direction.md 92.3).
      '.tr-board-wrap --cell: calc((100cqi - (var(--cols) - 1) * var(--gap)) / var(--cols))',
    ]);
    expect(onlyRule('.fcard-card').get('container-type')).toBe('size');
    expect(onlyRule('.fcard-over').get('container-type')).toBe('size');
    expect(onlyRule('.fcard-card, .fcard-over').get('--fc-rim')).toBe('1.5px');
    // WebKit scales container query units twice under zoom: the zoomed preview writes the
    // hundredths of the box inside the rim out from the card's own size.
    const preview = onlyRule('.mine-party .fcard-card, .mine-party .fcard-over');
    expect(preview.get('--fc-cw')).toBe('calc((var(--fc-w) - 2 * var(--fc-rim)) / 100)');
    expect(preview.get('--fc-ch')).toBe('calc((var(--fc-h) - 2 * var(--fc-rim)) / 100)');
    expect(onlyRule('.fcard-card').get('border')).toBe('var(--fc-rim) solid #ffffff');
    expect(onlyRule('.fcard-over').get('border')).toBe('var(--fc-rim) solid transparent');
    expect(onlyRule('.fcard-mini .fcard-card').get('--fc-rim')).toBe('1px');
    expect(onlyRule('.fcard.is-hand .fcard-card').get('--fc-rim')).toBe('3px');
    expect(onlyRule('.fcard.is-next .fcard-card').get('--fc-rim')).toBe('3px');
  });
});

describe('the pictures of the home raid cards (direction.md 62.5, 2026-12-21)', () => {
  it('gives the square art its height and place, as the home has no card-column container', () => {
    const card = onlyRule('.home-slot .future-card.is-square-art');
    expect([card.get('--sq-h'), card.get('--sq-tx')]).toEqual(['var(--card-h)', '82%']);
    expect(onlyRule('.home-slot .future-card.is-square-art .ig-boss').get('--sq-s')).toBe(
      'calc(1.05 * var(--sq-k, 1) * var(--sq-h))',
    );
  });

  it('puts the boss face at 75%, held at the right edge only', () => {
    const boss = onlyRule('.home-slot .future-card.is-boss:not(.is-square-art) .ig-boss');
    expect(boss.get('--h')).toBe('calc(var(--art-h) * var(--s, 1))');
    expect(boss.get('left')).toBe('max(100% - var(--w), 75% - var(--fx) * var(--w) / 100)');
  });
});

describe('the narrow 미래시 raid card (direction.md 52.1, 2026-12-19)', () => {
  const NARROW = ['@container card-column (inline-size < 34rem)'];

  it('keeps the old strip and its gap as top padding, so the card is as tall as before', () => {
    const card = onlyRule('.future-card', NARROW);
    expect(card.get('--card-h')).toBe('auto');
    expect(card.get('padding')).toBe(
      'calc((100% - 2px) * 220 / 923 + var(--space-2)) var(--space-3) var(--space-2) var(--space-4)',
    );
  });

  it('draws the boss at its own scale behind the words, its face at 75% of the card', () => {
    const art = onlyRule('.future-card .ig-art', NARROW);
    expect(art.get('container-type')).toBe('size');
    expect(art.get('left')).toBe('0');
    expect(art.get('mask-image')).toBe('none');
    const boss = onlyRule('.future-card:not(.is-square-art) .ig-boss', NARROW);
    expect(boss.get('--h')).toBe('calc(100cqh * var(--s, 1))');
    expect(boss.get('height')).toBe('var(--h)');
    expect(boss.get('left')).toBe('max(100cqw - var(--w), 75cqw - var(--fx) * var(--w) / 100)');
    expect(boss.get('mask-image')).toBe('linear-gradient(to right, transparent, #000 4rem)');
  });

  it('puts a navy band behind the words, darker under line 2, and shadows the words', () => {
    expect(onlyRule('.future-card .ig-scrim', NARROW).get('background')).toBe('none');
    const band = onlyRule('.future-card:not(.is-square-art) .ig-text::before', NARROW);
    expect(band.get('content')).toBe('""');
    expect(band.get('inset')).toBe('-1.5rem -2rem -2rem');
    expect(band.get('z-index')).toBe('-1');
    expect(band.get('background')).toBe(
      'linear-gradient(to bottom, transparent, rgb(13 35 66 / 0.62) 1.5rem, rgb(13 35 66 / 0.62) 2.25rem, rgb(13 35 66 / 0.8) 2.75rem)',
    );
    expect(onlyRule('.future-card:not(.is-square-art) .ig-text', NARROW).get('text-shadow')).toBe(
      '0 1px 2px rgb(0 0 0 / 0.85), 0 0 1px rgb(0 0 0 / 0.9)',
    );
  });
});

describe('the sidebar "{이름} 선생님" (direction.md 5.1, 5.1a)', () => {
  it('stays Medium: the bold of 내 정보 login names is kept to their label', () => {
    expect(onlyRule('.account-name').get('font-weight')).toBe('500');
    expect(onlyRule('.account-label .account-name').get('font-weight')).toBe('700');
  });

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

describe('the 시작 체력 fields (direction.md 27, 32.9)', () => {
  it('stand their numbers at the right, against the unit', () => {
    const field = onlyRule('.start-hp-input');
    expect(field.get('text-align')).toBe('end');
    expect(field.get('font-variant-numeric')).toBe('tabular-nums');
  });

  it('are underlines, 2px --focus on focus (never sky), red with a faint fill while empty (Q28 가)', () => {
    const field = onlyRule('.start-hp-input');
    expect(field.get('border')).toBe('0');
    expect(field.get('border-bottom')).toBe('1.5px solid var(--line-strong)');
    expect(field.get('background')).toBe('transparent');
    expect(onlyRule('.start-hp-input:focus').get('border-bottom')).toBe('2px solid var(--focus)');
    const empty = onlyRule('.start-hp-input.is-wanted');
    expect(empty.get('border-bottom')).toBe('2px solid var(--error)');
    expect(empty.get('background')).toContain('var(--error)');
  });

  it("put the lock in the drag handles' column (Q20)", () => {
    const lock = onlyRule('.fixed-divider-lock');
    const handle = onlyRule('.drag-handle');
    expect(lock.get('left')).toBe(handle.get('left'));
    expect(lock.get('width')).toBe(handle.get('width'));
  });
});

describe('the 시작 스킬 band on a phone (direction.md 27)', () => {
  it('keeps its two lines inside the toggle height', () => {
    const phone = ['@media (width < 48rem)'];
    expect(onlyRule('.skill-toggle', phone).get('height')).toBe('2.75rem');
    const band = onlyRule('.skill-toggle + .skill-band', phone);
    expect(band.get('--skill-band-height')).toBe('2.75rem');
    expect(band.get('line-height')).toBe('1.2');
    expect(
      onlyRule('.skill-toggle + .skill-band .skill-band-tag', phone).get('padding-block'),
    ).toBe('0');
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

  it('puts the form badge 2px inside the plate, for the 44px face and the 32px target', () => {
    const badge = onlyRule('.block.is-framed .form-badge');
    expect(badge.get('top')).toBe('2px');
    expect(badge.get('left')).toBe('2px');
  });

  it('answers a hover in colour only: no lift and no float shadow on a block with tools (G19)', () => {
    const tools = RULES.filter((rule) => /\.block(\.[-\w]+)*\.has-tools/.test(rule.selector));
    expect(tools.length).toBeGreaterThan(0);
    for (const rule of tools) {
      expect(rule.declarations.has('transform'), rule.selector).toBe(false);
      expect(rule.declarations.get('box-shadow') ?? '', rule.selector).not.toContain(
        '--shadow-float',
      );
    }
    expect(
      onlyRule('.block.has-tools:hover:not([data-drag-source])', ['@media (hover: hover)']).get(
        '--plate-line',
      ),
    ).toBe('var(--ink)');
  });

  it('lets the press cover the whole plate, its right padding too', () => {
    expect(onlyRule('.block-press::after').get('inset')).toBe('calc(-1 * var(--block-edge, 0px))');
  });
});

describe('the 시작 스킬 band (direction.md 27)', () => {
  const base = onlyRule('.skill-band');

  it('keeps the lean of its corners inside the column at both ends, at its own height', () => {
    expect(base.get('transform')).toBe('skewx(-10deg)');
    // One line of the band's text and its 6px above and below.
    expect(base.get('padding')).toBe('6px var(--space-3)');
    expect(base.get('line-height')).toBe('1.4');
    expect(base.get('--skill-band-height')).toBe('calc(1.4em + 12px)');
    expect(base.get('--skill-band-lean')).toBe('calc(var(--skill-band-height) / 2 * tan(10deg))');
    expect(base.get('box-sizing')).toBe('border-box');
    expect(base.get('min-height')).toBe('var(--skill-band-height)');
    expect(base.get('margin')).toBe('0 var(--skill-band-lean)');
  });

  it('in the editor takes the toggle height, and keeps the lean free only at its end', () => {
    const band = onlyRule('.skill-toggle + .skill-band');
    expect(band.get('--skill-band-height')).toBe('3rem');
    expect(band.get('margin-inline')).toBe('0 var(--skill-band-lean)');
    expect(band.has('min-height')).toBe(false);
  });
});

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

  it('keep the star digits of the read table under its fixed names', () => {
    expect(onlyRule('.spec-star').get('isolation')).toBe('isolate');
  });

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

describe('the rounding (direction.md 4.1)', () => {
  // Buttons and chips are round rects, never pills. Only marks and dots may be fully round.
  // The portrait's drawn head and shoulders are marks too (direction.md 5.15).
  const MARKS = [
    '.copy-warning-mark',
    '.visibility-dot',
    '.portrait-shape::before',
    '.portrait-shape > span',
    '.account-state.is-linked::before',
    // The home's face chips, 28px round (direction.md 62.3).
    '.home-chip img, .home-chip-none',
    // 업데이트 소식's pickup face chips, 24px round (direction.md 71.6).
    '.home-note-face img, .home-note-noface',
    // The toast's 20px round mark (direction.md 65.4).
    '.toast-mark',
    // 내 모집 기록's round faces and the warnings' round "!" (direction.md 63.4, 63.5, 63.6).
    '.rr-chip-face',
    '.rr-pick-face',
    '.rr-warning-mark',
    // The banner row's drawn radio mark, as the share dialog's (design audit E11).
    '.rr-pick-dot',
    // The inline "?" and its focus ring (direction.md 70), and the switch knob (72.2).
    '.help-button.is-inline .help-button-face',
    '.help-button.is-inline:focus-visible',
    '.rr-switch input::after',
  ];

  it('draws no pill and no circle except the marks', () => {
    const round = (value: string) =>
      value.includes('--radius-pill') || value.includes('999px') || value.includes('50%');
    const found = declarationsNamed('border-radius', round).filter(
      (line) => !MARKS.some((mark) => line.startsWith(`${mark}:`)),
    );
    expect(found).toEqual([]);
  });
});

describe('the frame, the home and 제안/문의 after the 2026-12-24 drift pass', () => {
  it('draws the toast glyph in --paper, 3:1 or more on both discs in both themes (H6)', () => {
    expect(onlyRule('.toast-mark::before').get('background-color')).toBe('var(--paper)');
    for (const theme of ['light', 'dark'] as const) {
      const values = tokens(theme);
      for (const disc of ['--link', '--error']) {
        const ratio = contrast(values.get('--paper') ?? '', values.get(disc) ?? '');
        expect(ratio, `${theme} ${disc}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('leaves 3.5rem of scrim beside the drawer at every width (F6)', () => {
    expect(onlyRule('.frame-drawer-dialog').get('width')).toBe('min(100% - 3.5rem, 22.5rem)');
  });

  it('holds a short page to the visible height, 100vh where there is no dvh (F8)', () => {
    expect(onlyRule('.site').get('min-height')).toBe('100vh');
    expect(onlyRule('.site', ['@supports (height: 100dvh)']).get('min-height')).toBe('100dvh');
  });

  it('places the rail name label 8px past the 72px rail, never over it (I2)', () => {
    const at = RULES.filter((rule) =>
      rule.selector.endsWith('> :is(.frame-word, .rail-tip, .theme-toggle-label)'),
    ).map((rule) => rule.declarations.get('inset-inline-start'));
    expect(at).toEqual(['calc(4.5rem + 8px)']);
  });

  it('turns the home pickups chevron in 120ms, only without reduced motion (G20)', () => {
    const chevron = '.home-pickups-next > summary > .home-pickups-title::before';
    expect(onlyRule(chevron).has('transition')).toBe(false);
    const moving = ['@media (prefers-reduced-motion: no-preference)'];
    expect(onlyRule(chevron, moving).get('transition')).toBe('transform 120ms');
  });

  it("rounds the home's schedule slot as a card, 8px (G11)", () => {
    expect(onlyRule('.home-slot').get('border-radius')).toBe('var(--radius-m)');
  });

  it('lays a 보낸 문의 row by its column, not the window (F4)', () => {
    expect(onlyRule('.inquiry-sent').get('container')).toBe('inquiry-sent / inline-size');
    expect(
      onlyRule('.inquiry-row summary', ['@container inquiry-sent (inline-size >= 40rem)']).get(
        'grid-template-areas',
      ),
    ).toBe('"kind line date status"');
  });
});

describe('the shared help button (2026-12-22, direction A "버튼 판")', () => {
  it('is a 44px target that keeps its row, a slanted 30 by 28 plate, blue while open', () => {
    const button = onlyRule('.help-button');
    expect([button.get('width'), button.get('height'), button.get('margin-block')]).toEqual([
      '44px',
      '44px',
      '-6px',
    ]);
    const face = onlyRule('.help-button-face');
    expect([face.get('width'), face.get('height')]).toEqual(['30px', '28px']);
    expect(onlyRule('.help-button-face::before, .help-button-face::after').get('transform')).toBe(
      'skewx(-10deg)',
    );
    expect(
      onlyRule('.help-button[aria-expanded="true"] .help-button-face::before').get('background'),
    ).toContain('#6fddff');
    // The plate stays light in dark, so the hover ring is its fixed ink, not the theme's --link.
    const hover = onlyRule('.help-button:hover .help-button-face::before').get('box-shadow');
    expect(hover).not.toContain('var(--link)');
    expect(hover).toContain('var(--sub-ink)');
    // The retired 20px plate (size s) is gone (direction.md 70).
    expect(
      RULES.some(
        (rule) => rule.selector.includes('.is-s') && rule.selector.includes('help-button'),
      ),
    ).toBe(false);
  });

  it('draws inline help as a thin 20px circle in a 28px target, 44px under a 40rem window (70)', () => {
    const inline = onlyRule('.help-button.is-inline');
    expect([inline.get('width'), inline.get('height'), inline.get('margin-block')]).toEqual([
      '28px',
      '28px',
      '-4px',
    ]);
    const phone = onlyRule('.help-button.is-inline', ['@media (width < 40rem)']);
    expect([
      phone.get('width'),
      phone.get('height'),
      phone.get('margin-block'),
      phone.get('margin-inline'),
    ]).toEqual(['44px', '44px', '-12px', '-8px']);
    const face = onlyRule('.help-button.is-inline .help-button-face');
    expect([face.get('width'), face.get('height'), face.get('border-radius')]).toEqual([
      '20px',
      '20px',
      '50%',
    ]);
    expect(face.get('box-shadow')).toBe('inset 0 0 0 1.5px currentcolor');
    // No plate, facet or foot in any state.
    expect(
      onlyRule(
        '.help-button.is-inline .help-button-face::before, .help-button.is-inline .help-button-face::after',
      ).get('content'),
    ).toBe('none');
    expect(
      onlyRule('.help-button.is-inline[aria-expanded="true"] .help-button-face').get('background'),
    ).toBe('color-mix(in srgb, var(--link) 14%, transparent)');
  });
});

describe('the small text actions (direction.md 72.3, 72.7)', () => {
  it('are 44px tall under a 40rem window and 28px from 40rem', () => {
    expect(onlyRule('.text-action').get('min-height')).toBe('2.75rem');
    expect(onlyRule('.text-action.is-compact', ['@media (width >= 40rem)']).get('min-height')).toBe(
      '28px',
    );
  });
});

describe('the terrain icons', () => {
  const rem = (value: string | undefined) => Number.parseFloat(value ?? '');
  // The terrain pictures are drawn 51-57% of their height (the type picture 100%): drawn at 1.8
  // times the box height, a terrain is as high as the type next to it.
  const SCALE = 1.8;

  it('draw as high as the type icon in text (16px) and in the list filter (20px)', () => {
    const icon = onlyRule('.game-icon');
    const large = onlyRule('.game-icon.is-large');
    const terrain = onlyRule('.game-icon.terrain-icon');
    const terrainLarge = onlyRule('.game-icon.terrain-icon.is-large');
    // The box keeps the height and margins of every game icon: the line stays as it was.
    for (const rule of [terrain, terrainLarge]) {
      expect(rule.has('height')).toBe(false);
      expect(rule.has('margin-right')).toBe(false);
      expect(rule.has('vertical-align')).toBe(false);
    }
    expect(rem(terrain.get('mask-size'))).toBeCloseTo(rem(icon.get('height')) * SCALE, 5);
    expect(rem(terrainLarge.get('mask-size'))).toBeCloseTo(rem(large.get('height')) * SCALE, 5);
    // Wide enough for the widest drawing (78% of the picture).
    expect(rem(terrain.get('width'))).toBeGreaterThanOrEqual(rem(terrain.get('mask-size')) * 0.78);
    expect(rem(terrainLarge.get('width'))).toBeGreaterThanOrEqual(
      rem(terrainLarge.get('mask-size')) * 0.78,
    );
  });

  it('show the whole picture on the 보스 정보 pick buttons (32px)', () => {
    const xl = onlyRule('.segments .game-icon.terrain-icon.is-xl');
    expect([xl.get('width'), xl.get('height'), xl.get('mask-size')]).toEqual([
      '2rem',
      '2rem',
      'contain',
    ]);
  });
});

describe('the board card like mark (direction.md 5.8 "Line 3", 5.9 "Like mark place")', () => {
  it('is a part of line 3 with no plate of its own', () => {
    const mark = onlyRule('.mine-likes');
    for (const name of ['background', 'box-shadow', 'backdrop-filter', 'border-radius', 'color']) {
      expect(mark.has(name)).toBe(false);
    }
    expect(mark.get('gap')).toBe('0.25rem');
    expect(mark.get('font-variant-numeric')).toBe('tabular-nums');
    expect(mark.get('white-space')).toBe('nowrap');
  });

  it('draws the same rule as the score, in the gap before it', () => {
    const rule = onlyRule('.ig-score::before, .mine-likes::before');
    expect(rule.get('background')).toBe('rgb(255 255 255 / 0.35)');
    expect(rule.get('left')).toBe('calc(-1 * var(--meta-gap) - 1px)');
    const meta = onlyRule('.ig-meta');
    expect(meta.get('gap')).toBe('2px calc(2 * var(--meta-gap) + 1px)');
    // A part that wraps to the start of a line shows no rule: the row clips its left edge.
    expect(meta.get('clip-path')).toBe('inset(-1rem -4rem -1rem -2px)');
    expect(onlyRule('.ig-where').get('white-space')).toBe('nowrap');
  });

  it('lays a band of the card gradient behind the row, flat on a phone', () => {
    const band = onlyRule('.ig-meta::after');
    expect(band.get('z-index')).toBe('-1');
    // At the gradient's start color: the colored type words pass 4.5:1 over white art (5.8).
    expect(band.get('background')).toBe(
      'linear-gradient(to right, transparent, var(--mine-scrim-start) 30%, var(--mine-scrim-start) calc(100% - 3rem), transparent)',
    );
    expect(onlyRule('.future-season').get('background')).toBe('rgb(13 35 66 / 0.7)');
    expect(onlyRule('.ig-meta').get('width')).toBe('fit-content');
    // On a phone the band is flat to 3rem before its end, behind the type words.
    expect(
      Object.fromEntries(
        onlyRule('.ig-meta:where(:not(.future-card *))::after', ['@media (width < 40rem)']),
      ),
    ).toEqual({
      content: '""',
      background:
        'linear-gradient(to right, var(--mine-scrim-start) calc(100% - 3rem), transparent)',
    });
  });

  it('stays in the row at every width: no rule moves it', () => {
    const moved = RULES.filter(
      (rule) => rule.selector.includes('.mine-likes') && rule.within.length > 0,
    ).map((rule) => `${rule.within.join(' ')} ${rule.selector}`);
    expect(moved).toEqual([]);
    expect(SOURCE).not.toContain('@container mine-card');
  });
});

describe('the vertical place of digits and Latin capitals (direction.md 3.4)', () => {
  it('drops .num in half-pixel steps, moving only the ink, with tabular figures', () => {
    const num = onlyRule('.num');
    expect(Object.fromEntries(num)).toEqual({
      position: 'relative',
      top: 'round(0.075em - 0.5px, 0.5px)',
      'font-variant-numeric': 'tabular-nums',
    });
  });

  it('is the only place of that drop, and nothing else sets the place of .num', () => {
    const others = RULES.filter(
      (rule) => rule.selector !== '.num' && /\.num\b/.test(rule.selector),
    );
    expect(others.map((rule) => rule.selector)).toEqual([]);
    expect(
      RULES.filter((rule) => rule.declarations.get('top') === 'round(0.075em - 0.5px, 0.5px)'),
    ).toHaveLength(1);
  });

  it('gives no margin, padding or line height to .num, so nothing around it moves', () => {
    for (const property of ['margin', 'padding', 'line-height', 'display', 'transform']) {
      expect(onlyRule('.num').has(property)).toBe(false);
    }
  });
});

// direction.md 31.1 "Account place, one height" and "More below, more above".
describe('the sidebar account place and the menu list cue', () => {
  const wide = ['@media (width >= 64rem)'];
  const forced = [...wide, '@media (forced-colors: active)'];
  const scroll = '.frame-side:not([data-collapsed]) .frame-nav-scroll';

  it("keeps the plate's height, two rows' when remembered, an icon's in the rail", () => {
    expect(onlyRule('.frame-account-place').get('min-height')).toBe('2.9375rem');
    expect(onlyRule('.frame-account-place[data-rows="2"]').get('min-height')).toBe('4.375rem');
    expect(
      onlyRule('.frame-side[data-collapsed] .frame-account-place', wide).get('min-height'),
    ).toBe('2.75rem');
  });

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

  it('puts the skip link over the rail, under the toasts', () => {
    const layer = (selector: string, within: string[] = []) =>
      Number(onlyRule(selector, within).get('z-index'));
    expect(layer('.skip-link')).toBeGreaterThan(
      layer('.site-frame > .frame-side[data-collapsed]', wide),
    );
    expect(layer('.skip-link')).toBeLessThan(layer('.toasts'));
  });

  it('gives the list a thin scroll bar, so that it takes less of the rows', () => {
    expect(
      onlyRule('.frame-side:not([data-collapsed]) .frame-nav-list', wide).get('scrollbar-width'),
    ).toBe('thin');
  });
});

// direction.md 3.5: with the font's metric overrides the old per-place nudges are gone, and the
// values measured again in PR 130 stay put. A nudge coming back would set the text off again.
describe('text centring without nudges (direction.md 3.5)', () => {
  it('keeps the party tab on equal block padding, the pickup band on 1px over 2px', () => {
    expect(onlyRule('.party-tab').get('padding')).toBe('0 1.375rem 0 0.875rem');
    // Forced colors only: the chosen tab's 2px line takes the place of this padding.
    expect(onlyRule('.party-tab', ['@media (forced-colors: active)']).get('padding-bottom')).toBe(
      '2px',
    );
    // The band (43.5 item 6) sits on whole pixels now: its word's ink is half a pixel low in the
    // 16px line, so 1.5px each side rounded it 1px low in Chromium; 1px over 2px centres it.
    // The 6.5px at the right is the slant's: the word sits on the middle of the band as seen.
    expect(onlyRule('.portrait-badge').get('padding')).toBe('1px 6.5px 2px 0');
    // 1.5px, not 2px: on the old 48px plate the 14px account name sat 1px low in Chromium; the
    // plate is 47px now.
    expect(onlyRule('.frame-account').get('padding')).toBe('1.5px 4px 1.5px 12px');
  });

  it('gives the 24px editor title its 2px at the bottom (rule 4)', () => {
    expect(onlyRule('.editor-title-input').get('padding')).toBe('0 0.75rem 2px');
  });

  it('keeps whole-pixel lines where a fraction put the text off its middle', () => {
    // In em, rounded: they still grow with a larger default font size (PR 130 review).
    expect(onlyRule('.pc-notice', ['@media (width < 48rem)']).get('line-height')).toBe(
      'round(1.7em, 1px)',
    );
    expect(onlyRule('.read-band .ig-boss-name').get('line-height')).toBe('round(up, 1.15em, 1px)');
    // The same em rule on the phone (18px: 21px), not a 1.15 line (20.7px) again.
    expect(
      RULES.filter((rule) => rule.selector === '.read-band .ig-boss-name').map(
        (rule) => rule.within,
      ),
    ).toEqual([[]]);
    expect(onlyRule('.mine-link .ig-meta', ['@media (width < 40rem)']).get('line-height')).toBe(
      'round(down, 1.5em, 1px)',
    );
  });

  it('keeps the sky ticks as tall as the text beside them', () => {
    // The tick stands on the text's baseline (a flex item), so it moves with the text with the
    // font's metric overrides and without them (e2e/font-metrics.spec.ts).
    const card = onlyRule('.pc::before');
    expect([card.get('position'), card.get('top'), card.get('height')]).toEqual([
      'relative',
      '0.5px',
      '15.5px',
    ]);
    expect(card.has('bottom')).toBe(false);
    const phone = onlyRule('.pc::before', ['@media (width < 40rem)']);
    expect([phone.get('top'), phone.get('height')]).toEqual(['1px', '14px']);
    const read = onlyRule('.read-content::before');
    expect([read.get('top'), read.get('height')]).toEqual(['1.5px', '14.5px']);
    expect(read.has('bottom')).toBe(false);
  });

  it('moves the card like count by a transform, and the band word by whole-pixel padding', () => {
    expect(onlyRule('.mine-likes .react-count').get('transform')).toBe('translatey(0.4px)');
    const band = onlyRule('.portrait-badge');
    expect(band.get('line-height')).toBe('16px');
    expect(band.get('padding')).toBe('1px 6.5px 2px 0');
  });

  it('puts the stars of a 내 학생 card on the middle of the slanted band as seen', () => {
    expect(onlyRule('.mys-stars').get('padding')).toBe('1px 6px 1px 0');
  });

  it('draws the 내 학생 star band as tall as the shared portrait band (C8)', () => {
    // 16px line + 1px + 2px on the portrait band; 17px + 1px + 1px for the stars, which have no
    // ink to lift.
    const tall = (rule: Map<string, string>, height: string) => {
      const [top, , bottom] = (rule.get('padding') ?? '').split(' ').map(Number.parseFloat);
      return Number.parseFloat(rule.get(height) ?? '') + top + bottom;
    };
    expect(tall(onlyRule('.mys-stars'), 'height')).toBe(19);
    expect(tall(onlyRule('.portrait-badge'), 'line-height')).toBe(19);
  });
});

describe('the like heart and its count (direction.md 3.4, 5.9, 5.10)', () => {
  it('give the count a line as tall as the 16px heart, so their middles meet', () => {
    const heart = onlyRule('.like-heart');
    expect([heart.get('width'), heart.get('height')]).toEqual(['16px', '16px']);
    for (const selector of ['.react-button', '.mine-likes']) {
      const mark = onlyRule(selector);
      expect(mark.get('display')).toBe('inline-flex');
      expect(mark.get('align-items')).toBe('center');
      expect(mark.get('line-height')).toBe('16px');
    }
  });

  it('keep the card mark as tall as the row’s 1.25 line, so its rule does not shrink', () => {
    expect(onlyRule('.mine-likes').get('padding-block')).toBe('calc((1.25em - 16px) / 2)');
  });

  it('keep the heart picture in the middle of its own box', () => {
    const heart = onlyRule('.like-heart');
    expect(heart.get('background-position')).toBe('center');
    expect(heart.get('background-size')).toBe('contain');
    expect(heart.has('top')).toBe(false);
  });
});

describe('the terrain pictures beside words (direction.md 3.4)', () => {
  const LIFT = 'center calc(50% - 1px)';

  it('lift the bottom-heavy picture 1px inside its box on the card line 3 and the filter segments', () => {
    const lift = onlyRule(
      '.ig-meta .ig-terrain .game-icon.terrain-icon, .filter .segments.is-plate .game-icon.terrain-icon:not(.is-xl)',
    );
    expect(Object.fromEntries(lift)).toEqual({ 'mask-position': LIFT });
  });

  it('start the first chip of the card line 3 inside the title edge, not outside it', () => {
    expect(onlyRule('.ig-meta .game-icon.terrain-icon.is-large').get('margin-inline')).toBe(
      '-0.225rem -0.25rem',
    );
  });

  it('lift it nowhere else: not 미래시, the pick buttons, TerrainName, the type icons or the hearts', () => {
    const lifted = RULES.filter((rule) => rule.declarations.get('mask-position') === LIFT);
    expect(lifted.map((rule) => rule.selector)).toEqual([
      '.ig-meta .ig-terrain .game-icon.terrain-icon, .filter .segments.is-plate .game-icon.terrain-icon:not(.is-xl)',
    ]);
    expect(onlyRule('.game-icon').get('mask-position')).toBe('center');
    for (const rule of RULES.filter((each) =>
      /future|type-icon|heart|choice|icon-name/.test(each.selector),
    )) {
      expect(rule.declarations.has('mask-position')).toBe(false);
    }
    // Scoped by its places, never a bare terrain rule.
    for (const rule of RULES.filter((each) => each.declarations.has('mask-position'))) {
      expect(rule.selector).not.toMatch(/(^|,\s*)\.(game-icon\.)?terrain-icon\b/);
    }
  });
});

describe('the type colors (direction.md 2.5)', () => {
  const colors = [
    ...new Set([...Object.values(TYPE_COLORS), ...Object.values(BOSS_ATTACK_COLORS)]),
  ];

  it('give 분해 and 복합 green in both themes', () => {
    expect(ROOT.get('--type-green')).toBe('#137974');
    expect(ROOT.get('--type-green-on')).toBe('#ffffff');
    expect(ROOT.get('--type-green-ink')).toBe('light-dark(#137873, #499894)');
    expect(onlyRule('.fcard[data-type="chemical"]').get('--fc-band')).toBe('#137974');
  });

  it.each(colors)('draw %s as an icon, on art and in forced colors', (color) => {
    expect(ROOT.has(`--type-${color}`)).toBe(true);
    // The ink where the type has one (2.5: a mark on the page), else the type color.
    const ink = ROOT.has(`--type-${color}-ink`) ? `--type-${color}-ink` : `--type-${color}`;
    expect(onlyRule(`.type-icon.type-${color}`).get('background-color')).toBe(`var(${ink})`);
    expect(onlyRule(`.ig-type.is-${color}`).has('color')).toBe(true);
    const forced = RULES.find(
      (rule) =>
        rule.within.includes('@media (forced-colors: active)') &&
        rule.selector.includes('.type-icon.type-red'),
    );
    expect(forced?.selector.split(/,\s*/)).toContain(`.type-icon.type-${color}`);
  });
});

describe('the party notice (direction.md 29.4, 29.9)', () => {
  it('is the --mist box with a 4px --sky-press bar, and a CanvasText border in forced colors', () => {
    const box = onlyRule('.party-status');
    expect([
      box.get('background'),
      box.get('border-left'),
      box.get('border-radius'),
      box.get('font-size'),
    ]).toEqual(['var(--mist)', '4px solid var(--sky-press)', 'var(--radius-s)', 'var(--size-sm)']);
    expect(onlyRule('.party-status.is-empty').get('border')).toBe('0');
    const forced = onlyRule('.party-status:not(.is-empty)', ['@media (forced-colors: active)']);
    expect(forced.get('border')).toBe('1px solid canvastext');
  });

  it('pins 되돌리기 at the right end, a compact white plate with a --line-strong edge', () => {
    const undo = onlyRule('.party-status .party-undo');
    expect([undo.get('margin-left'), undo.get('--ig-edge')]).toEqual([
      'auto',
      'var(--line-strong)',
    ]);
    // The family's compact size: a 44px press box (2.75rem), the one 36px plate (96).
    expect(
      onlyRule(':is(.ig-sub, .ig-ok, .ig-final, .ig-danger).is-compact').get('min-height'),
    ).toBe('var(--control-hit)');
  });

  it("gives 되돌리기 the lock's off look in the locked editor", () => {
    const off = onlyRule('.editor-lock.is-locked .party-undo::before');
    expect([off.get('background'), off.get('outline')]).toEqual([
      'none',
      '1.5px dashed var(--line-off)',
    ]);
    expect(onlyRule('.editor-lock.is-locked .party-undo').get('color')).toBe('var(--ink-muted)');
  });
});

describe('the folds and the season box (direction.md 29.2)', () => {
  it('gives the three fold summaries one drawn chevron at the right end', () => {
    const summary = onlyRule('.fold-summary');
    expect(summary.get('padding-right')).toBe('3.5rem');
    expect(summary.get('list-style')).toBe('none');
    const mark = onlyRule('.fold-summary::after');
    expect(['width', 'height', 'right', 'top', 'translate'].map((name) => mark.get(name))).toEqual([
      '16px',
      '16px',
      'var(--space-4)',
      '50%',
      '0 -50%',
    ]);
    expect(mark.get('background-color')).toBe('var(--ink)');
    expect(mark.get('mask-image')).toBe('url("../assets/fold-chevron.svg")');
    expect(onlyRule('details[open] > .fold-summary::after').get('rotate')).toBe('180deg');
    // The turn moves only for those who allow motion; the hover only where there is one.
    expect(
      onlyRule('.fold-summary::after', ['@media (prefers-reduced-motion: no-preference)']).get(
        'transition',
      ),
    ).toBe('rotate 0.2s ease');
    expect(onlyRule('.fold-summary:hover', ['@media (hover: hover)']).get('background')).toBe(
      'var(--fog)',
    );
    expect(onlyRule('.fold-summary:focus-visible').get('outline-offset')).toBe('-2px');
    expect(
      onlyRule('.fold-summary::after', ['@media (forced-colors: active)']).get('background-color'),
    ).toBe('canvastext');
    // 상세 조건 keeps the same drawing at its start, turned over when open.
    expect(onlyRule('.filter-detail-chevron').get('mask-image')).toBe(
      'url("../assets/fold-chevron.svg")',
    );
    expect(
      onlyRule('.filter-detail-toggle[aria-expanded="true"] .filter-detail-chevron').get('rotate'),
    ).toBe('180deg');
    // In forced colors it is painted in the system's button text, not the author's ink.
    expect(
      onlyRule('.filter-detail-chevron', ['@media (forced-colors: active)']).get(
        'background-color',
      ),
    ).toBe('buttontext');
  });

  it('makes the closed season box a 44px field the width of its cell, on the plate', () => {
    expect(onlyRule('.season-picker .boss-picker-anchor').get('width')).toBe('100%');
    const box = onlyRule('.season-picker .boss-picker-box');
    expect(['min-height', 'padding', 'background'].map((name) => box.get(name))).toEqual([
      'var(--control-hit)',
      '0 2.5rem 0 0.75rem',
      undefined,
    ]);
    expect(onlyRule('.season-picker .boss-picker-caret').get('width')).toBe('2.5rem');
    expect(onlyRule('.season-picker .boss-picker-box .season-number').get('font-size')).toBe(
      'var(--size-md)',
    );
    const name = onlyRule('.season-picker .boss-picker-box .boss-row-name');
    expect([name.get('font-size'), onlyRule('.boss-row-name').get('font-weight')]).toEqual([
      'var(--size-xs)',
      '700',
    ]);
    expect(onlyRule('.season-picker .boss-picker-box .boss-row-tags').get('font-size')).toBe(
      'var(--size-2xs)',
    );
    // The open list keeps its 56px rows.
    expect(onlyRule('.season-picker .boss-option').get('min-height')).toBe('3.5rem');
  });
});

describe('the panel of a save that did not go through', () => {
  // WebKit scrolls the focused 다시 불러오기 to the very top: without the margin it and the panel's
  // words are behind the sticky bar, and Enter drops the edits unseen (e2e/editor.spec.ts).
  it('stops the scroll under the sticky bar, with room for the words above the focused button', () => {
    expect(onlyRule('.editor-panel').get('scroll-margin-top')).toBe('5.5rem');
    expect(onlyRule('.editor-panel [data-focus]').get('scroll-margin-top')).toBe('14rem');
  });
});

describe('the game button family as the primary (direction.md 5.2, 30)', () => {
  const FAMILY = '.ig-sub, .ig-ok, .ig-final, .ig-danger';

  it('retires the sky primary button and its hover token', () => {
    expect(RULES.filter((rule) => rule.selector.includes('primary-button'))).toEqual([]);
    expect(ROOT.has('--sky-hover')).toBe(false);
    // Still the 넣을 자리 border and the party notice's bar.
    expect(ROOT.has('--sky-press')).toBe(true);
  });

  it('draws the blue like the game: a lighter middle band, a navy rim and a dark foot', () => {
    const ok = onlyRule('.ig-ok');
    expect(['--ig-plate', '--ig-edge', '--ig-drop'].map((name) => ok.get(name))).toEqual([
      'linear-gradient(90deg, #6fddff 0%, #98efff 42%, #98efff 58%, #6fddff 100%)',
      'rgb(10 43 88 / 0.55)',
      '0 1.5px 0 rgb(11 38 72 / 0.72), 0 2px 3.5px rgb(12 30 47 / 0.48)',
    ]);
    expect(onlyRule(`:is(${FAMILY})::before`).get('box-shadow')).toBe(
      'inset 0 0 0 1px var(--ig-edge), var(--ig-drop)',
    );
  });

  it('draws the red like the blue: a flat plate, a dark red rim and foot, a red-brown word', () => {
    // direction.md 5.2 "Four colours by role": the yes that removes something real.
    const danger = onlyRule('.ig-danger');
    expect(
      ['--ig-plate', '--ig-edge', '--ig-drop', '--ig-ink'].map((name) => danger.get(name)),
    ).toEqual([
      '#ff6a4a',
      'rgb(110 22 6 / 0.55)',
      '0 1.5px 0 rgb(92 18 6 / 0.72), 0 2px 3.5px rgb(47 12 8 / 0.48)',
      'var(--danger-ink)',
    ]);
    expect(tokens('light').get('--danger-ink')).toBe('#4a0b03');
    expect(tokens('dark').get('--danger-ink')).toBe('#4a0b03');
    expect(contrast('#4a0b03', '#ff6a4a')).toBeGreaterThanOrEqual(5.5);
  });

  it('lays the pattern at .6 on the blue and white, .75 on the yellow', () => {
    expect(onlyRule(FAMILY).get('--ig-art')).toBe('0.6');
    expect(onlyRule('.ig-final').get('--ig-art')).toBe('0.75');
    expect(onlyRule(`:is(${FAMILY}).has-art::after`).get('opacity')).toBe('var(--ig-art)');
  });

  it('gives the yellow its brown word, hover too, the same in both themes', () => {
    expect(tokens('light').get('--final-ink')).toBe('#662d16');
    expect(tokens('dark').get('--final-ink')).toBe('#662d16');
    expect(onlyRule('.ig-final').get('--ig-ink')).toBe('var(--final-ink)');
    expect(onlyRule(FAMILY).get('color')).toBe('var(--ig-ink)');
    expect(onlyRule(`:is(${FAMILY}):hover`).get('color')).toBe('var(--ig-ink)');
    expect(contrast('#662d16', '#fdea4b')).toBeGreaterThanOrEqual(4.5);
    for (const stop of ['#6fddff', '#98efff']) {
      expect(contrast('#2d4664', stop)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('lays the faint left facet over the plate, the plate last', () => {
    expect(onlyRule(`:is(${FAMILY})::before`).get('background')).toBe(
      'linear-gradient(298deg, transparent 74%, var(--ig-facet-far) 74%), var(--ig-plate)',
    );
    // Forced colors draw a system plate: no wedge on it.
    expect(
      onlyRule(`:is(${FAMILY})::before`, ['@media (forced-colors: active)']).get(
        'background-image',
      ),
    ).toBe('none');
    // Off drops the whole fill, the facet with it.
    expect(onlyRule(`:is(${FAMILY})[aria-disabled="true"]::before`).get('background')).toBe('none');
  });

  // The facet's rgb(r g b / a) over each plate stop, as the browser composites it.
  const over = (facet: string, plate: string) => {
    const [r, g, b, alpha] = (facet.match(/[\d.]+/g) ?? []).map(Number);
    const base = (plate.match(/[0-9a-f]{2}/gi) ?? []).map((part) => Number.parseInt(part, 16));
    return `#${[r, g, b]
      .map((value, i) => Math.round(value * alpha + base[i] * (1 - alpha)))
      .map((value) => value.toString(16).padStart(2, '0'))
      .join('')}`;
  };

  it.each(['light', 'dark'] as const)(
    '%s: keeps the count of 상세 조건 readable on the deeper facet',
    (theme) => {
      // The facet is a pseudo-element, which axe does not see under the words.
      const values = tokens(theme);
      const color = onlyRule('.filter-detail-count').get('color') ?? '';
      const ink = values.get(color.replace(/^var\((.*)\)$/, '$1')) ?? color;
      const facet = onlyRule(FAMILY).get('--ig-facet') ?? '';
      expect(contrast(ink, over(facet, values.get('--sub-plate') ?? ''))).toBeGreaterThanOrEqual(
        4.5,
      );
    },
  );

  it('keeps the word over the left facet at the lowest contrast 5.2 records', () => {
    const light = tokens('light');
    // The blue's darkest stop under the wedge is 5.47:1, under 5.2's 6.08 (over the pattern) but
    // above 4.5; its light band is 6.31. The white is 8.18 and the yellow 7.97.
    const kinds = [
      { rule: FAMILY, plates: [light.get('--sub-plate') ?? ''], ink: '#2d4664', lowest: 7.68 },
      { rule: '.ig-ok', plates: ['#6fddff'], ink: '#2d4664', lowest: 5.46 },
      { rule: '.ig-ok', plates: ['#98efff'], ink: '#2d4664', lowest: 6.08 },
      { rule: '.ig-final', plates: ['#fdea4b'], ink: '#662d16', lowest: 7.74 },
      { rule: '.ig-danger', plates: ['#ff6a4a'], ink: '#4a0b03', lowest: 5.19 },
    ];
    expect(light.get('--sub-ink')).toBe('#2d4664');
    for (const { rule, plates, ink, lowest } of kinds) {
      const facet = onlyRule(rule).get('--ig-facet-far') ?? '';
      for (const plate of plates) {
        expect(contrast(ink, over(facet, plate)), `${rule} on ${plate}`).toBeGreaterThanOrEqual(
          lowest,
        );
      }
    }
  });

  it('keeps one compact size and no red-word rule for the family', () => {
    expect(RULES.filter((rule) => rule.selector === `:is(${FAMILY}).is-compact`)).toHaveLength(1);
    // The red word retired (direction.md 5.2 "Four colours by role"): the red is ig-danger.
    expect(RULES.filter((rule) => rule.selector.includes('.is-danger'))).toEqual([]);
    // No element has the old .button class either: a rule on it would style nothing.
    expect(RULES.filter((rule) => /\.button(?![\w-])/.test(rule.selector))).toEqual([]);
  });

  it('dashes an off button in forced colors', () => {
    expect(
      onlyRule(`:is(${FAMILY})[aria-disabled="true"]::before`, [
        '@media (forced-colors: active)',
      ]).get('border'),
    ).toBe('1px dashed graytext');
  });
});

describe('the read spec table (direction.md 38.1)', () => {
  it('puts the star on no box, in either theme', () => {
    expect(SOURCE).not.toContain('--spec-star-ground');
    expect(onlyRule('.spec-star').get('background')).toBeUndefined();
  });

  it('centres every value column and its head; the student column stays at the start', () => {
    expect(onlyRule('.spec-table th, .spec-table td').get('text-align')).toBe('start');
    expect(
      onlyRule('.spec-table td, .spec-table thead th:not(:first-child)').get('text-align'),
    ).toBe('center');
  });
});

describe('the palette pieces (direction.md 38.2)', () => {
  it('stand the grip in a 14px gutter left of the frame, 4px from it, vertically centred', () => {
    const piece = onlyRule('.pal');
    expect(
      ['position', 'width', 'margin-inline-start', 'padding'].map((name) => piece.get(name)),
    ).toEqual(['relative', 'calc(100% - 14px)', '14px', '0 4px']);
    const grip = onlyRule('.pal > svg:first-child');
    expect(
      ['position', 'left', 'top', 'transform', 'margin-inline-end'].map((name) => grip.get(name)),
    ).toEqual(['absolute', '-16px', '50%', 'translatey(-50%)', undefined]);
  });

  it('set an EX step tag row 34px in, on three tracks, its line from the parent grip to its own', () => {
    const row = onlyRule('.pal-ex-tag');
    expect(
      ['width', 'margin-inline-start', 'grid-template-columns'].map((name) => row.get(name)),
    ).toEqual(['calc(100% - 34px)', '34px', 'auto minmax(0, 1fr) auto']);
    expect(onlyRule('.pal-ex-tag .student-name').get('grid-column')).toBe('2 / 4');
    expect(onlyRule('.pal-ex-tag-name').get('grid-column')).toBe('2');
    expect(onlyRule('.pal-ex-tag > .pal-end').get('grid-column')).toBe('3');
    const line = onlyRule('.pal-ex-tag::before');
    expect([line.get('left'), line.get('width')]).toEqual(['-31px', '14px']);
  });
});

describe('the label tabs (direction.md 4.2 "Label tabs")', () => {
  it('draws an 18px tab in a 2px --line-strong edge, the face frame at its corner', () => {
    const tab = onlyRule('.label-tab');
    expect(['height', 'border', 'border-radius'].map((name) => tab.get(name))).toEqual([
      '18px',
      '2px solid var(--line-strong)',
      'var(--tab-r)',
    ]);
  });

  it('on a face: 16px and 11px, its inner corners round, never past the face (direction.md 38.3)', () => {
    const corner = onlyRule('.face-tab-layer > .label-tab');
    expect(
      ['--tab-r', 'right', 'bottom', 'height', 'max-width', 'font-size', 'border-radius'].map(
        (name) => corner.get(name),
      ),
    ).toEqual(['var(--radius-m)', '0', '0', '16px', '100%', '11px', '5px 0 var(--tab-r) 5px']);
    // A tab as wide as the face is cut by a layer of the face's shape; the tile does not clip, so
    // the name bubble stays whole.
    const layer = onlyRule('.face-tab-layer');
    expect(
      ['position', 'inset', 'overflow', 'border-radius'].map((name) => layer.get(name)),
    ).toEqual(['absolute', '0', 'hidden', 'var(--radius-m)']);
    expect(onlyRule('.face-tile').get('overflow')).toBeUndefined();
    const cell = onlyRule('.face-tab-layer > .label-tab .label-tab-number');
    expect([cell.get('margin'), cell.get('padding')]).toEqual(['1px 1px 1px 0', '1px 1.5px 0']);
  });

  it('insets the number cell 1.5px from the frame, its corner R − 3.5', () => {
    const cell = onlyRule('.label-tab-number');
    expect([cell.get('margin'), cell.get('border-radius')]).toEqual([
      '1.5px 1.5px 1.5px 0',
      '2px 1px calc(var(--tab-r) - 3.5px) 2px',
    ]);
  });

  it('takes the kind fill away in forced colors, as from the paper tabs', () => {
    // As specific as .label-tab.is-basic and .is-copy, and later, so it wins over their fill.
    const forced = onlyRule('.label-tab, .label-tab.is-basic, .label-tab.is-copy', [
      '@media (forced-colors: active)',
    ]);
    expect([forced.get('background'), forced.get('color')]).toEqual(['canvas', 'canvastext']);
  });
});

describe('the editor card side layout (direction.md 37.2, 37.4)', () => {
  const WIDE = ['@container steps (inline-size >= 70rem)'];

  it('takes the cap off the steps box and makes the list an inline-size container', () => {
    expect(onlyRule('.steps-box').has('max-width')).toBe(false);
    expect(
      RULES.find(
        (rule) => rule.selector === '.edit-steps' && rule.declarations.has('container'),
      )?.declarations.get('container'),
    ).toBe('steps / inline-size');
  });

  it('puts the memo and the picture in a 20rem right column from the blocks row, on a 70rem list', () => {
    const card = onlyRule('.tactic-card:has(> .card-side > *, > .card-editor > .card-side)', WIDE);
    expect(['grid-template-columns', 'grid-template-rows'].map((name) => card.get(name))).toEqual([
      'minmax(0, 1fr) 20rem',
      'repeat(10, auto) 1fr',
    ]);
    const side = onlyRule(
      '.tactic-card > .card-side:has(> *), .tactic-card > .card-editor > .card-side',
      WIDE,
    );
    expect(['grid-column', 'grid-row', 'border-left'].map((name) => side.get(name))).toEqual([
      '2',
      '2 / -1',
      '2px dotted var(--line)',
    ]);
  });
});

describe('the list filter: one 44px box height, icons centred by their ink (direction.md 40.1b, 40.8)', () => {
  const BOXES = ['.filter-boss .boss-picker-box', '.ig-sub.is-filter'];

  it('makes every condition box 44px at every width', () => {
    for (const selector of BOXES) {
      expect(onlyRule(selector).get('min-height'), selector).toBe('var(--control-hit)');
      const narrower = RULES.filter(
        (rule) =>
          rule.selector === selector &&
          rule.within.length > 0 &&
          rule.declarations.has('min-height'),
      );
      expect(narrower, selector).toEqual([]);
    }
    // The shared controls are 44px in a filter and outside it (51.2c).
    for (const selector of ['.dropdown-box', '.segments.is-plate > .segment', '.ig-field']) {
      expect(onlyRule(selector).get('min-height'), selector).toBe('var(--control-hit)');
    }
    // The boss box is that tall and no taller: one name line, no block padding.
    expect(onlyRule('.filter-boss .boss-picker-box').get('height')).toBe('var(--control-hit)');
  });

  it('makes the boss box 240px with a small picture, its open list still 384px (40.1b)', () => {
    const wide = ['@media (width >= 48rem)'];
    expect(onlyRule('.filter-boss .boss-picker-anchor', wide).get('width')).toBe('15rem');
    const list = onlyRule('.filter-boss .boss-picker-list', wide);
    expect(['right', 'box-sizing', 'width'].map((name) => list.get(name))).toEqual([
      'auto',
      'border-box',
      '24rem',
    ]);
    expect(onlyRule('.filter-boss .boss-picker-box').get('padding')).toBe('0 32px 0 16px');
    expect(onlyRule('.filter-boss .boss-picker-box .boss-row-text').get('max-width')).toBe('100%');
    expect(onlyRule('.filter-boss .boss-picker-box .boss-row-name').get('font-size')).toBe(
      'var(--size-xs)',
    );
    const banner = onlyRule('.filter-boss .boss-picker-box .boss-row-banner');
    expect(['max-width', 'object-position', 'mask-image'].map((name) => banner.get(name))).toEqual([
      '120px',
      '70% center',
      'linear-gradient(to left, transparent 1.25rem, #000 3rem, #000 70%, transparent)',
    ]);
  });

  it('pulls the terrain and type icons back by their empty start, in the filter segments only', () => {
    expect(
      onlyRule('.segments.is-plate .game-icon.terrain-icon:not(.is-xl)').get('margin-inline-start'),
    ).toBe('-0.25rem');
    expect(onlyRule('.segments.is-plate .game-icon.type-icon').get('margin-inline-start')).toBe(
      '-0.125rem',
    );
    // The 보스 정보 picks (32px) and the 16px meta icons keep their own margins.
    const loose = RULES.filter(
      (rule) =>
        /(^|,\s*)\.game-icon\.(terrain|type)-icon(\.is-large)?(\s*,|$)/.test(rule.selector) &&
        rule.declarations.has('margin-inline-start'),
    );
    expect(loose).toEqual([]);
  });

  // A border would add 2px to the 44px "×" and the 36px button inside (list.spec measures it).
  // An outline, not an inset shadow: forced colors drop shadows, and a child's ground covers them.
  it('draws the picked and condition chips’ 1px edge inside their height (C7)', () => {
    for (const selector of ['.picked', '.cond']) {
      const rule = onlyRule(selector);
      expect(rule.get('outline'), selector).toBe('1px solid var(--line-strong)');
      expect(rule.get('outline-offset'), selector).toBe('-1px');
      expect(rule.has('box-shadow'), selector).toBe(false);
      expect(rule.has('border'), selector).toBe(false);
    }
  });

  // Shows on the panel surface and on the 내 학생 sheet foot (paper; mist in dark), both themes.
  it('grounds the reset hover with --field, not the paper it can sit on', () => {
    expect(onlyRule('.filter-reset:hover').get('background')).toBe('var(--field)');
  });

  it("puts a student row's name on the first 44px line's middle by layout, not padding (D5)", () => {
    const label = onlyRule('.filter-section > .filter-label');
    expect(Object.fromEntries(label)).toEqual({
      display: 'flex',
      'align-items': 'center',
      'min-height': '2.75rem',
    });
    expect(onlyRule('.filter-fold .filter-section > .filter-label').get('min-height')).toBe('0');
  });

  it('gives every box of the phone fold the whole row, 난이도 too (F5)', () => {
    expect(onlyRule('.filter-fold .filter-row').get('grid-template-columns')).toBe(
      'minmax(0, 1fr)',
    );
  });

  it("keeps the picked chip's star line in the filter's file, under its own container (G18)", () => {
    const narrow = ['@container filter-picks (width < 22rem)'];
    expect(onlyRule('.picked .star-pick', narrow).get('grid-row')).toBe('2');
    expect(onlyRule('.filter-picks').get('container')).toBe('filter-picks / inline-size');
    const late = readFileSync(join(import.meta.dirname, 'styles/late-additions.css'), 'utf8');
    expect(late).not.toMatch(/picked|filter-picks|star-pick/);
  });

  it('pushes 초기화 to the end of the 상세 조건 row only, not in a sheet foot (E6)', () => {
    expect(onlyRule('.filter-reset').has('margin-inline-start')).toBe(false);
    expect(onlyRule('.filter-detail-bar > .filter-reset').get('margin-inline-start')).toBe('auto');
  });
});

describe('the editor card memo on a stacked card (direction.md 32.8 T4, Q23; 32.10)', () => {
  const stacked = ['@container steps (inline-size < 70rem)'];

  it("is one line, 36px, in the 시점 row's label column", () => {
    const field = onlyRule('.memo-edit > .ig-field.is-multi > .ig-field-input', stacked);
    expect(field.get('height')).toBe('2.25rem');
    expect(field.get('min-height')).toBe('2.25rem');
    expect(onlyRule('.memo-edit > .ig-field.is-multi > .ig-field-input').get('resize')).toBe(
      'none',
    );
    const legend = onlyRule('.timing-editor legend');
    const row = onlyRule('.memo-edit', stacked);
    expect(row.get('grid-template-columns')).toBe(`${legend.get('width')} minmax(0, 1fr)`);
    // The 시점 boxes start past the placed legend by the memo row's gap.
    expect(legend.get('position')).toBe('absolute');
    expect(onlyRule('.timing-editor').get('padding')).toBe(
      `0 0 0 calc(${legend.get('width')} + ${row.get('column-gap')})`,
    );
  });

  it('grows to 4 lines while focused, its label kept on the first line (docs PR 285)', () => {
    expect(
      onlyRule('.memo-edit > .ig-field.is-multi > .ig-field-input', stacked).get('overflow-y'),
    ).toBe('hidden');
    const focused = onlyRule('.memo-edit > .ig-field.is-multi > .ig-field-input:focus', stacked);
    expect(
      ['height', 'min-height', 'max-height', 'field-sizing', 'overflow-y'].map((name) =>
        focused.get(name),
      ),
    ).toEqual(['auto', '2.25rem', 'calc(4 * 24px + 12px)', 'content', 'auto']);
    expect(onlyRule('.memo-edit', stacked).get('align-items')).toBe('start');
    expect(onlyRule('.memo-edit > label', stacked).get('height')).toBe('2.25rem');
  });
});

describe('the editor card band beside the corner tools (T2, T6)', () => {
  it('measures its room from the whole card, closed cards too', () => {
    // A shrink-to-fit button would give the band a percentage of itself, and cut it to nothing.
    expect(onlyRule('.edit-steps .card-toggle').get('width')).toBe('100%');
    expect(
      onlyRule('.edit-steps .tactic-card:not(.is-editing) .timing-band').get('max-width'),
    ).toBe('calc(100% + 2 * var(--space-4) - 40px)');
  });
});

describe('the scrollbar keeps its room on every page (direction.md 33.2)', () => {
  it('reserves the gutter at the root, so the content width never flips', () => {
    expect(onlyRule(':root').get('scrollbar-gutter')).toBe('stable');
  });

  it('sizes no box from 100vw, which counts the gutter it cannot use', () => {
    const wide = RULES.filter((rule) =>
      [...rule.declarations.entries()].some(
        ([name, value]) => !name.startsWith('--') && value.includes('100vw'),
      ),
    );
    // The dropdown list is placed in its box, not the viewport; its 100vw only bites under 22rem,
    // narrower than any window with a classic scrollbar. The 단축키 list hangs off a button, so it
    // has no wider box to size from; its 100vw only trims it to the window. The 미래시 intro
    // (direction.md 52.8) sizes from its title row instead (QA of PR 255).
    expect(wide.map((rule) => rule.selector)).toEqual([
      '.keys-menu-list:not([hidden])',
      '.dropdown-list',
    ]);
  });
});

describe('the footer name and links (direction.md 5.6)', () => {
  it('sets the name line in Bold lg ink, 12px above the notice', () => {
    const name = onlyRule('.site-footer .footer-name');
    expect(
      ['font-weight', 'font-size', 'line-height', 'color', 'margin'].map((n) => name.get(n)),
    ).toEqual(['700', 'var(--size-lg)', '1.3', 'var(--ink)', '0 0 var(--space-3)']);
    expect(onlyRule('.site-footer .footer-name + p').get('margin-top')).toBe('0');
  });

  it('rests the links muted without an underline and fades to the link colour', () => {
    const link = onlyRule('.site-footer a');
    expect(['color', 'text-decoration', 'transition'].map((n) => link.get(n))).toEqual([
      'var(--ink-muted)',
      'none',
      'color 120ms ease',
    ]);
    expect(
      onlyRule('.site-footer a', ['@media (prefers-reduced-motion: reduce)']).get('transition'),
    ).toBe('none');
  });

  it('turns a hovered or keyboard-focused link to the hovered link colour, never underlined', () => {
    const look = onlyRule('.site-footer a:hover, .site-footer a:focus-visible');
    expect(Object.fromEntries(look)).toEqual({ color: 'var(--link-hover)' });
  });

  it('gives a keyboard-focused link a 2px focus outline', () => {
    const focus = onlyRule('.site-footer a:focus-visible');
    expect(['outline', 'outline-offset', 'border-radius'].map((n) => focus.get(n))).toEqual([
      '2px solid var(--focus)',
      '2px',
      '2px',
    ]);
  });
});

describe('the page ground and the raised surfaces (direction.md 51.1)', () => {
  it("keeps every fixed layer of the editor out of the page's container", () => {
    // From 48rem the editor's page is a container (direction.md 5.8), the containing block of a
    // position: fixed box. The fixed layers in the editor are in the top layer (dialogs, the star
    // popover, the drag copy) or show only in narrower windows, where the page is no container:
    // the add panel's bottom sheet, and the star chip whose popover falls back to fixed.
    expect(
      RULES.filter((rule) => rule.declarations.get('container')?.startsWith('page')).map((rule) =>
        [...rule.within, rule.selector].join(' '),
      ),
    ).toEqual([
      '@media (width >= 48rem) .site-frame > .page:has(> .editor)',
      // The 미래시's wide column (direction.md 52.5); the page has no fixed layer.
      '.site-frame > .page:has(> .future)',
      '.site-frame > .page:has(> .read)',
    ]);
    expect(onlyRule('.add-panel', ['@media (width < 48rem)']).get('position')).toBe('fixed');
    const starPicker = readFileSync(
      join(import.meta.dirname, 'components', 'editor', 'StarPicker.tsx'),
      'utf8',
    );
    const phone = /const PHONE = '\(width < ([\d.]+)rem\)';/.exec(starPicker);
    expect(Number(phone?.[1])).toBeLessThanOrEqual(48);
  });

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

  it('puts the content area on the ground; the body (sidebar and footer) keeps the paper', () => {
    expect(onlyRule('.page').get('background')).toBe('var(--ground)');
    expect(onlyRule('body').get('background')).toBe('var(--paper)');
    // The editor's sticky bar runs across the ground, not as a paper strip.
    expect(onlyRule('.editor-bar').get('background')).toBe('var(--ground)');
  });

  it('draws a surface 14px round, 20px 24px 16px inside (16px on a phone), its edge and shadow', () => {
    const surface = onlyRule('.surface');
    expect(
      ['border-radius', 'padding', 'border', 'background', 'box-shadow'].map((name) =>
        surface.get(name),
      ),
    ).toEqual([
      'var(--radius-surface)',
      '20px var(--surface-pad-x) 16px',
      '1px solid var(--surface-edge)',
      'var(--surface)',
      'var(--shadow-surface)',
    ]);
    // The side padding is one property, so a bleed through it is taken from it (docs PR 329).
    expect(surface.get('--surface-pad-x')).toBe('24px');
    expect(ROOT.get('--radius-surface')).toBe('14px');
    const phone = onlyRule('.surface', ['@media (width < 40rem)']);
    expect(phone.get('--surface-pad-x')).toBe('var(--space-4)');
    expect(phone.get('padding')).toBe('var(--space-4) var(--surface-pad-x)');
    expect(onlyRule('.surface > h2:where(:first-child)').get('margin-top')).toBe('0');
  });

  it('leaves the old fog panel looks to the surface', () => {
    for (const selector of ['.filter', '.steps-box']) {
      const own = onlyRule(selector);
      expect(
        ['border', 'border-radius', 'background', 'padding'].filter((name) => own.has(name)),
        selector,
      ).toEqual(selector === '.steps-box' ? ['padding'] : []);
    }
    // The steps box keeps its edge-to-edge head band: no padding, the head's top corners its own.
    expect(onlyRule('.steps-box').get('padding')).toBe('0');
    expect(onlyRule('.steps-head').get('border-radius')).toBe(
      'calc(var(--radius-surface) - 1px) calc(var(--radius-surface) - 1px) 0 0',
    );
    // The 편성 area is split from the steps by the surfaces, not a dotted rule.
    expect(onlyRule('.party-setup').has('border-bottom')).toBe(false);
    // One track no wider than the content box: the 320 card row past it (a classic scrollbar) must
    // not widen the fold and the table under it past the surface's edges.
    expect(onlyRule('.party-setup').get('grid-template-columns')).toBe('minmax(0, 1fr)');
    // It keeps the surface's usual padding (docs PR 323), but for 12px at the sides under 22.5rem,
    // so the four phone cards stay inside it at 320.
    const narrow = onlyRule('.party-setup', ['@media (width < 22.5rem)']);
    expect(narrow.get('--surface-pad-x')).toBe('12px');
    expect(narrow.get('padding-inline')).toBe('var(--surface-pad-x)');
    // (The surface itself, not a box inside it.)
    expect(
      RULES.filter(
        (rule) =>
          /(^|[\s,>])\.party-setup(\.[-\w]+)*$/.test(rule.selector) &&
          [...rule.declarations.keys()].some((name) =>
            /^padding(-inline|-left|-right)?$/.test(name),
          ),
      ).map((rule) => [...rule.within, rule.selector].join(' ')),
    ).toEqual(['@media (width < 22.5rem) .party-setup']);
    // On a phone the 학생 상세 스펙 fold bleeds through the 편성 surface's padding to its inner edges,
    // one full-width band with only its top and bottom hairlines, and the 성장 표 bleeds through the
    // fold's 8px inset to the same edges, so the table never overhangs a hairline's end (docs PR 329).
    // The fold's top and bottom lines and the body's dotted line run the band's whole width; its
    // words get the surface's side padding back.
    const fold = onlyRule('.party-setup .growth', ['@media (width < 40rem)']);
    expect(fold.get('margin-inline')).toBe('calc(-1 * var(--surface-pad-x))');
    expect(fold.get('border-inline')).toBe('0');
    expect(fold.get('border-radius')).toBe('0');
    expect(fold.has('border-block')).toBe(false);
    expect(
      RULES.filter((rule) => rule.selector === '.party-setup .growth').map((rule) =>
        rule.within.join(' '),
      ),
    ).toEqual(['@media (width < 40rem)']);
    const summary = onlyRule('.party-setup .growth > summary', ['@media (width < 40rem)']);
    expect(summary.get('padding-left')).toBe('calc(var(--space-4) + var(--surface-pad-x))');
    // The chevron mirrors the words' inset, and a long summary stops short of it.
    expect(summary.get('padding-right')).toBe('calc(3.5rem + var(--surface-pad-x))');
    expect(onlyRule('.fold-summary').get('padding-right')).toBe('3.5rem');
    expect(
      onlyRule('.party-setup .growth > .fold-summary::after', ['@media (width < 40rem)']).get(
        'right',
      ),
    ).toBe('calc(var(--space-4) + var(--surface-pad-x))');
    expect(onlyRule('.fold-summary::after').get('right')).toBe('var(--space-4)');
    expect(
      onlyRule('.party-setup .growth-guides', ['@media (width < 40rem)']).get('padding-inline'),
    ).toBe('var(--surface-pad-x)');
    expect(onlyRule('.growth-body').get('border-top')).toBe('2px dotted var(--line)');
    // The scroll cue's frame carries the table out, square as the box.
    const frame = onlyRule('.party-setup .table-cue', ['@media (width < 40rem)']);
    expect(frame.get('margin-inline')).toBe('calc(-1 * var(--space-2))');
    expect(
      onlyRule('.party-setup .table-cue::after', ['@media (width < 40rem)']).get('border-radius'),
    ).toBe('0');
    const bleed = onlyRule('.party-setup .growth-scroll', ['@media (width < 40rem)']);
    expect(bleed.get('border-inline')).toBe('0');
    expect(bleed.get('border-radius')).toBe('0');
    expect(
      RULES.filter((rule) => rule.selector === '.party-setup .growth-scroll').map((rule) =>
        rule.within.join(' '),
      ),
    ).toEqual(['@media (width < 40rem)']);
    expect(onlyRule('.growth-body', ['@media (width < 48rem)']).get('padding-inline')).toBe(
      'var(--space-2)',
    );
    // The palette stacks above the party while the editor's page content is under 49rem, a
    // container query from 48rem windows, the window rule below them (5.8 "Narrow screens"); the
    // hint and the one-column 택틱 정보 grid stay at 48rem. No 64rem window rule.
    expect(
      onlyRule('.site-frame > .page:has(> .editor)', ['@media (width >= 48rem)']).get('container'),
    ).toBe('page / inline-size');
    for (const within of [['@container page (inline-size < 49rem)'], ['@media (width < 48rem)']]) {
      expect(onlyRule('.editor-grid', within).get('grid-template-columns')).toBe('minmax(0, 1fr)');
      expect(onlyRule('.palette', within).get('position')).toBe('static');
      expect(onlyRule('.palette', within).get('max-height')).toBe('none');
    }
    expect(
      RULES.filter((rule) => rule.selector === '.editor-grid').map((rule) => rule.within.join(' ')),
    ).toEqual(['', '@media (width < 48rem)', '@container page (inline-size < 49rem)']);
    expect(
      RULES.some(
        (rule) =>
          rule.within.includes('@media (width < 64rem)') && /editor|palette/.test(rule.selector),
      ),
    ).toBe(false);
    expect(onlyRule('.cover-grid', ['@media (width < 48rem)']).get('grid-template-columns')).toBe(
      'minmax(0, 1fr)',
    );
    expect(onlyRule('.pc-notice', ['@media (width < 48rem)']).get('display')).toBe('block');
    // A divider's corner ground is the steps box's own.
    expect(onlyRule('.edit-steps > li:where(.step-divider-edit)').get('background')).toBe(
      'var(--surface)',
    );
  });

  it('raises nothing inside a surface: the folded filter is raised by its fold alone', () => {
    const fold = onlyRule('.filter-fold');
    expect(['border', 'border-radius', 'background', 'box-shadow'].map((n) => fold.get(n))).toEqual(
      [
        '1px solid var(--surface-edge)',
        'var(--radius-surface)',
        'var(--surface)',
        'var(--shadow-surface)',
      ],
    );
    const inner = onlyRule('.filter-fold > .filter');
    expect(['box-shadow', 'background', 'padding'].map((n) => inner.get(n))).toEqual([
      'none',
      'none',
      'var(--space-4) var(--space-4) calc(var(--space-4) - var(--plate-give))',
    ]);
  });
});

describe("the read row's plates (direction.md 5.10c)", () => {
  it('draws the two plates small enough for one line', () => {
    const words = onlyRule('.read-utilities :is(.ig-sub.is-compact, .text-action)');
    expect([words.get('gap'), words.get('font-size')]).toEqual(['6px', 'var(--size-xs)']);
    const plate = onlyRule('.read-utilities .ig-sub.is-compact');
    expect([plate.get('min-width'), plate.get('padding')]).toEqual(['0', '0 0.875rem']);
    // The row's own gap (--space-1) and this: 8px between the two.
    expect(onlyRule('.read-utilities .ig-sub + .ig-sub').get('margin-left')).toBe('var(--space-1)');
    const gone = (selector: string, media: string) => onlyRule(selector, [media]).get('display');
    expect(gone('.read-utilities .popup-button', '@media (width < 32rem)')).toBe('none');
    expect(gone('.read-utilities .ig-sub .tool-icon', '@media (width < 22.5rem)')).toBe('none');
  });

  it("draws the player's 영상 닫기 small enough for the bar, smaller in the dock", () => {
    const close = onlyRule('.video-bar .ig-sub.is-compact');
    expect(
      ['gap', 'min-width', 'padding', 'font-size'].map((property) => close.get(property)),
    ).toEqual(['4px', '0', '0 0.875rem', 'var(--size-xs)']);
    const docked = onlyRule('.read-player.is-dock .ig-sub.is-compact', ['@media (width < 40rem)']);
    expect(docked.get('padding')).toBe('0 0.625rem');
    const mark = onlyRule('.video-bar .ig-sub > span', ['@media (width < 22.5rem)']);
    expect(mark.get('display')).toBe('none');
  });
});

describe('the quiet text action (direction.md 51.3)', () => {
  it('is 44px high, 12px at the sides, sm Bold in --link, no border, on one line', () => {
    const action = onlyRule('.text-action');
    expect(
      [
        'min-height',
        'padding',
        'border',
        'background',
        'color',
        'font-size',
        'font-weight',
        'white-space',
      ].map((name) => action.get(name)),
    ).toEqual(['2.75rem', '0 12px', '0', 'none', 'var(--link)', 'var(--size-sm)', '700', 'nowrap']);
    expect(action.get('border-radius')).toBe('var(--radius-s)');
  });

  it('takes a --fog ground on hover and the focus ring on focus-visible', () => {
    // 96.1: the ground is a ::before 32px tall (--control-h-s), centred in the 44px box, rounded.
    const ground = onlyRule('.text-action::before');
    expect([ground.get('inset'), ground.get('border-radius')]).toEqual([
      'max(0px, calc(50% - var(--control-h-s) / 2)) 0',
      'var(--radius-s)',
    ]);
    expect(onlyRule('.text-action:hover::before').get('background')).toBe('var(--fog)');
    // The base a:hover turns a link --ink; the action keeps its --link words.
    expect(onlyRule('.text-action:hover').get('color')).toBe('var(--link)');
    const focus = onlyRule('.text-action:focus-visible');
    expect(focus.get('outline')).toBe('2px solid var(--focus)');
  });

  it('rests a danger action muted, and turns it --error only under the pointer and the focus', () => {
    expect(onlyRule('.text-action-danger').get('color')).toBe('var(--ink-muted)');
    const live = onlyRule(
      '.text-action-danger:is(:hover, :focus-visible):not([aria-disabled="true"])',
    );
    expect(live.get('color')).toBe('var(--error)');
    // The same 32px rounded ground as every text action, in its own colour (96.1).
    expect(
      onlyRule(
        '.text-action-danger:is(:hover, :focus-visible):not([aria-disabled="true"])::before',
      ).get('background'),
    ).toBe('color-mix(in srgb, var(--error) 8%, transparent)');
    // An ended coupon's off box: its word reads muted (rules "Disabled"). A busy check elsewhere
    // keeps its word, so the shared .check has no such rule.
    expect(onlyRule('.cp-foot .check:has(input[aria-disabled="true"]) > span').get('color')).toBe(
      'var(--ink-muted)',
    );
    expect(
      RULES.filter((rule) => /^\.check:has\(input\[aria-disabled/.test(rule.selector)),
    ).toEqual([]);
    // One that cannot act now reads off, at rest and under the pointer (51.4).
    const off = onlyRule('.text-action[aria-disabled="true"]');
    expect([off.get('color'), off.get('cursor')]).toEqual(['var(--ink-muted)', 'default']);
    const offHover = onlyRule('.text-action[aria-disabled="true"]:hover');
    expect([offHover.get('color'), offHover.get('background')]).toEqual([
      'var(--ink-muted)',
      'none',
    ]);
    // The danger one keeps its muted words under the pointer too, not .text-action's --link.
    const kept = onlyRule('.text-action-danger[aria-disabled="true"]:hover');
    expect([kept.get('color'), kept.get('background')]).toEqual(['var(--ink-muted)', 'none']);
    // --error nowhere else on the danger action.
    const others = RULES.filter(
      (rule) =>
        rule.selector.includes('.text-action-danger') &&
        !rule.selector.includes(':is(:hover, :focus-visible)') &&
        [...rule.declarations.values()].some((value) => value.includes('--error')),
    );
    expect(others).toEqual([]);
  });
});

describe('the input family (direction.md 51.2)', () => {
  it.each([
    ['light', '#eef3f9'],
    ['dark', '#0a1829'],
  ] as const)('%s: the field fill', (theme, field) => {
    expect(tokens(theme).get('--field')).toBe(field);
  });

  it('draws a field 44px, 10px 10px 4px 4px round, filled, with only its bottom edge at rest', () => {
    const field = onlyRule('.code-field > input');
    expect(
      ['min-height', 'border', 'border-bottom-color', 'border-radius', 'background', 'color'].map(
        (name) => field.get(name),
      ),
    ).toEqual([
      '2.75rem',
      '1px solid transparent',
      'var(--line-strong)',
      '10px 10px 4px 4px',
      'var(--field)',
      'var(--ink)',
    ]);
    expect(onlyRule('.code-field > input::placeholder').get('color')).toBe('var(--ink-muted)');
    // The old rules that drew a paper box in a full --line-strong edge are gone.
    for (const selector of ['.field input', '.field select, .field textarea']) {
      expect(RULES.some((rule) => rule.selector === selector)).toBe(false);
    }
  });

  it('edges the whole field on hover, fills it with paper on focus', () => {
    expect(onlyRule('.code-field > input:hover').get('border-color')).toBe('var(--line-strong)');
    const focus = onlyRule('.code-field > input:focus');
    expect(focus.get('background')).toBe('var(--paper)');
    expect(onlyRule('.field :focus-visible').get('outline-offset')).toBe('1px');
  });

  it('turns an invalid field rose all round, on a 6% rose fill', () => {
    const invalid = onlyRule('.code-field > input[aria-invalid="true"]');
    expect([invalid.get('border-color'), invalid.get('background')]).toEqual([
      'var(--error)',
      'color-mix(in srgb, var(--error) 6%, var(--paper))',
    ]);
  });

  it('puts the label and the help 6px from the field', () => {
    expect(onlyRule('.field').get('gap')).toBe('6px');
  });

  it('draws the plate controls on the leaned ig-sub plate (direction.md 51.2c)', () => {
    const SHELL = ':is(.segments.is-plate, .dropdown-box, .boss-picker-box)';
    const plate = onlyRule(`${SHELL}::before`);
    expect(
      ['background', 'border-radius', 'transform', 'box-shadow'].map((name) => plate.get(name)),
    ).toEqual([
      'var(--sub-plate)',
      '6px',
      'skewx(-10deg)',
      'var(--plate-edge), 0 var(--control-foot) 0 var(--sub-drop)',
    ]);
    // In :where(), as the hover is: in the shell rule it would outrank the hover and hide it.
    expect(onlyRule(SHELL).has('--plate-edge')).toBe(false);
    expect(
      onlyRule(':where(.segments.is-plate, .dropdown-box, .boss-picker-box)').get('--plate-edge'),
    ).toBe('inset 0 0 0 1px var(--sub-edge)');
    expect(
      onlyRule(':where(.segments.is-plate, .dropdown-box, .boss-picker-box):hover').get(
        '--plate-edge',
      ),
    ).toBe('inset 0 0 0 1px var(--sub-ink)');
    expect(onlyRule(':is(.dropdown-box, .boss-picker-box).is-set').get('--plate-edge')).toBe(
      'inset 0 0 0 2px var(--sub-ink)',
    );
    expect(
      onlyRule(
        ':is(.dropdown-box, .boss-picker-box):is(:focus-visible, [aria-expanded="true"])',
      ).get('--plate-edge'),
    ).toBe('inset 0 0 0 2px #0b6fd6');
    // An off or an invalid boss box is still reached by the keyboard: the focus edge comes after
    // theirs (the same specificity), and the off one's ::before still draws --plate-edge.
    const at = (selector: string) => RULES.findIndex((rule) => rule.selector === selector);
    const focusAt = at(
      ':is(.dropdown-box, .boss-picker-box):is(:focus-visible, [aria-expanded="true"])',
    );
    expect(focusAt).toBeGreaterThan(at('.boss-picker-box[aria-invalid="true"]'));
    expect(focusAt).toBeGreaterThan(at('.boss-picker-box[aria-disabled="true"]'));
    expect(onlyRule('.boss-picker-box[aria-disabled="true"]::before').has('box-shadow')).toBe(
      false,
    );
    // Forced colors drop the shadows: the focus is a Highlight border or outline.
    const forced = ['@media (forced-colors: active)'];
    expect(
      onlyRule(':is(.dropdown-box, .boss-picker-box):focus-visible::before', forced).get('border'),
    ).toBe('2px solid highlight');
    expect(
      onlyRule(
        '.segments.is-plate > .segment:is(:focus-visible, :has(:focus-visible))::before',
        forced,
      ).get('outline'),
    ).toBe('2px solid highlight');
    // The plate's Canvas is stated, not left to the repaint: the light --sub-plate under the white
    // CanvasText words of forced dark reads as nothing.
    expect(onlyRule('.segments.is-plate::before', forced).get('background')).toBe('canvas');
    // A joined plate's part: 14px sides, the leaned divider, the pressed navy inset with white words.
    const part = onlyRule('.segments.is-plate > .segment');
    expect([part.get('padding'), part.get('color'), part.get('white-space')]).toEqual([
      '0 14px',
      'var(--part-word, var(--sub-ink))',
      'nowrap',
    ]);
    expect(onlyRule('.segments.is-plate > .segment + .segment::after').get('inset-block')).toBe(
      'calc(var(--plate-inset) + 8px)',
    );
    const pressed = onlyRule('.segments.is-plate > .segment::before');
    expect([pressed.get('inset'), pressed.get('border-radius')]).toEqual([
      'calc(var(--plate-inset) + 3px) 3px',
      '4px',
    ]);
    expect(onlyRule('.segments.is-plate > .segment.is-on::before').get('background')).toBe(
      'var(--part-fill, #2d4664)',
    );
    expect(onlyRule('.segments.is-plate > .segment.is-on').get('color')).toBe(
      'var(--part-on, #fff)',
    );
    // No word track is left (it was 51.2's .segments.is-words).
    expect(RULES.filter((rule) => rule.selector.includes('is-words'))).toEqual([]);
  });
});

describe('the in-game text field ig-field (direction.md 51.2a)', () => {
  const PLATE = '#f4f8fc';

  it('leans a 44px ig-sub plate under upright text, 16px and 14px in from its ends', () => {
    const field = onlyRule('.ig-field');
    expect(
      ['min-height', 'padding-inline', 'max-width', '--ig-field-plate', '--ig-field-edge'].map(
        (name) => field.get(name),
      ),
    ).toEqual([
      'var(--control-hit)',
      '16px 14px',
      '24rem',
      'var(--sub-plate)',
      'inset 0 0 0 1px var(--sub-edge)',
    ]);
    const plate = onlyRule('.ig-field::before');
    expect(
      ['border-radius', 'background', 'box-shadow', 'transform'].map((name) => plate.get(name)),
    ).toEqual([
      '6px',
      'var(--ig-field-plate)',
      'var(--ig-field-edge), 0 var(--control-foot) 0 var(--sub-drop)',
      'skewx(-10deg)',
    ]);
    // The plate stays light in both themes, as ig-sub does.
    expect([tokens('light').get('--sub-plate'), tokens('dark').get('--sub-plate')]).toEqual([
      PLATE,
      PLATE,
    ]);
  });

  const READ_ONLY = '#e6edf5';

  it('writes sm Bold navy, the placeholder Medium, both readable on either plate', () => {
    const input = onlyRule('.ig-field-input');
    expect(
      ['font-size', 'font-weight', 'color', 'border', 'outline'].map((name) => input.get(name)),
    ).toEqual(['var(--size-sm)', '700', 'var(--sub-ink)', '0', 'none']);
    const placeholder = onlyRule('.ig-field-input::placeholder');
    expect(placeholder.get('font-weight')).toBe('500');
    for (const ground of [PLATE, READ_ONLY]) {
      expect(contrast(tokens('dark').get('--sub-ink') ?? '', ground)).toBeGreaterThanOrEqual(8);
      expect(contrast(placeholder.get('color') ?? '', ground)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('edges the plate navy on hover, fixed blue on focus, fixed red when invalid, both when both', () => {
    expect(
      onlyRule('.ig-field:hover:not(:has(> .ig-field-input:read-only))').get('--ig-field-edge'),
    ).toBe('inset 0 0 0 1px var(--sub-ink)');
    const invalid = '.ig-field:has(> .ig-field-input[aria-invalid="true"])';
    const focus = '.ig-field:has(> .ig-field-input:focus)';
    const both = '.ig-field:has(> .ig-field-input[aria-invalid="true"]:focus)';
    expect(onlyRule(invalid).get('--ig-field-edge')).toBe('inset 0 0 0 2px #b42332');
    expect(onlyRule(focus).get('--ig-field-edge')).toBe('inset 0 0 0 2px #0b6fd6');
    expect(onlyRule(both).get('--ig-field-edge')).toBe(
      'inset 0 0 0 2px #b42332, inset 0 0 0 4px #0b6fd6',
    );
    // Fixed, not --focus and --error: those are for the theme's ground, the plate stays light.
    for (const ground of [PLATE, READ_ONLY]) {
      expect(contrast('#0b6fd6', ground)).toBeGreaterThanOrEqual(3);
      expect(contrast('#b42332', ground)).toBeGreaterThanOrEqual(3);
    }
    expect(contrast(tokens('dark').get('--focus') ?? '', PLATE)).toBeLessThan(3);
    const order = RULES.map((rule) => rule.selector);
    expect(order.indexOf(both)).toBeGreaterThan(order.indexOf(focus));
    expect(order.indexOf(focus)).toBeGreaterThan(order.indexOf(invalid));
  });

  it('lets the input draw the focus where :has() is missing (Firefox before 121)', () => {
    const fallback = RULES.find(
      (rule) =>
        rule.selector === '.ig-field-input:focus-visible' &&
        rule.within.some((at) => at.includes('@supports not selector(:has(*))')),
    );
    expect(fallback?.declarations.get('outline')).toBe('2px solid #0b6fd6');
  });

  it('tints a read-only or disabled field fog and keeps its edge (an error stays red)', () => {
    const still = onlyRule('.ig-field:has(> .ig-field-input:read-only)');
    expect(still.get('--ig-field-plate')).toBe(READ_ONLY);
    expect(still.has('--ig-field-edge')).toBe(false);
  });

  it('writes the in-plate 저장 in a blue readable on either plate, no ground under it', () => {
    const save = onlyRule('.ig-field > .text-action');
    for (const ground of [PLATE, READ_ONLY]) {
      expect(contrast(save.get('color') ?? '', ground)).toBeGreaterThanOrEqual(4.5);
    }
    // Under the pointer a stronger blue, no underline (51.2b): the light --link-hover, as the plate stays light.
    const hover = onlyRule('.ig-field > .text-action:hover');
    expect([hover.get('background'), hover.get('color'), hover.get('text-decoration')]).toEqual([
      'none',
      '#07407f',
      undefined,
    ]);
  });

  it('multi-line kind: a fixed 8px clip-path slant, three layers, 4 lines of sm Medium at rest', () => {
    const multi = onlyRule('.ig-field.is-multi');
    expect(['--ig-field-slant', 'max-width', 'filter'].map((name) => multi.get(name))).toEqual([
      'polygon(8px 0, 100% 0, calc(100% - 8px) 100%, 0 100%)',
      'none',
      'drop-shadow(0 var(--control-foot) 0 var(--sub-drop))',
    ]);
    expect(onlyRule('.ig-field.is-multi::before').get('background')).toBe('var(--ig-field-out)');
    expect(onlyRule('.ig-field.is-multi > .ig-field-ring').get('inset')).toBe('var(--ig-field-a)');
    expect(onlyRule('.ig-field.is-multi::after').get('inset')).toBe(
      'calc(var(--ig-field-a) + var(--ig-field-b))',
    );
    const area = onlyRule('.ig-field.is-multi > .ig-field-input');
    expect(
      ['min-height', 'margin', 'padding', 'font-weight', 'line-height', 'resize'].map((name) =>
        area.get(name),
      ),
    ).toEqual(['calc(4 * 24px + 20px)', '0 8px', '10px 6px 10px 8px', '500', '24px', 'vertical']);
    // The states set its layers with the single-line edge: red out and blue in when both.
    const both = onlyRule('.ig-field:has(> .ig-field-input[aria-invalid="true"]:focus)');
    expect([
      both.get('--ig-field-out'),
      both.get('--ig-field-in'),
      both.get('--ig-field-b'),
    ]).toEqual(['#b42332', '#0b6fd6', '2px']);
  });

  it('keeps a 44px 지우기 round a 32px face', () => {
    const clear = onlyRule('.ig-field-clear');
    expect([clear.get('width'), clear.get('height')]).toEqual(['2.75rem', '2.75rem']);
    expect(onlyRule('.ig-field-clear-face').get('width')).toBe('2rem');
  });

  it('brings a system edge back in forced colors, and the 지우기 focus', () => {
    expect(onlyRule('.ig-field::before', ['@media (forced-colors: active)']).get('border')).toBe(
      '1px solid canvastext',
    );
    expect(
      onlyRule('.ig-field-clear:focus-visible', ['@media (forced-colors: active)']).get('outline'),
    ).toBe('2px solid highlight');
  });

  it('gives the multi-line field a real border in forced colors, a Highlight outline at the focus', () => {
    const forced = ['@media (forced-colors: active)'];
    expect(
      onlyRule(
        '.ig-field.is-multi::before, .ig-field.is-multi::after, .ig-field.is-multi > .ig-field-ring',
        forced,
      ).get('display'),
    ).toBe('none');
    expect(onlyRule('.ig-field.is-multi > .ig-field-input', forced).get('border')).toBe(
      '1px solid canvastext',
    );
    expect(onlyRule('.ig-field.is-multi > .ig-field-input:focus', forced).get('outline')).toBe(
      '2px solid highlight',
    );
  });
});

describe('the disabled policy (direction.md 51.4)', () => {
  it('has no "not allowed" cursor anywhere', () => {
    expect(SOURCE).not.toMatch(/not-allowed/);
  });

  it('leaves an unavailable control as it is under the pointer: its hover skips aria-disabled', () => {
    const controls =
      /\.(button|link-button|tool-button|login-provider|student-chip|card-move-button|pager-item)\b[^,]*:hover/;
    const loose = RULES.filter((rule) =>
      rule.selector
        .split(/,\s*/)
        .some((part) => controls.test(part) && !part.includes('aria-disabled')),
    ).map((rule) => rule.selector);
    expect(loose).toEqual([]);
  });

  it('hides a move button at the first or the last place, its place kept, unless it has the focus', () => {
    const rule = onlyRule('.card-move-button[aria-disabled="true"]:not(:focus)');
    expect([rule.get('opacity'), rule.get('pointer-events')]).toEqual(['0', 'none']);
  });
});

describe('the links (direction.md 51.2b)', () => {
  it('have no underline and turn --link-hover under the pointer', () => {
    expect(onlyRule('a').get('text-decoration')).toBe('none');
    expect(onlyRule('a:hover').get('color')).toBe('var(--link-hover)');
  });

  it('underline nothing but the logout being sent', () => {
    const underlined = RULES.filter((rule) =>
      [...rule.declarations].some(
        ([name, value]) => name.startsWith('text-decoration') && value.includes('underline'),
      ),
    ).map((rule) => rule.selector);
    expect(underlined).toEqual(['.frame-foot .link-button[aria-disabled="true"]']);
  });

  it('draw the external-link icon at the text size, 4px before the words', () => {
    const icon = onlyRule('.external-icon');
    expect(['width', 'height', 'margin-inline-end'].map((n) => icon.get(n))).toEqual([
      '1em',
      '1em',
      '4px',
    ]);
  });

  it('are Bold inside sentences: the agreement, the references, the share window login and the admin update notices', () => {
    for (const selector of [
      '.agreement .check a',
      '.legal .references a',
      '.share-error .link-button.text-link',
      '.update-notice-row a',
    ]) {
      expect(onlyRule(selector).get('font-weight'), selector).toBe('700');
    }
  });
});

describe('the type colours (direction.md 2.5)', () => {
  it('fill with the game colour in both themes, and paint marks in the ink', () => {
    for (const type of TYPES) {
      expect(ROOT.get(`--type-${type}`), type).toMatch(/^#[0-9a-f]{6}$/);
      expect(onlyRule(`.type-icon.type-${type}`).get('background-color')).toBe(
        `var(--type-${type}-ink)`,
      );
    }
    expect(
      TYPES.map((type) => [ROOT.get(`--type-${type}`), ROOT.get(`--type-${type}-on`)]),
    ).toEqual([
      ['#a50c18', '#ffffff'],
      ['#a7661e', '#ffffff'],
      ['#216f9c', '#ffffff'],
      ['#9a45a7', '#ffffff'],
      ['#66707e', '#ffffff'],
    ]);
  });
});

describe('the type words on art (direction.md 5.9 line 3)', () => {
  const ON_ART = {
    red: '#ffb3b9',
    amber: '#ffc766',
    blue: '#8ccdf2',
    purple: '#e5b3f7',
    gray: '#d3dbe6',
  };

  /** The row's band (--mine-scrim-mid) laid over the card ground, as where no picture shows. */
  function bandOn(theme: Theme): string {
    const values = tokens(theme);
    const band = /^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/.exec(
      values.get('--mine-scrim-mid') ?? '',
    );
    const ground = values.get('--mine-ground') ?? '';
    if (!band) throw new Error('--mine-scrim-mid is not rgb()');
    const alpha = Number(band[4]);
    return `#${[1, 2, 3]
      .map((part) => {
        const under = Number.parseInt(ground.slice(part * 2 - 1, part * 2 + 1), 16);
        const value = Math.round(Number(band[part]) * alpha + under * (1 - alpha));
        return value.toString(16).padStart(2, '0');
      })
      .join('')}`;
  }

  it.each(Object.entries(ON_ART))('%s is %s, 4.5:1 on the row band in both themes', (type, hex) => {
    expect(onlyRule(`.ig-type.is-${type}`).get('color')).toBe(hex);
    for (const theme of ['light', 'dark'] as const) {
      expect(contrast(hex, bandOn(theme)), theme).toBeGreaterThanOrEqual(4.5);
    }
  });
});

// 내 모집 기록 (direction.md 63.9): the two stack scopes' colours, the empty bar and the warnings.
describe('the recruitment record tokens', () => {
  const VALUES = {
    '--stack-regular': ['#1a72c9', '#5bbbff'],
    '--stack-limited': ['#c8346f', '#ff8fbe'],
    '--stack-track': ['#dbe6f2', '#0a1829'],
    '--warn': ['#8a5300', '#f2b14a'],
    '--warn-ground': ['#fff4dc', '#33260f'],
  };

  it.each(Object.entries(VALUES))(
    '%s is %s in light and dark, light in the fallback',
    (name, [light, dark]) => {
      expect(tokens('light').get(name)).toBe(light);
      expect(tokens('dark').get(name)).toBe(dark);
      expect(FALLBACK.get(name)).toBe(light);
    },
  );

  it('keep the scope colours readable on the surface and under their tag text', () => {
    for (const scope of ['--stack-regular', '--stack-limited']) {
      for (const theme of ['light', 'dark'] as const) {
        const values = tokens(theme);
        const colour = values.get(scope) ?? '';
        expect(
          contrast(colour, values.get('--surface') ?? ''),
          `${scope} ${theme}`,
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrast(colour, values.get('--stack-track') ?? ''),
          `${scope} ${theme}`,
        ).toBeGreaterThanOrEqual(3);
        const onTag = theme === 'light' ? '#ffffff' : '#0b1a2e';
        expect(contrast(colour, onTag), `${scope} ${theme}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(contrast(tokens('light').get('--warn') ?? '', '#fff4dc')).toBeGreaterThanOrEqual(4.5);
    for (const theme of ['light', 'dark'] as const) {
      const values = tokens(theme);
      expect(
        contrast(values.get('--ink') ?? '', values.get('--warn-ground') ?? ''),
      ).toBeGreaterThanOrEqual(7);
    }
  });
});

// The shared tag's tones (direction.md 69): 한정 pink, 통상 blue, the yellow 페스 with its brown word.
describe('the shared tag tones', () => {
  /** A sRGB mix of [a] at [percent] with [b], as color-mix(in srgb, a percent, b). */
  function mix(a: string, percent: number, b: string): string {
    const channels = (hex: string) =>
      [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
    const [x, y] = [channels(a), channels(b)];
    return `#${x
      .map((value, i) => Math.round((value * percent) / 100 + (y[i] * (100 - percent)) / 100))
      .map((value) => value.toString(16).padStart(2, '0'))
      .join('')}`;
  }

  const VALUES = {
    '--tag-limited': '#c8346f',
    '--tag-fes': '#ffd83d',
    '--tag-fes-word': '#662d16',
    '--tag-regular': '#1a72c9',
  };

  it.each(Object.entries(VALUES))('%s is %s in both themes', (name, value) => {
    expect(tokens('light').get(name)).toBe(value);
    expect(tokens('dark').get(name)).toBe(value);
  });

  it('keeps every solid and soft pair at 4.5:1', () => {
    expect(contrast('#ffffff', '#c8346f'), 'white on 한정').toBeGreaterThanOrEqual(4.5);
    expect(contrast('#ffffff', '#1a72c9'), 'white on 통상').toBeGreaterThanOrEqual(4.5);
    expect(contrast('#662d16', '#ffd83d'), '페스 word').toBeGreaterThanOrEqual(4.5);
    expect(contrast('#ffd83d', '#662d16'), '페스 glyph on its notch').toBeGreaterThanOrEqual(4.5);
    expect(
      contrast('#662d16', mix('#ffd83d', 34, '#ffffff')),
      'soft 페스, light',
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      contrast('#ffd83d', mix('#ffd83d', 20, '#11233a')),
      'soft 페스, dark',
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('gives the yellow 페스 tag a 1px edge on light surfaces only', () => {
    expect(tokens('light').get('--tag-fes-edge')).toBe('#b38c00');
    expect(tokens('dark').get('--tag-fes-edge')).toBe(tokens('dark').get('--tag-fes'));
    expect(tokens('light').get('--tag-fes-soft-edge')).toBe('#e0c040');
    expect(contrast('#b38c00', '#ffffff')).toBeGreaterThanOrEqual(3);
    const plate = onlyRule('.plate-tag.is-fes::before');
    expect(plate.get('inset')).toBe('0');
    expect(plate.get('z-index')).toBe('-1');
    expect(plate.get('clip-path')).toContain('1px');
    expect(onlyRule('.plate-tag.is-fes').get('isolation')).toBe('isolate');
  });

  it('gives every soft tone a word colour, fes its own', () => {
    // light-dark() takes colours only, so each tone has its own word and notch token (PR 399 QA;
    // e2e/tag-colours.spec.ts checks the colour the browser computes).
    for (const [tone, colour] of [
      ['limited', '#c8346f'],
      ['regular', '#1a72c9'],
      ['welfare', '#127a5f'],
      ['archive', '#8a4fb0'],
      ['good', '#1b7a50'],
      ['bad', '#c0392f'],
    ]) {
      expect(onlyRule(`.plate-tag.is-${tone}`).get('--k-word')).toBe(`var(--tag-${tone}-word)`);
      expect(onlyRule(`.plate-tag.is-${tone}`).get('--k-notch')).toBe(`var(--tag-${tone}-notch)`);
      expect(tokens('light').get(`--tag-${tone}-word`)).toBe(
        `color-mix(in srgb, ${colour} 82%, #000)`,
      );
      expect(tokens('dark').get(`--tag-${tone}-word`)).toBe(
        `color-mix(in srgb, ${colour} 40%, #fff)`,
      );
      expect(FALLBACK.get(`--tag-${tone}-word`)).toBe(`color-mix(in srgb, ${colour} 82%, #000)`);
      expect(tokens('light').get(`--tag-${tone}-notch`)).toBe(colour);
    }
    expect(onlyRule('.plate-tag.is-fes').get('--k-word')).toBe('var(--tag-fes-soft-word)');
    expect(onlyRule('.plate-tag.is-info').get('--k-word')).toBe('var(--tag-info-word)');
  });

  it.each([
    ['limited', '#c8346f'],
    ['regular', '#1a72c9'],
    ['welfare', '#127a5f'],
    ['archive', '#8a4fb0'],
    ['good', '#1b7a50'],
    ['bad', '#c0392f'],
  ])('reads the soft %s word on its soft body at 4.5:1 in both themes', (tone, colour) => {
    expect(tokens('light').get(`--tag-${tone}`)).toBe(colour);
    for (const [theme, word] of [
      ['light', mix(colour, 82, '#000000')],
      ['dark', mix(colour, 40, '#ffffff')],
    ] as const) {
      const body = mix(colour, 16, tokens(theme).get('--surface') ?? '');
      console.log(tone, theme, contrast(word, body).toFixed(2));
      expect(contrast(word, body), `${tone} ${theme}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('gives muted its own colour per theme and reads its soft word at 4.5:1 (63.4, 69)', () => {
    expect(onlyRule('.plate-tag.is-muted').get('--k-word')).toBe('var(--tag-muted-word)');
    expect(onlyRule('.plate-tag.is-muted').get('--k-notch')).toBe('var(--tag-muted-notch)');
    expect(FALLBACK.get('--tag-muted-word')).toBe('color-mix(in srgb, #66707e 82%, #000)');
    for (const [theme, colour, word] of [
      ['light', '#66707e', mix('#66707e', 82, '#000000')],
      ['dark', '#9aa3b0', mix('#9aa3b0', 40, '#ffffff')],
    ] as const) {
      expect(tokens(theme).get('--tag-muted')).toBe(colour);
      const body = mix(colour, 16, tokens(theme).get('--surface') ?? '');
      expect(contrast(word, body), `muted ${theme}`).toBeGreaterThanOrEqual(4.5);
    }
  });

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

  // 예정 (user 2026-12-25, "A 진한 태그", no glyph): the one solid state tag, the ink turned over.
  it('draws 예정 as the ink turned over, the word at 9.6:1 or more', () => {
    for (const [theme, plate, word] of [
      ['light', '#2d4664', '#ffffff'],
      ['dark', '#e5e8f3', '#0b1a2e'],
    ] as const) {
      expect(tokens(theme).get('--tag-soon')).toBe(plate);
      expect(tokens(theme).get('--tag-soon-word')).toBe(word);
      expect(contrast(word, plate), theme).toBeGreaterThanOrEqual(9.6);
    }
    expect(FALLBACK.get('--tag-soon')).toBe('#2d4664');
    expect(FALLBACK.get('--tag-soon-word')).toBe('#ffffff');
    expect([...onlyRule('.plate-tag.is-soon')]).toEqual([
      ['--k', 'var(--tag-soon)'],
      ['color', 'var(--tag-soon-word)'],
    ]);
    // In forced colours the word stays CanvasText, also inside a card link (not LinkText).
    const forced = onlyRule('.plate-tag.is-soon', ['@media (forced-colors: active)']);
    expect([...forced]).toEqual([['color', 'canvastext']]);
    // No glyph, so the plain padding and the two shared heights.
    expect(onlyRule('.plate-tag').get('height')).toBe('22px');
    expect(onlyRule('.plate-tag.is-s').get('height')).toBe('18px');
  });

  it('draws the regular tone and gives a tag without a glyph no notch', () => {
    expect(onlyRule('.plate-tag.is-regular').get('--k')).toBe('var(--tag-regular)');
    expect(onlyRule('.plate-tag.is-plain').get('padding')).toBe('0 11px');
    expect(onlyRule('.plate-tag.is-plain.is-s').get('padding')).toBe('0 9px');
  });
});

describe('the period heading C (78.2)', () => {
  it('shows the 청휘석 part only on a list of 40rem or more, and the tickets left in Bold ink', () => {
    expect(onlyRule('.rr-period-gems').get('display')).toBe('none');
    expect(
      onlyRule('.rr-period-gems', ['@container rr (inline-size >= 40rem)']).get('display'),
    ).toBe('inline');
    const left = onlyRule('.rr-period-left');
    expect([left.get('color'), left.get('font-weight')]).toEqual(['var(--ink)', '700']);
  });
});

describe('the record cards (63.4)', () => {
  it('keeps a card and its text at the top when the grid row is taller (design, 1920)', () => {
    expect(onlyRule('.rr-card').get('align-content')).toBe('start');
    expect(onlyRule('.rr-card-text').get('align-content')).toBe('start');
  });

  it('gives the card name (an h4) the h3 look it had', () => {
    const name = onlyRule('.page .rr-name');
    expect(name.get('line-height')).toBe('1.2');
    expect(name.get('letter-spacing')).toBe('var(--tracking-short)');
  });
});

describe('the home after the user feedback of 2026-12-23', () => {
  const WIDE = ['@container home (inline-size >= 60rem)'];

  it('puts "12월" right after 이번 달 생일, not at the far end of the head', () => {
    expect(onlyRule('.home-birthdays > .home-panel-head').get('justify-content')).toBe(
      'flex-start',
    );
  });

  it('makes only the words of an update line its link, not the whole row', () => {
    expect(onlyRule('.home-updates-lines > li > a').get('justify-self')).toBe('start');
    expect(onlyRule('.home-note-title').get('justify-self')).toBe('start');
  });

  it('lays the battle row and the bottom row on the same two columns', () => {
    const columns = 'minmax(0, 2fr) minmax(0, 1fr)';
    expect(
      onlyRule('.home-battle-row:has(> .home-left):has(> .home-stack:not(:empty))', WIDE).get(
        'grid-template-columns',
      ),
    ).toBe(columns);
    expect(onlyRule('.home-bottom-row', WIDE).get('grid-template-columns')).toBe(columns);
  });

  it('stretches the left column only while every notice is closed (71.2, 71.6, 79.6)', () => {
    expect(
      onlyRule(
        '.home-battle-row:has(.home-note-toggle[aria-expanded="true"]) > .home-left',
        WIDE,
      ).get('align-self'),
    ).toBe('start');
  });
});

describe('the 모집 form (direction.md 94; design audit 2026-12-24)', () => {
  it('draws 모집 학생 목록’s h2 at the size of the other part titles (C4)', () => {
    expect(onlyRule('.page .rr-star3-head h2').get('font-size')).toBe(
      onlyRule('.page .rr-surface-head h2').get('font-size'),
    );
  });

  it('keeps a checked banner row’s box: its padding gives back the 1px its border adds (E11)', () => {
    const px = (value: string) => Number.parseFloat(value);
    const box = (selector: string) => {
      const rule = onlyRule(selector);
      const border = px(rule.get('border')?.split(' ')[0] ?? '0');
      // padding: block inline, the inline one maybe a calc() with spaces.
      const padding = rule.get('padding') ?? '';
      const cut = padding.indexOf(' ');
      return { border, block: border + px(padding.slice(0, cut)), inline: padding.slice(cut + 1) };
    };
    const rest = box('.rr-pick-row');
    const checked = box('.rr-pick-row.is-checked');
    expect(checked.block).toBe(rest.block);
    expect(checked.inline).toBe(`calc(${rest.inline} - ${checked.border - rest.border}px)`);
  });

  it('draws the banner radio and floats the inline bubble on the float shadow (E11)', () => {
    const input = onlyRule('.rr-pick-row input');
    expect([input.get('position'), input.get('clip-path')]).toEqual(['absolute', 'inset(50%)']);
    expect(input.has('accent-color')).toBe(false);
    expect(onlyRule('.rr-pick-row:has(:focus-visible)').get('outline')).toBe(
      '2px solid var(--focus)',
    );
    expect(onlyRule('.rr-pick-row.is-checked .rr-pick-dot').get('border')).toBe(
      '6px solid var(--link)',
    );
    expect(onlyRule('.inline-help-bubble').get('box-shadow')).toBe('var(--shadow-float)');
  });

  it('gives the form’s rows and boxes the card radius, not the home panels’ 10px (G11)', () => {
    for (const selector of ['.rr-pick-row', '.rr-result-box', '.rr-warning', '.rr-notice']) {
      expect(onlyRule(selector).get('border-radius'), selector).toBe('var(--radius-m)');
    }
  });

  it('caps a record card at 50rem (rules §8; F3)', () => {
    expect(onlyRule('.rr-card').get('max-width')).toBe('50rem');
    // The cap includes the padding and the border (QA: 834px drawn at 1280).
    expect(onlyRule('.rr-card').get('box-sizing')).toBe('border-box');
  });

  it('moves only with no reduced-motion wish; the switch knob at 120ms (G20)', () => {
    const guard = '@media (prefers-reduced-motion: no-preference)';
    const moving = RULES.filter(
      (rule) => /\.rr-/.test(rule.selector) && rule.declarations.has('transition'),
    );
    for (const rule of moving) {
      if (!/^color\b/.test(rule.declarations.get('transition') ?? '')) {
        expect(rule.within, rule.selector).toContain(guard);
      }
    }
    expect(onlyRule('.rr-switch input::after', [guard]).get('transition')).toBe('transform 120ms');
  });

  it('sets the banner and part metas at 14px, apart by colour (H3)', () => {
    for (const selector of ['.rr-pick-meta', '.rr-surface-meta']) {
      const rule = onlyRule(selector);
      expect([rule.get('font-size'), rule.get('color')], selector).toEqual([
        'var(--size-xs)',
        'var(--ink-muted)',
      ]);
    }
  });

  it('reserves 편집’s 44px in the card head instead of pulling the row up (D6)', () => {
    const head = onlyRule('.rr-card-head');
    expect(head.get('min-height')).toBe('44px');
    expect(head.has('margin-top')).toBe(false);
  });

  it('keeps the 스택 gauge in forced colours: the bar an edge, its fill in the text colour (94.2)', () => {
    const forced = ['@media (forced-colors: active)'];
    expect(onlyRule('.rr-stack-picture-bar', forced).get('border')).toBe('1px solid canvastext');
    const fill = onlyRule('.rr-stack-picture-fill', forced);
    expect(fill.get('background')).toBe('canvastext');
    expect(fill.get('forced-color-adjust')).toBe('none');
  });
});

describe('the 내 학생 popup head name (84.5)', () => {
  it('stays on one line, steps down to 16px when long, and is cut with … only as a last resort', () => {
    const name = onlyRule('.mys-pop-name');
    expect([name.get('white-space'), name.get('overflow'), name.get('text-overflow')]).toEqual([
      'nowrap',
      'hidden',
      'ellipsis',
    ]);
    expect(onlyRule('.mys-pop-name.is-long').get('font-size')).toBe('var(--size-sm)');
  });
});

// direction.md 5.10a (2026-12-24): only the login popup takes the restyled head; every other dialog
// keeps the 5.8 head with its short sky bar.
describe('the login popup head', () => {
  it('uses the band and plate tokens only in .login-popup rules', () => {
    const outside = RULES.filter(
      (rule) =>
        rule.declarations !== ROOT &&
        !rule.selector.includes('.login-popup') &&
        [...rule.declarations.values()].some((value) =>
          /--(dialog-band-top|dialog-band-foot|title-plate)\b/.test(value),
        ),
    ).map((rule) => rule.selector);
    expect(outside).toEqual([]);
  });

  it('leaves the shared .dialog-head and its sky bar as they were', () => {
    const head = onlyRule('.dialog-head');
    expect(head.get('background')).toContain('var(--login-head-top)');
    expect(head.get('display')).toBe('flex');
    expect(onlyRule('.dialog-head .dialog-title::before').get('background')).toBe('var(--sky)');
  });

  it("writes no raw hex colour for the head, except the title plate's white", () => {
    const hex = RULES.filter((rule) => rule.selector.includes('.login-popup .dialog-head'))
      .flatMap((rule) => [...rule.declarations.values()])
      .filter((value) => /#[0-9a-f]{3,8}\b/i.test(value) && value.toLowerCase() !== '#ffffff');
    expect(hex).toEqual([]);
  });

  it('draws the re-consent notice as a --fog panel, with no sky line as its edge (rules §4)', () => {
    const notice = onlyRule('.login-notice');
    expect(notice.get('background')).toBe('var(--fog)');
    expect([...notice.values()].filter((value) => value.includes('--sky'))).toEqual([]);
  });
});

describe('the 내 학생 selection bar (84.4)', () => {
  it('spaces select-all from its (n), and hides the (n) with the faces in a narrow bar', () => {
    expect(onlyRule('.mys-bar-n').get('margin-inline-start')).toBe('0.25em');
    expect(
      onlyRule('.mys-bar-faces, .mys-bar-n', ['@container mys-bar (inline-size < 36rem)']).get(
        'display',
      ),
    ).toBe('none');
  });

  it('keeps each final on one line, a size down when a count has 3 digits', () => {
    expect(onlyRule('.mys-bar-actions > button').get('white-space')).toBe('nowrap');
    expect(
      onlyRule('.mys-bar-actions.is-long > button', [
        '@container mys-bar (inline-size < 20rem)',
      ]).get('font-size'),
    ).toBe('var(--size-xs)');
    expect(onlyRule('.mys-bar-actions > button').get('padding-inline')).toBe('var(--space-3)');
  });
});

describe('the design follow-ups of 2026-12-24', () => {
  it('paints nothing on the 직접 고치기 press area and rings only its word (after PR 461)', () => {
    const press = onlyRule('.rr-period-mileage .rr-period-fix:is(:hover, :focus-visible)');
    expect([press.get('background'), press.get('outline')]).toEqual(['none', 'none']);
    // The text action's ground is its ::before now (96.1): cleared there too.
    expect(
      onlyRule('.rr-period-mileage .rr-period-fix:is(:hover, :focus-visible)::before').get(
        'background',
      ),
    ).toBe('none');
    const word = onlyRule('.rr-period-mileage .rr-period-fix:focus-visible .rr-period-fix-word');
    expect([word.get('outline'), word.get('outline-offset')]).toEqual([
      '2px solid var(--focus)',
      '2px',
    ]);
  });

  it('caps the period heading at 50rem (after PR 423)', () => {
    expect(onlyRule('.rr-period-head').get('max-width')).toBe('50rem');
  });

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

  it('never hides the 「회」 unit of a pull field (after PR 425)', () => {
    const hidden = RULES.filter(
      (rule) => rule.selector.includes('.rr-unit') && rule.declarations.get('display') === 'none',
    ).map((rule) => rule.selector);
    expect(hidden).toEqual([]);
  });

  it('keeps the 메인 스토리 reserved lines only side by side (79.2)', () => {
    expect(
      onlyRule('.home-story-reserved', ['@container home-story (inline-size < 28rem)']).get(
        'display',
      ),
    ).toBe('none');
  });
});

// One control height (direction.md 96): a 44px press box, a 36px plate drawn inside it on a 2px
// foot; 16px words on action buttons and fields, 14px on filter parts; the stack rule's 4px.
describe('one control height (direction.md 96)', () => {
  const FAMILY = ':is(.ig-sub, .ig-ok, .ig-final, .ig-danger)';

  it('has one press box, one plate height, the foot and the stack tokens', () => {
    expect(
      [
        '--control-hit',
        '--control-h',
        '--control-foot',
        '--plate-inset',
        '--control-stack-gap',
        '--plate-give',
      ].map((name) => ROOT.get(name)),
    ).toEqual([
      '2.75rem',
      '2.25rem',
      '2px',
      'calc((var(--control-hit) - var(--control-h)) / 2)',
      '4px',
      'var(--plate-inset)',
    ]);
  });

  it('draws the game buttons 36px in the 44px box with 16px words, the filter ones 14px', () => {
    const base = onlyRule('.ig-sub, .ig-ok, .ig-final, .ig-danger');
    expect(
      ['min-height', 'min-width', 'padding', 'font-size', '--ig-drop'].map((name) =>
        base.get(name),
      ),
    ).toEqual([
      'var(--control-hit)',
      '8rem',
      '0 2rem',
      'var(--size-sm)',
      '0 var(--control-foot) 0 var(--sub-drop)',
    ]);
    expect(onlyRule(`${FAMILY}::before, ${FAMILY}::after`).get('inset')).toBe(
      'var(--plate-inset) 0',
    );
    const filter = onlyRule('.ig-sub.is-filter');
    expect([filter.get('min-height'), filter.get('font-size')]).toEqual([
      'var(--control-hit)',
      'var(--size-xs)',
    ]);
    // The compact size is folded into the one 36px plate (96).
    expect(
      onlyRule(`${FAMILY}.is-compact::before, ${FAMILY}.is-compact::after`).get('inset-block'),
    ).toBe('var(--plate-inset)');
  });

  it('draws the field, the popup button and the plate pickers 36px inside their 44px box', () => {
    expect(onlyRule('.ig-field::before').get('inset')).toBe('var(--plate-inset) 0');
    expect(onlyRule('.ig-field-input').get('height')).toBe('var(--control-hit)');
    expect(onlyRule('.ig-field-input').get('font-size')).toBe('var(--size-sm)');
    const popup = onlyRule('.popup-button::before');
    expect([popup.get('inset'), popup.get('box-shadow')]).toEqual([
      'var(--plate-inset) 0',
      'inset 0 0 0 1px var(--popup-edge), 0 var(--control-foot) 0 var(--button-drop)',
    ]);
    expect(onlyRule('.edit-pair::before, .edit-pair::after').get('inset')).toBe(
      'var(--plate-inset) 0',
    );
    expect(
      onlyRule(
        ':is(.segments.is-plate, .dropdown-box, .filter-boss .boss-picker-box, .season-picker .boss-picker-box)::before',
      ).get('inset-block'),
    ).toBe('var(--plate-inset)');
    // The form's boss box keeps its own height and full plate (not decided in 96).
    expect(onlyRule('.boss-picker-box').get('min-height')).toBe('4rem');
    // The filter's boss picture is as tall as the plate.
    expect(onlyRule('.filter-boss .boss-picker-box .boss-row-banner').get('height')).toBe(
      'var(--control-h)',
    );
  });

  it('gives back the plate inset where filter spacing meets a box (the stack rule, 96.3)', () => {
    expect(onlyRule('.filter').get('padding-bottom')).toBe(
      'calc(var(--space-4) - var(--plate-give))',
    );
    expect(onlyRule('.filter-row').get('gap')).toBe(
      'calc(var(--space-3) - var(--plate-give)) var(--space-4)',
    );
    for (const selector of ['.filter-detail-bar', '.filter-detail']) {
      expect(onlyRule(selector).get('margin-top'), selector).toBe(
        'calc(var(--space-4) - 2 * var(--plate-give))',
      );
    }
    expect(onlyRule('.filter :is(.mini-field, .segment-field)').get('gap')).toBe('0');
    expect(onlyRule('.filter-section + .filter-section').get('margin-top')).toBe(
      'var(--control-stack-gap)',
    );
    expect(onlyRule('.filter-fold .filter-detail').get('margin-top')).toBe(
      'calc(var(--space-4) - var(--plate-give))',
    );
  });
});

describe('the home 현재 픽업 band’s scroll cue (the wide tables’ cue, direction.md 67.2)', () => {
  it('moves the flush margins to the cue box, so its shades sit at the panel’s inner edges', () => {
    const cue = onlyRule('.home-pickups-cue');
    expect(cue.get('position')).toBe('relative');
    expect(cue.get('isolation')).toBe('isolate');
    expect(cue.get('margin')).toBe('0 -16px');
    expect(onlyRule('.home-pickups-scroll').has('margin')).toBe(false);
    const wide = ['@container home (inline-size >= 60rem)'];
    expect(onlyRule('.home-pickups-cue', wide).get('margin-bottom')).toBe('-16px');
    expect(
      RULES.some(
        (rule) =>
          rule.selector === '.home-pickups-scroll' &&
          rule.within.join('\n') === wide.join('\n') &&
          rule.declarations.has('margin-bottom'),
      ),
    ).toBe(false);
    expect(onlyRule('.home-pickups-scroll').get('scroll-padding-inline')).toBe('1.5rem 2rem');
  });

  it('shades each side with hidden portraits above the scroll bar, with no end line', () => {
    const both = onlyRule('.home-pickups-cue.has-start::before, .home-pickups-cue.has-end::after');
    expect(both.get('position')).toBe('absolute');
    expect(both.get('bottom')).toBe('var(--bar, 0)');
    expect(both.get('pointer-events')).toBe('none');
    const start = onlyRule('.home-pickups-cue.has-start::before');
    expect(start.get('width')).toBe('1.5rem');
    expect(start.get('background')).toBe(
      'linear-gradient(to right, var(--scroll-cue), transparent)',
    );
    const end = onlyRule('.home-pickups-cue.has-end::after');
    expect(end.get('width')).toBe('2rem');
    expect(end.get('background')).toBe('linear-gradient(to left, var(--scroll-cue), transparent)');
    expect(end.has('border-right')).toBe(false);
  });

  it('draws a 2px line at each shaded side in forced colors, which drop the shades', () => {
    const forced = ['@media (forced-colors: active)'];
    expect(onlyRule('.home-pickups-cue.has-end::after', forced)).toEqual(
      new Map([
        ['width', '0'],
        ['border-right', '2px solid canvastext'],
        ['background', 'none'],
      ]),
    );
    expect(onlyRule('.home-pickups-cue.has-start::before', forced)).toEqual(
      new Map([
        ['width', '0'],
        ['border-left', '2px solid canvastext'],
        ['background', 'none'],
      ]),
    );
  });
});

describe('the detail tabs on the one control height (direction.md 96)', () => {
  it('draw 44px tall with 16px words and the selected line as an inset shadow', () => {
    const tab = onlyRule('.sd-tab');
    expect([tab.get('height'), tab.get('font-size'), tab.get('line-height')]).toEqual([
      'var(--control-hit)',
      'var(--size-sm)',
      '1.25rem',
    ]);
    expect(tab.get('border-bottom')).toBeUndefined();
    expect(onlyRule('.sd-tab[aria-selected="true"]').get('box-shadow')).toBe(
      'inset 0 -3px 0 var(--ink)',
    );
  });
});

describe('the login popup buttons on the one control height (direction.md 96)', () => {
  it('draw a 36px plate inside each 44px box, with 16px words', () => {
    expect(onlyRule('.login-popup .login-methods').get('gap')).toBe('var(--control-stack-gap)');
    const plate = onlyRule('.login-popup .login-provider:is(.is-google, .is-discord)::before');
    expect([plate.get('inset'), plate.get('border-radius')]).toEqual([
      'var(--plate-inset) 0',
      '8px',
    ]);
    expect(onlyRule('.login-popup .login-provider.is-google::before').get('background')).toBe(
      '#ffffff',
    );
    expect(onlyRule('.login-popup .login-provider.is-discord::before').get('background')).toBe(
      '#5865f2',
    );
    expect(onlyRule('.login-popup .login-provider.is-passkey').get('font-size')).toBe(
      'var(--size-sm)',
    );
    expect(RULES.filter((rule) => rule.selector === '.login-popup .login-or')).toEqual([]);
  });
});

describe('text actions that draw no ground (the ground is their ::before, 96.1)', () => {
  it('clears the ground on the hover of 몰루로그에서 가져오기', () => {
    expect(onlyRule('.mys-import-link:hover::before').get('background')).toBe('none');
  });
});

describe('the editor drift fixes of 2026-12-24 (rules.md §2-§5, §9)', () => {
  it('draws no grey rgb() shadow on the form plate or the pressed start-skill toggle (G10)', () => {
    expect(onlyRule('.form-plate').get('box-shadow')).toBe('0 1.5px 0 var(--sub-drop)');
    expect(onlyRule('.skill-toggle[aria-pressed="true"]').get('box-shadow')).toBe(
      'inset 0 3px 0 var(--sub-drop)',
    );
  });

  it('shows an off form switch dashed, never faded (G1)', () => {
    for (const selector of [
      '.form-switch[aria-disabled="true"]',
      '.form-switch[aria-disabled="true"] .form-plate',
    ]) {
      expect(
        RULES.filter((rule) => rule.selector === selector && rule.declarations.has('opacity')),
      ).toEqual([]);
    }
    expect(onlyRule('.form-switch[aria-disabled="true"] .form-plate').get('outline')).toBe(
      '1.5px dashed var(--line-off)',
    );
  });

  it('gives the small editor buttons a 44px press area out of the flow (G4)', () => {
    for (const [selector, drawn, inset] of [
      ['.lock-chip-go', '1.5rem', '-11px 0'],
      ['.editor-state .problems', '1.5rem', '-10px 0'],
      ['.tactic-card > .card-picture', '1.75rem', '-9px 0'],
    ] as const) {
      const button = onlyRule(selector);
      expect(button.get('min-height') ?? button.get('height')).toBe(drawn);
      const area = onlyRule(`${selector}::after`);
      expect(area.get('position')).toBe('absolute');
      expect(area.get('inset')).toBe(inset);
    }
  });

  it('keeps the 시점 value width off the read band, and puts it on the editor box only (B1, F1)', () => {
    // The read band's value (span.timing-value) stays as wide as its text.
    expect(
      RULES.filter((rule) => rule.selector === '.timing-value' && rule.declarations.has('width')),
    ).toEqual([]);
    expect(onlyRule('.timing-editor .timing-value-box').get('width')).toBe('7rem');
    // The steps list's clip belongs to the band's value, never to the editor's ig-field.
    expect(onlyRule('.edit-steps .timing-value').get('overflow')).toBe('hidden');
    expect(
      RULES.some(
        (rule) => rule.selector.includes('.timing-value-box') && rule.declarations.has('overflow'),
      ),
    ).toBe(false);
  });

  it('gives the ★3 count stepper the field hover, focus and invalid looks (F2)', () => {
    expect(onlyRule('.rr-stepper input:hover').get('border-color')).toBe('var(--line-strong)');
    expect(onlyRule('.rr-stepper input:focus').get('background')).toBe('var(--paper)');
    const invalid = onlyRule('.rr-stepper input[aria-invalid="true"]');
    expect(invalid.get('border-color')).toBe('var(--error)');
    expect(invalid.get('background')).toBe('color-mix(in srgb, var(--error) 6%, var(--paper))');
  });

  it('keeps a dashed cue on a focused off form switch (m3)', () => {
    const focused = onlyRule('.form-switch[aria-disabled="true"]:focus-visible .form-plate');
    expect(focused.get('outline')).toBe('2px dashed var(--focus)');
  });

  it('sets the editor hints at 14px --ink-muted (H3)', () => {
    for (const selector of ['.picture-hint', '.palette-note']) {
      expect(onlyRule(selector).get('font-size')).toBe('var(--size-xs)');
      expect(onlyRule(selector).get('color')).toBe('var(--ink-muted)');
    }
  });

  it("sizes the editor's phone cards from the board's width, not the window's (F9)", () => {
    const phone = ['@media (width < 48rem)'];
    expect(onlyRule('.party-setup .fboard', phone).get('container-type')).toBe('inline-size');
    expect(
      onlyRule('.party-setup :where(.fgroup, .fcard, .fcard-empty)', phone).get('--fc-w'),
    ).toBe('clamp(3.75rem, calc((100cqi - 38px) / 4), 5.9rem)');
    // The surface itself is no container: the phone's add panel inside it is a fixed sheet.
    expect(onlyRule('.party-setup').has('container-type')).toBe(false);
  });

  it('puts the 시점 kinds and the header adders on the shared plates (E2, E9)', () => {
    expect(onlyRule('.timing-editor > .toggle-segments').get('--columns')).toBe('4');
    expect(
      onlyRule(':is(.steps-add-buttons, .steps-head-row) > .ig-sub.is-compact').get('min-width'),
    ).toBe('0');
    // The old flat segment look (--mist and a 3px --ink line) is gone with its last user.
    expect(RULES.some((rule) => rule.selector === '.segment.is-on')).toBe(false);
  });
});

describe('the student screens after the design audit of 2026-12-24', () => {
  it('gives the 필터 N badge a 20px box of its own, the word on sky in --on-sky (D8)', () => {
    const badge = onlyRule('.mys-badge');
    expect([badge.get('display'), badge.get('align-items'), badge.get('height')]).toEqual([
      'inline-flex',
      'center',
      '20px',
    ]);
    expect(badge.get('color')).toBe('var(--on-sky)');
  });

  it('builds the 내 학생 and 학생부 filter panel on the shared surface (E14)', () => {
    const panel = onlyRule('.mys-panel');
    for (const own of ['padding', 'border', 'border-radius', 'background'])
      expect(panel.has(own), own).toBe(false);
    expect(onlyRule('.mys-panel.is-fixed-head > .mys-groups').get('margin-inline')).toBe(
      'calc(-1 * var(--surface-pad-x))',
    );
  });

  it('marks the costume shown now with --sun and its 2px --sun-edge, not sky (G9)', () => {
    const current = onlyRule('.sd-costume.is-current');
    expect([current.get('border-color'), current.get('outline')]).toEqual([
      'var(--sun-edge)',
      '3px solid var(--sun)',
    ]);
  });

  it('greys a stepper end at its limit with --sub-off, not a dashed edge (E1, 68.18)', () => {
    const off = onlyRule('.segments.is-plate.stepper > button.segment[aria-disabled="true"]');
    expect(off.get('color')).toBe('var(--sub-off)');
    expect(off.has('border-style')).toBe(false);
  });

  it('leaves the footer room under the floating 필터 및 정렬 button (Q3)', () => {
    expect(onlyRule(':root:has(.mys-float) .site-footer').get('padding-bottom')).toBe(
      'calc(var(--space-6) + 2.75rem + var(--space-4))',
    );
    // With the selection bar up, where the button rises over it: the bar too.
    expect(
      onlyRule(':root:has(.mys-body.has-bar .mys-float) .site-footer', [
        '@media (width < 40rem)',
      ]).get('padding-bottom'),
    ).toBe('calc(var(--space-6) + var(--mys-bar-h, 7rem) + var(--space-4) + 2.75rem)');
  });
});

describe('the stepper keeps its own 36px plate beside the one control height (direction.md 96, 68.18)', () => {
  it('fills its plate to its own box and keeps its divider and pressed fill insets', () => {
    expect(onlyRule('.segments.is-plate.stepper::before').get('inset-block')).toBe('0');
    expect(
      onlyRule('.segments.is-plate.stepper > .segment + .segment::after').get('inset-block'),
    ).toBe('10px');
    expect(onlyRule('.segments.is-plate.stepper > .segment::before').get('inset')).toBe('4px 3px');
    expect(onlyRule('.segments.is-plate.stepper > .segment').get('min-height')).toBe('36px');
  });
});

// The 총력전·대결전 marker (direction.md 88.7): a word in the kind ink, not a tag.
describe('the battle content kind word', () => {
  /** A sRGB mix of #rrggbb [a] at [percent] over black. */
  const overBlack = (a: string, percent: number) =>
    `#${[1, 3, 5]
      .map((at) => Math.round((Number.parseInt(a.slice(at, at + 2), 16) * percent) / 100))
      .map((value) => value.toString(16).padStart(2, '0'))
      .join('')}`;

  it.each([
    ['total', '#d9486f', '#ff8fae'],
    ['grand', '#6a4fe0', '#b6a4ff'],
  ])(
    'gives %s its ink at 4.5:1 on --paper, --fog and --ground in both themes',
    (kind, light, dark) => {
      expect(ROOT.get(`--kind-${kind}-ink`)).toBe(
        `light-dark(color-mix(in srgb, ${light} 82%, #000), ${dark})`,
      );
      expect(onlyRule(`.k-${kind}`).get('--kw')).toBe(`var(--kind-${kind}-ink)`);
      for (const [theme, ink] of [
        ['light', overBlack(light, 82)],
        ['dark', dark],
      ] as const) {
        for (const ground of ['--paper', '--fog', '--ground']) {
          expect(
            contrast(ink, tokens(theme).get(ground) ?? ''),
            `${kind} ${theme} ${ground}`,
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    },
  );

  it('draws the word sm Bold in its ink on one line, with no ground', () => {
    const word = onlyRule('.kind-word');
    expect(word.get('color')).toBe('var(--kw)');
    expect(word.get('font-size')).toBe('var(--size-sm)');
    expect(word.get('font-weight')).toBe('700');
    expect(word.get('white-space')).toBe('nowrap');
    expect(word.has('background')).toBe(false);
    expect(word.has('background-color')).toBe(false);
  });

  it('puts the 3×16px strip piece 6px before the word where there is no card edge', () => {
    expect(onlyRule('.kind-word.has-piece').get('display')).toBe('inline-flex');
    expect(onlyRule('.kind-word.has-piece').get('gap')).toBe('6px');
    const piece = onlyRule('.kind-word.has-piece::before');
    expect(piece.get('width')).toBe('3px');
    expect(piece.get('height')).toBe('16px');
    expect(piece.get('border-radius')).toBe('2px');
    expect(piece.get('background')).toBe('var(--kc)');
    const forced = ['@media (forced-colors: active)'];
    expect(onlyRule('.kind-word', forced).get('color')).toBe('canvastext');
    expect(onlyRule('.kind-word.has-piece::before', forced).get('border-left')).toBe(
      '3px solid canvastext',
    );
  });

  it('colours the 업데이트 소식 kind with the same ink, the other kinds as before', () => {
    expect(onlyRule('.home-note-kind').get('color')).toBe(
      'var(--kw, color-mix(in srgb, var(--kc) 35%, var(--ink)))',
    );
  });
});
