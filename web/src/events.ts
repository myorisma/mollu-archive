import type { EventCurrency, EventItem, EventPeriod, EventRun, ForecastItem } from './api';
import { dayLabel, seoulYear, studentName } from './forecast';

// 이벤트 스토리 (`/stories/events`, direction.md 90): the list's one card per event in 진행 중,
// 예정 or 지난 이벤트, newest first by the run that put it there, the event page's run lines and
// its bonus lists. Pure, so the tests check it by hand.

export const EVENTS_PATH = '/stories/events';
export const eventPath = (eventId: number) => `${EVENTS_PATH}/${eventId}`;

/** The 보물찾기 시뮬레이터 of an event with a preset (direction.md 92.2). */
export const treasurePath = (eventId: number) => `${eventPath(eventId)}/treasure`;

/** The event's name as the 미래시 shows it, or "이벤트 {ID}" when the data has none. */
export function eventTitle(event: Pick<EventItem, 'eventId' | 'name'>): string {
  return event.name?.trim() ? event.name : `이벤트 ${event.eventId}`;
}

export type CardState = 'now' | 'soon' | 'past';

/**
 * One card of the list (90.1, from 2026-12-25): one per event, its section, the time it sorts by
 * and its one tag, 「예정」 or 「상시 개방」.
 */
export type EventCard = {
  event: EventItem;
  state: CardState;
  tag: 'soon' | 'permanent' | null;
  sortsAt: number;
};

const time = (value: string) => Date.parse(value);

const isOpen = (period: EventPeriod, now: number) =>
  time(period.startsAt) <= now && (!period.endsAt || now < time(period.endsAt));

/**
 * The 미래시's predicted Korean period of a Japan-only run: its event item in the forecast state,
 * with the same event, run type and Japan start (the item names no Japan start: the event and run
 * type alone).
 */
function predictedRun(
  event: EventItem,
  run: EventRun,
  forecast: readonly ForecastItem[],
): EventPeriod | null {
  const jp = run.jp?.startsAt ? time(run.jp.startsAt) : null;
  const item = forecast.find(
    (each) =>
      each.kind === 'event' &&
      each.state === 'forecast' &&
      each.startsAt &&
      each.event?.eventId === event.eventId &&
      each.event.runType === run.runType &&
      (!each.jpStartsAt || time(each.jpStartsAt) === jp),
  );
  return item?.startsAt ? { startsAt: item.startsAt, endsAt: item.endsAt ?? null } : null;
}

/** A coming run's start: the Korean one, else the 미래시's predicted one, else the Japan one. */
function comingStart(event: EventItem, run: EventRun, forecast: readonly ForecastItem[]): number {
  const start = run.global?.startsAt ?? predictedRun(event, run, forecast)?.startsAt;
  return time(start ?? run.jp?.startsAt ?? '');
}

/** The section and sort time of an event, the first that fits (90.1), or null with no dates. */
function placeOf(
  event: EventItem,
  forecast: readonly ForecastItem[],
  now: number,
): Pick<EventCard, 'state' | 'sortsAt'> | null {
  // 상시 개방 never decides the section or the order: only a first run or a rerun does.
  const runs = event.runs.filter((run) => run.runType !== 'permanent');
  const korean = runs.flatMap((run) => (run.global ? [run.global] : []));
  const running = korean.filter((period) => isOpen(period, now));
  if (running.length > 0)
    return { state: 'now', sortsAt: Math.max(...running.map((p) => time(p.startsAt))) };
  // Coming: a Korean start ahead, or a run seen only in Japan; the next of them sorts the card.
  const coming = runs
    .filter((run) => (run.global ? time(run.global.startsAt) > now : run.jp))
    .map((run) => comingStart(event, run, forecast))
    .filter((start) => !Number.isNaN(start));
  if (coming.length > 0) return { state: 'soon', sortsAt: Math.min(...coming) };
  // With no first run or rerun in Korea, the permanent opening dates the card. One not open yet is
  // 예정, as a run not yet in Korea is (AI pick, review of code PR 521).
  const starts = (korean.length > 0 ? korean : event.runs.flatMap((r) => r.global ?? []))
    .map((period) => time(period.startsAt))
    .filter((start) => !Number.isNaN(start));
  if (starts.length === 0) return null;
  if (korean.length === 0 && Math.min(...starts) > now)
    return { state: 'soon', sortsAt: Math.min(...starts) };
  return { state: 'past', sortsAt: Math.max(...starts) };
}

/**
 * The list's three sections (90.1, from 2026-12-25): one card per event in the first section that
 * fits, 진행 중, 예정, then 지난 이벤트, each newest first. An event with no dates is left out.
 */
export function eventCards(
  events: readonly EventItem[],
  forecast: readonly ForecastItem[],
  now: Date,
): Record<CardState, EventCard[]> {
  const today = now.getTime();
  const cards: EventCard[] = [];
  for (const event of events) {
    const place = placeOf(event, forecast, today);
    if (!place) continue;
    const permanent = event.runs.some(
      (run) => run.runType === 'permanent' && run.global && isOpen(run.global, today),
    );
    const tag = place.state === 'soon' ? 'soon' : permanent ? 'permanent' : null;
    cards.push({ event, ...place, tag });
  }
  const newest = (a: EventCard, b: EventCard) => b.sortsAt - a.sortsAt;
  const section = (state: CardState) => cards.filter((card) => card.state === state).sort(newest);
  return { now: section('now'), soon: section('soon'), past: section('past') };
}

/** "2024년 3월 5일 ~ 3월 19일" (90.2): the start always with its year. */
export function fullPeriodLabel(period: EventPeriod): string {
  // Year 0 is no year a date is in, so the start always writes its own.
  const start = dayLabel(period.startsAt, 0);
  if (!period.endsAt) return `${start}부터`;
  return `${start} ~ ${dayLabel(period.endsAt, seoulYear(new Date(period.startsAt)))}`;
}

/** "+20%" (90.3): `bonusBp / 100`, whole, or one decimal digit when it has one ("+12.5%"). */
export function bonusLabel(bonusBp: number): string {
  const tenths = Math.round(bonusBp / 10);
  return `+${tenths % 10 === 0 ? tenths / 10 : (tenths / 10).toFixed(1)}%`;
}

/** The currency's heading (90.5): its name, or "재화 {n}" in item ID order. */
export function currencyTitle(currency: Pick<EventCurrency, 'name' | 'order'>): string {
  return currency.name?.trim() ? currency.name : `재화 ${currency.order}`;
}

export type BonusStudent = {
  id: number;
  name: string;
  collectionUrl: string | null;
  imageUrl: string | null;
  bonusBp: number;
};

type KnownStudent = {
  id: number;
  name?: string | null;
  collectionUrl?: string | null;
  imageUrl?: string | null;
};

/**
 * A currency's students (90.3) with their names and pictures from the student list ("학생 {ID}"
 * and no pictures for one it lacks), bonus high to low, then by name in Korean order.
 */
export function bonusStudents(
  currency: Pick<EventCurrency, 'students'>,
  known: readonly KnownStudent[],
): BonusStudent[] {
  const byId = new Map(known.map((student) => [student.id, student]));
  return currency.students
    .map(({ studentId, bonusBp }) => {
      const student = byId.get(studentId);
      return {
        id: studentId,
        name: studentName(student ?? { id: studentId }),
        collectionUrl: student?.collectionUrl ?? null,
        imageUrl: student?.imageUrl ?? null,
        bonusBp,
      };
    })
    .sort((a, b) => b.bonusBp - a.bonusBp || a.name.localeCompare(b.name, 'ko'));
}

/** A bonus list card (90.3): [missing] when 내 학생 lacks the student, [breakBefore] for the 미보유 row. */
export type BonusRow = BonusStudent & { missing: boolean; breakBefore: boolean };

/**
 * Owned first (90.3, from 2026-12-24): [students] in [bonusStudents]' order, the owned ones moved
 * ahead, each run keeping that order. [owned] is the member's 내 학생 by ID; null (a guest) or empty
 * marks no one, so the list stays as it is. The 미보유 break comes before the first not-owned card
 * after an owned one.
 */
export function bonusRows(
  students: readonly BonusStudent[],
  owned: ReadonlyMap<number, unknown> | null,
): BonusRow[] {
  const marks = owned !== null && owned.size > 0;
  const rows: BonusRow[] = students.map((student) => ({
    ...student,
    missing: marks && !owned.has(student.id),
    breakBefore: false,
  }));
  // A stable sort: each run keeps the bonus-then-name order.
  rows.sort((a, b) => Number(a.missing) - Number(b.missing));
  const first = rows.findIndex((row) => row.missing);
  const row = rows[first];
  if (first > 0 && row) row.breakBefore = true;
  return rows;
}

/** The currencies the page draws (90.3): those with a bonus list, in item ID order. */
export function drawnCurrencies(currencies: readonly EventCurrency[]): EventCurrency[] {
  return currencies
    .filter((currency) => currency.students.length > 0)
    .sort((a, b) => a.order - b.order);
}
