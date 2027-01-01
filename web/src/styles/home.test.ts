import { describe, expect, it } from 'vitest';
import { onlyRule, RULES } from '../testing/styleRules';

describe('the pictures of the home raid cards (direction.md 62.5, 2026-12-21)', () => {
  it('gives the square art its height and place, as the home has no card-column container', () => {
    const card = onlyRule('.home-slot .future-card.is-square-art');
    expect([card.get('--sq-h'), card.get('--sq-tx')]).toEqual(['var(--card-h)', '80%']);
    expect(onlyRule('.home-slot .future-card.is-square-art .ig-boss').get('--sq-s')).toBe(
      'calc(1.6 * var(--sq-k, 1) * var(--sq-h))',
    );
  });

  it('keeps the old size and place under 22rem, 세트의 분노 at its old face point (2026-12-27)', () => {
    const narrow = ['@media (width < 22rem)'];
    expect(onlyRule('.home-slot .future-card.is-square-art', narrow).get('--sq-tx')).toBe('82%');
    expect(onlyRule('.home-slot .future-card.is-square-art .ig-boss', narrow).get('--sq-s')).toBe(
      'calc(1.05 * var(--sq-k, 1) * var(--sq-h))',
    );
    const set = onlyRule('.home-slot .future-card.is-boss.is-square-art .ig-boss', narrow);
    expect([set.get('--sq-fx'), set.get('--sq-fy'), set.get('--sq-k')]).toEqual(['52', '22', '1']);
  });

  it('puts the boss face at 75%, held at the right edge only', () => {
    const boss = onlyRule('.home-slot .future-card.is-boss:not(.is-square-art) .ig-boss');
    expect(boss.get('--h')).toBe('calc(var(--art-h) * var(--s, 1))');
    expect(boss.get('left')).toBe('max(100% - var(--w), 75% - var(--fx) * var(--w) / 100)');
  });
});

describe('the frame, the home and 제안/문의 after the 2026-12-24 drift pass', () => {
  it('turns the home pickups chevron in 120ms, only without reduced motion (G20)', () => {
    const chevron = '.home-pickups-next > summary > .home-pickups-title::before';
    expect(onlyRule(chevron).has('transition')).toBe(false);
    const moving = ['@media (prefers-reduced-motion: no-preference)'];
    expect(onlyRule(chevron, moving).get('transition')).toBe('transform 120ms');
  });

  it("rounds the home's schedule slot as a card, 8px (G11)", () => {
    expect(onlyRule('.home-slot').get('border-radius')).toBe('var(--radius-m)');
  });
});

describe('the home after the user feedback of 2026-12-23', () => {
  const WIDE = ['@container home (inline-size >= 60rem)'];

  it('puts "12월" right after 이번 달 생일, not at the far end of the head', () => {
    expect(onlyRule('.home-birthdays > .home-panel-head').get('justify-content')).toBe(
      'flex-start',
    );
  });

  it('makes only the words of an update line its link, not the whole row', () => {
    const link = onlyRule('.home-updates-lines > li > a, .home-note-title');
    expect(link.get('justify-self')).toBe('start');
  });

  it('lays the battle row and the bottom row on the same two columns', () => {
    const columns = 'minmax(0, 2fr) minmax(0, 1fr)';
    expect(
      onlyRule('.home-battle-row:has(> .home-left):has(> .home-stack:not(:empty))', WIDE).get(
        'grid-template-columns',
      ),
    ).toBe(columns);
    expect(onlyRule('.home-bottom-row', WIDE).get('grid-template-columns')).toBe(columns);
  });

  it('stretches the left column only while every notice is closed, keeping its height (71.2a, 79.6)', () => {
    const open = onlyRule(
      '.home-battle-row:has(.home-note-toggle[aria-expanded="true"]) > .home-left',
      WIDE,
    );
    expect(open.get('align-self')).toBe('start');
    expect(open.get('height')).toBe('var(--left-h, auto)');
  });
});

describe('the design follow-ups of 2026-12-24', () => {
  it('keeps the 메인 스토리 reserved lines only side by side (79.2)', () => {
    expect(
      onlyRule('.home-story-reserved', ['@container home-story (inline-size < 28rem)']).get(
        'display',
      ),
    ).toBe('none');
  });
});

describe('the home 현재 픽업 band’s scroll cue (the wide tables’ cue, direction.md 67.2)', () => {
  it('moves the flush margins to the cue box, so its shades sit at the panel’s inner edges', () => {
    const cue = onlyRule('.home-pickups-cue');
    expect(cue.get('position')).toBe('relative');
    expect(cue.get('isolation')).toBe('isolate');
    expect(cue.get('margin')).toBe('0 -16px');
    expect(onlyRule('.home-pickups-scroll').has('margin')).toBe(false);
    const wide = ['@container home (inline-size >= 60rem)'];
    expect(onlyRule('.home-pickups-cue', wide).get('margin-bottom')).toBe('-16px');
    expect(
      RULES.some(
        (rule) =>
          rule.selector === '.home-pickups-scroll' &&
          rule.within.join('\n') === wide.join('\n') &&
          rule.declarations.has('margin-bottom'),
      ),
    ).toBe(false);
    expect(onlyRule('.home-pickups-scroll').get('scroll-padding-inline')).toBe('1.5rem 2rem');
  });

  it('shades each side with hidden portraits above the scroll bar, with no end line', () => {
    const both = onlyRule('.home-pickups-cue.has-start::before, .home-pickups-cue.has-end::after');
    expect(both.get('position')).toBe('absolute');
    expect(both.get('bottom')).toBe('var(--bar, 0)');
    expect(both.get('pointer-events')).toBe('none');
    const start = onlyRule('.home-pickups-cue.has-start::before');
    expect(start.get('width')).toBe('1.5rem');
    expect(start.get('background')).toBe(
      'linear-gradient(to right, var(--scroll-cue), transparent)',
    );
    const end = onlyRule('.home-pickups-cue.has-end::after');
    expect(end.get('width')).toBe('2rem');
    expect(end.get('background')).toBe('linear-gradient(to left, var(--scroll-cue), transparent)');
    expect(end.has('border-right')).toBe(false);
  });

  it('draws a 2px line at each shaded side in forced colors, which drop the shades', () => {
    const forced = ['@media (forced-colors: active)'];
    expect(onlyRule('.home-pickups-cue.has-end::after', forced)).toEqual(
      new Map([
        ['width', '0'],
        ['border-right', '2px solid canvastext'],
        ['background', 'none'],
      ]),
    );
    expect(onlyRule('.home-pickups-cue.has-start::before', forced)).toEqual(
      new Map([
        ['width', '0'],
        ['border-left', '2px solid canvastext'],
        ['background', 'none'],
      ]),
    );
  });
});

// The 총력전·대결전 marker (direction.md 88.7): a word in the kind ink, not a tag.
describe('the battle content kind word', () => {
  it('colours the 업데이트 소식 kind with the same ink, the other kinds as before', () => {
    expect(onlyRule('.home-note-kind').get('color')).toBe(
      'var(--kw, color-mix(in srgb, var(--kc) 35%, var(--ink)))',
    );
  });
});
