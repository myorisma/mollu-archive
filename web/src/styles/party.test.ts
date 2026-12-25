import { describe, expect, it } from 'vitest';
import { onlyRule, SOURCE } from '../testing/styleRules';

describe('the formation card (direction.md 27 "편성 card at 80%")', () => {
  it('draws the read table star 27 by 26px, its CSS star 26px as 28 hundredths (direction.md 34.1)', () => {
    const star = onlyRule('.spec-star .fcard-stars');
    expect(['width', 'height', '--fc-ch'].map((name) => star.get(name))).toEqual([
      '27px',
      '26px',
      'calc(26px / 28)',
    ]);
  });
});

describe('the 시작 스킬 band on a phone (direction.md 27)', () => {
  it('keeps its two lines inside the toggle height', () => {
    const phone = ['@media (width < 48rem)'];
    expect(onlyRule('.skill-toggle', phone).get('height')).toBe('2.75rem');
    const band = onlyRule('.skill-toggle + .skill-band', phone);
    expect(band.get('--skill-band-height')).toBe('2.75rem');
    expect(band.get('line-height')).toBe('1.2');
    expect(
      onlyRule('.skill-toggle + .skill-band .skill-band-tag', phone).get('padding-block'),
    ).toBe('0');
  });
});

describe('the 시작 스킬 band (direction.md 27)', () => {
  const base = onlyRule('.skill-band');

  it('keeps the lean of its corners inside the column at both ends, at its own height', () => {
    expect(base.get('transform')).toBe('skewx(-10deg)');
    // One line of the band's text and its 6px above and below.
    expect(base.get('padding')).toBe('6px var(--space-3)');
    expect(base.get('line-height')).toBe('1.4');
    expect(base.get('--skill-band-height')).toBe('calc(1.4em + 12px)');
    expect(base.get('--skill-band-lean')).toBe('calc(var(--skill-band-height) / 2 * tan(10deg))');
    expect(base.get('box-sizing')).toBe('border-box');
    expect(base.get('min-height')).toBe('var(--skill-band-height)');
    expect(base.get('margin')).toBe('0 var(--skill-band-lean)');
  });

  it('in the editor takes the toggle height, and keeps the lean free only at its end', () => {
    const band = onlyRule('.skill-toggle + .skill-band');
    expect(band.get('--skill-band-height')).toBe('3rem');
    expect(band.get('margin-inline')).toBe('0 var(--skill-band-lean)');
    expect(band.has('min-height')).toBe(false);
  });
});

describe('the 성장 표 cells (direction.md 5.8 "성장 표")', () => {
  it('keep the star digits of the read table under its fixed names', () => {
    expect(onlyRule('.spec-star').get('isolation')).toBe('isolate');
  });
});

describe('the party notice (direction.md 29.4, 29.9)', () => {
  it('is the --mist box with a 4px --sky-press bar, and a CanvasText border in forced colors', () => {
    const box = onlyRule('.party-status');
    expect([
      box.get('background'),
      box.get('border-left'),
      box.get('border-radius'),
      box.get('font-size'),
    ]).toEqual(['var(--mist)', '4px solid var(--sky-press)', 'var(--radius-s)', 'var(--size-sm)']);
    expect(onlyRule('.party-status.is-empty').get('border')).toBe('0');
    const forced = onlyRule('.party-status:not(.is-empty)', ['@media (forced-colors: active)']);
    expect(forced.get('border')).toBe('1px solid canvastext');
  });

  it('pins 되돌리기 at the right end, a compact white plate with a --line-strong edge', () => {
    const undo = onlyRule('.party-status .party-undo');
    expect([undo.get('margin-left'), undo.get('--ig-edge')]).toEqual([
      'auto',
      'var(--line-strong)',
    ]);
    // The family's compact size: a 44px press box (2.75rem), the one 36px plate (96).
    expect(
      onlyRule(':is(.ig-sub, .ig-ok, .ig-final, .ig-danger).is-compact').get('min-height'),
    ).toBe('var(--control-hit)');
  });
});

describe('the read spec table (direction.md 38.1)', () => {
  it('puts the star on no box, in either theme', () => {
    expect(SOURCE).not.toContain('--spec-star-ground');
    expect(onlyRule('.spec-star').get('background')).toBeUndefined();
  });

  it('centres every value column and its head; the student column stays at the start', () => {
    expect(onlyRule('.spec-table th, .spec-table td').get('text-align')).toBe('start');
    expect(
      onlyRule('.spec-table td, .spec-table thead th:not(:first-child)').get('text-align'),
    ).toBe('center');
  });
});

describe('the editor drift fixes of 2026-12-24 (rules.md §2-§5, §9)', () => {
  it("sizes the editor's phone cards from the board's width, not the window's (F9)", () => {
    const phone = ['@media (width < 48rem)'];
    expect(onlyRule('.party-setup .fboard', phone).get('container-type')).toBe('inline-size');
    expect(
      onlyRule('.party-setup :where(.fgroup, .fcard, .fcard-empty)', phone).get('--fc-w'),
    ).toBe('clamp(3.75rem, calc((100cqi - 38px) / 4), 5.9rem)');
    // The surface itself is no container: the phone's add panel inside it is a fixed sheet.
    expect(onlyRule('.party-setup').has('container-type')).toBe(false);
  });
});
