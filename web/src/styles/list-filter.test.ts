import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contrast, onlyRule, tokens } from '../testing/styleRules';

describe('the game button family as the primary (direction.md 5.2, 30)', () => {
  const FAMILY = '.ig-sub, .ig-ok, .ig-final, .ig-danger';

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
});

describe('the list filter: one 44px box height, icons centred by their ink (direction.md 40.1b, 40.8)', () => {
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
    const late = readFileSync(join(import.meta.dirname, '..', 'styles/late-additions.css'), 'utf8');
    expect(late).not.toMatch(/picked|filter-picks|star-pick/);
  });

  it('pushes 초기화 to the end of the 상세 조건 row only, not in a sheet foot (E6)', () => {
    expect(onlyRule('.filter-reset').has('margin-inline-start')).toBe(false);
    expect(onlyRule('.filter-detail-bar > .filter-reset').get('margin-inline-start')).toBe('auto');
  });
});

describe('the page ground and the raised surfaces (direction.md 51.1)', () => {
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

// One control height (direction.md 96): a 44px press box, a 36px plate drawn inside it on a 2px
// foot; 16px words on action buttons and fields, 14px on filter parts; the stack rule's 4px.
describe('one control height (direction.md 96)', () => {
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
