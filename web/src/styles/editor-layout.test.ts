import { describe, expect, it } from 'vitest';
import { onlyRule } from '../testing/styleRules';

describe('the party notice (direction.md 29.4, 29.9)', () => {
  it("gives 되돌리기 the lock's off look in the locked editor", () => {
    const off = onlyRule('.editor-lock.is-locked .party-undo::before');
    expect([off.get('background'), off.get('outline')]).toEqual([
      'none',
      '1.5px dashed var(--line-off)',
    ]);
    expect(onlyRule('.editor-lock.is-locked .party-undo').get('color')).toBe('var(--ink-muted)');
  });
});

describe('the editor card side layout (direction.md 37.2, 37.4)', () => {
  const WIDE = ['@container steps (inline-size >= 70rem)'];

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

describe('the editor drift fixes of 2026-12-24 (rules.md §2-§5, §9)', () => {
  it('sets the editor hints at 14px --ink-muted (H3)', () => {
    for (const selector of ['.picture-hint', '.palette-note']) {
      expect(onlyRule(selector).get('font-size')).toBe('var(--size-xs)');
      expect(onlyRule(selector).get('color')).toBe('var(--ink-muted)');
    }
  });
});
