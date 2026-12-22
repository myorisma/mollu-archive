import type {
  ArmorType,
  BossAttackType,
  Forecast,
  ForecastItem,
  ForecastPickup,
  ForecastStudent,
  HomeBirthday,
  HomeUpdateNote,
  ScheduleEntry,
  Terrain,
} from './api';
import type { BandBoss } from './components/tactic/ArtBand';
import {
  DRILL_NAMES,
  DUNGEON_LABELS,
  KIND_LABELS,
  RECRUIT_KIND_LABELS,
  TERRAIN_LABELS,
} from './labels';
import { type ChapterName, mainStoryLabel, mainStoryOriginal } from './scheduleText';
import { armorTypesOf, EMPTY_FILTER, filterQuery } from './tactic/listFilter';

// The words and the dates of the 미래시 screen (docs/design/direction.md 5.14; plan section 5).
// The server decides the groups, the order and the states; this file only writes them. Every date
// is Korea's (KST), whatever the device's time zone.

export const STATE_LABELS: Record<ForecastItem['state'], string> = {
  confirmed: '확정',
  forecast: '예상',
};

/**
 * The one notice at the top of 미래시 (direction.md 5.14): no other hint under the rows. One line
 * per sentence, and [INTRO_KEEP] never split (user decision 2026-12-15).
 */
export const INTRO = [
  '한국 서버의 예상 일정입니다.',
  '"확정"은 공지나 게임에 이미 나온 일정이고, "예상"은 일본 일정으로 계산한 날짜라 1~3주 어긋날 수 있습니다.',
  '이벤트 기간 및 상세 내용은 상이할 수 있습니다.',
];
export const INTRO_KEEP = '1~3주 어긋날';
/** Under a fallback line of the items with no Japan date (direction.md 43.4). */
export const FALLBACK_NOTE = '일본에만 나와 한국 날짜를 아직 계산하지 못했습니다.';
export const FALLBACK_LATE = '예상이 지났음';
export const LATE_LINE = '예상보다 늦어지고 있습니다';
/** A running 전술 대회 season with no end: it runs until the next one starts (plan 2026-12-22 3.3). */
export const OPEN_SEASON = '다음 시즌까지';
/** A running 전술 대회 season whose end is the predicted next season's start (3.4, AI pick). */
export const END_GUESS = '종료 예상';
export const WITH_EVENT = '이벤트와 같이 시작';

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
 * "12월 8일", with the year only when the date is not in [year] ("2027년 1월 5일"). A `date` value
 * ("2026-11-30") is a Korean day.
 */
export function dayLabel(time: string, year: number): string {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(time)
    ? (() => {
        const [y, m, d] = time.split('-').map(Number);
        return { year: y, month: m, day: d, hour: 0, minute: 0 };
      })()
    : seoul(time);
  return `${day.year === year ? '' : `${day.year}년 `}${day.month}월 ${day.day}일`;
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
  /** "N일 남음": drawn in --link (direction.md 43.1). */
  now?: boolean;
};

/**
 * A row's date cell (direction.md 43.1 "Date cell"): the first line, sm Bold, its parts joined
 * with " ~ " ("12/15 ~ 12/22"); then the 2xs lines: "D-4" before the start, "11일 남음" while open,
 * the late line, "점검 후", and a forecast's Japan start.
 */
export type DateCell = { main: DatePart[]; lines: DatePart[] };

/** A day count in Korea: days since 1970-01-01 of the Korean day of [time]. */
function seoulDay(time: string | Date): number {
  const day = seoul(time);
  return Date.UTC(day.year, day.month - 1, day.day) / 86_400_000;
}

/** "12/15": the Korean month and day (43.1); the month heads say the year. */
export function shortDay(time: string): string {
  const day = seoul(time);
  return `${day.month}/${day.day}`;
}

/** "D-4" to a start; "D-day" on its day (AI pick). */
export function dDay(time: string, now: Date): string {
  const days = seoulDay(time) - seoulDay(now);
  return days > 0 ? `D-${days}` : 'D-day';
}

/** "11일 남음" to an end; "오늘까지" on its day (AI pick). */
export function daysLeft(time: string, now: Date): string {
  const days = seoulDay(time) - seoulDay(now);
  return days > 0 ? `${days}일 남음` : '오늘까지';
}

export function dateCell(item: ForecastItem, now: Date): DateCell {
  const year = seoulYear(now);
  // A fallback line (43.4): "M월 D일까지", or once passed "M월 D일" over "예상이 지났음".
  if (item.startsBy) {
    const main = { text: dayLabel(item.startsBy, year), time: item.startsBy };
    return item.late
      ? { main: [main], lines: [{ text: FALLBACK_LATE }] }
      : { main: [{ ...main, after: '까지' }], lines: [] };
  }
  if (!item.startsAt) return { main: [], lines: [] };
  const main: DatePart[] = [{ text: shortDay(item.startsAt), time: item.startsAt }];
  if (item.endsAt) main.push({ text: shortDay(item.endsAt), time: item.endsAt });
  else main[0].after = '부터';
  const lines: DatePart[] = [];
  if (item.group === 'ongoing') {
    if (item.endsAt) lines.push({ text: daysLeft(item.endsAt, now), now: true });
    else if (item.kind === 'tactical_challenge') {
      lines.push({ text: OPEN_SEASON, now: true });
      // Its predicted next start has passed with no Korean season yet (design 5.14).
      if (item.late) lines.push({ text: LATE_LINE });
    }
    if (item.endsAt && item.tacticalChallenge?.endForecast) lines.push({ text: END_GUESS });
    return { main, lines };
  }
  if (item.late) lines.push({ text: LATE_LINE });
  else lines.push({ text: dDay(item.startsAt, now) });
  if (item.state === 'confirmed' && item.afterMaintenance) lines.push({ text: '점검 후' });
  if (item.state === 'forecast' && item.jpStartsAt)
    lines.push({ text: shortDay(item.jpStartsAt), time: item.jpStartsAt, before: '일본 ' });
  return { main, lines };
}

/** A month head (43.1): "2026년 12월", the year always written. */
export function monthHead(time: string): string {
  const day = seoul(time);
  return `${day.year}년 ${day.month}월`;
}

/** Runs of rows under one month head, by the start (a fallback line by its bound), in order. */
export function byMonth(items: ForecastItem[]): { head: string; items: ForecastItem[] }[] {
  const months: { head: string; items: ForecastItem[] }[] = [];
  for (const item of items) {
    const head = monthHead(item.startsAt ?? item.startsBy ?? '');
    const last = months.at(-1);
    if (last?.head === head) last.items.push(item);
    else months.push({ head, items: [item] });
  }
  return months;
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
  /** "{종류}: 일정 확인 중", one per hidden kind, at the end of 다가오는 일정. */
  pending: string[];
};

/** The rows by group, in the server's order, and the hidden kinds' lines. */
export function groupForecast(forecast: Forecast): ForecastGroups {
  return {
    ongoing: forecast.items.filter((item) => item.group === 'ongoing'),
    upcoming: forecast.items.filter((item) => item.group === 'upcoming'),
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
      if (item.startsBy) return item.timeAttacks.length === 0;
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
    case 'tactical_challenge':
      return !item.tacticalChallenge;
    // The period is the whole window.
    case 'maintenance':
      return false;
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

/**
 * A raid row's card (direction.md 52.1): its look (`boss` with the band's boss pictures, `drill`
 * with the drill ground and enemy art, `arena` on the season's map), line 1's name and season,
 * line 2's terrain and types, the band's pictures and the gradient's terrain (`ground`), and a
 * drill's rule icons. Null for the other kinds, a row that shows its kind alone, and a drill
 * fallback line.
 */
export type RaidCard = {
  tone: 'boss' | 'drill' | 'arena';
  name: string;
  season: number | null;
  armorTypes: ArmorType[];
  /** A total assault's second armor is the boss's sub armor (direction.md 64.1). */
  subArmor?: boolean;
  /** The representative high-difficulty 공격 타입 and what it is heard with (64.2); null for none. */
  attackType?: BossAttackType | null;
  attackHint?: string | null;
  terrain: Terrain | null;
  ground: Terrain;
  boss: BandBoss | null;
  background?: string | null;
  rules: { name: string; iconUrl?: string | null }[];
  /**
   * The square art's face point and scale (52.3, 2026-12-15): the drill enemies and 세트의 분노,
   * set on the card as --sq-fx, --sq-fy and --sq-k. Null for the other cards.
   */
  squareArt?: { fx: number; fy: number; k: number } | null;
  /** A drill's shared background (`groundUrl`); null draws the drill gradient. */
  drillGround?: string | null;
};

/** A drill's enemy art is placed by its middle (52.3). */
const CENTER_FACE = { x: 50, y: 50, scale: 1 };

/** Each drill enemy's face point and scale in its square art (52.3). */
const DRILL_FACES: Record<
  NonNullable<ForecastItem['timeAttack']>['dungeonType'],
  { fx: number; fy: number; k: number }
> = {
  shooting: { fx: 59, fy: 30, k: 1 },
  escort: { fx: 50, fy: 36, k: 1 },
  defense: { fx: 42, fy: 64, k: 1.2 },
  destruction: { fx: 52, fy: 39, k: 1.1 },
};

/** The 제약해제결전 boss whose picture is square art, placed as the drills' (52.3). */
const SQUARE_ART_BOSS = 'set';

export function raidCard(item: ForecastItem): RaidCard | null {
  if (kindOnly(item) || item.startsBy) return null;
  const season = (value: number | null | undefined) => value ?? null;
  switch (item.kind) {
    case 'total_assault':
    case 'grand_assault':
    case 'multi_floor_raid': {
      const raid = item.kind === 'multi_floor_raid' ? item.multiFloorRaid : item.assault;
      if (!raid) return null;
      const name = raid.bossName ?? KIND_LABELS[item.kind];
      return {
        tone: 'boss',
        name,
        season: season(raid.season),
        armorTypes: raid.armorTypes,
        subArmor: item.kind === 'total_assault',
        attackType: raid.attackType ?? null,
        attackHint: item.kind === 'multi_floor_raid' ? '최고 난이도' : '인세인 이상',
        terrain: raid.terrain,
        ground: raid.terrain,
        boss: {
          name,
          portraitUrl: raid.portraitUrl,
          lobbyBgUrl: raid.lobbyBgUrl,
          portraitFace: raid.portraitFace,
        },
        rules: [],
        ...(item.kind === 'multi_floor_raid' && item.multiFloorRaid?.bossKey === SQUARE_ART_BOSS
          ? {
              squareArt: {
                fx: raid.portraitFace?.x ?? 50,
                fy: raid.portraitFace?.y ?? 50,
                k: raid.portraitFace?.scale ?? 1,
              },
            }
          : {}),
      };
    }
    case 'time_attack': {
      const drill = item.timeAttack;
      if (!drill) return null;
      const name = DRILL_NAMES[drill.dungeonType];
      return {
        tone: 'drill',
        name,
        season: season(drill.season),
        armorTypes: drill.armorTypes,
        attackType: drill.attackType ?? null,
        terrain: drill.terrain,
        ground: drill.terrain,
        boss: { name, portraitUrl: drill.artUrl, lobbyBgUrl: null, portraitFace: CENTER_FACE },
        rules: drill.rules,
        squareArt: DRILL_FACES[drill.dungeonType],
        drillGround: drill.groundUrl ?? null,
      };
    }
    case 'tactical_challenge': {
      const arena = item.tacticalChallenge;
      if (!arena) return null;
      return {
        tone: 'arena',
        name: KIND_LABELS.tactical_challenge,
        season: arena.season,
        armorTypes: [],
        terrain: arena.terrain ?? null,
        // No map key: the band's street gradient (52.6).
        ground: arena.terrain ?? 'street',
        boss: null,
        background: arena.mapUrl,
        rules: [],
      };
    }
    default:
      return null;
  }
}

/** The kind strip's colour (direction.md 43.1): event, total, grand, pickup, or other. */
export function kindTone(kind: ForecastItem['kind']): string {
  switch (kind) {
    case 'event':
      return 'event';
    case 'total_assault':
      return 'total';
    case 'grand_assault':
      return 'grand';
    case 'pickup':
      return 'pickup';
    default:
      return 'other';
  }
}

/**
 * The four lanes of the 8-week timeline (direction.md 43.5 item 5), in reading order, with the kinds
 * each draws (user request 2026-12-22): 총력전 and 대결전 share a lane, each bar keeping its own
 * colour; 제약해제결전 has its own; 기타 takes the rest but pickups, which the timeline leaves to the
 * list.
 */
export const LANES: readonly {
  key: string;
  label: string;
  kinds: readonly ForecastItem['kind'][] | null;
}[] = [
  { key: 'event', label: '이벤트', kinds: ['event'] },
  { key: 'raid', label: '총력전·대결전', kinds: ['total_assault', 'grand_assault'] },
  { key: 'floor', label: KIND_LABELS.multi_floor_raid, kinds: ['multi_floor_raid'] },
  { key: 'other', label: '기타', kinds: null },
];

/**
 * The kinds with a lane of their own, the pickup, which has no bar, and the main story, a mark in
 * 기타 (it has no end).
 */
const NOT_OTHER = new Set<ForecastItem['kind']>([
  'pickup',
  'main_story',
  ...LANES.flatMap((lane) => lane.kinds ?? []),
]);

/** 8 weeks at every width (43.5 item 5): a wide screen gets wider weeks, not a longer span. */
export const WEEKS = 8;

/**
 * A bar: where it starts and ends in the 8 weeks, from 0 to 1, and its sub-row in the lane. [before]
 * and [after]: it began before the span or ends after it, so it is drawn from the first day or to
 * the last with a square end (43.5 item 5).
 */
export type Bar = {
  item: ForecastItem;
  from: number;
  to: number;
  row: number;
  before?: boolean;
  after?: boolean;
};

/**
 * A main story's release day (user decision 2026-12-22 "공개일만 표시"): a 3px tick at [at] (0 to 1)
 * with the name beside it, right of the tick or, [flip], left of it, in sub-row [row]. [room]: the
 * share of the 8 weeks free on that side, the most the name may take (cut with "…" past it).
 */
export type Mark = { item: ForecastItem; at: number; flip: boolean; row: number; room: number };

/**
 * The 8 weeks from this week's Monday in Korea (AI pick): each week's Monday ("12/15") with the
 * month written at the first week of each month, the span's first and last days ("12월 8일",
 * "2월 1일"), today's place, and each lane's bars in start order. A row with no end lasts 14 days,
 * as the list keeps it; a fallback line has no start and no bar (43.4). A pickup has no bar. A
 * 총력전 and a 대결전 that run at once stack in sub-rows of their lane (placeInRows). A main story
 * is a mark in 기타 on its release day, none when that day is outside the 8 weeks; [markSpan] is a
 * mark's drawn width (tick and whole name) as a share of the 8 weeks, measured on the screen (0
 * before the first measure), which places its name (placeMarks).
 */
export function timeline(
  items: ForecastItem[],
  now: Date,
  markSpan: (item: ForecastItem) => number = () => 0,
) {
  const today = seoulDay(now);
  const first = today - ((new Date(today * 86_400_000).getUTCDay() + 6) % 7);
  const place = (day: number) => Math.min(Math.max((day - first) / (WEEKS * 7), 0), 1);
  const weeks = Array.from({ length: WEEKS }, (_, index) => {
    const day = new Date((first + index * 7) * 86_400_000);
    const month = day.getUTCMonth() + 1;
    const startsMonth = index === 0 || day.getUTCDate() <= 7;
    return { month: startsMonth ? `${month}월` : null, monday: `${month}/${day.getUTCDate()}` };
  });
  const dayText = (day: number) => {
    const date = new Date(day * 86_400_000);
    return `${date.getUTCMonth() + 1}월 ${date.getUTCDate()}일`;
  };
  const span = { from: dayText(first), to: dayText(first + WEEKS * 7 - 1) };
  const lanes = LANES.map((lane) => {
    const bars = items
      .filter(
        (item) =>
          item.startsAt &&
          (lane.kinds ? lane.kinds.includes(item.kind) : !NOT_OTHER.has(item.kind)),
      )
      .map((item) => {
        const start = seoulDay(item.startsAt as string);
        // A running 전술 대회 season with no end is drawn open to the span's end (2026-12-22 3.4).
        const open = item.kind === 'tactical_challenge' && item.group === 'ongoing';
        const end = item.endsAt ? seoulDay(item.endsAt) : open ? first + WEEKS * 7 + 1 : start + 14;
        return {
          item,
          from: place(start),
          to: place(end),
          before: start < first,
          after: end > first + WEEKS * 7,
        };
      })
      .filter((bar) => bar.to > bar.from)
      .sort((a, b) => a.from - b.from || a.to - b.to);
    const placed = placeInRows(bars);
    if (lane.kinds) return { ...lane, ...placed, marks: [] as Mark[] };
    const days = items
      .filter((item) => item.kind === 'main_story' && item.startsAt)
      .map((item) => ({ item, day: seoulDay(item.startsAt as string) }))
      .filter(({ day }) => day >= first && day < first + WEEKS * 7)
      .sort((a, b) => a.day - b.day);
    return {
      ...lane,
      ...placeMarks(
        placed,
        days.map(({ item, day }) => ({ item, at: place(day), span: markSpan(item) })),
      ),
    };
  });
  return { weeks, span, today: place(today), lanes };
}

/**
 * Bars of one lane in sub-rows (direction.md 43.3): each goes in the first row whose last bar
 * ended by its start (one that starts the day another ends shares the row), else it opens a new
 * row. [bars] come sorted by start, then end (a stable sort: equal ones keep the list's order);
 * from and to are Seoul days as drawn (seoulDay in timeline()), so rows follow the picture.
 */
export function placeInRows(bars: Omit<Bar, 'row'>[]): { bars: Bar[]; rows: number } {
  const ends: number[] = [];
  const placed = bars.map((bar) => {
    let row = ends.findIndex((end) => end <= bar.from);
    if (row < 0) row = ends.length;
    ends[row] = bar.to;
    return { ...bar, row };
  });
  return { bars: placed, rows: Math.max(ends.length, 1) };
}

/**
 * Marks among a lane's placed bars: each takes the first sub-row where its name is free of the bars
 * and the marks before it, right of the tick or else left of it; else a new sub-row, on the side
 * with room, or the wider side when the name fits neither (AI pick, 2026-12-22).
 */
export function placeMarks(
  placed: { bars: Bar[]; rows: number },
  marks: { item: ForecastItem; at: number; span: number }[],
): { bars: Bar[]; rows: number; marks: Mark[] } {
  const taken: { from: number; to: number; row: number }[] = [...placed.bars];
  let rows = placed.rows;
  const free = (from: number, to: number, row: number) =>
    from >= 0 &&
    to <= 1 &&
    taken.every((one) => one.row !== row || one.to <= from || to <= one.from);
  const out = marks.map(({ item, at, span }) => {
    let spot: { row: number; flip: boolean } | null = null;
    for (let row = 0; row < rows && !spot; row++) {
      if (free(at, at + span, row)) spot = { row, flip: false };
      else if (free(at - span, at, row)) spot = { row, flip: true };
    }
    if (!spot) {
      const flip = at + span > 1 && (at - span >= 0 || at > 1 - at);
      spot = { row: rows, flip };
      rows += 1;
    }
    const from = spot.flip ? Math.max(at - span, 0) : at;
    taken.push({ from, to: spot.flip ? at : Math.min(at + span, 1), row: spot.row });
    return { item, at, ...spot, room: spot.flip ? at : 1 - at };
  });
  return { bars: placed.bars, rows, marks: out };
}

/**
 * "2부 Vol.1 4장, 1월 8일 공개": a mark read aloud, the whole name and its release day; "공개 예상"
 * for a forecast (direction.md 43.6).
 */
export function markLabel(item: ForecastItem): string {
  const day = seoul(item.startsAt as string);
  const end = item.state === 'forecast' ? '공개 예상' : '공개';
  return `${shortName(item)}, ${day.month}월 ${day.day}일 ${end}`;
}

/** What the next round of a kind is: the first upcoming row of it with a start. */
export function nextOf(
  items: ForecastItem[],
  kind: ForecastItem['kind'],
): ForecastItem | undefined {
  return items.find((item) => item.group === 'upcoming' && item.kind === kind && item.startsAt);
}

/** A row's name in one short line, for the panel and the band's bars. */
export function shortName(item: ForecastItem): string {
  switch (item.kind) {
    case 'event':
      return item.event ? eventName(item.event) : KIND_LABELS.event;
    case 'total_assault':
    case 'grand_assault':
      return item.assault?.bossName ?? KIND_LABELS[item.kind];
    case 'multi_floor_raid':
      return item.multiFloorRaid?.bossName ?? KIND_LABELS.multi_floor_raid;
    case 'main_story':
      return item.mainStory ? mainStoryLabel(item.mainStory) : KIND_LABELS.main_story;
    case 'pickup':
      return item.students.length > 0
        ? item.students.map(studentName).join(' · ')
        : KIND_LABELS.pickup;
    case 'time_attack':
      return item.timeAttack ? DRILL_NAMES[item.timeAttack.dungeonType] : KIND_LABELS.time_attack;
    case 'other':
      return item.label ?? KIND_LABELS.other;
    case 'tactical_challenge':
      return item.tacticalChallenge
        ? `${KIND_LABELS.tactical_challenge} 시즌 ${item.tacticalChallenge.season}`
        : KIND_LABELS.tactical_challenge;
    case 'maintenance':
      return KIND_LABELS.maintenance;
  }
}

/** What a bar says to a screen reader besides its name: the kind and the dates (colour is not the only carrier). */
export function barLabel(item: ForecastItem): string {
  const start = shortDay(item.startsAt as string);
  return `${KIND_LABELS[item.kind]}, ${item.endsAt ? `${start} ~ ${shortDay(item.endsAt)}` : `${start}부터`}`;
}

/**
 * The tactic list's query for an assault row's boss and its own content (a 대결전 row is not a
 * 총력전 count): the one address the count asks and the link goes to; null for any other row. A
 * 총력전 also carries every type the forecast gives, the boss's armor and a sub armor, in the
 * toggles' order; a 대결전 none (direction.md 50.4, 40.6).
 */
export function tacticQuery(item: ForecastItem): string | null {
  if (!item.assault || (item.kind !== 'total_assault' && item.kind !== 'grand_assault'))
    return null;
  const armorTypes = item.kind === 'total_assault' ? armorTypesOf(item.assault.armorTypes) : [];
  return filterQuery({
    ...EMPTY_FILTER,
    boss: item.assault.bossKey,
    content: item.kind,
    armorTypes,
  });
}

/**
 * The pickup band of a student (direction.md 43.5 item 6): the run, then the kind ("신규 한정",
 * "복각 배포"); "아카이브" alone; the run alone when the kind is not known ("신규", "복각").
 */
export function pickupBand(student: ForecastStudent): string {
  if (student.kind === 'archive') return RECRUIT_KIND_LABELS.archive;
  const run = student.runType === 'rerun' ? '복각' : '신규';
  return student.kind ? `${run} ${RECRUIT_KIND_LABELS[student.kind]}` : run;
}

/** Whether [student] is a 신규 pickup: its band starts with "신규" (design standard 55.3). */
export function isNewPickup(student: ForecastStudent): boolean {
  return pickupBand(student).startsWith('신규');
}

/** The pickup zone's order (55.4): 신규 students first, the others after them, each in its order. */
export function pickupOrder<T extends ForecastStudent>(students: readonly T[]): T[] {
  return [...students.filter(isNewPickup), ...students.filter((each) => !isNewPickup(each))];
}

/** "12월 16일 기준": the home's 지금 진행 중 date (direction.md 50.1). */
export function asOfLabel(now: Date): string {
  const day = seoul(now);
  return `${day.month}월 ${day.day}일 기준`;
}

function clock(time: string): string {
  const at = seoul(time);
  return `${String(at.hour).padStart(2, '0')}:${String(at.minute).padStart(2, '0')}`;
}

/** "12월 22일까지" (the event, 50.3). */
export function untilLabel(time: string, now: Date): string {
  return `${dayLabel(time, seoulYear(now))}까지`;
}

/** A home slot's day never says the year: with it the line is too long for a 320px phone. */
function slotDay(time: string): string {
  return dayLabel(time, seoul(time).year);
}

/** "12월 22일 04:00까지" (a home slot, design 62.5). */
export function slotUntilLabel(time: string, withClock = true): string {
  return withClock ? `${slotDay(time)} ${clock(time)}까지` : `${slotDay(time)}까지`;
}

/** The kinds of the home's 전투 콘텐츠 slots, in the user's order (spec 4.1, design 62.7). */
export const HOME_SLOT_KINDS = [
  'total_assault',
  'grand_assault',
  'time_attack',
  'multi_floor_raid',
] as const satisfies readonly ForecastItem['kind'][];

export type HomeSlotKind = (typeof HOME_SLOT_KINDS)[number];

/** One fixed slot (design 62.7): the kind's running item, else its next one, else none. */
export type HomeSlot = { kind: ForecastItem['kind']; item: ForecastItem | null };

/** The kind's running item, else its first upcoming one (the server's order is by start). */
function runningOrNext(items: readonly ForecastItem[], kind: ForecastItem['kind']) {
  return (
    items.find((item) => item.kind === kind && item.group === 'ongoing') ??
    items.find((item) => item.kind === kind && item.group === 'upcoming') ??
    null
  );
}

/**
 * The home's 전투 콘텐츠 (design 62.5, 62.7): four slots in `HOME_ORDER` without 전술 대회, each
 * the kind's running item or else its next one (user "예정도 표시"), null for a dashed "일정 없음".
 */
/** What a slot with no card says (design 62.7 "An item with no card"). */
export type SlotTbd = {
  /** The item's own name: the fallback's drills, or a kind-only item's boss or drill. */
  name: string | null;
  /** The word for the missing part, shown when there is no name. */
  missing: string;
  /** No Korean date yet: "한국 날짜 계산 전" goes under the name or the word. */
  noDate: boolean;
};

const MISSING: Partial<Record<ForecastItem['kind'], string>> = {
  total_assault: '보스 미정',
  grand_assault: '보스 미정',
  multi_floor_raid: '보스 미정',
  time_attack: '종목 미정',
  tactical_challenge: '시즌 정보 미정',
};

export function slotTbd(item: ForecastItem): SlotTbd {
  let name: string | null = null;
  if (item.kind === 'time_attack')
    name = item.startsBy
      ? item.timeAttacks.map((each) => DRILL_NAMES[each.dungeonType]).join(' · ') || null
      : item.timeAttack
        ? DRILL_NAMES[item.timeAttack.dungeonType]
        : null;
  if (item.kind === 'multi_floor_raid') name = item.multiFloorRaid?.bossName?.trim() || null;
  return { name, missing: MISSING[item.kind] ?? '정보 미정', noDate: !item.startsAt };
}

export function homeSlots(items: readonly ForecastItem[]): HomeSlot[] {
  return HOME_SLOT_KINDS.map((kind) => ({ kind, item: runningOrNext(items, kind) }));
}

/** `GET /home` `tacticalChallengeNext`: the predicted next season (spec 4.1). */
export type TacticalNext = { season: number; startsAt: string };

/**
 * The 전술 대회 panel's two slots (design 62.7): the running season, and the next one: the
 * confirmed upcoming season, else the server's prediction (예상). Null for "일정 없음".
 */
export function homeTactical(
  items: readonly ForecastItem[],
  predicted: TacticalNext | null | undefined,
): [ForecastItem | null, ForecastItem | null] {
  const seasons = items.filter((item) => item.kind === 'tactical_challenge');
  const running = seasons.find((item) => item.group === 'ongoing') ?? null;
  const next =
    seasons.find((item) => item.group === 'upcoming') ??
    (predicted ? predictedSeason(predicted) : null);
  return [running, next];
}

/** The predicted season as a forecast item, so the slot draws it as any other. */
function predictedSeason(next: TacticalNext): ForecastItem {
  return {
    kind: 'tactical_challenge',
    group: 'upcoming',
    state: 'forecast',
    startsAt: next.startsAt,
    endsAt: null,
    afterMaintenance: false,
    late: false,
    pickups: [],
    students: [],
    timeAttacks: [],
    welfareStudents: [],
    tacticalChallenge: {
      season: next.season,
      terrain: null,
      mapKey: null,
      mapUrl: null,
      endForecast: false,
    },
  } as ForecastItem;
}

/** The running events: the hero (design 62.2), one per event. */
export function homeEvents(items: readonly ForecastItem[]): ForecastItem[] {
  return items.filter((item) => item.kind === 'event' && item.group === 'ongoing');
}

/** One pickup group on the home (design 62.7 "Which event"): its event's name, or none. */
export type PickupGroup = {
  /** The event's name (`eventName`), null for a standalone pickup. */
  eventName: string | null;
  startsAt: string | null;
  endsAt: string | null;
  state: ForecastItem['state'];
  /** A forecast whose predicted start has passed: no Korean date to show (spec 4.1). */
  late: boolean;
  students: ForecastItem['students'];
};

function pickupGroups(items: readonly ForecastItem[]): PickupGroup[] {
  return items.flatMap((item): PickupGroup[] => {
    if (item.kind === 'pickup')
      return [
        {
          eventName: null,
          startsAt: item.startsAt ?? null,
          endsAt: item.endsAt ?? null,
          state: item.state,
          late: item.late,
          students: item.students,
        },
      ];
    if (item.kind !== 'event') return [];
    const name = item.event ? eventName(item.event) : null;
    return item.pickups.map((pickup) => ({
      eventName: name,
      startsAt: pickup.startsAt,
      endsAt: pickup.endsAt ?? null,
      state: pickup.state,
      late: pickup.late,
      students: pickup.students,
    }));
  });
}

/**
 * 픽업 학생 (design 62.7): the confirmed groups running now, and the next group, the earliest start
 * (those sharing it) of: the confirmed upcoming groups, else the late forecasts (predicted start
 * passed with no Korean notice; they stay next as in the 미래시, plan 5), else the other forecasts;
 * else a group with no Korean date.
 */
export function homePickups(
  items: readonly ForecastItem[],
  now: Date,
): { current: PickupGroup[]; next: PickupGroup[] } {
  const groups = pickupGroups(items).filter((group) => group.students.length > 0);
  const started = (group: PickupGroup) =>
    group.state === 'confirmed' && group.startsAt !== null && new Date(group.startsAt) <= now;
  const current = groups.filter(
    (group) => started(group) && (group.endsAt === null || new Date(group.endsAt) > now),
  );
  const ahead = groups.filter((group) => !started(group));
  const withStart = ahead.filter((group) => group.startsAt !== null);
  const confirmed = withStart.filter((group) => group.state === 'confirmed');
  const late = withStart.filter((group) => group.late);
  const dated = confirmed.length > 0 ? confirmed : late.length > 0 ? late : withStart;
  if (dated.length === 0) return { current, next: ahead.slice(0, 1) };
  const first = Math.min(...dated.map((group) => new Date(group.startsAt as string).getTime()));
  return {
    current,
    next: dated.filter((group) => new Date(group.startsAt as string).getTime() === first),
  };
}

/** "4일 남음" to an end; on its last Korean day "5시간 남음" (design 62.5). */
export function timeLeft(end: string, now: Date): string {
  const days = seoulDay(end) - seoulDay(now);
  if (days > 0) return `${days}일 남음`;
  return `${Math.max(1, Math.ceil((new Date(end).getTime() - now.getTime()) / 3_600_000))}시간 남음`;
}

/** "12월 29일부터" (a home slot, design 62.5). */
export function slotFromLabel(time: string): string {
  return `${slotDay(time)}부터`;
}

/**
 * A pickup group's run once (design 62.7): "12월 8일 ~ 12월 22일 · 4일 남음", or "…부터 · D-4"; a
 * late forecast the 미래시's late line (direction.md 5.14), never a count into the past.
 */
export function pickupRunLine(group: PickupGroup, now: Date): string {
  const year = seoulYear(now);
  if (!group.startsAt) return '';
  if (group.late) return LATE_LINE;
  if (new Date(group.startsAt) > now)
    return `${dayLabel(group.startsAt, year)}부터 · ${dDay(group.startsAt, now)}`;
  if (!group.endsAt) return `${dayLabel(group.startsAt, year)}부터`;
  return `${dayLabel(group.startsAt, year)} ~ ${dayLabel(group.endsAt, year)} · ${timeLeft(group.endsAt, now)}`;
}

/** How many days before its start a maintenance shows on the home (50.2). */
const MAINTENANCE_AHEAD_DAYS = 3;

export type MaintenanceLine = {
  /** "점검 D-2" before, "점검 중" during. */
  head: string;
  /** "12월 18일 03:00 ~ 08:00" before, "08:00까지" during. */
  when: string;
  during: boolean;
  startsAt: string;
};

/**
 * The maintenance line (direction.md 50.2): the first confirmed maintenance that has not ended and
 * starts within 3 Korean days. The end keeps its day when it is not the start's.
 */
export function maintenanceLine(items: readonly ForecastItem[], now: Date): MaintenanceLine | null {
  const year = seoulYear(now);
  for (const item of items) {
    if (item.kind !== 'maintenance' || item.state !== 'confirmed') continue;
    if (!item.startsAt || !item.endsAt || new Date(item.endsAt) <= now) continue;
    const during = new Date(item.startsAt) <= now;
    if (!during && seoulDay(item.startsAt) - seoulDay(now) > MAINTENANCE_AHEAD_DAYS) continue;
    const end = sameDay(item.startsAt, item.endsAt)
      ? clock(item.endsAt)
      : `${dayLabel(item.endsAt, year)} ${clock(item.endsAt)}`;
    return during
      ? { head: '점검 중', when: `${end}까지`, during, startsAt: item.startsAt }
      : {
          head: `점검 ${dDay(item.startsAt, now)}`,
          when: `${dayLabel(item.startsAt, year)} ${clock(item.startsAt)} ~ ${end}`,
          during,
          startsAt: item.startsAt,
        };
  }
  return null;
}

/**
 * The home's 총력전·대결전 link (direction.md 50.4, user 2026-12-13): the tactic list filtered to
 * the open season, boss, content, terrain and, for a 총력전, every type the forecast gives.
 */
export function homeTacticQuery(item: ForecastItem): string | null {
  if (!item.assault || (item.kind !== 'total_assault' && item.kind !== 'grand_assault'))
    return null;
  const armorTypes = item.kind === 'total_assault' ? armorTypesOf(item.assault.armorTypes) : [];
  return filterQuery({
    ...EMPTY_FILTER,
    boss: item.assault.bossKey,
    content: item.kind,
    terrain: item.assault.terrain,
    armorTypes,
  });
}

/** A birthday of this month as the home draws it (direction.md 50.5): its line under the portrait. */
export type HomeBirthdayView = HomeBirthday & { mark: string; past: boolean };

/**
 * 이번 달 생일 (direction.md 50.5, home plan 4): the whole month in calendar order, by day (then
 * ID); today's as "오늘", upcoming ones as "D-3", past ones with their date in place of the D-day.
 * Today is Korea's.
 */
export function homeBirthdays(birthdays: readonly HomeBirthday[], now: Date): HomeBirthdayView[] {
  const today = seoul(now);
  const todayIndex = Date.UTC(today.year, today.month - 1, today.day) / 86_400_000;
  const views = birthdays.map((birthday) => {
    const left = Date.UTC(today.year, birthday.month - 1, birthday.day) / 86_400_000 - todayIndex;
    const past = left < 0;
    const mark = past ? `${birthday.month}월 ${birthday.day}일` : left === 0 ? '오늘' : `D-${left}`;
    return { ...birthday, mark, past, left };
  });
  views.sort((a, b) => a.day - b.day || a.id - b.id);
  return views.map(({ left: _left, ...view }) => view);
}

/** One notice of 게임 업데이트 노트 (direction.md 50.5, home plan 5.1), as its lines. */
export type UpdateNoteView = { date: string; maintenance: string[]; lines: string[] };

function noteWhat(entry: ScheduleEntry, names: HomeUpdateNote['names']): string {
  switch (entry.kind) {
    case 'event': {
      const name = names.events.find((event) => event.id === entry.eventId)?.name;
      return `${name ?? '이벤트'}${entry.runType === 'rerun' ? ' 복각' : ''}`;
    }
    case 'pickup':
      return entry.studentIds
        .map((id) => names.students.find((student) => student.id === id)?.name ?? `학생 ${id}`)
        .join(', ');
    case 'total_assault':
    case 'grand_assault':
      return `${names.bosses.find((boss) => boss.key === entry.bossKey)?.name ?? entry.bossKey} ${TERRAIN_LABELS[entry.terrain]}`;
    case 'multi_floor_raid':
      return (
        names.multiFloorRaids.find((raid) => raid.id === entry.multiFloorRaidId)?.bossName ?? ''
      );
    case 'time_attack':
      return `${DUNGEON_LABELS[entry.dungeonType]} ${TERRAIN_LABELS[entry.terrain]}`;
    case 'main_story':
      return mainStoryLabel(entry);
    case 'tactical_challenge':
      return `시즌 ${entry.season}`;
    case 'other':
      return entry.label;
    case 'maintenance':
      return '';
  }
}

/**
 * A notice's lines (home plan 5.1): its date, each maintenance window first ("점검 12월 8일 03:00 ~
 * 08:00"), then one line per entry built from the facts entered: the kind, what it names and its
 * period ("12월 8일 ~ 12월 22일", "12월 8일부터" without an end).
 */
export function updateNote(note: HomeUpdateNote, now: Date): UpdateNoteView {
  const year = seoulYear(now);
  const maintenance: string[] = [];
  const lines: string[] = [];
  for (const entry of note.entries) {
    if (entry.kind === 'maintenance') {
      const end = entry.endsAt
        ? sameDay(entry.startsAt, entry.endsAt)
          ? clock(entry.endsAt)
          : `${dayLabel(entry.endsAt, year)} ${clock(entry.endsAt)}`
        : '';
      maintenance.push(
        `점검 ${dayLabel(entry.startsAt, year)} ${clock(entry.startsAt)}${end ? ` ~ ${end}` : ''}`,
      );
      continue;
    }
    const what = noteWhat(entry, note.names);
    const period = entry.endsAt
      ? `${dayLabel(entry.startsAt, year)} ~ ${dayLabel(entry.endsAt, year)}`
      : `${dayLabel(entry.startsAt, year)}부터`;
    // 50.5: an 기타 entry is its own label ("{label} · period"); the others lead with their kind.
    const head =
      entry.kind === 'other' && what ? what : `${KIND_LABELS[entry.kind]}${what ? ` ${what}` : ''}`;
    lines.push(`${head} · ${period}`);
  }
  return { date: dayLabel(note.noticeDate, year), maintenance, lines };
}

/** A region's latest main story chapter as `GET /home` sends it (spec 8 `mainStory`). */
type LatestChapter =
  | (ChapterName & {
      chapterTitle?: string | null;
      volumeOriginal?: string | null;
      chapterTitleOriginal?: string | null;
      startsAt: string;
    })
  | null
  | undefined;

/** One line of the home's 메인 스토리 (design 62.8); `title` and `original` null when none. */
export type MainStoryLine = {
  region: string;
  name: string;
  title: string | null;
  original: string | null;
  date: string;
  ago: string;
};

/**
 * The home's 메인 스토리 lines (design 62.8): 한국 then 일본, each the name as the 미래시 writes it,
 * the chapter title, the Japanese original, "12월 11일 업데이트" and "7일 전" ("오늘" on the day);
 * one "한국 · 일본" line with the Korean entry when both are the same chapter (part, volume, chapter
 * and half, spec 6.2); a region with none has no line.
 */
export function mainStoryLines(
  story: { kr?: LatestChapter; jp?: LatestChapter },
  now: Date,
): MainStoryLine[] {
  const line = (region: string, chapter: NonNullable<LatestChapter>): MainStoryLine => {
    const days = seoulDay(now) - seoulDay(chapter.startsAt);
    return {
      region,
      name: mainStoryLabel(chapter),
      title: chapter.chapterTitle ?? null,
      original: mainStoryOriginal(chapter),
      date: `${dayLabel(chapter.startsAt, seoulYear(now))} 업데이트`,
      ago: days > 0 ? `${days}일 전` : '오늘',
    };
  };
  const { kr, jp } = story;
  if (
    kr &&
    jp &&
    kr.part === jp.part &&
    kr.volume === jp.volume &&
    kr.chapter === jp.chapter &&
    (kr.half ?? null) === (jp.half ?? null)
  )
    return [line('한국 · 일본', kr)];
  return [...(kr ? [line('한국', kr)] : []), ...(jp ? [line('일본', jp)] : [])];
}
