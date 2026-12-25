import { describe, expect, it } from 'vitest';
import { onlyRule, RULES } from '../testing/styleRules';

describe('the framed plate (direction.md 4.2 "Frame spacing")', () => {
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

describe('the editor drift fixes of 2026-12-24 (rules.md §2-§5, §9)', () => {
  it('puts the 시점 kinds and the header adders on the shared plates (E2, E9)', () => {
    expect(onlyRule('.timing-editor > .toggle-segments').get('--columns')).toBe('4');
    expect(
      onlyRule(':is(.steps-add-buttons, .steps-head-row) > .ig-sub.is-compact').get('min-width'),
    ).toBe('0');
    // The old flat segment look (--mist and a 3px --ink line) is gone with its last user.
    expect(RULES.some((rule) => rule.selector === '.segment.is-on')).toBe(false);
  });
});
