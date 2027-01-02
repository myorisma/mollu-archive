import { describe, expect, it } from 'vitest';
import { onlyRule, ROOT, RULES } from '../testing/styleRules';

describe('the formation card (direction.md 27 "편성 card at 80%")', () => {
  it('is 80% of the first card, its fixed parts now shares of the card', () => {
    const card = onlyRule('.fgroup, .fcard, .fcard-empty');
    expect(card.get('--fc-w')).toBe('5.9rem');
    expect(card.get('--fc-h')).toBe('5.5rem');
    const digit = onlyRule('.fcard-digit');
    expect(digit.get('font-size')).toBe('calc(20.8 * var(--fc-ch))');
    const win = onlyRule('.fcard-win');
    expect(win.get('border-radius')).toBe(
      'calc(7.6 * var(--fc-cw)) calc(6.8 * var(--fc-cw)) calc(0.85 * var(--fc-cw)) calc(10.2 * var(--fc-cw))',
    );
    expect(win.get('inset')).toBe(
      'calc(1.7 * var(--fc-cw)) calc(1.7 * var(--fc-cw)) calc(10% - 0.6px)',
    );
    // A phone never makes it bigger than that; the small cards keep their size.
    expect(
      onlyRule('.fgroup, .fcard, .fcard-empty', ['@media (width < 48rem)']).get('--fc-w'),
    ).toBe('clamp(3.75rem, calc((100vw - 6.5rem) / 4), 5.9rem)');
    expect(onlyRule('.fcard-mini').get('--fc-w')).toBe('4.5rem');
  });

  it("puts the group bar's ends on the outer card edges (direction.md 5.8)", () => {
    // The bar is the card row's, so it is as long as the slots, whatever the lettering's width.
    // The group gives it the card height, also where the board is scaled.
    expect(RULES.filter((rule) => rule.selector === '.fgroup-head::after')).toEqual([]);
    expect(onlyRule('.mine-party .fgroup, .mine-party .fcard').get('--fc-h')).toBe('5.5rem');
    const bar = onlyRule('.fcards::before');
    expect(bar.get('inset-inline')).toBe('0');
    expect(bar.get('bottom')).toBe('calc(100% + var(--space-3))');
    // Moved right by the height from the cards' middle to its own, times tan 10°, then leaned.
    expect(bar.get('transform')).toBe(
      'translatex(calc((var(--fg-rule) / 2 + var(--space-3) + var(--fc-h) / 2) * tan(10deg))) skewx(-10deg)',
    );
    expect(onlyRule('.fcard-card').get('transform')).toBe('skewx(-10deg)');
  });

  it('lays one sky ground under every attack type, the picture turned back by the lean', () => {
    // No per-type tint and no diamond: the type colors only the frame and the band.
    expect(RULES.filter((rule) => rule.declarations.has('--fc-tint'))).toEqual([]);
    expect(RULES.filter((rule) => rule.selector === '.fcard-win::before')).toEqual([]);
    for (const type of ['explosion', 'pierce', 'mystic', 'sonic', 'chemical']) {
      expect([...onlyRule(`.fcard[data-type="${type}"]`).keys()]).toEqual(['--fc-band']);
    }
    const ground = onlyRule('.fcard-win').get('background');
    expect(ground).toContain('linear-gradient(#cdeefa, #e4f5fb 55%, #fbfeff)');
    expect(ground).toContain('rgb(140 220 250 / 0.75)');
    const picture = onlyRule('.fcard-win.has-ground::before');
    // Its own name, not the page's --ground token (a url() where a colour is read).
    expect(picture.get('background')).toBe('var(--card-ground) center / 100% 100% no-repeat');
    expect(picture.get('transform')).toBe('skewx(10deg)');
    expect(picture.get('inset')).toBe('-9% -16%');
  });

  it("sizes the star and the role tab at the game's share of the card, with no phone floor (direction.md 38.4)", () => {
    const stars = onlyRule('.fcard-card .fcard-stars.has-sprite');
    expect([stars.get('width'), stars.get('height')]).toEqual([
      'calc(25.9 * var(--fc-cw))',
      'calc(26.7 * var(--fc-ch))',
    ]);
    const role = onlyRule('.fcard-role');
    expect([role.get('width'), role.get('height')]).toEqual([
      'calc(26.6 * var(--fc-cw))',
      'calc(25.2 * var(--fc-ch))',
    ]);
  });

  it('places the star digit like the game (direction.md 29.3)', () => {
    expect(onlyRule('.fcard-star.is-sprite').get('place-items')).toBe('start');
    const rim = (floor: string) =>
      [
        `drop-shadow(max(0.27 * var(--fc-ch), ${floor}) 0 0 #ffffff)`,
        `drop-shadow(calc(-1 * max(0.27 * var(--fc-ch), ${floor})) 0 0 #ffffff)`,
        `drop-shadow(0 max(0.27 * var(--fc-ch), ${floor}) 0 #ffffff)`,
        `drop-shadow(0 calc(-1 * max(0.27 * var(--fc-ch), ${floor})) 0 #ffffff)`,
      ].join(' ');
    // The picture digit and its text stand-in share the place; the stand-in's edge is wider.
    for (const [selector, floor] of [
      ['.fcard-digit-img', '0.6px'],
      ['.fcard-digit', '1px'],
    ]) {
      const digit = onlyRule(selector);
      expect(
        ['position', 'top', 'left', 'transform', 'filter'].map((name) => digit.get(name)),
      ).toEqual(['absolute', '54%', '49%', 'translate(-50%, -50%)', rim(floor)]);
    }
    // Room for the slanted digit's ends, which background-clip: text would cut at the box.
    expect(onlyRule('.fcard-digit').get('padding-inline')).toBe('0.2em');
    // The picture digit takes 62% of the star's height, not a share of the card (direction.md
    // 29.3 "Bigger digit").
    expect(onlyRule('.fcard-digit-img').get('height')).toBe('62%');
  });

  it('hangs the assist badge a little above the card top, on a layer that is not clipped', () => {
    const badge = onlyRule('.fcard-assist');
    expect(['width', 'height', 'right', 'top'].map((name) => badge.get(name))).toEqual([
      'calc(20.4 * var(--fc-cw))',
      'calc(27.9 * var(--fc-ch))',
      'calc(11 * var(--fc-cw))',
      'calc(-1.9 * var(--fc-ch))',
    ]);
    const over = onlyRule('.fcard-over');
    expect(over.get('overflow')).toBeUndefined();
    expect(over.get('pointer-events')).toBe('none');
  });

  it("measures the card's parts in its hundredths, written out under the preview's zoom", () => {
    // Every share of the card goes through --fc-cw and --fc-ch: no other container query unit
    // but the home's and the 미래시's own (none of them zoomed).
    const units = RULES.flatMap((rule) =>
      [...rule.declarations]
        .filter(([, value]) => /\dcq(w|h|i|b|min|max)\b/.test(value))
        .map(([name, value]) => `${rule.selector} ${name}: ${value}`),
    );
    expect(units).toEqual([
      '.fcard-card, .fcard-over --fc-cw: 1cqw',
      '.fcard-card, .fcard-over --fc-ch: 1cqh',
      // The editor's phone cards, a quarter of their board's own width (never zoomed; F9).
      '.party-setup :where(.fgroup, .fcard, .fcard-empty) --fc-w: clamp(3.75rem, calc((100cqi - 38px) / 4), 5.9rem)',
      // The 명함's name, a share of its card's content box (direction.md 5.10b "Name fit").
      '.namecard-name font-size: min(var(--size-lg), 100cqi / 17)',
      // The home's hero, shares of the home's content width (direction.md 62.2).
      '.home-hero-name font-size: clamp(1.25rem, 2.2cqi, 2rem)',
      '.home-hero-left font-size: clamp(1.25rem, 2cqi, 1.75rem)',
      '.home-hero.is-scene height: clamp(220px, 36cqi, 440px)',
      '.home-hero.is-scene .home-hero-name font-size: clamp(1.25rem, 2.4cqi, 2.25rem)',
      // A home pickup group line, at most its side scroller's width (62.7, 77).
      '.home-pickup-group > .home-pickup-line max-width: 100cqi',
      // The narrow 미래시 raid card's boss, sized and placed in its art box by the face point (52.1).
      '.future-card:not(.is-square-art) .ig-boss --h: calc(100cqh * var(--s, 1))',
      '.future-card:not(.is-square-art) .ig-boss top: max(100cqh - var(--h), min(0px, 50cqh - var(--fy) * var(--h) / 100))',
      '.future-card:not(.is-square-art) .ig-boss left: max(100cqw - var(--w), 75cqw - var(--fx) * var(--w) / 100)',
      // The 미래시 timeline's week, a share of its own box (never zoomed).
      '.future-htl --week: max(5.5rem, (100cqi - var(--lane-name)) / 8)',
      // 보물찾기 (direction.md 92.6): the event list at most the page box, and a turned picture
      // laid out in its box's turned sides (never zoomed).
      '.tr-pick.is-event .dropdown-list max-width: calc(100cqi - 16px)',
      '.tr-placed.is-turned .tr-pic, .tr-ghost.is-turned .tr-pic width: 92cqh',
      '.tr-placed.is-turned .tr-pic, .tr-ghost.is-turned .tr-pic height: 92cqw',
      // A 시즌 정보 raid card's boss, as tall as its grown art box (direction.md 88.19; never zoomed).
      '.raid-row > .future-card:not(.is-square-art) .ig-boss --art-h: 100cqh',
    ]);
    expect(onlyRule('.fcard-card').get('container-type')).toBe('size');
    expect(onlyRule('.fcard-over').get('container-type')).toBe('size');
    expect(onlyRule('.fcard-card, .fcard-over').get('--fc-rim')).toBe('1.5px');
    // WebKit scales container query units twice under zoom: the zoomed preview writes the
    // hundredths of the box inside the rim out from the card's own size.
    const preview = onlyRule('.mine-party .fcard-card, .mine-party .fcard-over');
    expect(preview.get('--fc-cw')).toBe('calc((var(--fc-w) - 2 * var(--fc-rim)) / 100)');
    expect(preview.get('--fc-ch')).toBe('calc((var(--fc-h) - 2 * var(--fc-rim)) / 100)');
    expect(onlyRule('.fcard-card').get('border')).toBe('var(--fc-rim) solid #ffffff');
    expect(onlyRule('.fcard-over').get('border')).toBe('var(--fc-rim) solid transparent');
    expect(onlyRule('.fcard-mini .fcard-card').get('--fc-rim')).toBe('1px');
    expect(onlyRule('.fcard.is-hand .fcard-card').get('--fc-rim')).toBe('3px');
    expect(onlyRule('.fcard.is-next .fcard-card').get('--fc-rim')).toBe('3px');
  });
});

// direction.md 3.5: with the font's metric overrides the old per-place nudges are gone, and the
// values measured again in PR 130 stay put. A nudge coming back would set the text off again.
describe('text centring without nudges (direction.md 3.5)', () => {
  it('keeps the party tab on equal block padding, the pickup band on 1px over 2px', () => {
    expect(onlyRule('.party-tab').get('padding')).toBe('0 1.375rem 0 0.875rem');
    // Forced colors only: the chosen tab's 2px line takes the place of this padding.
    expect(onlyRule('.party-tab', ['@media (forced-colors: active)']).get('padding-bottom')).toBe(
      '2px',
    );
    // The band (43.5 item 6) sits on whole pixels now: its word's ink is half a pixel low in the
    // 16px line, so 1.5px each side rounded it 1px low in Chromium; 1px over 2px centres it.
    // The 6.5px at the right is the slant's: the word sits on the middle of the band as seen.
    expect(onlyRule('.portrait-badge').get('padding')).toBe('1px 6.5px 2px 0');
    // 1.5px, not 2px: on the old 48px plate the 14px account name sat 1px low in Chromium; the
    // plate is 47px now.
    expect(onlyRule('.frame-account').get('padding')).toBe('1.5px 4px 1.5px 12px');
  });
});

describe('the type colors (direction.md 2.5)', () => {
  it('give 분해 and 복합 green in both themes', () => {
    expect(ROOT.get('--type-green')).toBe('#137974');
    expect(ROOT.get('--type-green-on')).toBe('#ffffff');
    expect(ROOT.get('--type-green-ink')).toBe('light-dark(#137873, #499894)');
    expect(onlyRule('.fcard[data-type="chemical"]').get('--fc-band')).toBe('#137974');
  });
});

describe('the editor drift fixes of 2026-12-24 (rules.md §2-§5, §9)', () => {
  it('draws no grey rgb() shadow on the form plate or the pressed start-skill toggle (G10)', () => {
    expect(onlyRule('.form-plate').get('box-shadow')).toBe('0 1.5px 0 var(--sub-drop)');
    expect(onlyRule('.skill-toggle[aria-pressed="true"]').get('box-shadow')).toBe(
      'inset 0 3px 0 var(--sub-drop)',
    );
  });

  it('shows an off form switch dashed, never faded (G1)', () => {
    for (const selector of [
      '.form-switch[aria-disabled="true"]',
      '.form-switch[aria-disabled="true"] .form-plate',
    ]) {
      expect(
        RULES.filter((rule) => rule.selector === selector && rule.declarations.has('opacity')),
      ).toEqual([]);
    }
    expect(onlyRule('.form-switch[aria-disabled="true"] .form-plate').get('outline')).toBe(
      '1.5px dashed var(--line-off)',
    );
  });

  it('keeps a dashed cue on a focused off form switch (m3)', () => {
    const focused = onlyRule('.form-switch[aria-disabled="true"]:focus-visible .form-plate');
    expect(focused.get('outline')).toBe('2px dashed var(--focus)');
  });
});
