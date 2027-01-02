import { describe, expect, it } from 'vitest';
import { contrast, FALLBACK, onlyRule, RULES, tokens } from '../testing/styleRules';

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

  it('caps the period heading at 50rem; in the records list it ends on the record cards (after PR 715)', () => {
    expect(onlyRule('.rr-period-head').get('max-width')).toBe('50rem');
    expect(
      onlyRule('.rr-records .rr-period-head', ['@container rr (inline-size < 100rem)']).get(
        'max-width',
      ),
    ).toBe('calc(50rem + 26px)');
    expect(
      onlyRule('.rr-records .rr-period-head', ['@container rr (inline-size >= 100rem)']).get(
        'max-width',
      ),
    ).toBe('none');
  });

  it('never hides the 「회」 unit of a pull field (after PR 425)', () => {
    const hidden = RULES.filter(
      (rule) => rule.selector.includes('.rr-unit') && rule.declarations.get('display') === 'none',
    ).map((rule) => rule.selector);
    expect(hidden).toEqual([]);
  });
});

describe('the editor drift fixes of 2026-12-24 (rules.md §2-§5, §9)', () => {
  it('gives the ★3 count stepper the field hover, focus and invalid looks (F2)', () => {
    expect(onlyRule('.rr-stepper input:hover').get('border-color')).toBe('var(--line-strong)');
    expect(onlyRule('.rr-stepper input:focus').get('background')).toBe('var(--paper)');
    const invalid = onlyRule('.rr-stepper input[aria-invalid="true"]');
    expect(invalid.get('border-color')).toBe('var(--error)');
    expect(invalid.get('background')).toBe('color-mix(in srgb, var(--error) 6%, var(--paper))');
  });
});

describe('the exchange row and 초회 of 2026-12-28 (78.1, 103)', () => {
  it('rings only the New sticker or its dashed slot on hover and focus, not the 50 × 44 press area', () => {
    expect(onlyRule('.rr-new-corner').get('background')).toBe('none');
    expect(RULES.some((rule) => rule.selector === '.rr-new-corner:hover')).toBe(false);
    expect(onlyRule('.rr-new-corner:focus-visible').get('outline')).toBe('none');
    const ring = onlyRule('.rr-new-corner:is(:hover, :focus-visible) .pickup-new');
    expect([ring.get('outline'), ring.get('outline-offset'), ring.get('border-radius')]).toEqual([
      '2px solid var(--link)',
      '1px',
      'var(--radius-s)',
    ]);
    expect(onlyRule('.rr-new-slot').get('border')).toBe('1.5px dashed var(--line-off)');
    expect(onlyRule('.rr-new-corner:is(:hover, :focus-visible) .rr-new-slot').get('border')).toBe(
      '1.5px solid var(--link)',
    );
  });

  it('draws the × as the editor’s delete: red edge and ×, the paper halo, the error ground on hover', () => {
    const remove = onlyRule('.rr-exchange-remove');
    expect([
      remove.get('border'),
      remove.get('color'),
      remove.get('background'),
      remove.get('box-shadow'),
    ]).toEqual([
      '1.5px solid var(--error-edge)',
      'var(--error)',
      'var(--paper)',
      '0 0 0 1.5px var(--paper)',
    ]);
    expect(onlyRule('.rr-exchange-remove:hover').get('background')).toBe('var(--error-panel)');
  });

  it('boxes 「초회!」 at 34 × 17, cutting the picture’s side margins', () => {
    const box = onlyRule('.first-mark');
    expect(
      ['top', 'right', 'width', 'height', 'overflow', 'transform'].map((name) => box.get(name)),
    ).toEqual(['-7px', '-7px', '34px', '17px', 'hidden', 'rotate(8deg)']);
    const picture = onlyRule('.first-mark > img');
    expect(['width', 'height', 'margin-left'].map((name) => picture.get(name))).toEqual([
      '43.8px',
      '17px',
      '-5px',
    ]);
  });

  it('gives the form’s tile with 초회 10px more after it (103, 2026-12-28)', () => {
    expect(onlyRule('.rr-pick:has(> .first-mark)').get('margin-inline-end')).toBe('10px');
  });

  it('draws no empty exchange block, so the period grid adds no gap (PR 609 review)', () => {
    expect(onlyRule('.rr-exchanges:empty').get('display')).toBe('none');
  });

  it('gives a portrait with 초회 10px more after it, on the card and in the exchange row (103)', () => {
    expect(
      onlyRule(
        '.rr-stars > .portrait:has(> .first-mark), .rr-exchange-list > .portrait:has(> .first-mark)',
      ).get('margin-inline-end'),
    ).toBe('10px');
  });
});
