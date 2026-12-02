import type { TacticListCard, TacticListItem, TacticListMember } from '../api';
import { TacticNames } from './names';

// The summary card of the list, the bookmarks and the home (direction.md 5.5 "요약 카드").

/** What the card draws under its meta line, by the item's fields (5.5 "빈 칸"). */
export type SummaryPreview =
  /** No member: one line, "카드 미리보기가 없습니다." (an unreadable document, plan 4; a private
   * tactic of the member's with no student yet, plan 6.3: the item does not tell the two apart). */
  | { kind: 'none' }
  /** The chips only: the first party has no card. */
  | { kind: 'members'; members: TacticListMember[] }
  | { kind: 'card'; members: TacticListMember[]; card: TacticListCard };

const SLOTS = ['striker1', 'striker2', 'striker3', 'striker4', 'special1', 'special2'] as const;

export function summaryPreview(item: TacticListItem): SummaryPreview {
  if (item.members.length === 0) return { kind: 'none' };
  // The strikers, then the specials, as the read screen lines them up.
  const members = item.members.toSorted((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot));
  return item.firstCard
    ? { kind: 'card', members, card: item.firstCard }
    : { kind: 'members', members };
}

/** The names the item's chips and card point at. */
export function itemNames(item: TacticListItem): TacticNames {
  return new TacticNames(item.students, item.gimmicks, item.exTags);
}

const SEOUL_DAY = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  timeZone: 'Asia/Seoul',
});

function seoulDay(date: Date): { year: string; month: string; day: string } {
  const parts = Object.fromEntries(
    SEOUL_DAY.formatToParts(date).map((part) => [part.type, part.value]),
  );
  return { year: parts.year, month: parts.month, day: parts.day };
}

/** The day it was made public, Korea's: "11월 29일", with the year when it is not this one (5.5). */
export function publishedText(iso: string, now: Date = new Date()): string {
  const at = seoulDay(new Date(iso));
  const day = `${at.month}월 ${at.day}일`;
  return at.year === seoulDay(now).year ? day : `${at.year}년 ${day}`;
}
