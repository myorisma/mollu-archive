import type { EventCurrency, EventItem, EventPeriod, EventRun, ForecastItem } from './api';
import { dayLabel, seoulYear, studentName } from './forecast';

// 이벤트 스토리 (`/stories/events`, direction.md 90): the list's cards by the Korean dates, the
// event page's run lines and its bonus lists. Pure, so the tests check it by hand.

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
 * One card of the list (90.1 "One card per run"): the run, its section by the Korean dates, and
 * for a Japan-only run the 미래시's predicted Korean period, if it has one.
 */
export type EventCard = {
  event: EventItem;
  run: EventRun;
  state: CardState;
  predicted: EventPeriod | null;
};

const time = (value: string) => Date.parse(value);

function stateOf(period: EventPeriod, now: number): CardState {
  if (time(period.startsAt) > now) return 'soon';
  return !period.endsAt || now < time(period.endsAt) ? 'now' : 'past';
}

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

/** The time a 예정 card sorts by: the Korean start, else the predicted one, else the Japan one. */
function soonKey(card: EventCard): number {
  const start = card.run.global?.startsAt ?? card.predicted?.startsAt ?? card.run.jp?.startsAt;
  return start ? time(start) : Number.POSITIVE_INFINITY;
}

const koreanStart = (card: EventCard) =>
  card.run.global ? time(card.run.global.startsAt) : Number.NEGATIVE_INFINITY;

/**
 * The list's three sections (90.1): 진행 중 and 지난 이벤트 newest Korean start first, 예정 soonest
 * first. A run not yet in Korea is 예정 with its Japan dates; a run with neither period is left out.
 */
export function eventCards(
  events: readonly EventItem[],
  forecast: readonly ForecastItem[],
  now: Date,
): Record<CardState, EventCard[]> {
  const today = now.getTime();
  const cards: EventCard[] = [];
  for (const event of events) {
    for (const run of event.runs) {
      if (run.global)
        cards.push({ event, run, state: stateOf(run.global, today), predicted: null });
      else if (run.jp)
        cards.push({ event, run, state: 'soon', predicted: predictedRun(event, run, forecast) });
    }
  }
  const newest = (a: EventCard, b: EventCard) => koreanStart(b) - koreanStart(a);
  return {
    now: cards.filter((card) => card.state === 'now').sort(newest),
    soon: cards.filter((card) => card.state === 'soon').sort((a, b) => soonKey(a) - soonKey(b)),
    past: cards.filter((card) => card.state === 'past').sort(newest),
  };
}

/** "12월 9일 ~ 12월 23일" (90.1): the year only off [year]; the end's year only off the start's. */
export function periodLabel(period: EventPeriod, year: number): string {
  const start = dayLabel(period.startsAt, year);
  if (!period.endsAt) return `${start}부터`;
  return `${start} ~ ${dayLabel(period.endsAt, seoulYear(new Date(period.startsAt)))}`;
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

/** The source line under a currency (90.3). */
export function currencySource(currency: Pick<EventCurrency, 'region'>): string {
  return currency.region === 'global'
    ? 'SchaleDB 자료, 한국 서버 기준'
    : 'SchaleDB 자료, 일본 서버 목록 기준';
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
