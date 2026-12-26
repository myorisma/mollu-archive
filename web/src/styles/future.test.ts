import { describe, expect, it } from 'vitest';
import { contrast, onlyRule, ROOT, tokens } from '../testing/styleRules';

describe('the 미래시 kind colour', () => {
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
});
