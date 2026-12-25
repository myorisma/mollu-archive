import { describe, expect, it } from 'vitest';
import { onlyRule, ROOT, RULES } from '../testing/styleRules';

// Light is the default for everyone; dark is only for the person who picks it (direction.md 2.2).
describe('the default theme', () => {
  it('hides the mode button where the browser cannot draw dark, after its own rule', () => {
    const fallback = '@supports not (color: light-dark(#fff, #000))';
    const toggles = RULES.filter((rule) => rule.selector === '.theme-toggle').map((rule) =>
      [...rule.within, rule.declarations.get('display')].join(' '),
    );
    // The fallback rule must come after the one that shows it, which has the same specificity.
    expect(toggles.indexOf(`${fallback} none`)).toBeGreaterThan(toggles.indexOf('inline-flex'));
    expect(toggles.indexOf('inline-flex')).toBeGreaterThanOrEqual(0);
  });
});

describe('the sidebar "{이름} 선생님" (direction.md 5.1, 5.1a)', () => {
  it('stays Medium: the bold of 내 정보 login names is kept to their label', () => {
    expect(onlyRule('.account-name').get('font-weight')).toBe('500');
    expect(onlyRule('.account-label .account-name').get('font-weight')).toBe('700');
  });
});

describe('the frame, the home and 제안/문의 after the 2026-12-24 drift pass', () => {
  it('holds a short page to the visible height, 100vh where there is no dvh (F8)', () => {
    expect(onlyRule('.site').get('min-height')).toBe('100vh');
    expect(onlyRule('.site', ['@supports (height: 100dvh)']).get('min-height')).toBe('100dvh');
  });
});

// direction.md 31.1 "Account place, one height" and "More below, more above".
describe('the sidebar account place and the menu list cue', () => {
  const wide = ['@media (width >= 64rem)'];

  it('puts the skip link over the rail, under the toasts', () => {
    const layer = (selector: string, within: string[] = []) =>
      Number(onlyRule(selector, within).get('z-index'));
    expect(layer('.skip-link')).toBeGreaterThan(
      layer('.site-frame > .frame-side[data-collapsed]', wide),
    );
    expect(layer('.skip-link')).toBeLessThan(layer('.toasts'));
  });
});

describe('the footer name and links (direction.md 5.6)', () => {
  it('sets the name line in Bold lg ink, 12px above the notice', () => {
    const name = onlyRule('.site-footer .footer-name');
    expect(
      ['font-weight', 'font-size', 'line-height', 'color', 'margin'].map((n) => name.get(n)),
    ).toEqual(['700', 'var(--size-lg)', '1.3', 'var(--ink)', '0 0 var(--space-3)']);
    expect(onlyRule('.site-footer .footer-name + p').get('margin-top')).toBe('0');
  });

  it('rests the links muted without an underline and fades to the link colour', () => {
    const link = onlyRule('.site-footer a');
    expect(['color', 'text-decoration', 'transition'].map((n) => link.get(n))).toEqual([
      'var(--ink-muted)',
      'none',
      'color 120ms ease',
    ]);
    expect(
      onlyRule('.site-footer a', ['@media (prefers-reduced-motion: reduce)']).get('transition'),
    ).toBe('none');
  });

  it('turns a hovered or keyboard-focused link to the hovered link colour, never underlined', () => {
    const look = onlyRule('.site-footer a:hover, .site-footer a:focus-visible');
    expect(Object.fromEntries(look)).toEqual({ color: 'var(--link-hover)' });
  });

  it('gives a keyboard-focused link a 2px focus outline', () => {
    const focus = onlyRule('.site-footer a:focus-visible');
    expect(['outline', 'outline-offset', 'border-radius'].map((n) => focus.get(n))).toEqual([
      '2px solid var(--focus)',
      '2px',
      '2px',
    ]);
  });
});

describe('the page ground and the raised surfaces (direction.md 51.1)', () => {
  it('puts the content area on the ground; the body (sidebar and footer) keeps the paper', () => {
    expect(onlyRule('.page').get('background')).toBe('var(--ground)');
    expect(onlyRule('body').get('background')).toBe('var(--paper)');
    // The editor's sticky bar runs across the ground, not as a paper strip.
    expect(onlyRule('.editor-bar').get('background')).toBe('var(--ground)');
  });

  it('draws a surface 14px round, 20px 24px 16px inside (16px on a phone), its edge and shadow', () => {
    const surface = onlyRule('.surface');
    expect(
      ['border-radius', 'padding', 'border', 'background', 'box-shadow'].map((name) =>
        surface.get(name),
      ),
    ).toEqual([
      'var(--radius-surface)',
      '20px var(--surface-pad-x) 16px',
      '1px solid var(--surface-edge)',
      'var(--surface)',
      'var(--shadow-surface)',
    ]);
    // The side padding is one property, so a bleed through it is taken from it (docs PR 329).
    expect(surface.get('--surface-pad-x')).toBe('24px');
    expect(ROOT.get('--radius-surface')).toBe('14px');
    const phone = onlyRule('.surface', ['@media (width < 40rem)']);
    expect(phone.get('--surface-pad-x')).toBe('var(--space-4)');
    expect(phone.get('padding')).toBe('var(--space-4) var(--surface-pad-x)');
    expect(onlyRule('.surface > h2:where(:first-child)').get('margin-top')).toBe('0');
  });
});
