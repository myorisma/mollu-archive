import { describe, expect, it } from 'vitest';
import { copulaOf, objectOf, subjectOf, towards, withOf } from './particles';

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

describe('numbers as they are read', () => {
  const numbers = ['0', '2', '3', '10', '45', '100', '200'];

  it('take 와 or 과 by the last syllable read: 영, 이, 삼, 십, 오, 백, 백', () => {
    expect(numbers.map(withOf)).toEqual(['0과', '2와', '3과', '10과', '45와', '100과', '200과']);
  });

  it('take the copula the same way: 이에요 or 예요, 이어야 or 여야', () => {
    expect(numbers.map((n) => copulaOf(n, '이에요', '예요'))).toEqual([
      '0이에요',
      '2예요',
      '3이에요',
      '10이에요',
      '45예요',
      '100이에요',
      '200이에요',
    ]);
    expect(numbers.map((n) => copulaOf(n, '이어야', '여야'))).toEqual([
      '0이어야',
      '2여야',
      '3이어야',
      '10이어야',
      '45여야',
      '100이어야',
      '200이어야',
    ]);
  });

  it('take 이 or 가 the same way', () => {
    expect(numbers.map(subjectOf)).toEqual(['0이', '2가', '3이', '10이', '45가', '100이', '200이']);
  });
});
