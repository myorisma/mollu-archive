import { describe, expect, it } from 'vitest';
import { contrast, onlyRule, ROOT, RULES, tokens } from '../testing/styleRules';

describe('the game button family as the primary (direction.md 5.2, 30)', () => {
  const FAMILY = '.ig-sub, .ig-ok, .ig-final, .ig-danger';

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

// direction.md 5.10a (2026-12-28): the login popup has the 5.8 head every dialog has, with the logo
// row above the title and the ×.
describe('the login popup head', () => {
  it('leaves the shared .dialog-head and its sky bar as they were', () => {
    const head = onlyRule('.dialog-head');
    expect(head.get('background')).toContain('var(--login-head-top)');
    expect(head.get('display')).toBe('flex');
    expect(onlyRule('.dialog-head .dialog-title::before').get('background')).toBe('var(--sky)');
  });

  it('only adds the logo row to the login popup: no band, plate or rule of its own', () => {
    const own = RULES.filter((rule) =>
      /\.login-popup .*\.(dialog-head|dialog-title|dialog-close|login-body)(?![\w-])/.test(
        rule.selector,
      ),
    );
    expect(own.map((rule) => [rule.selector, [...rule.declarations.keys()]])).toEqual([
      [
        '.login-popup .dialog-head',
        ['display', 'grid-template-columns', 'row-gap', 'padding-block-start'],
      ],
    ]);
  });

  it('draws the re-consent notice as a --fog panel, with no sky line as its edge (rules §4)', () => {
    const notice = onlyRule('.login-notice');
    expect(notice.get('background')).toBe('var(--fog)');
    expect([...notice.values()].filter((value) => value.includes('--sky'))).toEqual([]);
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
