import { describe, expect, it } from 'vitest';
import { BOSS_ATTACK_COLORS, TYPE_COLORS } from '../labels';
import { onlyRule, ROOT, RULES, TYPES } from '../testing/styleRules';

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

describe('the type colors (direction.md 2.5)', () => {
  const colors = [
    ...new Set([...Object.values(TYPE_COLORS), ...Object.values(BOSS_ATTACK_COLORS)]),
  ];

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

describe('the folds and the season box (direction.md 29.2)', () => {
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

describe('the list filter: one 44px box height, icons centred by their ink (direction.md 40.1b, 40.8)', () => {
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
