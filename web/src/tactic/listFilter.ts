import type { ArmorType, Content, Difficulty, Terrain, Visibility } from '../api';
import type { ListEntry } from '../components/BackLink';
import { ARMOR_TYPE_LABELS, CONTENT_LABELS, DIFFICULTY_LABELS, TERRAIN_LABELS } from '../labels';
import { VISIBILITIES, visibilityName } from './visibility';

// The public list's conditions (plan step 11, sections 4 and 5; direction.md 5.9) and the address
// that holds them. The address uses the API's names and forms, so the list's query is the
// address's own: a link hands on the same result.

export type GradeMatch = 'atMost' | 'exact' | 'atLeast';

/**
 * What differs between the two screens with the filter (direction.md 41): the address, the sort
 * codes and their default, and the one condition each has of its own (the list's "좋아요한 택틱", My
 * tactics' 공개 범위).
 */
export type ListScreen = {
  path: string;
  sorts: Readonly<Record<string, string>>;
  defaultSort: string;
  liked: boolean;
  visibility: boolean;
};

export const LIST_SCREEN: ListScreen = {
  path: '/tactics',
  sorts: { recent: '최신 공개순', likes: '좋아요순' },
  defaultSort: 'recent',
  liked: true,
  visibility: false,
};

export const MINE_SCREEN: ListScreen = {
  path: '/me/tactics',
  sorts: { created: '최근 작성순', likes: '좋아요순' },
  defaultSort: 'created',
  liked: false,
  visibility: true,
};

/**
 * The entry state of a read screen opened from the tactic list's cards: its "‹ 택틱 목록" opens
 * the list with the same conditions at the same scroll place (direction.md 5.10c).
 */
export function fromList({ key, search }: ListEntry): { fromList: ListEntry } {
  return { fromList: { key, search } };
}

/** The tactic list entry in the entry's [state], or null when it was not opened from there. */
export function listEntry(state: unknown): ListEntry | null {
  return (state as { fromList?: ListEntry } | null)?.fromList ?? null;
}

/** A student of `include` or `assist`, with the grade that the tactic must meet, or none. */
export type StudentPick = { id: number; grade: number | null };

export type ListFilter = {
  boss: string | null;
  content: Content | null;
  difficulty: Difficulty | null;
  terrain: Terrain | null;
  /** Any of them, in the toggles' order, once each (direction.md 40.6); empty is every type. */
  armorTypes: ArmorType[];
  include: StudentPick[];
  exclude: number[];
  assist: StudentPick | null;
  gradeMatch: GradeMatch;
  minParties: number | null;
  maxParties: number | null;
  /** The tactics a member liked only (direction.md 5.9 "좋아요한 택틱 filter", spec 8 `liked=true`). */
  liked: boolean;
  /** My tactics' 공개 범위 (direction.md 41); null is every tactic. */
  visibility: Visibility | null;
  /** One of the screen's sort codes. */
  sort: string;
};

export const EMPTY_FILTER: ListFilter = {
  boss: null,
  content: null,
  difficulty: null,
  terrain: null,
  armorTypes: [],
  include: [],
  exclude: [],
  assist: null,
  gradeMatch: 'atMost',
  minParties: null,
  maxParties: null,
  liked: false,
  visibility: null,
  sort: LIST_SCREEN.defaultSort,
};

/** The server's limits on the students of one list (plan 4). */
export const INCLUDE_LIMIT = 10;
export const EXCLUDE_LIMIT = 20;
/** Parties with a student: 1 to 20 (plan 4). */
export const PARTY_COUNTS = Array.from({ length: 20 }, (_, at) => at + 1);

/** "5성", "전무 2" (direction.md 5.9). */
export function gradeLabel(grade: number): string {
  return grade <= 5 ? `${grade}성` : `전무 ${grade - 5}`;
}

export const GRADE_MATCH_LABELS: Record<GradeMatch, string> = {
  atMost: '이하',
  exact: '정확히',
  atLeast: '이상',
};

/**
 * The names the address may carry for the list, the page among them; others are not sent. The
 * server tag and the season were conditions once (spec v1.25): an old link's are left out.
 */
const KNOWN = new Set([
  'boss',
  'content',
  'terrain',
  'armorType',
  'difficulty',
  'include',
  'exclude',
  'assist',
  'gradeMatch',
  'minParties',
  'maxParties',
  'sort',
  'page',
]);

const ID = /^[1-9][0-9]{0,8}$/;
const STUDENT = /^([1-9][0-9]{0,8})(?::([1-9]))?$/;

function oneOf<T extends string>(labels: Record<T, string>, value: string | null): T | null {
  return value !== null && Object.hasOwn(labels, value) ? (value as T) : null;
}

function studentPick(value: string | null): StudentPick | null {
  const match = value === null ? null : STUDENT.exec(value);
  if (!match) return null;
  return { id: Number(match[1]), grade: match[2] === undefined ? null : Number(match[2]) };
}

function partyCount(value: string | null): number | null {
  if (value === null || !ID.test(value)) return null;
  const count = Number(value);
  return count <= 20 ? count : null;
}

/**
 * The conditions of an address, as far as the panel can draw them: a value it cannot read is left
 * out, and so is the second of a student given twice. The list still asks with the address as it
 * is ([listQuery]), so the server says which address it cannot take (`invalidFilter`). The liked
 * filter is a [member]'s: anyone else's address keeps it, and nothing reads it.
 */
export function parseFilter(search: string, member = false, screen = LIST_SCREEN): ListFilter {
  const query = new URLSearchParams(search);
  const include: StudentPick[] = [];
  for (const value of query.getAll('include')) {
    const pick = studentPick(value);
    if (pick && include.length < INCLUDE_LIMIT && !include.some((each) => each.id === pick.id)) {
      include.push(pick);
    }
  }
  const exclude: number[] = [];
  for (const value of query.getAll('exclude')) {
    if (!ID.test(value)) continue;
    const id = Number(value);
    if (
      exclude.length < EXCLUDE_LIMIT &&
      !exclude.includes(id) &&
      !include.some((each) => each.id === id)
    ) {
      exclude.push(id);
    }
  }
  const assist = studentPick(query.get('assist'));
  const boss = query.get('boss');
  return {
    boss: boss === null || boss === '' ? null : boss,
    content: oneOf(CONTENT_LABELS, query.get('content')),
    difficulty: oneOf(DIFFICULTY_LABELS, query.get('difficulty')),
    terrain: oneOf(TERRAIN_LABELS, query.get('terrain')),
    armorTypes: armorTypesOf(query.getAll('armorType')),
    include,
    exclude,
    assist: assist && !exclude.includes(assist.id) ? assist : null,
    gradeMatch: oneOf(GRADE_MATCH_LABELS, query.get('gradeMatch')) ?? 'atMost',
    minParties: partyCount(query.get('minParties')),
    maxParties: partyCount(query.get('maxParties')),
    liked: screen.liked && member && query.get('liked') === 'true',
    visibility: screen.visibility
      ? (VISIBILITIES.find((each) => each.value === query.get('visibility'))?.value ?? null)
      : null,
    sort: oneOf(screen.sorts, query.get('sort')) ?? screen.defaultSort,
  };
}

/** The known types among [values], in the toggles' order, once each. */
export function armorTypesOf(values: string[]): ArmorType[] {
  return (Object.keys(ARMOR_TYPE_LABELS) as ArmorType[]).filter((type) => values.includes(type));
}

const pickValue = (pick: StudentPick) =>
  pick.grade === null ? String(pick.id) : `${pick.id}:${pick.grade}`;

/**
 * The address of [filter] on [page], without "?": the API's names, in one order, and nothing for
 * a default (no grade rule but "이하", the newest first, the first page), so the plain list is
 * `/tactics`.
 */
export function filterQuery(filter: ListFilter, page = 1, screen = LIST_SCREEN): string {
  const query = new URLSearchParams();
  const put = (name: string, value: string | number | null) => {
    if (value !== null) query.append(name, String(value));
  };
  put('boss', filter.boss);
  put('content', filter.content);
  put('terrain', filter.terrain);
  for (const type of filter.armorTypes) put('armorType', type);
  put('difficulty', filter.difficulty);
  for (const pick of filter.include) put('include', pickValue(pick));
  for (const id of filter.exclude) put('exclude', id);
  if (filter.assist) put('assist', pickValue(filter.assist));
  if (filter.gradeMatch !== 'atMost') put('gradeMatch', filter.gradeMatch);
  put('minParties', filter.minParties);
  put('maxParties', filter.maxParties);
  if (filter.liked) put('liked', 'true');
  put('visibility', filter.visibility);
  if (filter.sort !== screen.defaultSort) put('sort', filter.sort);
  if (page !== 1) put('page', page);
  return query.toString();
}

/**
 * What the list asks the server with: the address's own conditions, as they are written, with the
 * page of the screen. Names the list does not know (a tracking value of a link) are not sent, and
 * `liked` goes only for a [member] (the server answers anyone else 401, spec 8).
 */
export function listQuery(
  search: string,
  page: number,
  member = false,
  screen = LIST_SCREEN,
): string {
  const query = new URLSearchParams();
  for (const [name, value] of new URLSearchParams(search)) {
    const known =
      KNOWN.has(name) ||
      (name === 'liked' && screen.liked && member) ||
      (name === 'visibility' && screen.visibility);
    if (!known || name === 'page') continue;
    query.append(name, value);
  }
  if (page !== 1) query.set('page', String(page));
  return query.toString();
}

/** A page number as the screen writes one: digits from 1, small enough for the server's Int. */
const PAGE_NUMBER = /^[1-9][0-9]{0,8}$/;

/** The page the address asks for: 1 without `page`, null when it is not a page number. */
export function askedPage(search: string): number | null {
  const value = new URLSearchParams(search).get('page');
  if (value === null) return 1;
  return PAGE_NUMBER.test(value) ? Number(value) : null;
}

/** The conditions taken away, the order kept (direction.md 5.9 "조건 모두 지우기"). */
export function clearConditions(filter: ListFilter): ListFilter {
  return { ...EMPTY_FILTER, sort: filter.sort };
}

/** Whether the liked filter is the one condition (its own empty lines, direction.md 5.9). */
export function onlyLiked(filter: ListFilter): boolean {
  return (
    filter.liked &&
    conditionCount({ ...filter, liked: false }) === 0 &&
    filter.gradeMatch === 'atMost'
  );
}

/** Whether "조건 모두 지우기" has something to take away. */
export function hasConditions(filter: ListFilter): boolean {
  return conditionCount(filter) > 0 || filter.gradeMatch !== 'atMost';
}

/**
 * One party bound picked: a lowest above the highest takes the highest along, a highest under the
 * lowest the lowest, so the two never make the server's 400 (direction.md 5.9).
 */
export function withParties(
  filter: ListFilter,
  bound: 'min' | 'max',
  value: number | null,
): ListFilter {
  if (bound === 'min') {
    const max = value !== null && filter.maxParties !== null && value > filter.maxParties;
    return { ...filter, minParties: value, maxParties: max ? value : filter.maxParties };
  }
  const min = value !== null && filter.minParties !== null && value < filter.minParties;
  return { ...filter, maxParties: value, minParties: min ? value : filter.minParties };
}

/** The three rows of students, each with its own picker. */
export type PickKind = 'include' | 'exclude' | 'assist';

/** Whether the student is picked in that row. */
export function isPicked(filter: ListFilter, kind: PickKind, id: number): boolean {
  if (kind === 'include') return filter.include.some((each) => each.id === id);
  if (kind === 'exclude') return filter.exclude.includes(id);
  return filter.assist?.id === id;
}

/**
 * Why the student cannot be picked in that row's picker, or undefined (direction.md 5.9 "학생
 * 고르기 창"): the server refuses a student both left out and wanted, and more than the limit.
 * A picked one is never off, so it can be taken out again.
 */
export function pickOff(filter: ListFilter, kind: PickKind, id: number): string | undefined {
  if (isPicked(filter, kind, id)) return undefined;
  if (kind === 'exclude') {
    if (filter.include.some((each) => each.id === id)) return '포함 학생에 있습니다.';
    if (filter.assist?.id === id) return '조력자로 골랐습니다.';
    if (filter.exclude.length >= EXCLUDE_LIMIT) return `${EXCLUDE_LIMIT}명까지 고를 수 있습니다.`;
    return undefined;
  }
  if (filter.exclude.includes(id)) return '제외 학생에 있습니다.';
  if (kind === 'include' && filter.include.length >= INCLUDE_LIMIT) {
    return `${INCLUDE_LIMIT}명까지 고를 수 있습니다.`;
  }
  return undefined;
}

/**
 * A press of the student in that row's picker: in and out again for the two lists, and for the
 * assist the one picked, another in its place, or the same one out again, as the other rows
 * (direction.md 5.9). An off student changes nothing.
 */
export function togglePick(filter: ListFilter, kind: PickKind, id: number): ListFilter {
  if (pickOff(filter, kind, id) !== undefined) return filter;
  if (kind === 'include') {
    return isPicked(filter, kind, id)
      ? { ...filter, include: filter.include.filter((each) => each.id !== id) }
      : { ...filter, include: [...filter.include, { id, grade: null }] };
  }
  if (kind === 'exclude') {
    return isPicked(filter, kind, id)
      ? { ...filter, exclude: filter.exclude.filter((each) => each !== id) }
      : { ...filter, exclude: [...filter.exclude, id] };
  }
  return isPicked(filter, kind, id)
    ? { ...filter, assist: null }
    : { ...filter, assist: { id, grade: null } };
}

/** The student taken out of that row (its pill's "×"). */
export function withoutPick(filter: ListFilter, kind: PickKind, id: number): ListFilter {
  if (kind === 'include') {
    return { ...filter, include: filter.include.filter((each) => each.id !== id) };
  }
  if (kind === 'exclude')
    return { ...filter, exclude: filter.exclude.filter((each) => each !== id) };
  return filter.assist?.id === id ? { ...filter, assist: null } : filter;
}

/** A grade picked in a pill of `include` or `assist`. */
export function withGrade(
  filter: ListFilter,
  kind: 'include' | 'assist',
  id: number,
  grade: number | null,
): ListFilter {
  if (kind === 'assist') {
    return filter.assist?.id === id ? { ...filter, assist: { id, grade } } : filter;
  }
  return {
    ...filter,
    include: filter.include.map((each) => (each.id === id ? { id, grade } : each)),
  };
}

/** The names a chip of a condition needs. */
export type ConditionNames = {
  boss: (key: string) => string;
  student: (id: number) => string;
};

/** A picked condition as the folded panel lists it on a phone, and the filter without it. */
export type ConditionChip = { key: string; text: string; without: ListFilter };

function gradeText(pick: StudentPick, match: GradeMatch): string {
  if (pick.grade === null) return '';
  const label = gradeLabel(pick.grade);
  return match === 'exact' ? ` ${label}` : ` ${label} ${GRADE_MATCH_LABELS[match]}`;
}

function partiesText(min: number | null, max: number | null): string {
  if (min !== null && max !== null) return min === max ? `파티 ${min}개` : `파티 ${min}~${max}개`;
  if (min !== null) return `파티 ${min}개 이상`;
  return `파티 ${max}개 이하`;
}

/**
 * The picked conditions, in the panel's order (direction.md 5.9 "폰"): "시로코 5성 이하", "미카
 * 제외". The grade rule is in the students' words, not a chip of its own.
 */
export function conditionChips(filter: ListFilter, names: ConditionNames): ConditionChip[] {
  const chips: ConditionChip[] = [];
  const add = (key: string, text: string, without: Partial<ListFilter>) =>
    chips.push({ key, text, without: { ...filter, ...without } });
  if (filter.boss !== null) add('boss', names.boss(filter.boss), { boss: null });
  if (filter.content !== null) add('content', CONTENT_LABELS[filter.content], { content: null });
  if (filter.difficulty !== null) {
    add('difficulty', DIFFICULTY_LABELS[filter.difficulty], { difficulty: null });
  }
  if (filter.terrain !== null) add('terrain', TERRAIN_LABELS[filter.terrain], { terrain: null });
  // Several armors are one condition, one chip: "경장·중장" (40.6, 64.3).
  if (filter.armorTypes.length > 0) {
    add('armorType', filter.armorTypes.map((type) => ARMOR_TYPE_LABELS[type]).join('·'), {
      armorTypes: [],
    });
  }
  if (filter.liked) add('liked', '좋아요한 택틱', { liked: false });
  if (filter.visibility !== null) {
    add('visibility', visibilityName(filter.visibility), { visibility: null });
  }
  for (const pick of filter.include) {
    chips.push({
      key: `include-${pick.id}`,
      text: `${names.student(pick.id)}${gradeText(pick, filter.gradeMatch)}`,
      without: withoutPick(filter, 'include', pick.id),
    });
  }
  for (const id of filter.exclude) {
    chips.push({
      key: `exclude-${id}`,
      text: `${names.student(id)} 제외`,
      without: withoutPick(filter, 'exclude', id),
    });
  }
  if (filter.assist) {
    add(
      'assist',
      `${names.student(filter.assist.id)} 조력자${gradeText(filter.assist, filter.gradeMatch)}`,
      { assist: null },
    );
  }
  if (filter.minParties !== null || filter.maxParties !== null) {
    add('parties', partiesText(filter.minParties, filter.maxParties), {
      minParties: null,
      maxParties: null,
    });
  }
  return chips;
}

/** How many conditions are picked: the phone's "조건 고르기 · 8개 고름". */
export function conditionCount(filter: ListFilter): number {
  const names: ConditionNames = { boss: String, student: String };
  return conditionChips(filter, names).length;
}

/**
 * The detailed rows with a value of their own, for the fold's "상세 조건 · n개 고름" (direction.md
 * 5.9 "Detail fold"): each of 포함 학생, 제외 학생 and 조력자 with a student, 등급 맞추기 other than
 * 이하, and 파티 수 with a bound.
 */
export function detailCount(filter: ListFilter): number {
  return [
    filter.include.length > 0,
    filter.exclude.length > 0,
    filter.assist !== null,
    filter.gradeMatch !== 'atMost',
    filter.minParties !== null || filter.maxParties !== null,
  ].filter(Boolean).length;
}

/**
 * The detailed conditions alone, as the address writes them: two addresses with the same detailed
 * conditions give the same text, whatever their page, order or first group.
 */
export function detailQuery(filter: ListFilter): string {
  return filterQuery({
    ...EMPTY_FILTER,
    include: filter.include,
    exclude: filter.exclude,
    assist: filter.assist,
    gradeMatch: filter.gradeMatch,
    minParties: filter.minParties,
    maxParties: filter.maxParties,
  });
}
