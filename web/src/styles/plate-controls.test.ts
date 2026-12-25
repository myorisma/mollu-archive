import { describe, expect, it } from 'vitest';
import { onlyRule, RULES } from '../testing/styleRules';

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
});

describe('the input family (direction.md 51.2)', () => {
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

describe('the student screens after the design audit of 2026-12-24', () => {
  it('greys a stepper end at its limit with --sub-off, not a dashed edge (E1, 68.18)', () => {
    const off = onlyRule('.segments.is-plate.stepper > button.segment[aria-disabled="true"]');
    expect(off.get('color')).toBe('var(--sub-off)');
    expect(off.has('border-style')).toBe(false);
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
