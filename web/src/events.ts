import type {
  EventCurrency,
  EventDetail,
  EventItem,
  EventPeriod,
  EventRun,
  ForecastItem,
  ForecastStudent,
  StageEnemy,
  StageReward,
  Student,
} from './api';
import { studentName } from './forecast';
import { dateRangeText, dateText } from './tactic/format';

// 이벤트 스토리 (`/stories/events`, direction.md 90): the list's one card per event, 예정 first,
// the event page's run lines and its bonus lists. Pure, so the tests check it by hand.

export const EVENTS_PATH = '/stories/events';
export const eventPath = (eventId: number) => `${EVENTS_PATH}/${eventId}`;

/** The 보물찾기 시뮬레이터 of an event with a preset (direction.md 92.2). */
export const treasurePath = (eventId: number) => `${eventPath(eventId)}/treasure`;

/** The event's name as the 미래시 shows it, or "이벤트 {ID}" when the data has none. */
export function eventTitle(event: Pick<EventItem, 'eventId' | 'name'>): string {
  return event.name?.trim() ? event.name : `이벤트 ${event.eventId}`;
}

/** 예정: never run in Korea; ran: a first run or rerun has started there (user, 2027-01-03). */
export type CardState = 'soon' | 'ran';

/**
 * One card of the list (90.1): one per event, its place, the time it sorts by and its one tag,
 * 「예정」 or 「상시 개방」.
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

/**
 * The place and sort time of an event (90.1), or null with no dates. One that has run in Korea sorts
 * by its latest first run or rerun started there, open now or not; a run ahead, a 복각 too, changes
 * nothing (user, 2027-01-03: "이벤트 스토리 예정에는 복각으로 나오는 이벤트는 넣지말고 지난 이벤트에
 * 최신 순으로 넣어"). A 복각 ahead with no Korean run stored has nothing to sort by there: 예정.
 */
function placeOf(
  event: EventItem,
  forecast: readonly ForecastItem[],
  now: number,
): Pick<EventCard, 'state' | 'sortsAt'> | null {
  // A first run or rerun started in Korea places the card; a permanent opening only when neither
  // has, and then a started one counts as a run (90.1): it never meets 「예정」.
  const runs = event.runs.filter((run) => run.runType !== 'permanent');
  const korean = runs.flatMap((run) => (run.global ? [run.global] : []));
  const started = korean.map((period) => time(period.startsAt)).filter((start) => start <= now);
  if (started.length > 0) return { state: 'ran', sortsAt: Math.max(...started) };
  const opened = event.runs
    .flatMap((run) =>
      run.runType === 'permanent' && run.global ? [time(run.global.startsAt)] : [],
    )
    .filter((start) => start <= now);
  if (opened.length > 0) return { state: 'ran', sortsAt: Math.max(...opened) };
  // Coming: a Korean start ahead, or a run seen only in Japan; the next of them sorts the card.
  const coming = runs
    .filter((run) => (run.global ? time(run.global.startsAt) > now : run.jp))
    .map((run) => comingStart(event, run, forecast))
    .filter((start) => !Number.isNaN(start));
  if (coming.length > 0) return { state: 'soon', sortsAt: Math.min(...coming) };
  // Nothing else ahead: a permanent opening not open yet is 예정, as a run not yet in Korea is (AI
  // pick, review of code PR 521).
  const starts = event.runs
    .flatMap((r) => (r.global ? [time(r.global.startsAt)] : []))
    .filter((start) => !Number.isNaN(start));
  if (starts.length === 0) return null;
  return { state: 'soon', sortsAt: Math.min(...starts) };
}

/**
 * The list (90.1; user, 2027-01-03: "예정 이벤트, 지난 이벤트 두 개면 충분해 . 굳이 나누지 말고 예정은
 * 태그로 표시하고 끝내자"): one card per event, the 예정 ones first, then those that ran, each
 * newest first. An event with no dates is left out.
 */
export function eventCards(
  events: readonly EventItem[],
  forecast: readonly ForecastItem[],
  now: Date,
): EventCard[] {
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
  const of = (state: CardState) => cards.filter((card) => card.state === state).sort(newest);
  return [...of('soon'), ...of('ran')];
}

/** "2024.03.05 ~ 03.19" (90.2, direction.md 102), or "2024.03.05부터" with no end. */
export function fullPeriodLabel(period: EventPeriod): string {
  if (!period.endsAt) return `${dateText(period.startsAt)}부터`;
  return dateRangeText(period.startsAt, period.endsAt);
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

/**
 * The tag step of a bonus (direction.md 90.8 "Rate tags"): 1 for 10–12%, 2 for 15%, 3 for 20–22%,
 * 4 for 25%, 5 for 30% and up. Another rate takes the step of the nearest lower one; under 10% is 1.
 */
export function bonusStep(bonusBp: number): 1 | 2 | 3 | 4 | 5 {
  if (bonusBp >= 3000) return 5;
  if (bonusBp >= 2500) return 4;
  if (bonusBp >= 2000) return 3;
  if (bonusBp >= 1500) return 2;
  return 1;
}

export type EventPickup = EventDetail['pickups'][number];

/** One 픽업 학생 panel (90.8): its line over it, or none, and its students as the 미래시 draws them. */
export type PickupPanel = {
  key: string;
  /** Null when every run has the same students: one panel without dates. */
  line: { runType: EventPickup['runType']; forecast: boolean; period: EventPeriod | null } | null;
  /** True when every pickup of the panel is a forecast (「예상」 「일본 서버 기준」 over it). */
  forecast: boolean;
  /** An older Korean run of the event's own list (plan 9): drawn in the 「이전 픽업 N번」 fold. */
  older?: boolean;
  students: PanelStudent[];
};

/** A panel's student: the 미래시's look, with the server's New (a first out before its banner is not). */
export type PanelStudent = ForecastStudent & { isNew?: boolean };

type PickupKnown = KnownStudent & { recruitKind?: Student['recruitKind'] };

/**
 * The 픽업 학생 panels (90.8): one per run when the runs' students differ, with the run's Korean
 * dates (or 「예상」 for a forecast); one panel without them when they are the same. A student the
 * list lacks has no name (the portrait draws "학생 {ID}" and no link) and no pictures. Each student's band is its own run and New the server's
 * (docs PR 746); a joined panel takes first and New when any of its runs gives them. The older runs
 * (`olderRuns`, plan 9) count in that rule; when they differ they follow, newest first, with
 * `older` set and their dates only.
 */
export function pickupPanels(
  event: Pick<EventDetail, 'pickups' | 'runs'> & Partial<Pick<EventDetail, 'olderRuns'>>,
  known: readonly PickupKnown[],
): PickupPanel[] {
  const byId = new Map(known.map((student) => [student.id, student]));
  const studentsOf = (
    pickup: EventPickup,
    joined: readonly EventPickup[] = [pickup],
  ): PanelStudent[] =>
    pickup.students.map(({ id }) => {
      const student = byId.get(id);
      const seen = joined.flatMap((each) => each.students.filter((one) => one.id === id));
      return {
        id,
        name: student?.name ?? null,
        runType: seen.some((one) => one.runType === 'first') ? 'first' : 'rerun',
        isNew: seen.some((one) => one.isNew),
        collectionUrl: student?.collectionUrl ?? null,
        imageUrl: student?.imageUrl ?? null,
        kind: student?.recruitKind ?? null,
      };
    });
  const pickups = event.pickups.filter((pickup) => pickup.students.length > 0);
  // Newest first; a run with no banner of its own has no panel and no count (plan 9).
  const older = (event.olderRuns ?? []).filter((run) => run.students.length > 0).reverse();
  const olderPickups = older.map(
    (run): EventPickup => ({ runType: 'first', state: 'confirmed', students: run.students }),
  );
  const every = [...pickups, ...olderPickups];
  if (every.length === 0) return [];
  const same = (a: EventPickup, b: EventPickup) =>
    a.students.length === b.students.length &&
    a.students.every((one) => b.students.some((other) => other.id === one.id));
  const allForecast = every.every((pickup) => pickup.state === 'forecast');
  if (every.every((pickup) => same(pickup, every[0])))
    return [
      { key: 'all', line: null, forecast: allForecast, students: studentsOf(every[0], every) },
    ];
  const olderPanels = older.map((run, index) => ({
    key: `older-${run.startsAt}`,
    // 'first' draws no run tag: no notice calls them 복각 (90.8).
    line: { runType: 'first' as const, forecast: false, period: run },
    forecast: false,
    older: true,
    students: studentsOf(olderPickups[index]),
  }));
  const own = pickups.map((pickup): PickupPanel => {
    const forecast = pickup.state === 'forecast';
    const run = event.runs.find((each) => each.runType === pickup.runType);
    return {
      key: pickup.runType,
      line: { runType: pickup.runType, forecast, period: forecast ? null : (run?.global ?? null) },
      forecast,
      students: studentsOf(pickup),
    };
  });
  return [...own, ...olderPanels];
}

export type EventStage = EventDetail['stages'][number];

/** What the number box reads (90.8), all in the digits' look: the number, 「Ex」 or 「필드」. */
export function stageBox(stage: Pick<EventStage, 'mark' | 'number'>): string {
  if (stage.mark === 'ex') return 'Ex';
  if (stage.mark === 'field') return '필드';
  return String(stage.number);
}

/** "퀘스트 3", "챌린지 Ex", "필드 2": a stage's name while the names are taken down (spec 11.1). */
export function stageNumberName(stage: Pick<EventStage, 'kind' | 'mark' | 'number'>): string {
  if (stage.mark === 'field') return `필드 ${stage.number}`;
  return `${stage.kind === 'quest' ? '퀘스트' : '챌린지'} ${stageBox(stage)}`;
}

/** The goal's words after 「도전과제」 (90.8): "75초", "360초, 3턴"; null when the stage has none. */
export function stageGoal(stage: Pick<EventStage, 'seconds' | 'turns'>): string | null {
  const parts = [
    stage.seconds ? `${stage.seconds}초` : null,
    stage.turns ? `${stage.turns}턴` : null,
  ].filter((part) => part !== null);
  return parts.length > 0 ? parts.join(', ') : null;
}

/**
 * The run the stage picker opens on (90.9 원본 | 복각; plan 8.3): the latest run started in Korea,
 * as the bonus list does; 원본 when no 원본 or 복각 run has started there.
 */
export function stageStartRun(event: Pick<EventDetail, 'runs'>, now: Date): 'first' | 'rerun' {
  const started = event.runs
    .filter(
      (run) =>
        run.global &&
        new Date(run.global.startsAt) <= now &&
        (run.runType === 'first' || run.runType === 'rerun'),
    )
    .sort((a, b) => (b.global?.startsAt ?? '').localeCompare(a.global?.startsAt ?? ''));
  return started[0]?.runType === 'rerun' ? 'rerun' : 'first';
}

export type StageTab = 'quest' | 'challenge';

/**
 * The 스테이지 tab shown (90.9, 2027-01-03): `?stage` when it names one, else 챌린지 when a challenge
 * has a guide ([guided]) and 퀘스트 otherwise; null (no tabs) when the event has one kind only.
 */
export function stageTab(
  query: URLSearchParams,
  counts: { quests: number; challenges: number },
  guided: boolean,
): StageTab | null {
  if (counts.quests === 0 || counts.challenges === 0) return null;
  const asked = query.get('stage');
  if (asked === 'quest' || asked === 'challenge') return asked;
  return guided ? 'challenge' : 'quest';
}

const AMOUNT = new Intl.NumberFormat('ko-KR');

/**
 * A reward's amount under its tile (90.9): 「1,200」, or 「3~5」 for a range, which may break after
 * the 「~」 (a zero-width space) in a narrow tile.
 */
export function rewardAmount(
  reward: Pick<StageReward, 'amount' | 'amountMin' | 'amountMax'>,
): string {
  const { amountMin: min, amountMax: max } = reward;
  if (min != null && max != null && min !== max)
    return `${AMOUNT.format(min)}~\u200b${AMOUNT.format(max)}`;
  return AMOUNT.format(reward.amount);
}

/** A chance per 10,000 as 「12.5%」 (90.9 "only where the data has it"). */
export function chanceText(chanceBp: number): string {
  return `${Number((chanceBp / 100).toFixed(2))}%`;
}

/**
 * The enemies of 적 정보 (90.9): one per enemy, level and ★ in formation order. The API lists
 * every place of every formation, so the same enemy often comes again.
 */
export function stageEnemies(enemies: readonly StageEnemy[]): StageEnemy[] {
  const seen = new Set<string>();
  return enemies.filter((enemy) => {
    const key = `${enemy.enemyId}-${enemy.level}-${enemy.grade}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
