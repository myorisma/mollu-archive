import { describe, expect, it } from 'vitest';
import {
  clockText,
  dateRangeText,
  dateText,
  noticeClockText,
  partyName,
  startHpText,
  timingLabel,
  timingText,
} from './format';

describe('the timing band', () => {
  it('shows a cost as JavaScript writes the number', () => {
    expect(timingText({ type: 'cost', value: 6.5 })).toBe('6.5');
    expect(timingText({ type: 'cost', value: 4 })).toBe('4');
    expect(timingText({ type: 'cost', value: 6.25 })).toBe('6.25');
  });

  it('shows the time remaining as typed, and nothing without a timing', () => {
    expect(timingText({ type: 'timeRemaining', value: '03:30.000' })).toBe('03:30.000');
    expect(timingText({ type: 'none' })).toBeNull();
  });

  it('names a cost with the word and the number', () => {
    expect(timingLabel({ type: 'cost', value: 6.5 })).toBe('코스트 6.5');
  });

  it.each([
    ['03:30.000', '남은 시간 3분 30초, 03:30.000'],
    ['01:29.500', '남은 시간 1분 29.5초, 01:29.500'],
    ['00:05.000', '남은 시간 5초, 00:05.000'],
    ['02:00.000', '남은 시간 2분, 02:00.000'],
    ['02:59.250', '남은 시간 2분 59.25초, 02:59.250'],
  ])('names the time remaining %s with its meaning and its letters', (value, label) => {
    expect(timingLabel({ type: 'timeRemaining', value })).toBe(label);
  });

  it('holds the letters the band shows in its name (WCAG 2.5.3)', () => {
    for (const timing of [
      { type: 'cost', value: 6.5 },
      { type: 'timeRemaining', value: '01:29.500' },
    ] as const) {
      expect(timingLabel(timing)).toContain(timingText(timing));
    }
  });

  it('names a card without a timing', () => {
    expect(timingLabel({ type: 'none' })).toBe('시점 없음');
  });

  it('writes the two kinds without a value that step 8 added', () => {
    expect(timingText({ type: 'auto' })).toBe('Auto');
    expect(timingText({ type: 'immediate' })).toBe('즉시');
    // The name holds the letters the band shows (WCAG 2.5.3), then what they mean (spec 5).
    expect(timingLabel({ type: 'auto' })).toBe('Auto, 자동 전투에 맡김');
    expect(timingLabel({ type: 'immediate' })).toBe('즉시, 앞 카드 바로 뒤');
  });
});

describe('the tactic facts', () => {
  it('writes the start HP as bars and ten thousands together, or the half that is there', () => {
    expect(startHpText({ bars: 111, man: 1000 })).toBe('111줄/1000만');
    expect(startHpText({ bars: 111 })).toBe('111줄');
    expect(startHpText({ man: 1000, bars: null })).toBe('1000만');
    expect(startHpText({ bars: 12.5, man: 3800.25 })).toBe('12.5줄/3800.25만');
    expect(startHpText({ bars: 0 })).toBe('0줄');
    expect(startHpText({})).toBeNull();
  });

  it('names a party by its place when it has no name', () => {
    expect(partyName({ name: '앞 파티' }, 0)).toBe('앞 파티');
    expect(partyName({ name: null }, 1)).toBe('파티2');
    expect(partyName({ name: '' }, 1)).toBe('파티2');
    expect(partyName({}, 0)).toBe('파티1');
    // An old saved name stays as it is (plan 3.2d).
    expect(partyName({ name: '1파티' }, 0)).toBe('1파티');
  });

  it("writes a day as Korea's calendar has it", () => {
    // 2026-11-28 15:30 UTC is already the 29th in Seoul.
    expect(dateText('2026-11-28T15:30:00Z')).toBe('2026.11.29');
    expect(dateText('2026-11-28T01:00:00Z')).toBe('2026.11.28');
  });
});

// A year on every date (direction.md 102): one day formatter for the whole service.
describe('dateText and dateRangeText', () => {
  it('drops the year only when asked, for a row under a month head', () => {
    expect(dateText('2027-01-05T19:00:00Z', false)).toBe('01.06');
    // A `YYYY-MM-DD` day and epoch milliseconds are the same Korean day.
    expect(dateText('2026-12-27')).toBe('2026.12.27');
    expect(dateText(Date.parse('2026-09-15T15:00:00Z'))).toBe('2026.09.16');
  });

  it('writes the end without its year in the same year', () => {
    expect(dateRangeText('2026-12-22T02:00:00Z', '2026-12-29T02:00:00Z')).toBe(
      '2026.12.22 ~ 12.29',
    );
    expect(dateRangeText('2027-01-05T19:00:00Z', '2027-02-09T02:00:00Z', false)).toBe(
      '01.06 ~ 02.09',
    );
  });

  it('writes the end year when the range crosses into another year', () => {
    expect(dateRangeText('2026-12-29T02:00:00Z', '2027-01-05T02:00:00Z')).toBe(
      '2026.12.29 ~ 2027.01.05',
    );
    // 2026-12-31 15:00 UTC is already 2027 in Seoul.
    expect(dateRangeText('2026-12-22T02:00:00Z', '2026-12-31T15:00:00Z', false)).toBe(
      '12.22 ~ 2027.01.01',
    );
  });

  it('writes one day for a range that starts and ends on the same Korean day', () => {
    expect(dateRangeText('2026-12-22T02:00:00Z', '2026-12-22T14:59:00Z')).toBe('2026.12.22');
  });

  it('leaves the end open when there is none', () => {
    expect(dateRangeText('2026-12-22T02:00:00Z', null)).toBe('2026.12.22 ~');
  });
});

describe('clockText', () => {
  // 15:30 UTC on the 28th is already the 29th, 00:30, in Korea.
  const now = new Date('2026-11-29T05:00:00Z');

  it('writes today’s time alone, by Korea’s clock and day', () => {
    expect(clockText('2026-11-28T15:30:00Z', now)).toBe('00:30');
    expect(clockText('2026-11-29T05:05:00Z', now)).toBe('14:05');
  });

  it('writes the day with its year for another day (direction.md 102)', () => {
    expect(clockText('2026-11-28T05:05:00Z', now)).toBe('2026.11.28 14:05');
  });

  it('writes another year’s day by Korea’s calendar', () => {
    expect(clockText('2025-12-03T10:33:00Z', now)).toBe('2025.12.03 19:33');
    // 23:59 on 31 December in Korea is still the year before.
    const newYear = new Date('2027-01-01T03:00:00Z');
    expect(clockText('2026-12-31T14:59:00Z', newYear)).toBe('2026.12.31 23:59');
    expect(clockText('2026-12-31T15:00:00Z', newYear)).toBe('00:00');
  });

  it('writes a sentence’s day in prose, with its year (direction.md 102)', () => {
    expect(clockText('2026-11-28T05:05:00Z', now, true)).toBe('2026년 11월 28일 14:05');
    expect(clockText('2026-11-29T05:05:00Z', now, true)).toBe('14:05');
  });
});

describe('noticeClockText', () => {
  const now = new Date('2026-12-06T05:00:00Z');

  it('says 오늘 for today and writes the day or the year as clockText does', () => {
    expect(noticeClockText('2026-12-06T10:33:00Z', now)).toBe('오늘 19:33');
    expect(noticeClockText('2026-12-03T10:33:00Z', now)).toBe('2026년 12월 3일 19:33');
    expect(noticeClockText('2025-12-03T10:33:00Z', now)).toBe('2025년 12월 3일 19:33');
  });

  it('does not call a draft of 23:59 the day before, Seoul time, today', () => {
    expect(noticeClockText('2026-12-05T14:59:00Z', now)).toBe('2026년 12월 5일 23:59');
    expect(noticeClockText('2026-12-05T15:00:00Z', now)).toBe('오늘 00:00');
  });
});
