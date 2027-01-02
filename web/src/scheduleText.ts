import type { ApiError, ScheduleEntry, ScheduleError, ScheduleNames, ScheduleReason } from './api';
import {
  ARMOR_TYPE_LABELS,
  CAMPAIGN_AREA_LABELS,
  DUNGEON_LABELS,
  RECOLLECT_MODE_LABELS,
  TERRAIN_LABELS,
} from './labels';

// The words of the confirmed schedule admin screen (plan 2026-11-29-future-schedule, section 5):
// an entry as one readable line, and why a draft or a date was refused. The kind tags and the
// drill kinds are in labels.ts, shared with the 미래시 screen. Each table takes its keys from the
// generated types.

export const REASON_MESSAGES: Record<ScheduleReason, string> = {
  malformedJson: 'JSON으로 읽을 수 없습니다. 괄호와 쉼표를 확인해 주세요.',
  tooLarge: '초안이 너무 큽니다.',
  unknownProperty: '알 수 없는 항목입니다.',
  duplicateProperty: '같은 항목이 두 번 있습니다.',
  invalidValue: '값의 형식이 맞지 않거나 빠졌습니다.',
  unknownKind: '알 수 없는 종류(kind)입니다.',
  invalidSourceUrl: '공지 주소가 그 지역의 공식 공지 주소로 시작하지 않습니다.',
  invalidDate: '날짜는 YYYY-MM-DD 형식의 실제 날짜여야 합니다.',
  futureDate: '오늘보다 늦은 날짜입니다.',
  noEntries: '항목이 하나도 없습니다.',
  tooMany: '개수가 너무 많습니다.',
  kindNotForRegion:
    '일본 공지에서는 메인 스토리, 종합전술시험, 제약해제결전, 픽업, 전술 대회만 옮깁니다.',
  invalidTime: '시각은 +09:00이 붙은 한국 시각(예: 2026-01-02T15:00+09:00)이어야 합니다.',
  endNotAfterStart: '종료 시각이 시작 시각보다 늦어야 합니다.',
  endRequired: '이 종류는 종료 시각이 있어야 합니다.',
  numberOutOfRange: '숫자가 범위를 벗어났습니다.',
  duplicateId: '같은 값이 두 번 있습니다.',
  invalidText: '이름은 앞뒤 공백 없이 1~40자로 입력해 주세요.',
  unknownStudent: '없는 학생입니다.',
  unknownBoss: '없는 보스입니다.',
  contentNotForBoss: '이 보스에는 그 콘텐츠가 없습니다.',
  unknownEvent: '이벤트 일정에 없는 이벤트 번호입니다.',
  unknownPicture:
    '올라간 장 그림이 아닙니다(예전 권 그림 포함). 초안에서 pictureKey 줄을 지우고 미리보기한 뒤 그림을 다시 골라 주세요.',
  rerunIdNotRerun: '10001~19999의 이벤트 번호(복각의 번호)는 runType이 rerun이어야 합니다.',
  detailsMismatch: '기록에 있는 같은 번호와 종류·지형·방어 타입이 다릅니다.',
  noEventToBind: '같은 시각에 시작하는 이벤트 항목이 꼭 하나 있어야 합니다.',
  anchorNotForRegion: '기준(anchor)은 일본 공지의 전술 대회 항목에만 넣습니다.',
  noRecords: '아직 일본 기록이 없어 기준일을 정할 수 없습니다.',
  notBeforeFirstRecordedDay: '기록 시작일보다 이른 날이어야 합니다.',
  noBackfilledEntries: '이 날부터 기록 시작일 사이에 채운 일본 항목이 없습니다.',
  invalidCode: '쿠폰 코드는 영문자와 숫자 1~32자여야 합니다.',
  duplicateCode: '같은 쿠폰 코드가 두 번 있습니다(대소문자는 구분하지 않습니다).',
  codeTaken: '다른 공지에 이미 있는 쿠폰 코드입니다.',
  invalidPictureKey: '쿠폰 그림 키가 coupons/picture/ 아래의 .webp 키가 아닙니다.',
};

/** The coupon draft's words: its address has no region and only needs https (spec 6.2 `coupons`). */
export const COUPON_REASON_MESSAGES: Record<ScheduleReason, string> = {
  ...REASON_MESSAGES,
  invalidSourceUrl: '공지 주소는 https://로 시작해야 합니다.',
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
 * "/gift/rewards/0/amount" is "접속 선물 · rewards[0].amount", "/sourceUrl" is "sourceUrl", the body
 * itself "초안 전체".
 */
export function placeOf(path: string): string {
  if (path === '') return '초안 전체';
  const parts = path
    .split('/')
    .slice(1)
    .map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'));
  const fieldOf = (rest: string[]) =>
    rest
      .map((part, index) => (index === 0 ? part : /^\d+$/.test(part) ? `[${part}]` : `.${part}`))
      .join('');
  if (parts[0] === 'gift') {
    const field = fieldOf(parts.slice(1));
    return field ? `접속 선물 · ${field}` : '접속 선물';
  }
  if (
    (parts[0] === 'entries' || parts[0] === 'coupons') &&
    parts.length >= 2 &&
    /^\d+$/.test(parts[1])
  ) {
    const field = fieldOf(parts.slice(2));
    const item = `${parts[0] === 'coupons' ? '쿠폰' : '항목'} ${Number(parts[1]) + 1}`;
    return field ? `${item} · ${field}` : item;
  }
  return parts.join('.');
}

/** One refusal as a line: "항목 3 · studentIds[1]: 없는 학생입니다." */
export function errorLine(
  error: ScheduleError,
  reasons: Record<ScheduleReason, string> = REASON_MESSAGES,
): string {
  // `codeTaken` names the other notice that has the code (spec 8 `/admin/coupons`).
  const other = error.sourceUrl ? ` (${error.sourceUrl})` : '';
  return `${placeOf(error.path)}: ${reasons[error.reason]}${other}`;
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
  return entry.endsAt ? `${start} ~ ${timeText(entry.endsAt)}` : `${start} ~ (종료 없음)`;
}

function studentName(names: ScheduleNames, id: number): string {
  return names.students.find((student) => student.id === id)?.name ?? `학생 ${id}`;
}

function bossName(names: ScheduleNames, key: string): string {
  return names.bosses.find((boss) => boss.key === key)?.name ?? key;
}

/** The fields that name a main story chapter (spec 6.2). */
export type ChapterName = {
  part: number;
  volume: string;
  chapter: number;
  half?: 'first' | 'second' | null;
};

/**
 * A main story chapter as the screen writes it: "{part}부 {volume} {chapter}장" with " 전반" or
 * " 후반" when the chapter is split (design standard 62.8: the home's first line and the 미래시).
 * A prologue, chapter 0, has no number: "{part}부 프롤로그" (main story plan 3).
 */
export function mainStoryLabel(story: ChapterName): string {
  const half = story.half === 'first' ? ' 전반' : story.half === 'second' ? ' 후반' : '';
  const chapter = story.chapter === 0 ? '' : ` ${story.chapter}장`;
  return `${story.part}부 ${story.volume}${chapter}${half}`;
}

/**
 * The Japanese original of a provisional chapter name (design standard 62.8): `volumeOriginal`,
 * " 第N章" and `chapterTitleOriginal` in 「」, a missing part left out; null with neither.
 */
export function mainStoryOriginal(story: {
  chapter: number;
  volumeOriginal?: string | null;
  chapterTitleOriginal?: string | null;
}): string | null {
  const { volumeOriginal, chapterTitleOriginal } = story;
  if (!volumeOriginal && !chapterTitleOriginal) return null;
  const title = chapterTitleOriginal ? `「${chapterTitleOriginal}」` : '';
  if (story.chapter === 0) return `${volumeOriginal ?? ''}${title}`;
  return `${volumeOriginal ? `${volumeOriginal} ` : ''}第${story.chapter}章${title}`;
}

/**
 * What an entry is, in one line with the names it points at (plan 5: "student and boss names").
 * Codes become their Korean words; an ID without a name shows its number.
 */
export function entryText(entry: ScheduleEntry, names: ScheduleNames): string {
  switch (entry.kind) {
    case 'main_story': {
      const title = entry.chapterTitle ? ` “${entry.chapterTitle}”` : '';
      const original = mainStoryOriginal(entry);
      return `${mainStoryLabel(entry)}${title}${original ? ` · ${original}` : ''}`;
    }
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
    case 'recollect':
      return `${RECOLLECT_MODE_LABELS[entry.mode]} · ${entry.studentIds.map((id) => studentName(names, id)).join(', ')}`;
    case 'tactical_challenge': {
      const terrain = entry.terrain ? ` · ${TERRAIN_LABELS[entry.terrain]}` : '';
      const map = `시즌 ${entry.season} · ${entry.mapKey == null ? '맵 없음' : `맵 ${entry.mapKey}`}${terrain}`;
      return entry.anchor ? `${map} · 기준 ${anchorText(entry.anchor, names)}` : map;
    }
    case 'maintenance':
      return '점검 시간';
    case 'campaign':
      return `${entry.areas.map((area) => CAMPAIGN_AREA_LABELS[area]).join(' / ')} · ${entry.multiplier}배`;
    case 'other':
      return entry.label;
  }
}

/**
 * A 전술 대회 season's anchor (plan 2026-12-22 3.1): "이벤트 {name} ({id})", or "픽업 {names}".
 */
export function anchorText(
  anchor: NonNullable<Extract<ScheduleEntry, { kind: 'tactical_challenge' }>['anchor']>,
  names: ScheduleNames,
): string {
  if (anchor.eventId != null) {
    const name = names.events.find((event) => event.id === anchor.eventId)?.name;
    return `이벤트 ${name ?? anchor.eventId} (${anchor.eventId})`;
  }
  return `픽업 ${(anchor.pickupStudents ?? []).map((id) => studentName(names, id)).join(', ')}`;
}

/** The region of a notice, as its tag says it. */
export function regionText(region: 'kr' | 'jp'): string {
  return region === 'kr' ? '한국 공지 · 확정' : '일본 공지 · 예상 기준';
}
