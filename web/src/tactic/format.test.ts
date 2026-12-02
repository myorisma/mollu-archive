import { describe, expect, it } from 'vitest';
import {
  clearTimeText,
  clockText,
  dateText,
  partyName,
  scoreText,
  startHpText,
  timingLabel,
  timingText,
  videoHost,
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
  it('writes a clear time as mm:ss.SSS, with more minute digits past an hour', () => {
    expect(clearTimeText(0)).toBe('00:00.000');
    expect(clearTimeText(209_500)).toBe('03:29.500');
    expect(clearTimeText(4_502_100)).toBe('75:02.100');
  });

  it('groups the digits of a score', () => {
    expect(scoreText(41_235_120)).toBe('41,235,120');
  });

  it('writes the start health in ten thousands or in bars', () => {
    expect(startHpText({ value: 6000, unit: 'man' })).toBe('6,000만');
    expect(startHpText({ value: 3, unit: 'bar' })).toBe('3줄');
    expect(startHpText({ value: 12.5, unit: 'bar' })).toBe('12.5줄');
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
    expect(dateText('2026-11-28T15:30:00Z')).toBe('2026년 11월 29일');
    expect(dateText('2026-11-28T01:00:00Z')).toBe('2026년 11월 28일');
  });

  it("names a video link by its address's host", () => {
    expect(videoHost('https://www.youtube.com/watch?v=abc')).toBe('youtube.com');
    expect(videoHost('https://youtu.be/abc')).toBe('youtu.be');
    expect(videoHost('not an address')).toBe('not an address');
  });
});

describe('clockText', () => {
  // 15:30 UTC on the 28th is already the 29th, 00:30, in Korea.
  const now = new Date('2026-11-29T05:00:00Z');

  it('writes today’s time alone, by Korea’s clock and day', () => {
    expect(clockText('2026-11-28T15:30:00Z', now)).toBe('00:30');
    expect(clockText('2026-11-29T05:05:00Z', now)).toBe('14:05');
  });

  it('writes the day too for another day', () => {
    expect(clockText('2026-11-28T05:05:00Z', now)).toBe('11월 28일 14:05');
  });
});
