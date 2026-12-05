import { describe, expect, it } from 'vitest';
import { isNumText } from '../components/NumText';
import { shownScore } from './score';

describe('shownScore', () => {
  it('is null without a score', () => {
    expect(shownScore(undefined)).toBeNull();
    expect(shownScore(null)).toBeNull();
    expect(shownScore('')).toBeNull();
    expect(shownScore('   ')).toBeNull();
  });

  it('groups a plain number by three digits from the right', () => {
    expect(shownScore('7')).toBe('7');
    expect(shownScore('999')).toBe('999');
    expect(shownScore('1000')).toBe('1,000');
    expect(shownScore('39528000')).toBe('39,528,000');
    expect(shownScore(' 123456 ')).toBe('123,456');
  });

  it('groups a 30-digit score on the string, losing no digit', () => {
    const thirty = '123456789012345678901234567890';
    expect(shownScore(thirty)).toBe('123,456,789,012,345,678,901,234,567,890');
    expect(shownScore(thirty)?.replaceAll(',', '')).toBe(thirty);
  });

  it('shows anything else as written', () => {
    expect(shownScore('4006+')).toBe('4006+');
    expect(shownScore('0123')).toBe('0123');
    expect(shownScore('0')).toBe('0');
    expect(shownScore('+3000')).toBe('+3000');
    expect(shownScore('39,528,000')).toBe('39,528,000');
    expect(shownScore('약 3천만')).toBe('약 3천만');
    expect(shownScore('1.5e7')).toBe('1.5e7');
  });

  it('keeps a grouped score as number text (.num)', () => {
    expect(isNumText(shownScore('39528000') ?? '')).toBe(true);
  });
});
