import { describe, expect, it } from 'vitest';
import { onlyRule, RULES } from '../testing/styleRules';

describe('내 정보 (direction.md 97.2)', () => {
  it('sets the xs size on the join date only, so the withdraw dialog keeps its own sizes', () => {
    expect(onlyRule('.me-account').has('font-size')).toBe(false);
    // With 로그아웃's own failure line, which sits in the row.
    expect(onlyRule('.me-joined, .me-account > .inline-error').get('font-size')).toBe(
      'var(--size-xs)',
    );
  });

  it('draws 로그아웃 in --link, as the chosen A mock', () => {
    expect(onlyRule('.me-account > .me-logout').get('color')).toBe('var(--link)');
  });

  it('rings the copy icon in Highlight under forced colours', () => {
    expect(
      onlyRule('.ig-field > .copy-button:focus-visible', ['@media (forced-colors: active)']).get(
        'outline',
      ),
    ).toBe('2px solid highlight');
  });

  it('ends a long value with "…" while the field is not focused', () => {
    expect(onlyRule('.me-field-plate > .ig-field-input').get('text-overflow')).toBe('ellipsis');
  });

  it('under 22.5rem, puts 기본 정보 at the 명함 body inset, 12px', () => {
    expect(onlyRule('.namecard-body', ['@media (width < 22.5rem)']).get('padding-inline')).toBe(
      '12px',
    );
    expect(onlyRule('.me-basic', ['@media (width < 22.5rem)']).get('margin-inline')).toBe('12px');
  });

  it('from 80rem, keeps the suspension notice lines at 40rem', () => {
    expect(
      onlyRule('.me > .suspension-notice p', ['@media (width >= 80rem)']).get('max-width'),
    ).toBe('40rem');
  });

  it('keeps no rule for the retired .code-field', () => {
    expect(RULES.filter((rule) => rule.selector.includes('.code-field'))).toEqual([]);
  });
});
