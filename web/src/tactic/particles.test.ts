import { describe, expect, it } from 'vitest';
import { objectOf, subjectOf, towards } from './particles';

describe('objectOf', () => {
  it('takes 를 after no final consonant and 을 after one, ㄹ too', () => {
    expect(objectOf('아루')).toBe('아루를');
    expect(objectOf('시험학생일')).toBe('시험학생일을');
    expect(objectOf('호시노(무장)')).toBe('호시노(무장)을');
  });

  it('reads a form number as it is said', () => {
    expect(objectOf('호시노(무장) 폼 1')).toBe('호시노(무장) 폼 1을');
    expect(objectOf('호시노(무장) 폼 2')).toBe('호시노(무장) 폼 2를');
  });

  it('takes 를 after a word with no Hangul', () => {
    expect(objectOf('')).toBe('를');
  });
});

describe('towards', () => {
  it('takes 로 after no final consonant or ㄹ, and 으로 after another', () => {
    expect(towards('아루')).toBe('아루로');
    expect(towards('시험학생일')).toBe('시험학생일로');
    expect(towards('호시노(무장)')).toBe('호시노(무장)으로');
    expect(towards('폼 1')).toBe('폼 1로');
    expect(towards('폼 3')).toBe('폼 3으로');
  });
});

describe('subjectOf', () => {
  it('takes 가 after a vowel and 이 after a final consonant, digits as they are read', () => {
    expect(subjectOf('45')).toBe('45가');
    expect(subjectOf('37')).toBe('37이');
    expect(subjectOf('10')).toBe('10이');
  });
});
