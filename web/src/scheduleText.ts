import type {
  ApiError,
  ScheduleEntry,
  ScheduleError,
  ScheduleKind,
  ScheduleNames,
  ScheduleReason,
} from './api';
import { ARMOR_TYPE_LABELS, TERRAIN_LABELS } from './labels';

// The words of the confirmed schedule admin screen (plan 2026-11-29-future-schedule, section 5):
// the kinds as the 미래시 screen names them (direction.md 5.14), an entry as one readable line,
// and why a draft or a date was refused. Each table takes its keys from the generated types.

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

type TimeAttackEntry = Extract<ScheduleEntry, { kind: 'time_attack' }>;

export const DUNGEON_LABELS: Record<TimeAttackEntry['dungeonType'], string> = {
  shooting: '사격',
  defense: '방어',
  destruction: '파괴',
  escort: '호위',
};

export const REASON_MESSAGES: Record<ScheduleReason, string> = {
  malformedJson: 'JSON으로 읽을 수 없습니다. 괄호와 쉼표를 확인해 주세요.',
  tooLarge: '초안이 너무 큽니다.',
  unknownProperty: '모르는 칸입니다.',
  duplicateProperty: '같은 칸이 두 번 있습니다.',
  invalidValue: '값의 형식이 맞지 않거나 빠졌습니다.',
  unknownKind: '모르는 종류(kind)입니다.',
  invalidSourceUrl: '공지 주소가 그 지역의 공식 공지 주소로 시작하지 않습니다.',
  invalidDate: '날짜는 YYYY-MM-DD 형식의 있는 날이어야 합니다.',
  noEntries: '항목이 하나도 없습니다.',
  tooMany: '개수가 너무 많습니다.',
  kindNotForRegion: '일본 공지에서는 메인 스토리, 종합전술시험, 제약해제결전, 픽업만 옮깁니다.',
  invalidTime: '시각은 +09:00이 붙은 한국 시각(예: 2026-01-02T15:00+09:00)이어야 합니다.',
  endNotAfterStart: '끝이 시작보다 늦어야 합니다.',
  endRequired: '이 종류는 끝 시각이 있어야 합니다.',
  numberOutOfRange: '숫자가 범위를 벗어났습니다.',
  duplicateId: '같은 값이 두 번 있습니다.',
  invalidText: '이름은 앞뒤 공백 없이 1~40자로 적어 주세요.',
  unknownStudent: '없는 학생입니다.',
  unknownBoss: '없는 보스입니다.',
  contentNotForBoss: '이 보스에는 그 콘텐츠가 없습니다.',
  unknownEvent: '이벤트 일정에 없는 이벤트 번호입니다.',
  rerunIdNotRerun: '10001~19999의 이벤트 번호(복각의 번호)는 runType이 rerun이어야 합니다.',
  detailsMismatch: '기록에 있는 같은 번호와 종류·지형·장갑이 다릅니다.',
  noEventToBind: '같은 시각에 시작하는 이벤트 항목이 꼭 하나 있어야 합니다.',
  noRecords: '아직 일본 기록이 없어 기준일을 정할 수 없습니다.',
  notBeforeFirstRecordedDay: '기록 첫날보다 이른 날이어야 합니다.',
  noBackfilledEntries: '이 날부터 기록 첫날 사이에 메운 일본 항목이 없습니다.',
};

/** The refused fields that came with a 400 (`errors`, the same shape as a tactic's). */
export function scheduleErrors(error: ApiError): ScheduleError[] {
  const errors: readonly { reason: string; path: string }[] = error.errors;
  return errors.filter((entry): entry is ScheduleError =>
    Object.hasOwn(REASON_MESSAGES, entry.reason),
  );
}

/**
 * Where a refused field is, for a person: "/entries/2/studentIds/1" is "항목 3 · studentIds[1]",
 * "/sourceUrl" is "sourceUrl", the body itself "초안 전체".
 */
export function placeOf(path: string): string {
  if (path === '') return '초안 전체';
  const parts = path
    .split('/')
    .slice(1)
    .map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'));
  if (parts[0] === 'entries' && parts.length >= 2 && /^\d+$/.test(parts[1])) {
    const rest = parts.slice(2);
    const field = rest
      .map((part, index) => (index > 0 && /^\d+$/.test(part) ? `[${part}]` : part))
      .join('');
    const item = `항목 ${Number(parts[1]) + 1}`;
    return field ? `${item} · ${field}` : item;
  }
  return parts.join('.');
}

/** One refusal as a line: "항목 3 · studentIds[1]: 없는 학생입니다." */
export function errorLine(error: ScheduleError): string {
  return `${placeOf(error.path)}: ${REASON_MESSAGES[error.reason]}`;
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

/**
 * A time of the answers (always `+09:00`) as the admin reads it: "2026년 1월 2일 (금) 15:00". It is
 * read from the text itself, not through the browser's clock, so the day is Korea's anywhere.
 */
export function timeText(time: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(time);
  if (!match) return time;
  const [, year, month, day, hour, minute] = match;
  const weekday = WEEKDAYS[new Date(Date.UTC(+year, +month - 1, +day)).getUTCDay()];
  return `${year}년 ${+month}월 ${+day}일 (${weekday}) ${hour}:${minute}`;
}

/** The period of an entry: "시작 ~ 끝", "점검 후" first when it starts after the maintenance. */
export function periodText(entry: ScheduleEntry): string {
  const start = `${entry.afterMaintenance ? '점검 후 ' : ''}${timeText(entry.startsAt)}`;
  return entry.endsAt ? `${start} ~ ${timeText(entry.endsAt)}` : `${start} ~ (끝 없음)`;
}

function studentName(names: ScheduleNames, id: number): string {
  return names.students.find((student) => student.id === id)?.name ?? `학생 ${id}`;
}

function bossName(names: ScheduleNames, key: string): string {
  return names.bosses.find((boss) => boss.key === key)?.name ?? key;
}

/**
 * What an entry is, in one line with the names it points at (plan 5: "student and boss names").
 * Codes become their Korean words; an ID without a name shows its number.
 */
export function entryText(entry: ScheduleEntry, names: ScheduleNames): string {
  switch (entry.kind) {
    case 'main_story':
      return `Vol.${entry.volume} ${entry.chapter}장`;
    case 'event': {
      const run =
        entry.runType === 'rerun' ? ' · 복각' : entry.runType === 'permanent' ? ' · 상시 개방' : '';
      if (entry.eventId == null) return `(이벤트 번호 없음)${run}`;
      const name = names.events.find((event) => event.id === entry.eventId)?.name;
      return `${name ?? `이벤트 ${entry.eventId}`} (${entry.eventId})${run}`;
    }
    case 'time_attack':
      return [
        DUNGEON_LABELS[entry.dungeonType],
        TERRAIN_LABELS[entry.terrain],
        entry.armorTypes.map((type) => ARMOR_TYPE_LABELS[type]).join(', '),
        entry.timeAttackId == null ? '번호 없음' : `번호 ${entry.timeAttackId}`,
      ].join(' · ');
    case 'total_assault':
      return `${bossName(names, entry.bossKey)} · ${TERRAIN_LABELS[entry.terrain]}`;
    case 'grand_assault':
      return [
        bossName(names, entry.bossKey),
        TERRAIN_LABELS[entry.terrain],
        entry.armorTypes.map((type) => ARMOR_TYPE_LABELS[type]).join(', '),
      ].join(' · ');
    case 'multi_floor_raid': {
      const boss =
        entry.multiFloorRaidId == null
          ? null
          : names.multiFloorRaids.find((raid) => raid.id === entry.multiFloorRaidId)?.bossName;
      return [
        boss ?? '(보스 이름 없음)',
        TERRAIN_LABELS[entry.terrain],
        entry.armorTypes.map((type) => ARMOR_TYPE_LABELS[type]).join(', '),
        entry.multiFloorRaidId == null ? '번호 없음' : `번호 ${entry.multiFloorRaidId}`,
      ].join(' · ');
    }
    case 'pickup': {
      const students = entry.studentIds.map((id) => studentName(names, id)).join(', ');
      const run = entry.runType === 'rerun' ? ' · 복각' : '';
      const bound =
        entry.eventBound === true
          ? ' · 이벤트와 같이'
          : entry.eventBound === false
            ? ' · 이벤트와 따로'
            : '';
      return `${students}${run}${bound}`;
    }
    case 'other':
      return entry.label;
  }
}

/** The region of a notice, as its tag says it. */
export function regionText(region: 'kr' | 'jp'): string {
  return region === 'kr' ? '한국 공지 · 확정' : '일본 공지 · 예상의 바탕';
}
