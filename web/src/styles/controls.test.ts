import { describe, expect, it } from 'vitest';
import { contrast, onlyRule, RULES, tokens } from '../testing/styleRules';

describe('the small text actions (direction.md 72.3, 72.7)', () => {
  it('are 44px tall under a 40rem window and 28px from 40rem', () => {
    expect(onlyRule('.text-action').get('min-height')).toBe('2.75rem');
    expect(onlyRule('.text-action.is-compact', ['@media (width >= 40rem)']).get('min-height')).toBe(
      '28px',
    );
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

describe('the links (direction.md 51.2b)', () => {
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

// One control height (direction.md 96): a 44px press box, a 36px plate drawn inside it on a 2px
// foot; 16px words on action buttons and fields, 14px on filter parts; the stack rule's 4px.
describe('one control height (direction.md 96)', () => {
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
});
