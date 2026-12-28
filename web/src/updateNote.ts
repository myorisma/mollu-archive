import type { ArmorType, Home, ScheduleEntry, ScheduleKind } from './api';
import { kindTone } from './forecast';
import {
  ARMOR_TYPE_LABELS,
  CAMPAIGN_AREA_LABELS,
  DRILL_NAMES,
  KIND_LABELS,
  RECOLLECT_MODE_LABELS,
  TERRAIN_LABELS,
} from './labels';
import { mainStoryLabel } from './scheduleText';
import { dateText } from './tactic/format';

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
  'recollect',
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
  /** "~ 12.29", the year when it is not the start's ("~ 2027.01.05"), or null without an end. */
  until: string | null;
  /** The name line; null for a pickup, whose students are its face chips. */
  name: string | null;
  /** The quiet line under the name: the chapter title, or the terrain and armour. */
  sub: string | null;
  /** A pickup's students or a 리콜렉트·앙코르 run's candidates, in the notice's order, each with its face address or null. */
  students: { id: number; name: string; imageUrl: string | null }[];
};

export type NoteGroup = { key: string; heading: string; rows: NoteRow[] };

export type MaintenanceWindow = { start: string; end: string | null };

export type NoteBody = {
  /**
   * Each 점검 window's two sides, "2026.12.22 11:00" and "15:00" (null without an end), in start
   * order; empty when the notice has none. Drawn "{start} ~ {end}", each side one piece.
   */
  maintenance: MaintenanceWindow[];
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

/** [end]'s day as a period end after [start] (direction.md 102): its year only when it differs. */
function endDay(start: string, end: string): string {
  return dateText(end, dateText(start).slice(0, 4) !== dateText(end).slice(0, 4));
}

/** The 점검 window: "2026.12.22 HH:MM" to "HH:MM", the end's day too when it is another day. */
function maintenanceWindow(entry: ScheduleEntry): MaintenanceWindow {
  const start = `${dateText(entry.startsAt)} ${clock(entry.startsAt)}`;
  if (!entry.endsAt) return { start, end: null };
  const end =
    dateText(entry.startsAt) === dateText(entry.endsAt)
      ? clock(entry.endsAt)
      : `${endDay(entry.startsAt, entry.endsAt)} ${clock(entry.endsAt)}`;
  return { start, end };
}

/** The armour in the site-wide short words (direction.md 51.2c): "경장", "특수". */
function armour(types: readonly ArmorType[]): string[] {
  return types.map((type) => ARMOR_TYPE_LABELS[type]);
}

function row(entry: ScheduleEntry, item: UpdateNewsItem, index: number): NoteRow {
  const { names } = item;
  const base = {
    key: `${index}`,
    kind: entry.kind,
    word: KIND_LABELS[entry.kind],
    tone: kindTone(entry.kind),
    run: null as string | null,
    until: entry.endsAt ? `~ ${endDay(entry.startsAt, entry.endsAt)}` : null,
    name: null as string | null,
    sub: null as string | null,
    students: [] as NoteRow['students'],
  };
  const boss = (key: string) => names.bosses.find((each) => each.key === key)?.name ?? key;
  const students = (ids: readonly number[]) =>
    ids.map((id) => ({
      id,
      name: names.students.find((each) => each.id === id)?.name ?? `학생 ${id}`,
      imageUrl: item.faces.find((each) => each.id === id)?.imageUrl ?? null,
    }));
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
        students: students(entry.studentIds),
      };
    case 'recollect':
      return {
        ...base,
        name: RECOLLECT_MODE_LABELS[entry.mode],
        students: students(entry.studentIds),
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
 * The open body of [item] (71.6): the 점검 line, then one group per start, earliest first:
 * "2026.12.22 점검 후부터" for items that start when the maintenance ends, else "2026.12.22 HH:MM부터"; rows in
 * [KIND_ORDER], the notice's order within a kind.
 */
export function noteBody(item: UpdateNewsItem): NoteBody {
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
          ? `${dateText(entry.startsAt)} 점검 후부터`
          : `${dateText(entry.startsAt)} ${clock(entry.startsAt)}부터`,
        rows: [],
      };
      groups.set(key, group);
    }
    group.rows.push(row(entry, item, index));
  });
  return {
    // Every 점검 is drawn, as "{n}개" counts each.
    maintenance: item.entries
      .filter((entry) => entry.kind === 'maintenance')
      .map(maintenanceWindow),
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
