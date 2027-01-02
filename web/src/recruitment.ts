// 내 모집 기록 (recruitment record plan; direction.md 63): the words and numbers the list and the
// form show, from what the API gives. The form's live result (63.6) runs the port of the server's
// 천장 rule (recruitmentPity.ts) on what is typed; the saved record is still the server's.
import type {
  RecruitmentBanner,
  RecruitmentPeriodRecords,
  RecruitmentRecord,
  RecruitmentRecordRequest,
  RecruitmentWarning,
  StackPrefill,
  Student,
} from './api';
import { GEMS_PER_PULL } from './recruitmentGems';
import {
  type CountedParts,
  countedHalfFailures,
  countedParts,
  type Derived,
  derive,
  pityWarnings,
} from './recruitmentPity';
import { dateRangeText, dateText } from './tactic/format';
import { copulaOf, subjectOf, withOf } from './tactic/particles';
import { costumeFirst } from './tactic/studentSearch';

export type BannerType = RecruitmentBanner['type'];
export type Scope = Exclude<RecruitmentBanner['stackScope'], 'none'>;
export type PityTag = NonNullable<RecruitmentRecordRequest['students'][number]['pityTag']>;
export type StudentKind = RecruitmentRecord['students'][number]['kind'];
export type ManualReason = NonNullable<RecruitmentRecord['manualReason']>;

export const TYPE_LABELS: Record<BannerType, string> = {
  pickup: '통상',
  special_pickup: '한정',
  fes: '페스',
  recollect: '리콜렉트',
  encore: '앙코르',
};

/**
 * " · 리콜렉트" or " · 앙코르" after a period heading's dates when the period's banners are such a run
 * (design standard 78.1, 2026-12-28), else nothing.
 */
export function runWord(types: readonly BannerType[]): string {
  const run = types.find((type) => type === 'recollect' || type === 'encore');
  return run ? ` · ${TYPE_LABELS[run]}` : '';
}

export const TYPE_ORDER: readonly BannerType[] = [
  'pickup',
  'special_pickup',
  'fes',
  'recollect',
  'encore',
];

export const SCOPE_LABELS: Record<Scope, string> = { regular: '통상 스택', special: '한정 스택' };

export const TAG_LABELS: Record<PityTag, string> = {
  natural: '그냥 나옴',
  half: '반천장',
  ceiling: '천장',
};

/** The stack rule starts at the 2026-11-10 maintenance, 11:00 KST (plan 9 `STACK_START`). */
const STACK_START = Date.parse('2026-11-10T02:00:00Z');

/** What stacks a banner has (63.6 "Banner states"). */
export type BannerStack = 'full' | 'endOnly' | 'before' | 'none';

export function bannerStack(banner: RecruitmentBanner): BannerStack {
  if (Date.parse(banner.endsAt) <= STACK_START) return 'before';
  if (banner.stackScope === 'none') return 'none';
  return Date.parse(banner.startsAt) < STACK_START ? 'endOnly' : 'full';
}

/** The scope a banner counts in, or null for "스택 없음". */
export function scopeOf(banner: RecruitmentBanner): Scope | null {
  const stack = bannerStack(banner);
  if (stack === 'before' || stack === 'none' || banner.stackScope === 'none') return null;
  return banner.stackScope;
}

/** The pickup students' names, "가 & 나" for a two-student banner. */
export function pickupNames(banner: RecruitmentBanner): string {
  return banner.pickups.map((pickup) => pickup.name).join(' & ');
}

/** A banner kind in a sentence: "픽업" stays as the general word there ("코토네 픽업", "가 & 나 한정 픽업"). */
const TYPE_SENTENCE: Record<BannerType, string> = {
  pickup: '픽업',
  special_pickup: '한정 픽업',
  fes: '페스',
  recollect: '리콜렉트',
  encore: '앙코르',
};

/** A banner in a sentence: "코토네 픽업". */
export function bannerLabel(banner: RecruitmentBanner): string {
  return `${pickupNames(banner)} ${TYPE_SENTENCE[banner.type]}`;
}

/** "{event} 픽업" (63.0), or null for a banner with no event. */
export function eventLine(banner: RecruitmentBanner): string | null {
  const name = banner.event?.name;
  return name ? `${name} 픽업` : null;
}

/** "2026.12.08 ~ 12.22", in Korean time (direction.md 102). */
export function periodText(startsAt: string, endsAt: string): string {
  return dateRangeText(startsAt, endsAt);
}

/** "2026.12.16 기록": the day the record was saved. */
export function savedText(updatedAt: string): string {
  return `${dateText(updatedAt)} 기록`;
}

export const count = (value: number) => value.toLocaleString('ko-KR');

/** "3.66%" of 통계 (63.3); null with nothing to divide by. */
export function rateText(part: number, whole: number): string | null {
  return whole > 0 ? `${((part / whole) * 100).toFixed(2)}%` : null;
}

/** 픽업 1명당: the pulls with named students per pickup copy, "—" with none. */
export function perPickupText(namedPulls: number, pickups: number): string {
  return pickups > 0 ? `${count(Math.round((namedPulls / pickups) * 10) / 10)}회` : '—';
}

/**
 * 픽업 1명당 청휘석 환산 (direction.md 95.2): the same average × 120, from the unrounded one, as a
 * whole number; ticket and free pulls converted too. "—" with no pickup.
 */
export function perPickupGemsText(namedPulls: number, pickups: number): string {
  return pickups > 0 ? count(Math.round((namedPulls * GEMS_PER_PULL) / pickups)) : '—';
}

/**
 * The period heading's parts (direction.md 78.2 "The period heading C"), from 2026-11-10 only:
 * the total, the 청휘석 (the server's, or the typed 청휘석 pulls × 120), whether the values were
 * typed, and 남은 티켓 only when n > 0 (the server's n: plan 5.7 P3, for a typed period P2).
 */
export function periodGemsText(
  period: RecruitmentPeriodRecords,
): { pulls: string; gems: string; typed: boolean; left: string | null } | null {
  const { gems } = period;
  if (gems == null) return null;
  const left = gems.leftTickets;
  return {
    pulls: `기록한 모집 ${count(period.pulls)}회`,
    gems: `청휘석 ${gems.override ? gemsCount(gems.override.gemPulls) : count(gems.gems)}개`,
    typed: gems.override != null,
    left: left > 0 ? `남은 티켓 ${left}장` : null,
  };
}

/** Whether a period ends by 2026-11-10, under the old rule (the server's RecruitmentPity.oldRule). */
export function periodBefore(period: Pick<RecruitmentPeriodRecords, 'endsAt'>): boolean {
  return Date.parse(period.endsAt) <= STACK_START;
}

/**
 * The heading line of a period before 2026-11-10 (direction.md 78.1): the recorded pulls only, as
 * points do not carry over (user, 2026-12-27); null from then on.
 */
export function pointsText(period: RecruitmentPeriodRecords): string | null {
  if (!period.exchanges) return null;
  return `기록한 모집 ${count(period.pulls)}회`;
}

export function totalPulls(
  record: Pick<RecruitmentRecord, 'gemPulls' | 'ticketPulls' | 'freePulls'>,
): number {
  return record.gemPulls + record.ticketPulls + record.freePulls;
}

export function gemsCount(gemPulls: number): string {
  return count(gemPulls * GEMS_PER_PULL);
}

/** The distance to the next mark (63.2). */
export function stackDistance(value: number): string {
  return value < 100 ? `반천장까지 ${100 - value}` : `천장까지 ${200 - value}`;
}

export type ResultTag = {
  kind: 'half' | 'ceiling' | 'natural' | 'halfFail' | 'noPickup';
  text: string;
};

const TAG_TEXT: Record<PityTag, ResultTag> = {
  half: { kind: 'half', text: '반천장 성공' },
  ceiling: { kind: 'ceiling', text: '천장' },
  natural: { kind: 'natural', text: '그냥 나옴' },
};

/**
 * The result tags of 63.4 row 5, from the record as the server gave it. Before 2026-11-10 every
 * pulled pickup is 그냥 나옴, so that tag says nothing there and goes (85.2).
 */
export function resultTags(record: RecruitmentRecord): ResultTag[] {
  const pickups = record.students.filter((student) => student.kind === 'pickup');
  const old = bannerStack(record.banner) === 'before';
  const tags: ResultTag[] = pickups.flatMap((student) =>
    student.pityTag && !(old && student.pityTag === 'natural') ? [TAG_TEXT[student.pityTag]] : [],
  );
  if (pickups.length === 0 && !record.studentsUnnamed) {
    tags.push({ kind: 'noPickup', text: '픽업 못 얻음' });
  }
  if (record.halfFailures > 0) {
    tags.push({ kind: 'halfFail', text: `반천장 실패 ${record.halfFailures}` });
  }
  return tags;
}

/** For the search: no spaces, no case. */
function folded(text: string): string {
  return text.replace(/\s+/g, '').toLowerCase();
}

/** Whether the banner's pickup students or its event match [query] (63.0 "Search"). */
export function bannerMatches(banner: RecruitmentBanner, query: string): boolean {
  const wanted = folded(query);
  if (wanted === '') return true;
  return [...banner.pickups.map((pickup) => pickup.name), banner.event?.name ?? ''].some((name) =>
    folded(name).includes(wanted),
  );
}

/** A period's records under one event (63.4 "Grouped by event"); [event] null for 이벤트 없는 모집. */
export type EventGroup = {
  event: RecruitmentRecord['banner']['event'];
  records: RecruitmentRecord[];
};

/** The records by event, each group where its first record comes. */
export function eventGroups(records: readonly RecruitmentRecord[]): EventGroup[] {
  const groups = new Map<number | null, EventGroup>();
  for (const record of records) {
    const event = record.banner.event ?? null;
    const key = event?.id ?? null;
    const group = groups.get(key);
    if (group) group.records.push(record);
    else groups.set(key, { event, records: [record] });
  }
  return [...groups.values()];
}

/**
 * A record's ★3, one tile per copy in the saved order; New on a student's first copy only (85.3),
 * 초회 on the first copy of this banner's pickup, on every banner kind (spec 11.1).
 */
export function resultTiles(
  record: RecruitmentRecord,
): (Omit<PickTile, 'count'> & { isFirst: boolean })[] {
  const seen = new Set<number>();
  return record.students.map(({ studentId, kind, isNew }) => {
    const first = !seen.has(studentId);
    seen.add(studentId);
    return {
      studentId,
      kind,
      isNew: isNew && first,
      isFirst: first && kind === 'pickup',
    };
  });
}

/**
 * A period's exchanged students in the saved order (plan 12.1), New as stored, 초회 worked out: at
 * most one per student and banner, so a pulled copy in the period's records keeps it, else the
 * student's first exchange carries it.
 */
export function exchangeTiles<T extends { id: number; isNew: boolean }>(
  period: Pick<RecruitmentPeriodRecords, 'records'> & {
    exchanges: { students: readonly T[] };
  },
): (T & { isFirst: boolean })[] {
  const pulled = new Set(
    period.records.flatMap((record) =>
      record.students.filter((each) => each.kind === 'pickup').map((each) => each.studentId),
    ),
  );
  const seen = new Set<number>();
  return period.exchanges.students.map((each) => {
    const first = !seen.has(each.id);
    seen.add(each.id);
    return { ...each, isNew: each.isNew && first, isFirst: first && !pulled.has(each.id) };
  });
}

/** One 천장 교환 card (85.3b): its students, and whether 「천장 교환」 stands on it (alone with none). */
export type ExchangeSpot<T> = { tiles: T[]; button: boolean };

/**
 * Where a period's 천장 교환 cards go (85.3b), by event ID; null is the period's top. A student goes
 * under its `eventId` when that event has a group in the [whole] period, before the search, else to
 * the top. A card hides with its group when the search leaves the group out ([shown]). 「천장
 * 교환」 ([canAdd]) goes on the first card in page order; with none, alone under the only event head
 * when the period has no exchange and one event group, else at the top. In page order.
 */
export function exchangeSpots<T extends { eventId?: number | null }>(
  tiles: readonly T[],
  whole: readonly EventGroup[],
  shown: readonly EventGroup[],
  canAdd: boolean,
): Map<number | null, ExchangeSpot<T>> {
  const events = new Set(whole.flatMap((group) => (group.event ? [group.event.id] : [])));
  const by = new Map<number | null, T[]>();
  for (const tile of tiles) {
    const key = tile.eventId != null && events.has(tile.eventId) ? tile.eventId : null;
    by.set(key, [...(by.get(key) ?? []), tile]);
  }
  const keys = [null, ...shown.flatMap((group) => (group.event ? [group.event.id] : []))];
  const spots = new Map<number | null, ExchangeSpot<T>>();
  for (const key of keys) {
    const some = by.get(key);
    if (some) spots.set(key, { tiles: some, button: false });
  }
  if (!canAdd) return spots;
  const first = spots.values().next().value;
  if (first) first.button = true;
  else {
    const only = tiles.length === 0 && whole.length === 1 ? (whole[0].event?.id ?? null) : null;
    spots.set(only, { tiles: [], button: true });
  }
  return spots;
}

/** The periods with only their matching records; a period with none goes. */
export function filterPeriods(
  periods: RecruitmentPeriodRecords[],
  query: string,
): RecruitmentPeriodRecords[] {
  if (folded(query) === '') return periods;
  return periods
    .map((period) => ({
      ...period,
      records: period.records.filter((record) => bannerMatches(record.banner, query)),
    }))
    .filter((period) => period.records.length > 0);
}

/**
 * A warning as two lines (63.6 "Warnings"): the sentence and what to check, or null. [names]
 * gives a banner's label by ID, null for a banner the screen does not know.
 */
export function warningText(
  warning: RecruitmentWarning,
  {
    scopeLabel,
    startStack,
    names,
  }: {
    scopeLabel: string;
    startStack: number | null;
    names: (bannerId: number) => string | null;
  },
): [string, string | null] {
  const value = warning.value ?? 0;
  const name = warning.bannerId == null ? null : names(warning.bannerId);
  switch (warning.code) {
    case 'endStackRange':
      return [
        `끝 스택은 0에서 ${value} 사이일 거예요.`,
        '픽업이 나온 뒤 남은 모집 수보다 클 수 없어요.',
      ];
    case 'pastCeiling':
      return [
        `픽업은 200번째에 확정이라 ${value}번째일 수 없어요.`,
        '시작 스택이나 모집 수를 확인해 주세요.',
      ];
    case 'endStackNoPickup':
      return [
        `픽업이 안 나왔다면 끝 스택은 ${copulaOf(String(value), '이어야', '여야')} 해요.`,
        null,
      ];
    case 'ceilingMissed':
      return ['200번째에는 픽업이 확정이에요.', '픽업이 나왔다면 학생을 추가해 주세요.'];
    case 'halfFailureWithoutOther':
      return [
        '반천장 실패가 있으려면 픽업이 아닌 ★3이 하나 이상 있어야 해요.',
        '같은 픽업이 두 번 나왔나요?',
      ];
    case 'startStackDiffers':
      return [
        `시작 스택 ${subjectOf(String(startStack ?? 0))} 지난 기록 ${name ?? '배너'}의 끝 스택 ${withOf(String(value))} 달라요.`,
        `이 사이에 ${scopeLabel} 배너에서 기록하지 않은 모집이 있었나요?`,
      ];
    case 'missingRecord':
      return [
        name ? `${name} 기록이 빠져 있어요.` : '기록하지 않은 배너가 있어요.',
        '그 배너에서도 모집했나요?',
      ];
    case 'sameScopeInPeriod':
      return [
        `같은 기간의 ${name ?? '다른 배너'}도 ${scopeLabel}이에요.`,
        '두 배너를 번갈아 뽑았다면 천장 결과는 직접 골라 주세요.',
      ];
    case 'otherScopeEnd': {
      const other =
        scopeLabel === SCOPE_LABELS.regular ? SCOPE_LABELS.special : SCOPE_LABELS.regular;
      return [`끝 스택이 ${other}의 숫자와 같아요.`, '다른 색 숫자를 읽지 않았나요?'];
    }
    case 'exchangesBeyondPoints':
      if (value === 0) return ['기록한 모집이 200회가 안 돼서 아직 교환할 수 없어요.', null];
      return [`모집 포인트로는 ${value}번까지 교환할 수 있어요.`, '빠진 모집 기록이 있나요?'];
  }
}

const MANUAL_REASONS: Record<ManualReason, string> = {
  pickupsBeyondBound: '이 배너에서 픽업이 2번 나와 어느 쪽이 100번째였는지 알 수 없어요.',
  ownChoice: '직접 고른 천장 결과예요.',
  noStartStack: '시작 스택을 적지 않아 계산할 수 없어요.',
  noEndStack: '끝 스택을 적지 않아 계산할 수 없어요.',
  straddlesRule: '2026년 11월 10일에 스택이 생긴 배너예요.',
  noScope: '스택이 없는 배너예요.',
  twoPickups: '픽업 학생이 둘인 배너예요.',
  studentsUnnamed: '학생을 적지 않아 반천장 실패만 적을 수 있어요.',
  settingOff: '천장 결과 자동 계산이 꺼져 있어요.',
};

/** Why a record takes manual tags (63.6 "Manual tags"). */
export function manualReasonText(reason: ManualReason): string {
  return MANUAL_REASONS[reason];
}

// The form (63.5). Number fields are kept as typed text: an empty one counts as 0.

/** One copy of a pulled ★3 (one row per copy); [isNew] is the student's, the same on every copy. */
export type FormStudent = {
  studentId: number;
  kind: StudentKind;
  pityTag: PityTag | null;
  isNew: boolean;
};

export type RecordForm = {
  gemPulls: string;
  ticketPulls: string;
  freePulls: string;
  /** Typed only with [studentsUnnamed] (direction.md 72.2); otherwise the picked copies count. */
  star3Count: string;
  studentsUnnamed: boolean;
  students: FormStudent[];
  startStack: string;
  endStack: string;
  halfFailures: string;
  memo: string;
  ownChoice: boolean;
};

export const MEMO_MAX = 500;

/** The stack rule in the user's words (85.4), shared by the list's 모집 스택 and the form's 스택 bubbles. */
export const STACK_RULE_LINE =
  '모집할 때마다 1씩 쌓이고, 이 배너의 픽업 학생이 나오면 0으로 돌아가요.';

const text = (value: number | null | undefined) => (value == null ? '' : String(value));

/** The form of a saved record, or of a new one with the start stack [prefill]. */
export function formOf(
  record: RecruitmentRecord | null | undefined,
  prefill: StackPrefill,
): RecordForm {
  if (!record) {
    return {
      gemPulls: '',
      ticketPulls: '',
      freePulls: '',
      star3Count: '',
      studentsUnnamed: false,
      students: [],
      startStack: text(prefill.value),
      endStack: '',
      halfFailures: '',
      memo: '',
      ownChoice: false,
    };
  }
  return {
    gemPulls: text(record.gemPulls),
    ticketPulls: text(record.ticketPulls),
    freePulls: text(record.freePulls),
    star3Count: record.studentsUnnamed ? text(record.star3Count) : '',
    studentsUnnamed: record.studentsUnnamed,
    // A tag or count the rule gave stays the rule's (empty), so it follows what is typed; the
    // member's own ones, and the values a 직접 고르기 pin froze, stay as saved.
    // New is one per student: any copy that has it gives it to every copy (old-rule plan 7.3).
    students: record.students.map((student) => ({
      studentId: student.studentId,
      kind: student.kind,
      pityTag:
        student.tagSource === 'manual' || record.ownChoice ? (student.pityTag ?? null) : null,
      isNew: record.students.some((each) => each.studentId === student.studentId && each.isNew),
    })),
    startStack: text(record.startStack ?? prefill.value),
    endStack: text(record.endStack),
    // Typed only with the students unnamed: a named record counts its own (design standard 94.3).
    halfFailures:
      record.studentsUnnamed &&
      (record.ownChoice || record.halfFailures !== (record.derivedHalfFailures ?? 0))
        ? text(record.halfFailures)
        : '',
    memo: record.memo ?? '',
    ownChoice: record.ownChoice,
  };
}

/** Number fields take digits only (63.5), so a negative number cannot be typed. */
export function digitsOnly(value: string): string {
  return value.replace(/[^0-9]/g, '');
}

export const numberOf = (value: string) => (value === '' ? 0 : Number(value));

export type FieldName =
  | 'banner'
  | 'gemPulls'
  | 'ticketPulls'
  | 'freePulls'
  | 'star3Count'
  | 'students'
  | 'startStack'
  | 'endStack';

export type FieldError = { field: FieldName; text: string };

const PULLS_ERROR = '0에서 9999 사이로 적어 주세요.';
const STACK_ERROR = '0에서 199 사이로 적어 주세요.';

/** The errors 저장 shows (63.5 "Validation"), in the form's order; [stack] null: no banner yet. */
export function validate(form: RecordForm, stack: BannerStack | null): FieldError[] {
  if (stack === null) return [{ field: 'banner', text: '배너를 골라 주세요.' }];
  const errors: FieldError[] = [];
  for (const field of ['gemPulls', 'ticketPulls', 'freePulls'] as const) {
    if (numberOf(form[field]) > 9999) errors.push({ field, text: PULLS_ERROR });
  }
  const pulls = numberOf(form.gemPulls) + numberOf(form.ticketPulls) + numberOf(form.freePulls);
  if (form.studentsUnnamed && numberOf(form.star3Count) > pulls) {
    errors.push({ field: 'star3Count', text: '★3 수는 모집 수보다 클 수 없어요.' });
  }
  // Named picks: the server takes no more copies than pulls (plan 6.1).
  if (!form.studentsUnnamed && form.students.length > pulls) {
    errors.push({ field: 'students', text: '고른 ★3 학생은 모집 수보다 많을 수 없어요.' });
  }
  const stacks: FieldName[] =
    stack === 'full' ? ['startStack', 'endStack'] : stack === 'endOnly' ? ['endStack'] : [];
  for (const field of stacks) {
    if (numberOf(form[field as 'startStack' | 'endStack']) > 199) {
      errors.push({ field, text: STACK_ERROR });
    }
  }
  return errors;
}

const optional = (value: string) => (value === '' ? null : Number(value));

/**
 * The `PUT` body. Tags and the 반천장 실패 count go only when the record shows its manual tags
 * ([manual]): sent back unchanged they would be the member's own values once the counts change.
 */
export function requestOf(
  form: RecordForm,
  stack: BannerStack,
  manual: boolean,
  derived: Derived | null = null,
): RecruitmentRecordRequest {
  // Manual: each pickup copy sends the tag the form shows (its own, else the rule's now), so the
  // server counts 반천장 실패 from the same tags as the line (94.3), not from a pin's tag by place.
  const shown = tagsOf(form.students, derived);
  let pickupAt = 0;
  return {
    gemPulls: numberOf(form.gemPulls),
    ticketPulls: numberOf(form.ticketPulls),
    freePulls: numberOf(form.freePulls),
    // The count goes only with the students unnamed; else the server counts them (plan 6.1).
    ...(form.studentsUnnamed ? { star3Count: numberOf(form.star3Count) } : {}),
    studentsUnnamed: form.studentsUnnamed,
    students: form.studentsUnnamed
      ? []
      : form.students.map((student) => ({
          studentId: student.studentId,
          pityTag: !manual ? null : student.kind === 'pickup' ? shown[pickupAt++] : student.pityTag,
          isNew: student.isNew,
        })),
    startStack: stack === 'full' ? optional(form.startStack) : null,
    endStack: stack === 'full' || stack === 'endOnly' ? optional(form.endStack) : null,
    manualHalfFailures: manual && form.studentsUnnamed ? optional(form.halfFailures) : null,
    memo: form.memo === '' ? null : form.memo,
    ownChoice: form.ownChoice,
  };
}

/**
 * The chips again after a banner change: each student is a pickup of the new banner or not, and no
 * tag stays (a tag on a student who is no pickup is refused by the server).
 */
export function rekind(
  students: FormStudent[],
  pickupIds: number[],
  otherPickupIds: number[] = [],
): FormStudent[] {
  return students.map((student) => ({
    studentId: student.studentId,
    kind: kindOf(student.studentId, pickupIds, otherPickupIds),
    pityTag: null,
    isNew: student.isNew,
  }));
}

/**
 * A saved record's form on another banner (plan 4.4): besides the tags [rekind] clears, 직접
 * 고르기 and a 반천장 실패 count typed with 학생은 적지 않기 go, as they were the old banner's.
 */
export function movedForm(form: RecordForm): RecordForm {
  return { ...form, ownChoice: false, halfFailures: '' };
}

/**
 * Back on the saved banner before 저장 (plan 4.4): its result tags, 직접 고르기, 반천장 실패 count
 * and start stack again; pulls, students and memo stay as typed. A saved tag returns to a copy of
 * its student still there, the first copies first.
 */
export function backOnSaved(form: RecordForm, saved: RecordForm): RecordForm {
  const tags = new Map<number, (PityTag | null)[]>();
  for (const each of saved.students) {
    tags.set(each.studentId, [...(tags.get(each.studentId) ?? []), each.pityTag]);
  }
  return {
    ...form,
    students: form.students.map((each) => ({
      ...each,
      pityTag: tags.get(each.studentId)?.shift() ?? null,
    })),
    startStack: saved.startStack,
    halfFailures: saved.halfFailures,
    ownChoice: saved.ownChoice,
  };
}

// The picks (direction.md 72.3; old-rule plan 6, 7.3): one tile per student, its copies grouped.

export type PickTile = { studentId: number; count: number; isNew: boolean; kind: StudentKind };

/** The chosen list: one tile per student, in the order first added. */
export function groupCopies(
  students: readonly Pick<FormStudent, 'studentId' | 'isNew' | 'kind'>[],
): PickTile[] {
  const tiles = new Map<number, PickTile>();
  for (const each of students) {
    const tile = tiles.get(each.studentId);
    if (tile) tile.count++;
    else tiles.set(each.studentId, { ...pick(each), count: 1 });
  }
  return [...tiles.values()];
}

const pick = ({ studentId, isNew, kind }: Pick<FormStudent, 'studentId' | 'isNew' | 'kind'>) => ({
  studentId,
  isNew,
  kind,
});

/** One more copy; a student already picked keeps its New, a new one takes [isNew] (the default). */
export function addCopy(
  students: readonly FormStudent[],
  studentId: number,
  kind: StudentKind,
  isNew: boolean,
): FormStudent[] {
  const known = students.find((each) => each.studentId === studentId);
  return [...students, { studentId, kind, pityTag: null, isNew: known ? known.isNew : isNew }];
}

/** One copy fewer, the last one: the last copy takes the student and its New with it. */
export function removeCopy(students: readonly FormStudent[], studentId: number): FormStudent[] {
  const at = students.map((each) => each.studentId).lastIndexOf(studentId);
  return at < 0 ? [...students] : students.filter((_, index) => index !== at);
}

/** The copy at [from] moved to [to]: a drag (94.1). Its hand-set 반천장 tag and New go with it. */
export function moveCopy(
  students: readonly FormStudent[],
  from: number,
  to: number,
): FormStudent[] {
  const next = [...students];
  const [copy] = next.splice(from, 1);
  next.splice(to, 0, copy);
  return next;
}

/** "★3 n명": the picked copies, or the typed count with the students unnamed (plan 6.1). */
export function star3Of(form: RecordForm): number {
  return form.studentsUnnamed ? numberOf(form.star3Count) : form.students.length;
}

/** 학생은 적지 않기: on prefills the count with the picks; off drops it. The picks stay till save. */
export function switchUnnamed(form: RecordForm, on: boolean): RecordForm {
  return {
    ...form,
    studentsUnnamed: on,
    star3Count: on ? String(form.students.length) : '',
  };
}

/**
 * A saved named record whose stored count differs from its students (plan 6.1, "저장된 수"): that
 * count, while the picked students are as saved; null otherwise.
 */
export function storedCount(
  record: RecruitmentRecord | null | undefined,
  form: RecordForm,
): number | null {
  if (!record || record.studentsUnnamed || form.studentsUnnamed) return null;
  if (record.star3Count === record.students.length) return null;
  // The same students with the same copies, in any order: a drag keeps it (94.1, 2026-12-28).
  const sorted = (ids: number[]) => ids.sort((a, b) => a - b).join(',');
  const same =
    sorted(form.students.map((each) => each.studentId)) ===
    sorted(record.students.map((each) => each.studentId));
  return same ? record.star3Count : null;
}

/**
 * The kept 폼 of each two-폼 student (`linkedStudentId`; a link on one 폼 alone is enough): the one a
 * started banner names (`releasedOn`), else the lower ID. The server keeps records under the same
 * ID (RecruitmentForms), and compares a banner's pickups as it, so a pick of either 폼 is the pickup.
 */
export function keptIdOf(students: readonly Student[]): (studentId: number) => number {
  const byId = new Map(students.map((student) => [student.id, student]));
  const other = new Map<number, Student>();
  for (const student of students) {
    const linked = student.linkedStudentId == null ? undefined : byId.get(student.linkedStudentId);
    if (linked === undefined || linked.id === student.id) continue;
    other.set(student.id, linked);
    if (!other.has(linked.id)) other.set(linked.id, student);
  }
  const released = (student: Student) => student.releasedOn != null;
  return (studentId) => {
    const self = byId.get(studentId);
    const pair = other.get(studentId);
    if (self === undefined || pair === undefined) return studentId;
    if (released(self) === released(pair)) return Math.min(self.id, pair.id);
    return released(self) ? self.id : pair.id;
  };
}

/**
 * One entry per student ([keptIdOf]), carrying the other 폼's name (also costume first) and aliases,
 * so the search finds it by either 폼.
 */
export function oneFormPerStudent(students: readonly Student[]): Student[] {
  const keptId = keptIdOf(students);
  const hidden = new Map<number, Student[]>();
  for (const student of students) {
    const kept = keptId(student.id);
    if (kept !== student.id) hidden.set(kept, [...(hidden.get(kept) ?? []), student]);
  }
  return students
    .filter((student) => keptId(student.id) === student.id)
    .map((student) => {
      const others = hidden.get(student.id);
      if (others === undefined) return student;
      const terms = others.flatMap((other) => {
        const swapped = costumeFirst(other.name);
        const names =
          other.name === student.name ? [] : [other.name, ...(swapped ? [swapped] : [])];
        return [...names, ...other.aliases];
      });
      return { ...student, aliases: [...student.aliases, ...terms] };
    });
}

/** 63.4 row 4: this banner's pickup, another banner's pickup of the same period, or any ★3. */
export function kindOf(
  studentId: number,
  pickupIds: number[],
  otherPickupIds: number[],
): StudentKind {
  if (pickupIds.includes(studentId)) return 'pickup';
  return otherPickupIds.includes(studentId) ? 'otherPickup' : 'other';
}

// The live result (63.6; plan 5.4, 12.7): what the server would make of what is typed now.

export type Live = {
  start: number | null;
  end: number | null;
  pulls: number;
  /** Copies of this banner's pickup student. */
  k: number;
  reason: ManualReason | null;
  derived: Derived | null;
  warnings: RecruitmentWarning[];
};

/** Warnings that look at the member's other records: kept as the server last gave them. */
const ACROSS: RecruitmentWarning['code'][] = [
  'missingRecord',
  'sameScopeInPeriod',
  'otherScopeEnd',
];

/**
 * The server's evaluation of one record (RecruitmentBook.evaluate) on the typed form. [star3Pickups]
 * counts the banner's pickups whose first grade is ★3; [saved] is the record as last saved.
 */
export function liveOf({
  banner,
  star3Pickups,
  form,
  prefill,
  pityAuto,
  saved,
}: {
  banner: RecruitmentBanner;
  star3Pickups: number;
  form: RecordForm;
  prefill: StackPrefill;
  pityAuto: boolean;
  saved: RecruitmentRecord | null | undefined;
}): Live {
  const stack = bannerStack(banner);
  const pulls = numberOf(form.gemPulls) + numberOf(form.ticketPulls) + numberOf(form.freePulls);
  // An empty start stack is stored as the prefill, as the server does (startStackOf).
  const start =
    stack !== 'full'
      ? null
      : form.startStack === ''
        ? (prefill.value ?? null)
        : Number(form.startStack);
  const end = stack === 'full' || stack === 'endOnly' ? optional(form.endStack) : null;
  const students = form.studentsUnnamed ? [] : form.students;
  const k = students.filter((student) => student.kind === 'pickup').length;
  // The old rule (RecruitmentBook.oldRule): no stack, nothing manual, every pulled pickup 그냥 나옴.
  if (stack === 'before') {
    const derived: Derived = { tags: Array(k).fill('natural'), halfFailures: 0 };
    return { start, end, pulls, k, reason: null, derived, warnings: [] };
  }
  const base: ManualReason | null =
    // Straddling before no scope, as the server's era comes first (a no-scope banner too).
    Date.parse(banner.startsAt) < STACK_START
      ? 'straddlesRule'
      : stack === 'none'
        ? 'noScope'
        : star3Pickups > 1
          ? 'twoPickups'
          : form.studentsUnnamed
            ? 'studentsUnnamed'
            : start === null
              ? 'noStartStack'
              : end === null
                ? 'noEndStack'
                : null;
  const derived =
    base === null && start !== null && end !== null ? derive(start, pulls, end, k) : null;
  // shortcut: a saved own choice stays manual here until saved, though the server drops own tags
  // that now equal the rule (its echo check) and may read the record as auto again.
  // The member's own values, as the server's ownValues: a pin or a tag on a pickup (a typed count
  // comes only with the students unnamed, which is manual anyway).
  const own =
    form.ownChoice ||
    saved?.manualReason === 'ownChoice' ||
    students.some((student) => student.kind === 'pickup' && student.pityTag !== null);
  const reason: ManualReason | null =
    base ??
    (derived === null ? 'pickupsBeyondBound' : !pityAuto ? 'settingOff' : own ? 'ownChoice' : null);

  const warnings: RecruitmentWarning[] = [];
  if (
    stack === 'full' &&
    star3Pickups === 1 &&
    !form.studentsUnnamed &&
    start !== null &&
    end !== null
  ) {
    const counted =
      reason === null ? null : countedHalfFailures(start, pulls, end, tagsOf(students, derived));
    warnings.push(...pityWarnings(start, pulls, end, k, students.length - k, counted));
  }
  const typed = stack === 'full' && form.startStack !== '' && start !== prefill.value;
  if (typed && prefill.value != null && prefill.fromBannerId != null) {
    warnings.push({
      code: 'startStackDiffers',
      bannerId: prefill.fromBannerId,
      value: prefill.value,
    });
  }
  for (const warning of saved?.warnings ?? []) {
    if (!ACROSS.includes(warning.code)) continue;
    // The other scope's number matched the end stack as saved; it says nothing of a new one.
    if (warning.code === 'otherScopeEnd' && warning.value !== end) continue;
    warnings.push(warning);
  }
  return { start, end, pulls, k, reason, derived, warnings };
}

/** Each copy of the pickup's tag as a manual record shows it: the member's, else the rule's. */
function tagsOf(students: readonly FormStudent[], derived: Derived | null): (PityTag | null)[] {
  return students
    .filter((student) => student.kind === 'pickup')
    .map((student, index) => student.pityTag ?? derived?.tags[index] ?? null);
}

/** The parts of a manual named record's count (design standard 94.3), for its line. */
export function liveCountedParts(live: Live, form: RecordForm): CountedParts {
  return countedParts(live.start, live.pulls, live.end, tagsOf(form.students, live.derived));
}

/**
 * The 반천장 실패 count now: the rule's when auto; when manual, counted from the tags with the
 * students named (design standard 94.3), else the member's typed count or the rule's.
 */
export function liveHalfFailures(live: Live, form: RecordForm): number {
  if (live.reason === null) return live.derived?.halfFailures ?? 0;
  if (form.studentsUnnamed) {
    return form.halfFailures !== ''
      ? numberOf(form.halfFailures)
      : (live.derived?.halfFailures ?? 0);
  }
  return countedHalfFailures(live.start, live.pulls, live.end, tagsOf(form.students, live.derived));
}

/** The result tags of the typed form (63.4 row 5): own tags when manual, the rule's otherwise. */
export function liveTags(live: Live, form: RecordForm): ResultTag[] {
  if (form.studentsUnnamed) {
    const failures = liveHalfFailures(live, form);
    return failures > 0 ? [{ kind: 'halfFail', text: `반천장 실패 ${failures}` }] : [];
  }
  const pickups = form.students.filter((student) => student.kind === 'pickup');
  const tags: ResultTag[] = pickups.flatMap((student, index) => {
    const tag =
      (live.reason !== null ? student.pityTag : null) ?? live.derived?.tags[index] ?? null;
    return tag ? [TAG_TEXT[tag]] : [];
  });
  if (pickups.length === 0) tags.push({ kind: 'noPickup', text: '픽업 못 얻음' });
  const failures = liveHalfFailures(live, form);
  if (failures > 0) tags.push({ kind: 'halfFail', text: `반천장 실패 ${failures}` });
  return tags;
}

const topicOf = (word: string) => copulaOf(word, '은', '는');
const CROSSED = '픽업이 아닌 ★3이 나와 반천장 실패 1이에요.';

/**
 * 63.6 "Auto result": one plain sentence of how the rule read the pulls, [name] being the pickup
 * student's. Null when the result is manual.
 */
export function resultSentence(live: Live, name: string): string | null {
  const { start: s, end: e, pulls: n, k, derived } = live;
  if (live.reason !== null || derived === null || s === null || e === null) return null;
  const HALF = 100;
  if (k === 0) {
    const head = `스택 ${s}에서 ${n}번 모집하는 동안 픽업이 나오지 않아 끝 스택이 ${copulaOf(String(s + n), '이에요', '예요')}.`;
    return derived.halfFailures > 0
      ? `${head} ${HALF - s}번째 모집이 100번째였고 ${CROSSED}`
      : head;
  }
  const i = n - e;
  // An end stack past the pulls left after the pickups: the warning says so; no sentence.
  if (i < k) return null;
  const c = s + i;
  let head: string;
  if (k >= 2) {
    head = `스택 ${s}에서 픽업이 ${k}번 나왔고, 그 사이 스택이 100에 닿지 않아 모두 그냥 나옴이에요. 마지막 픽업 뒤`;
  } else {
    const tag = derived.tags[0];
    if (s < HALF && HALF < c) {
      head = `스택 ${s}에서 ${HALF - s}번째 모집이 100번째였고 ${CROSSED} ${topicOf(name)} ${i}번째(스택 ${c})에 ${tag === 'ceiling' ? '천장으로 ' : ''}나왔어요.`;
    } else if (tag === 'half') {
      head = `스택 ${s}에서 ${i}번째 모집이 100번째였고, 그때 ${subjectOf(name)} 나왔어요.`;
    } else if (tag === 'ceiling') {
      head = `스택 ${s}에서 ${i}번째 모집이 200번째였고, 그때 ${subjectOf(name)} 천장으로 나왔어요.`;
    } else {
      head = `스택 ${s}에서 ${i}번째 모집(스택 ${c})에 ${subjectOf(name)} 나왔어요.`;
    }
  }
  const tail = `남은 ${e}번으로 끝 스택 ${withOf(String(e))} 맞아요.`;
  const sentence = `${head} ${tail}`;
  return e >= HALF
    ? `${sentence} 남은 모집의 100번째에 픽업이 아닌 ★3이 나와 반천장 실패가 1 늘어요.`
    : sentence;
}
