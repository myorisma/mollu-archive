import type { Coupon, CouponReward } from './api';
import { clock, dayLabel, seoulDay, seoulYear } from './forecast';

/** The page's address (spec 7; the route table and the menu read it). */
export const COUPONS_PATH = '/coupons';

/** The official coupon page (direction.md 89.5, the user's address). */
export const COUPON_PAGE_URL = 'https://mcoupon.nexon.com/bluearchive';

/** The Korean official board the coupon notices are posted on (89.9, board 1039 진행 이벤트). */
export const COUPON_BOARD_URL = 'https://forum.nexon.com/bluearchive/board_list?board=1039';

const REWARD_WORDS = { pyroxene: '청휘석', credit: '크레딧' } as const;

/** "청휘석 ×300", "크레딧 ×100,000", or our own label for `other` (89.2, 89.7). */
export function rewardLabel(reward: CouponReward): string {
  const word = reward.item === 'other' ? (reward.label ?? '') : REWARD_WORDS[reward.item];
  return `${word} ×${reward.amount.toLocaleString('ko-KR')}`;
}

/**
 * The until line (89.2): "12월 31일 23:59까지" with "3일 남음" after it, "오늘 23:59까지" on the last
 * day, Korean time, the year only when it is not this one. An ended coupon has no days left.
 */
export function untilLine(
  endsAt: string,
  now: Date,
): { text: string; left: string | null; ended: boolean } {
  const end = Date.parse(endsAt);
  const ended = end <= now.getTime();
  // Counted by the last open minute: an end at 00:00 closes the day before ("오늘 24:00까지").
  const days = seoulDay(new Date(end - 1)) - seoulDay(now);
  const time = clock(endsAt);
  if (!ended && days === 0)
    return { text: `오늘 ${time === '00:00' ? '24:00' : time}까지`, left: null, ended };
  return {
    text: `${dayLabel(endsAt, seoulYear(now))} ${time}까지`,
    left: ended ? null : `${days}일 남음`,
    ended,
  };
}

/** The code's size step by its length (89.2): up to 16 characters, 17 to 24, 25 and more. */
export function codeLength(code: string): 'short' | 'mid' | 'long' {
  if (code.length <= 16) return 'short';
  return code.length <= 24 ? 'mid' : 'long';
}

/**
 * The cards in order (89.2): the server's, soonest end first; for a member the redeemed ones after
 * the others, each group keeping that order.
 */
export function couponOrder(coupons: readonly Coupon[]): Coupon[] {
  return [...coupons.filter((each) => !each.redeemed), ...coupons.filter((each) => each.redeemed)];
}
