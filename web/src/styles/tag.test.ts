import { describe, expect, it } from 'vitest';
import { contrast, FALLBACK, onlyRule, tokens } from '../testing/styleRules';

describe('the 미래시 kind colour', () => {
  // Review of PR 377: "전술 대회" has a space, and the kind word sits in a flex row (.future-kind);
  // it is the shared tag now (direction.md 69).
  it('keeps the kind word on one line', () => {
    expect(onlyRule('.plate-tag').get('white-space')).toBe('nowrap');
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
