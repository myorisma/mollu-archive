import { describe, expect, it } from 'vitest';
import { contrast, onlyRule, RULES, SOURCE, type Theme, tokens } from '../testing/styleRules';

describe('the board card like mark (direction.md 5.8 "Line 3", 5.9 "Like mark place")', () => {
  it('is a part of line 3 with no plate of its own', () => {
    const mark = onlyRule('.mine-likes');
    for (const name of ['background', 'box-shadow', 'backdrop-filter', 'border-radius', 'color']) {
      expect(mark.has(name)).toBe(false);
    }
    expect(mark.get('gap')).toBe('0.25rem');
    expect(mark.get('font-variant-numeric')).toBe('tabular-nums');
    expect(mark.get('white-space')).toBe('nowrap');
  });

  it('draws the same rule as the score, in the gap before it', () => {
    const rule = onlyRule('.ig-score::before, .mine-likes::before');
    expect(rule.get('background')).toBe('rgb(255 255 255 / 0.35)');
    expect(rule.get('left')).toBe('calc(-1 * var(--meta-gap) - 1px)');
    const meta = onlyRule('.ig-meta');
    expect(meta.get('gap')).toBe('2px calc(2 * var(--meta-gap) + 1px)');
    // A part that wraps to the start of a line shows no rule: the row clips its left edge.
    expect(meta.get('clip-path')).toBe('inset(-1rem -4rem -1rem -2px)');
    expect(onlyRule('.ig-where').get('white-space')).toBe('nowrap');
  });

  it('lays a band of the card gradient behind the row, flat on a phone', () => {
    const band = onlyRule('.ig-meta::after');
    expect(band.get('z-index')).toBe('-1');
    // At the gradient's start color: the colored type words pass 4.5:1 over white art (5.8).
    expect(band.get('background')).toBe(
      'linear-gradient(to right, transparent, var(--mine-scrim-start) 30%, var(--mine-scrim-start) calc(100% - 3rem), transparent)',
    );
    expect(onlyRule('.future-season').get('background')).toBe('rgb(13 35 66 / 0.7)');
    expect(onlyRule('.ig-meta').get('width')).toBe('fit-content');
    // On a phone the band is flat to 3rem before its end, behind the type words.
    expect(
      Object.fromEntries(
        onlyRule('.ig-meta:where(:not(.future-card *))::after', ['@media (width < 40rem)']),
      ),
    ).toEqual({
      content: '""',
      background:
        'linear-gradient(to right, var(--mine-scrim-start) calc(100% - 3rem), transparent)',
    });
  });

  it('stays in the row at every width: no rule moves it', () => {
    const moved = RULES.filter(
      (rule) => rule.selector.includes('.mine-likes') && rule.within.length > 0,
    ).map((rule) => `${rule.within.join(' ')} ${rule.selector}`);
    expect(moved).toEqual([]);
    expect(SOURCE).not.toContain('@container mine-card');
  });
});

// direction.md 3.5: with the font's metric overrides the old per-place nudges are gone, and the
// values measured again in PR 130 stay put. A nudge coming back would set the text off again.
describe('text centring without nudges (direction.md 3.5)', () => {
  it('keeps whole-pixel lines where a fraction put the text off its middle', () => {
    // In em, rounded: they still grow with a larger default font size (PR 130 review).
    expect(onlyRule('.pc-notice', ['@media (width < 48rem)']).get('line-height')).toBe(
      'round(1.7em, 1px)',
    );
    expect(onlyRule('.read-band .ig-boss-name').get('line-height')).toBe('round(up, 1.15em, 1px)');
    // The same em rule on the phone (18px: 21px), not a 1.15 line (20.7px) again.
    expect(
      RULES.filter((rule) => rule.selector === '.read-band .ig-boss-name').map(
        (rule) => rule.within,
      ),
    ).toEqual([[]]);
    expect(onlyRule('.mine-link .ig-meta', ['@media (width < 40rem)']).get('line-height')).toBe(
      'round(down, 1.5em, 1px)',
    );
  });

  it('keeps the sky ticks as tall as the text beside them', () => {
    // The tick stands on the text's baseline (a flex item), so it moves with the text with the
    // font's metric overrides and without them (e2e/font-metrics.spec.ts).
    const card = onlyRule('.pc::before');
    expect([card.get('position'), card.get('top'), card.get('height')]).toEqual([
      'relative',
      '0.5px',
      '15.5px',
    ]);
    expect(card.has('bottom')).toBe(false);
    const phone = onlyRule('.pc::before', ['@media (width < 40rem)']);
    expect([phone.get('top'), phone.get('height')]).toEqual(['1px', '14px']);
    const read = onlyRule('.read-content::before');
    expect([read.get('top'), read.get('height')]).toEqual(['1.5px', '14.5px']);
    expect(read.has('bottom')).toBe(false);
  });

  it('moves the card like count by a transform, and the band word by whole-pixel padding', () => {
    expect(onlyRule('.mine-likes .react-count').get('transform')).toBe('translatey(0.4px)');
    const band = onlyRule('.portrait-badge');
    expect(band.get('line-height')).toBe('16px');
    expect(band.get('padding')).toBe('1px 6.5px 2px 0');
  });
});

describe('the like heart and its count (direction.md 3.4, 5.9, 5.10)', () => {
  it('keep the card mark as tall as the row’s 1.25 line, so its rule does not shrink', () => {
    expect(onlyRule('.mine-likes').get('padding-block')).toBe('calc((1.25em - 16px) / 2)');
  });
});

describe('the terrain pictures beside words (direction.md 3.4)', () => {
  const LIFT = 'center calc(50% - 1px)';

  it('lift the bottom-heavy picture 1px inside its box on the card line 3 and the filter segments', () => {
    const lift = onlyRule(
      '.ig-meta .ig-terrain .game-icon.terrain-icon, .filter .segments.is-plate .game-icon.terrain-icon:not(.is-xl)',
    );
    expect(Object.fromEntries(lift)).toEqual({ 'mask-position': LIFT });
  });

  it('start the first chip of the card line 3 inside the title edge, not outside it', () => {
    expect(onlyRule('.ig-meta .game-icon.terrain-icon.is-large').get('margin-inline')).toBe(
      '-0.225rem -0.25rem',
    );
  });

  it('lift it nowhere else: not 미래시, the pick buttons, TerrainName, the type icons or the hearts', () => {
    const lifted = RULES.filter((rule) => rule.declarations.get('mask-position') === LIFT);
    expect(lifted.map((rule) => rule.selector)).toEqual([
      '.ig-meta .ig-terrain .game-icon.terrain-icon, .filter .segments.is-plate .game-icon.terrain-icon:not(.is-xl)',
    ]);
    expect(onlyRule('.game-icon').get('mask-position')).toBe('center');
    for (const rule of RULES.filter((each) =>
      /future|type-icon|heart|choice|icon-name/.test(each.selector),
    )) {
      expect(rule.declarations.has('mask-position')).toBe(false);
    }
    // Scoped by its places, never a bare terrain rule.
    for (const rule of RULES.filter((each) => each.declarations.has('mask-position'))) {
      expect(rule.selector).not.toMatch(/(^|,\s*)\.(game-icon\.)?terrain-icon\b/);
    }
  });
});

describe('the type words on art (direction.md 5.9 line 3)', () => {
  const ON_ART = {
    red: '#ffb3b9',
    amber: '#ffc766',
    blue: '#8ccdf2',
    purple: '#e5b3f7',
    gray: '#d3dbe6',
  };

  /** The row's band (--mine-scrim-mid) laid over the card ground, as where no picture shows. */
  function bandOn(theme: Theme): string {
    const values = tokens(theme);
    const band = /^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/.exec(
      values.get('--mine-scrim-mid') ?? '',
    );
    const ground = values.get('--mine-ground') ?? '';
    if (!band) throw new Error('--mine-scrim-mid is not rgb()');
    const alpha = Number(band[4]);
    return `#${[1, 2, 3]
      .map((part) => {
        const under = Number.parseInt(ground.slice(part * 2 - 1, part * 2 + 1), 16);
        const value = Math.round(Number(band[part]) * alpha + under * (1 - alpha));
        return value.toString(16).padStart(2, '0');
      })
      .join('')}`;
  }

  it.each(Object.entries(ON_ART))('%s is %s, 4.5:1 on the row band in both themes', (type, hex) => {
    expect(onlyRule(`.ig-type.is-${type}`).get('color')).toBe(hex);
    for (const theme of ['light', 'dark'] as const) {
      expect(contrast(hex, bandOn(theme)), theme).toBeGreaterThanOrEqual(4.5);
    }
  });
});
