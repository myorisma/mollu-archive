import type { DungeonType, Forecast, ForecastItem, ForecastPickup, ScheduleKind } from './api';

// The words and the dates of the 미래시 screen (docs/design/direction.md 5.14; plan section 5).
// The server decides the groups, the order and the states; this file only writes them. Every date
// is Korea's (KST), whatever the device's time zone.

/** The short kind tags (direction.md 5.14 "Content"). */
export const KIND_LABELS: Record<ScheduleKind, string> = {
  main_story: '메인 스토리',
  event: '이벤트',
  time_attack: '종합전술시험',
  total_assault: '총력전',
  grand_assault: '대결전',
  multi_floor_raid: '제약해제결전',
  pickup: '픽업',
  other: '기타',
};

/** A Joint Firing Drill's kind, in Korean (AI decision: the drill kinds of spec 4.1). */
export const DUNGEON_LABELS: Record<DungeonType, string> = {
  shooting: '사격',
  defense: '방어',
  destruction: '파괴',
  escort: '호위',
};

export const STATE_LABELS: Record<ForecastItem['state'], string> = {
  confirmed: '확정',
  forecast: '예상',
};

export const INTRO =
  '한국 서버에 올 일정입니다. "확정"은 공지나 게임에 이미 나온 일정이고, "예상"은 일본 일정으로 계산한 날짜라 1~3주 어긋날 수 있습니다.';
export const UNDATED_NOTE =
  '일본에만 나온 것이라 한국 날짜를 아직 계산하지 못했습니다. 순서는 알 수 없습니다.';
export const LATE_LINE = '예상보다 늦어지고 있습니다';
export const BUNDLE_HINT = '한국 묶음은 다를 수 있습니다.';
export const JP_ONLY_LINE = '일본에만 공개';
export const WITH_EVENT = '이벤트와 같이 시작';

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

const SEOUL = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Asia/Seoul',
});

type SeoulParts = { year: number; month: number; day: number; hour: number; minute: number };

function seoul(time: string | Date): SeoulParts {
  const parts = Object.fromEntries(
    SEOUL.formatToParts(typeof time === 'string' ? new Date(time) : time).map((each) => [
      each.type,
      each.value,
    ]),
  );
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

/** The year it is now in Korea: a date of another year gets its year written. */
export function seoulYear(now: Date): number {
  return seoul(now).year;
}

/**
 * "12월 8일", with the year only when the date is not in [year] ("2027년 1월 5일"), and the
 * weekday for a confirmed start ("12월 8일 (화)"). A `date` value ("2026-11-30") is a Korean day.
 */
export function dayLabel(time: string, year: number, { weekday = false } = {}): string {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(time)
    ? (() => {
        const [y, m, d] = time.split('-').map(Number);
        return { year: y, month: m, day: d, hour: 0, minute: 0 };
      })()
    : seoul(time);
  const text = `${day.year === year ? '' : `${day.year}년 `}${day.month}월 ${day.day}일`;
  if (!weekday) return text;
  const index = new Date(Date.UTC(day.year, day.month - 1, day.day)).getUTCDay();
  return `${text} (${WEEKDAYS[index]})`;
}

/** The same Korean day, for two times or none. */
function sameDay(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  const x = seoul(a);
  const y = seoul(b);
  return x.year === y.year && x.month === y.month && x.day === y.day;
}

/** One line of a date cell: its words, the time it names (for `<time>`), and around it. */
export type DatePart = {
  text: string;
  /** The time the text names, written as `<time datetime>`; none for words only. */
  time?: string;
  before?: string;
  after?: string;
};

/**
 * A row's date cell (direction.md 5.14 "Date cell"): the first line, Bold (null when the cell has
 * none), then the xs `--ink-muted` lines. An undated row of the Japan-only students has neither,
 * and its date place is not drawn at 390.
 */
export type DateCell = { main: DatePart | null; lines: DatePart[] };

export function dateCell(item: ForecastItem, year: number): DateCell {
  const day = (time: string, weekday = false) => dayLabel(time, year, { weekday });
  if (item.group === 'ongoing') {
    if (item.endsAt)
      return { main: { text: day(item.endsAt), time: item.endsAt, after: '까지' }, lines: [] };
    if (item.startsAt)
      return { main: { text: day(item.startsAt), time: item.startsAt, after: '부터' }, lines: [] };
    return { main: null, lines: [] };
  }
  if (item.group === 'undated') {
    if (item.jpStartsAt)
      return {
        main: { text: day(item.jpStartsAt), time: item.jpStartsAt, before: '일본 ' },
        lines: [],
      };
    // A Japan-only drill never recorded has no Japan start; the students' row has no date at all.
    if (item.kind === 'pickup') return { main: null, lines: [] };
    return { main: null, lines: [{ text: JP_ONLY_LINE }] };
  }
  const confirmed = item.state === 'confirmed';
  const main: DatePart | null = item.startsAt
    ? { text: day(item.startsAt, confirmed), time: item.startsAt }
    : null;
  const lines: DatePart[] = [];
  if (item.late) lines.push({ text: LATE_LINE });
  if (confirmed && item.afterMaintenance) lines.push({ text: '점검 후' });
  if (item.endsAt) lines.push({ text: day(item.endsAt), time: item.endsAt, before: '~' });
  if (!confirmed && item.jpStartsAt)
    lines.push({ text: day(item.jpStartsAt), time: item.jpStartsAt, before: '일본 ' });
  return { main, lines };
}

/**
 * The head line of an event's pickup sub-row, after its "픽업" tag (direction.md 5.14 "Event
 * pickups"): "이벤트와 같이 시작", or the pickup's own dates when they differ from the event's,
 * and " · 예상" when its state differs.
 */
export function pickupHeadLine(event: ForecastItem, pickup: ForecastPickup, year: number): string {
  const day = (time: string) => dayLabel(time, year);
  const startDiffers = !sameDay(pickup.startsAt, event.startsAt);
  const endDiffers = !sameDay(pickup.endsAt, event.endsAt);
  let text: string;
  if (!startDiffers && !endDiffers) text = WITH_EVENT;
  else if (startDiffers && endDiffers)
    text = pickup.endsAt
      ? `${day(pickup.startsAt)} ~ ${day(pickup.endsAt)}`
      : `${day(pickup.startsAt)}부터`;
  else if (startDiffers || !pickup.endsAt) text = `${day(pickup.startsAt)}부터`;
  else text = `~${day(pickup.endsAt)}`;
  return pickup.state === event.state ? text : `${text} · ${STATE_LABELS[pickup.state]}`;
}

/** The status line under the intro, or null before any import applied the schedule (5.14). */
export function statusLine(forecast: Forecast, year: number): string | null {
  if (!forecast.lastImportAt) return null;
  const at = seoul(forecast.lastImportAt);
  const time = `${String(at.hour).padStart(2, '0')}:${String(at.minute).padStart(2, '0')}`;
  const updated = `마지막 갱신 ${dayLabel(forecast.lastImportAt, year)} ${time}`;
  if (!forecast.collectingSince) return updated;
  return `${updated} · 일본 기록을 모으는 중(${dayLabel(forecast.collectingSince, year)}부터)`;
}

export type ForecastGroups = {
  ongoing: ForecastItem[];
  upcoming: ForecastItem[];
  undated: ForecastItem[];
  /** "{종류}: 일정 확인 중", one per hidden kind, at the end of 다가오는 일정. */
  pending: string[];
};

/** The rows by group, in the server's order, and the hidden kinds' lines. */
export function groupForecast(forecast: Forecast): ForecastGroups {
  return {
    ongoing: forecast.items.filter((item) => item.group === 'ongoing'),
    upcoming: forecast.items.filter((item) => item.group === 'upcoming'),
    undated: forecast.items.filter((item) => item.group === 'undated'),
    pending: forecast.hiddenKinds.map((kind) => `${KIND_LABELS[kind]}: 일정 확인 중`),
  };
}

/**
 * Whether a confirmed item shows its kind tag alone: its detail block is missing, or its detail ID
 * is null (plan 4.5), or a 제약해제결전 has no boss name (5.14).
 */
export function kindOnly(item: ForecastItem): boolean {
  const confirmed = item.state === 'confirmed';
  switch (item.kind) {
    case 'event':
      return !item.event || item.event.eventId == null;
    case 'time_attack':
      return !item.timeAttack || (confirmed && item.timeAttack.timeAttackId == null);
    case 'multi_floor_raid':
      return (
        !item.multiFloorRaid?.bossName ||
        (confirmed && item.multiFloorRaid.multiFloorRaidId == null)
      );
    case 'total_assault':
    case 'grand_assault':
      return !item.assault;
    case 'main_story':
      return !item.mainStory;
    case 'other':
      return !item.label;
    case 'pickup':
      return item.students.length === 0;
  }
}

/** An event's name as the row writes it: "{이름} · 복각", or "이벤트 {번호}" without a name. */
export function eventName(event: NonNullable<ForecastItem['event']>): string {
  const name = event.name?.trim() ? event.name : `이벤트 ${event.eventId ?? ''}`.trim();
  if (event.runType === 'rerun') return `${name} · 복각`;
  if (event.runType === 'permanent') return `${name} · 상시 개방`;
  return name;
}

/** The event's name without the run mark, for the banner's fallback card. */
export function eventTitle(event: NonNullable<ForecastItem['event']>): string {
  return event.name?.trim() ? event.name : `이벤트 ${event.eventId ?? ''}`.trim();
}

/** A student's name, or "학생 {번호}" when the base data has none (AI decision). */
export function studentName(student: { id: number; name?: string | null }): string {
  return student.name?.trim() ? student.name : `학생 ${student.id}`;
}
