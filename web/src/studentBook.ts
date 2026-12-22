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
export type Rank = NonNullable<Student['terrain']>['street'];

/** 획득 유형 (spec 6.2 `recruit_kind`). */
export type RecruitKind = NonNullable<Student['recruitKind']>;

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

/** 그 외: ETC and every school with no Korean short name. */
export const OTHER_SCHOOL = 'ETC';

/**
 * Short Korean names by SchaleDB `School` code (68.1, the mock `book-filters`); the mock's 13
 * first, in its order.
 */
const SCHOOL_NAMES: Readonly<Record<string, string>> = {
  Abydos: '아비도스',
  Gehenna: '게헨나',
  Millennium: '밀레니엄',
  Trinity: '트리니티',
  Hyakkiyako: '백귀야행',
  Shanhaijing: '산해경',
  RedWinter: '붉은겨울',
  Valkyrie: '발키리',
  SRT: 'SRT',
  Arius: '아리우스',
  Highlander: '하이랜더',
  WildHunt: '와일드헌트',
  Tokiwadai: '토키와다이',
  Odyssey: '오디세이아',
  Sakugawa: '사쿠가와',
};

/** The full names of the schools whose chip draws a shorter one (the chip's title and name). */
const SCHOOL_FULL_NAMES: Readonly<Record<string, string>> = {
  Tokiwadai: '토키와다이 중학교',
  Sakugawa: '사쿠가와 중학교',
};
const MOCK_ORDER = Object.keys(SCHOOL_NAMES).slice(0, 13);

/** A school's short Korean name, or null for a code without one. */
export function schoolName(code: string | null | undefined): string | null {
  return code != null && Object.hasOwn(SCHOOL_NAMES, code) ? SCHOOL_NAMES[code] : null;
}

/** A school's chip value: its code when it has a short name, else 그 외. */
const schoolValue = (school: string | null | undefined) =>
  school == null ? null : Object.hasOwn(SCHOOL_NAMES, school) ? school : OTHER_SCHOOL;

/** [label] is drawn on one line; [full] is the name to read, the same unless the label is short. */
export type SchoolChip = { value: string; label: string; full: string };

/**
 * The 학교 chips of [students] (data-driven): every school with a student, the mock's 13 first in
 * its order, then the rest by code, 그 외 last.
 */
export function bookSchools(students: readonly Student[]): SchoolChip[] {
  const present = new Set<string>();
  for (const student of students) {
    const value = schoolValue(student.school);
    if (value !== null) present.add(value);
  }
  const rank = (code: string) => (code === OTHER_SCHOOL ? 2 : MOCK_ORDER.includes(code) ? 0 : 1);
  return [...present]
    .toSorted(
      (a, b) =>
        rank(a) - rank(b) ||
        (rank(a) === 0 ? MOCK_ORDER.indexOf(a) - MOCK_ORDER.indexOf(b) : a.localeCompare(b)),
    )
    .map((value) => {
      const label = SCHOOL_NAMES[value] ?? '그 외';
      return { value, label, full: SCHOOL_FULL_NAMES[value] ?? label };
    });
}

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

/** A missing value matches no pressed value of its group. */
const inGroup = <T>(values: readonly T[], value: T | null | undefined) =>
  values.length === 0 || (value != null && values.includes(value));

/**
 * 지형 적성 (A2.1): a terrain and ranks, one of those ranks there; a terrain alone, S or better
 * there; ranks alone, one of them on any terrain.
 */
function terrainMatches(student: Student, terrain: Terrain | null, ranks: readonly Rank[]) {
  if (terrain === null && ranks.length === 0) return true;
  const aptitude = student.terrain;
  if (!aptitude) return false;
  if (terrain === null) return TERRAINS.some((each) => ranks.includes(aptitude[each]));
  const wanted: readonly Rank[] = ranks.length > 0 ? ranks : ['ss', 's'];
  return wanted.includes(aptitude[terrain]);
}

/** The students that match [filter]; nobody is owned here, so no 보유 group. */
export function filterBook<S extends Student>(students: readonly S[], filter: BookFilter): S[] {
  return filterStudents(students, NO_ONE, filter).filter(
    (student: Student) =>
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
  ['school', 'schools', [...Object.keys(SCHOOL_NAMES), OTHER_SCHOOL]],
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
  // One terrain at a time: the first known one the address names.
  filter.terrain =
    query.getAll('terrain').find((each): each is Terrain => TERRAINS.some((t) => t === each)) ??
    null;
  const sort = query.get('sort');
  const order = BOOK_ORDERS.find((each) => each === sort) ?? defaultOrder;
  return { filter: filter as BookFilter, order };
}
