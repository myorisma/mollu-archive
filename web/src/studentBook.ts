import type { Student, Terrain } from './api';
import {
  ATTACK_TYPES,
  CLASSES,
  DEFENSE_TYPES,
  POSITIONS,
  TACTIC_ROLES,
} from './components/mystudents/StudentFilters';
import { TERRAIN_LABELS } from './labels';
import {
  EMPTY_FILTER,
  filterCount,
  filterStudents,
  SORT_LABELS,
  type SortOrder,
  type StudentFilter,
  sortStudents,
} from './myStudents';

// 학생부 (spec 7 "학생부"; Step 12 plan 5.1 and A2.1; direction.md 68.1): 내 학생's filters and
// sorts without what is about the member, the four groups of the redo after 역할, with the filters
// and the order kept in the address.

/** A terrain aptitude, SS to D (Step 12 plan A6.1: `ss` … `d`). */
export type Rank = 'ss' | 's' | 'a' | 'b' | 'c' | 'd';

/** 획득 유형 (spec 6.2 `recruit_kind`). */
export type RecruitKind = 'regular' | 'limited' | 'fes' | 'welfare' | 'archive';

/**
 * shortcut: the list fields of Step 12 plan A6.1 until the generated `StudentResponse` has them
 * (PR S4); replace with `Student` from `api.ts` then. Each is null until the import has it.
 */
export type BookStudent = Student & {
  /** SchaleDB `School` code. */
  school?: string | null;
  weaponType?: string | null;
  terrain?: Record<Terrain, Rank> | null;
  recruitKind?: RecruitKind | null;
};

/** The redo's groups (A2.1 item 3): none pressed in a group is every value; AND across groups. */
export type BookFilter = StudentFilter & {
  schools: readonly string[];
  weaponTypes: readonly string[];
  /** One terrain at a time. */
  terrain: Terrain | null;
  ranks: readonly Rank[];
  recruitKinds: readonly RecruitKind[];
};

export const EMPTY_BOOK: BookFilter = {
  ...EMPTY_FILTER,
  schools: [],
  weaponTypes: [],
  terrain: null,
  ranks: [],
  recruitKinds: [],
};

/** 그 외: every school not named before it (ETC and the schools with one or two students). */
export const OTHER_SCHOOL = 'ETC';

/** The 학교 group (68.1, the mock `book-filters`): SchaleDB codes and short names, in order. */
export const SCHOOLS: readonly { value: string; label: string }[] = [
  { value: 'Abydos', label: '아비도스' },
  { value: 'Gehenna', label: '게헨나' },
  { value: 'Millennium', label: '밀레니엄' },
  { value: 'Trinity', label: '트리니티' },
  { value: 'Hyakkiyako', label: '백귀야행' },
  { value: 'Shanhaijing', label: '산해경' },
  { value: 'RedWinter', label: '붉은겨울' },
  { value: 'Valkyrie', label: '발키리' },
  { value: 'SRT', label: 'SRT' },
  { value: 'Arius', label: '아리우스' },
  { value: 'Highlander', label: '하이랜더' },
  { value: 'WildHunt', label: '와일드헌트' },
  { value: 'Tokiwadai', label: '토키와다이 중학교' },
  { value: OTHER_SCHOOL, label: '그 외' },
];

/** 무기 종류 (68.1): drawn in English, the Korean for screen readers. */
export const WEAPON_TYPES: readonly { value: string; ko: string }[] = [
  { value: 'SG', ko: '샷건' },
  { value: 'SMG', ko: '기관단총' },
  { value: 'AR', ko: '돌격소총' },
  { value: 'HG', ko: '권총' },
  { value: 'RL', ko: '로켓런처' },
  { value: 'SR', ko: '저격소총' },
  { value: 'GL', ko: '유탄발사기' },
  { value: 'MG', ko: '기관총' },
  { value: 'MT', ko: '박격포' },
  { value: 'RG', ko: '레일건' },
  { value: 'FT', ko: '화염방사기' },
];

export const TERRAINS: readonly Terrain[] = ['street', 'outdoor', 'indoor'];
export const RANKS: readonly Rank[] = ['ss', 's', 'a', 'b', 'c', 'd'];

export const RECRUIT_KINDS: readonly { value: RecruitKind; label: string }[] = [
  { value: 'regular', label: '통상' },
  { value: 'limited', label: '한정' },
  { value: 'fes', label: '페스' },
  { value: 'welfare', label: '배포' },
  { value: 'archive', label: '아카이브' },
];

/** "SS", "S" … as the plate draws them. */
export const rankLabel = (rank: Rank) => rank.toUpperCase();

/** 최신순 and 이름순: ★순 and 모집순 read the member's own values (68.1). */
export const BOOK_ORDERS: readonly SortOrder[] = ['latest', 'name'];

const NO_ONE = new Map<number, never>();
const NAMED_SCHOOLS = new Set(SCHOOLS.map((each) => each.value).filter((v) => v !== OTHER_SCHOOL));

/** A missing value matches no pressed value of its group. */
const inGroup = <T>(values: readonly T[], value: T | null | undefined) =>
  values.length === 0 || (value != null && values.includes(value));

const schoolValue = (school: string | null | undefined) =>
  school == null ? null : NAMED_SCHOOLS.has(school) ? school : OTHER_SCHOOL;

/**
 * 지형 적성 (A2.1): a terrain and ranks, one of those ranks there; a terrain alone, S or better
 * there; ranks alone, one of them on any terrain.
 */
function terrainMatches(student: BookStudent, terrain: Terrain | null, ranks: readonly Rank[]) {
  if (terrain === null && ranks.length === 0) return true;
  const aptitude = student.terrain;
  if (!aptitude) return false;
  if (terrain === null) return TERRAINS.some((each) => ranks.includes(aptitude[each]));
  const wanted: readonly Rank[] = ranks.length > 0 ? ranks : ['ss', 's'];
  return wanted.includes(aptitude[terrain]);
}

/** The students that match [filter]; nobody is owned here, so no 보유 group. */
export function filterBook<S extends BookStudent>(students: readonly S[], filter: BookFilter): S[] {
  return filterStudents(students, NO_ONE, filter).filter(
    (student: BookStudent) =>
      inGroup(filter.schools, schoolValue(student.school)) &&
      inGroup(filter.weaponTypes, student.weaponType) &&
      inGroup(filter.recruitKinds, student.recruitKind) &&
      terrainMatches(student, filter.terrain, filter.ranks),
  ) as S[];
}

/** How many groups are set, for the button's badge; 지형 적성 is one group. */
export function bookFilterCount(filter: BookFilter): number {
  const more = [filter.schools, filter.weaponTypes, filter.recruitKinds];
  return (
    filterCount(filter, false) +
    more.filter((group) => group.length > 0).length +
    (filter.terrain !== null || filter.ranks.length > 0 ? 1 : 0)
  );
}

/** The muted line under 지형 적성 that says what applies (68.1): "야외에서 SS·S". */
export function terrainNote(terrain: Terrain | null, ranks: readonly Rank[]): string {
  const pressed = RANKS.filter((rank) => ranks.includes(rank))
    .map(rankLabel)
    .join('·');
  if (terrain !== null) return `${TERRAIN_LABELS[terrain]}에서 ${pressed || 'S 이상'}`;
  if (pressed !== '') return `어느 지형이든 ${pressed}`;
  return '지형을 고르면 그 지형의 적성으로 거릅니다.';
}

const upcoming = (student: Student) => !student.releasedGlobal;

/**
 * [students] in [order] (68.1): 최신순 puts the 예정 students (not out in Korea) first, the newest
 * id first (the data has no Japanese release date), then the rest by 출시일 as 내 학생; 이름순 is
 * 내 학생's.
 */
export function sortBook<S extends Student>(students: readonly S[], order: SortOrder): S[] {
  if (order !== 'latest') return sortStudents(students, NO_ONE, order, false) as S[];
  const first = students.filter(upcoming).toSorted((a, b) => b.id - a.id);
  const rest = students.filter((student) => !upcoming(student));
  return [...first, ...(sortStudents(rest, NO_ONE, order, false) as S[])];
}

/** The result count, "284명 최신순" (68.1). */
export function bookCountLine(
  shown: readonly Student[],
  order: SortOrder,
): { count: string; detail: string } {
  return { count: `${shown.length}명`, detail: SORT_LABELS[order] };
}

/** Each group's name in the address and its values in the plate's order. */
const GROUPS = [
  ['class', 'roles', CLASSES.map((each) => each.value)],
  ['attackType', 'attackTypes', ATTACK_TYPES],
  ['defenseType', 'defenseTypes', DEFENSE_TYPES],
  ['position', 'positions', POSITIONS.map((each) => each.value)],
  ['role', 'tacticRoles', TACTIC_ROLES],
  ['school', 'schools', SCHOOLS.map((each) => each.value)],
  ['weapon', 'weaponTypes', WEAPON_TYPES.map((each) => each.value)],
  ['terrain', 'terrain', TERRAINS],
  ['rank', 'ranks', RANKS],
  ['kind', 'recruitKinds', RECRUIT_KINDS.map((each) => each.value)],
] as const satisfies readonly (readonly [string, keyof BookFilter, readonly string[]])[];

/**
 * The address of [filter] and [order], without "?": nothing for no filter and the default order,
 * so the plain page is `/students`.
 */
export function bookQuery(filter: BookFilter, order: SortOrder, defaultOrder: SortOrder): string {
  const query = new URLSearchParams();
  if (filter.query !== '') query.set('q', filter.query);
  if (order !== defaultOrder) query.set('sort', order);
  for (const [key, field, values] of GROUPS) {
    const set = [filter[field] ?? []].flat() as readonly string[];
    for (const value of values) if (set.includes(value)) query.append(key, value);
  }
  return query.toString();
}

/** The filter and order of an address; what it does not know is left out. */
export function parseBook(
  search: string,
  defaultOrder: SortOrder,
): { filter: BookFilter; order: SortOrder } {
  const query = new URLSearchParams(search);
  const filter: Record<string, unknown> = { ...EMPTY_BOOK, query: query.get('q') ?? '' };
  for (const [key, field, values] of GROUPS) {
    const asked = query.getAll(key);
    filter[field] = values.filter((value) => asked.includes(value));
  }
  // One terrain at a time: the first the address names.
  filter.terrain = TERRAINS.find((each) => each === query.get('terrain')) ?? null;
  const sort = query.get('sort');
  const order = BOOK_ORDERS.find((each) => each === sort) ?? defaultOrder;
  return { filter: filter as BookFilter, order };
}
