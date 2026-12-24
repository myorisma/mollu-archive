import { describe, expect, it } from 'vitest';
import type { Coupon } from './api';
import { codeLength, couponOrder, rewardLabel, untilLine } from './coupons';

// 쿠폰 (direction.md 89.2, 89.7), with made-up codes.

describe('rewardLabel', () => {
  it('writes our words, "×" and a thousands comma', () => {
    expect(rewardLabel({ item: 'pyroxene', amount: 300 })).toBe('청휘석 ×300');
    expect(rewardLabel({ item: 'credit', amount: 100_000 })).toBe('크레딧 ×100,000');
    expect(rewardLabel({ item: 'other', amount: 2, label: '가짜 보고서' })).toBe('가짜 보고서 ×2');
  });
});

describe('untilLine', () => {
  // 2026-12-28 12:00 in Korea.
  const now = new Date('2026-12-28T03:00:00Z');

  it('gives the Korean day and time with the days left', () => {
    expect(untilLine('2026-12-31T14:59:00Z', now)).toEqual({
      text: '12월 31일 23:59까지',
      left: '3일 남음',
      ended: false,
    });
  });

  it('says 오늘 on the last day, with no days left', () => {
    expect(untilLine('2026-12-28T14:59:00Z', now)).toEqual({
      text: '오늘 23:59까지',
      left: null,
      ended: false,
    });
  });

  it('writes the year only when it is not this one', () => {
    expect(untilLine('2027-01-02T14:59:00Z', now).text).toBe('2027년 1월 2일 23:59까지');
  });

  it('counts an end at 00:00 as the day before it: the evening before is its last day', () => {
    // 2026-12-29 00:00 in Korea, seen on 2026-12-28 12:00.
    expect(untilLine('2026-12-28T15:00:00Z', now)).toEqual({
      text: '오늘 24:00까지',
      left: null,
      ended: false,
    });
    // 2026-12-31 00:00: the 28th, 29th and 30th are open, so two days after today.
    expect(untilLine('2026-12-30T15:00:00Z', now)).toEqual({
      text: '12월 31일 00:00까지',
      left: '2일 남음',
      ended: false,
    });
  });

  it('has no days left once ended', () => {
    expect(untilLine('2026-12-28T02:59:00Z', now)).toEqual({
      text: '12월 28일 11:59까지',
      left: null,
      ended: true,
    });
  });
});

describe('codeLength', () => {
  it.each([
    [16, 'short'],
    [17, 'mid'],
    [24, 'mid'],
    [25, 'long'],
    [32, 'long'],
  ] as const)('%i characters: %s', (length, step) => {
    expect(codeLength('A'.repeat(length))).toBe(step);
  });
});

describe('couponOrder', () => {
  const coupon = (code: string, redeemed?: boolean): Coupon => ({
    code,
    rewards: [],
    startsAt: '2026-12-01T00:00:00Z',
    endsAt: '2026-12-31T14:59:00Z',
    sourceUrl: 'https://example.test/notice',
    redeemed,
  });

  it("puts a member's redeemed coupons after the others, each in the server's order", () => {
    const order = couponOrder([
      coupon('A', true),
      coupon('B', false),
      coupon('C', true),
      coupon('D', false),
    ]).map((each) => each.code);
    expect(order).toEqual(['B', 'D', 'A', 'C']);
  });

  it("keeps a guest's list as it came", () => {
    expect(couponOrder([coupon('A'), coupon('B')]).map((each) => each.code)).toEqual(['A', 'B']);
  });
});
