import { describe, expect, it } from 'vitest';
import { onlyRule } from '../testing/styleRules';

// direction.md 3.5: with the font's metric overrides the old per-place nudges are gone, and the
// values measured again in PR 130 stay put. A nudge coming back would set the text off again.
describe('text centring without nudges (direction.md 3.5)', () => {
  it('puts the stars of a 내 학생 card on the middle of the slanted band as seen', () => {
    expect(onlyRule('.mys-stars').get('padding')).toBe('1px 6px 1px 0');
  });

  it('draws the 내 학생 star band as tall as the shared portrait band (C8)', () => {
    // 16px line + 1px + 2px on the portrait band; 17px + 1px + 1px for the stars, which have no
    // ink to lift.
    const tall = (rule: Map<string, string>, height: string) => {
      const [top, , bottom] = (rule.get('padding') ?? '').split(' ').map(Number.parseFloat);
      return Number.parseFloat(rule.get(height) ?? '') + top + bottom;
    };
    expect(tall(onlyRule('.mys-stars'), 'height')).toBe(19);
    expect(tall(onlyRule('.portrait-badge'), 'line-height')).toBe(19);
  });
});

describe('text actions that draw no ground (the ground is their ::before, 96.1)', () => {
  it('clears the ground on the hover of 몰루로그에서 가져오기', () => {
    expect(onlyRule('.mys-import-link:hover::before').get('background')).toBe('none');
  });
});

describe('the student screens after the design audit of 2026-12-24', () => {
  it('gives the 필터 N badge a 20px box of its own, the word on sky in --on-sky (D8)', () => {
    const badge = onlyRule('.mys-badge');
    expect([badge.get('display'), badge.get('align-items'), badge.get('height')]).toEqual([
      'inline-flex',
      'center',
      '20px',
    ]);
    expect(badge.get('color')).toBe('var(--on-sky)');
  });

  it('builds the 내 학생 and 학생부 filter panel on the shared surface (E14)', () => {
    const panel = onlyRule('.mys-panel');
    for (const own of ['padding', 'border', 'border-radius', 'background'])
      expect(panel.has(own), own).toBe(false);
    expect(onlyRule('.mys-panel.is-fixed-head > .mys-groups').get('margin-inline')).toBe(
      'calc(-1 * var(--surface-pad-x))',
    );
  });

  it('leaves the footer room under the floating 필터 및 정렬 button (Q3)', () => {
    expect(onlyRule(':root:has(.mys-float) .site-footer').get('padding-bottom')).toBe(
      'calc(var(--space-6) + 2.75rem + var(--space-4))',
    );
    // With the selection bar up, where the button rises over it: the bar too.
    expect(
      onlyRule(':root:has(.mys-body.has-bar .mys-float) .site-footer', [
        '@media (width < 40rem)',
      ]).get('padding-bottom'),
    ).toBe('calc(var(--space-6) + var(--mys-bar-h, 7rem) + var(--space-4) + 2.75rem)');
  });
});
