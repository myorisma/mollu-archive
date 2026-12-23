import type { ArmorType, Home, ScheduleEntry, ScheduleKind } from './api';
import { dayLabel, kindTone, seoulYear } from './forecast';
import {
  ARMOR_TYPE_LABELS,
  CAMPAIGN_AREA_LABELS,
  DRILL_NAMES,
  KIND_LABELS,
  TERRAIN_LABELS,
} from './labels';
import { mainStoryLabel } from './scheduleText';

// 업데이트 소식's Korean notice opened into its items (direction.md 71.6; home update news plan
// 5.1): the 점검 window, then the items grouped under their start, each row in the 미래시 kind
// order. Every time is Korea's, whatever the device's time zone.

export type UpdateNewsItem = Home['updateNews']['kr'][number];

/**
 * The rows' kind order inside one start group: the 미래시's for items that start together (an
 * event first, then the schedule kinds' order; ForecastCalculator.arrange), not the admin's.
 */
const KIND_ORDER: readonly ScheduleKind[] = [
  'event',
  'main_story',
  'time_attack',
  'total_assault',
  'grand_assault',
  'multi_floor_raid',
  'pickup',
  'tactical_challenge',
  'campaign',
  'other',
];

export type NoteRow = {
  key: string;
  kind: ScheduleKind;
  /** The kind word (`KIND_LABELS`). */
  word: string;
  /** The kind strip's tone (`kindTone`, as the 미래시 rows). */
  tone: string;
  /** 신규, 복각 or 상시, where the entry has a run. */
  run: string | null;
  /** "~ M월 D일" (the year when not this one), or null without an end. */
  until: string | null;
  /** The name line; null for a pickup, whose students are its face chips. */
  name: string | null;
  /** The quiet line under the name: the chapter title, or the terrain and armour. */
  sub: string | null;
  /** A pickup's students, in the notice's order, each with its face address or null. */
  students: { id: number; name: string; imageUrl: string | null }[];
};

export type NoteGroup = { key: string; heading: string; rows: NoteRow[] };

export type NoteBody = {
  /** Each 점검 window, "12월 22일 11:00 ~ 15:00", in start order; empty when the notice has none. */
  maintenance: string[];
  groups: NoteGroup[];
};

const CLOCK = new Intl.DateTimeFormat('en-US', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'Asia/Seoul',
});

/** "HH:MM" in Korea. */
function clock(time: string): string {
  return CLOCK.format(new Date(time));
}

function sameDay(a: string, b: string, year: number): boolean {
  return dayLabel(a, year) === dayLabel(b, year);
}

/** The 점검 window: "M월 D일 HH:MM ~ HH:MM", the end's day too when it is another day. */
function maintenanceText(entry: ScheduleEntry, year: number): string {
  const start = `${dayLabel(entry.startsAt, year)} ${clock(entry.startsAt)}`;
  if (!entry.endsAt) return start;
  const end = sameDay(entry.startsAt, entry.endsAt, year)
    ? clock(entry.endsAt)
    : `${dayLabel(entry.endsAt, year)} ${clock(entry.endsAt)}`;
  return `${start} ~ ${end}`;
}

/** The armour in the site-wide short words (direction.md 51.2c): "경장", "특수". */
function armour(types: readonly ArmorType[]): string[] {
  return types.map((type) => ARMOR_TYPE_LABELS[type]);
}

function row(entry: ScheduleEntry, item: UpdateNewsItem, index: number, year: number): NoteRow {
  const { names } = item;
  const base = {
    key: `${index}`,
    kind: entry.kind,
    word: KIND_LABELS[entry.kind],
    tone: kindTone(entry.kind),
    run: null as string | null,
    until: entry.endsAt ? `~ ${dayLabel(entry.endsAt, year)}` : null,
    name: null as string | null,
    sub: null as string | null,
    students: [] as NoteRow['students'],
  };
  const boss = (key: string) => names.bosses.find((each) => each.key === key)?.name ?? key;
  switch (entry.kind) {
    case 'event': {
      const name = names.events.find((each) => each.id === entry.eventId)?.name?.trim();
      return {
        ...base,
        run: entry.runType === 'rerun' ? '복각' : entry.runType === 'permanent' ? '상시' : null,
        name: name || (entry.eventId == null ? KIND_LABELS.event : `이벤트 ${entry.eventId}`),
      };
    }
    case 'main_story':
      return {
        ...base,
        name: mainStoryLabel(entry),
        sub: entry.chapterTitle ? `「${entry.chapterTitle}」` : null,
      };
    case 'time_attack':
      return {
        ...base,
        name: DRILL_NAMES[entry.dungeonType],
        sub: [TERRAIN_LABELS[entry.terrain], ...armour(entry.armorTypes)].join(' · '),
      };
    case 'total_assault':
      return { ...base, name: boss(entry.bossKey), sub: TERRAIN_LABELS[entry.terrain] };
    case 'grand_assault':
      return {
        ...base,
        name: boss(entry.bossKey),
        sub: [TERRAIN_LABELS[entry.terrain], ...armour(entry.armorTypes)].join(' · '),
      };
    case 'multi_floor_raid': {
      const raid = names.multiFloorRaids.find((each) => each.id === entry.multiFloorRaidId);
      return {
        ...base,
        name: raid?.bossName ?? KIND_LABELS.multi_floor_raid,
        sub: [TERRAIN_LABELS[entry.terrain], ...armour(entry.armorTypes)].join(' · '),
      };
    }
    case 'pickup':
      return {
        ...base,
        run: entry.runType === 'rerun' ? '복각' : '신규',
        students: entry.studentIds.map((id) => ({
          id,
          name: names.students.find((each) => each.id === id)?.name ?? `학생 ${id}`,
          imageUrl: item.faces.find((each) => each.id === id)?.imageUrl ?? null,
        })),
      };
    case 'tactical_challenge':
      return { ...base, name: `시즌 ${entry.season}` };
    case 'other':
      return { ...base, name: entry.label };
    case 'campaign':
      return {
        ...base,
        name: entry.areas.map((area) => CAMPAIGN_AREA_LABELS[area]).join(' / '),
        sub: `${entry.multiplier}배`,
      };
    case 'maintenance':
      return base;
  }
}

/**
 * The open body of [item] (71.6): the 점검 line, then one group per start, earliest first: "M월 D일
 * 점검 후부터" for items that start when the maintenance ends, else "M월 D일 HH:MM부터"; rows in
 * [KIND_ORDER], the notice's order within a kind.
 */
export function noteBody(item: UpdateNewsItem, now: Date): NoteBody {
  const year = seoulYear(now);
  const groups = new Map<
    string,
    { at: number; after: boolean; heading: string; rows: NoteRow[] }
  >();
  item.entries.forEach((entry, index) => {
    if (entry.kind === 'maintenance') return;
    const after = entry.afterMaintenance === true;
    const key = `${after ? 'm' : 't'}${new Date(entry.startsAt).getTime()}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        at: new Date(entry.startsAt).getTime(),
        after,
        heading: after
          ? `${dayLabel(entry.startsAt, year)} 점검 후부터`
          : `${dayLabel(entry.startsAt, year)} ${clock(entry.startsAt)}부터`,
        rows: [],
      };
      groups.set(key, group);
    }
    group.rows.push(row(entry, item, index, year));
  });
  return {
    // Every 점검 is drawn, as "{n}개" counts each.
    maintenance: item.entries
      .filter((entry) => entry.kind === 'maintenance')
      .map((entry) => maintenanceText(entry, year)),
    groups: [...groups.entries()]
      // At the same instant, the group that starts after the 점검 goes first.
      .sort(([, a], [, b]) => a.at - b.at || Number(b.after) - Number(a.after))
      .map(([key, group]) => ({
        key,
        heading: group.heading,
        rows: [...group.rows].sort(
          (a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind),
        ),
      })),
  };
}

/**
 * The notice open by default (71.6): the newest Korean notice with items, until the last start
 * among its items has passed; else none (-1). Not remembered.
 */
export function openNoteIndex(notices: readonly UpdateNewsItem[], now: Date): number {
  const index = notices.findIndex((notice) => notice.entries.length > 0);
  if (index < 0) return -1;
  const last = Math.max(
    ...notices[index].entries.map((entry) => new Date(entry.startsAt).getTime()),
  );
  return now.getTime() < last ? index : -1;
}
