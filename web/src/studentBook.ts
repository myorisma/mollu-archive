import type { Student } from './api';
import {
  ATTACK_TYPES,
  CLASSES,
  DEFENSE_TYPES,
  POSITIONS,
  TACTIC_ROLES,
} from './components/mystudents/StudentFilters';
import {
  EMPTY_FILTER,
  filterStudents,
  SORT_LABELS,
  type SortOrder,
  type StudentFilter,
  sortStudents,
} from './myStudents';

// 학생부 (spec 7 "학생부"; Step 12 plan 5.1; direction.md 68.1): 내 학생's filters and sorts without
// what is about the member, with the filters and the order kept in the address.

export const BOOK_PATH = '/students';

/** 최신순 and 이름순: ★순 and 모집순 read the member's own values (68.1). */
export const BOOK_ORDERS: readonly SortOrder[] = ['latest', 'name'];

const NO_ONE = new Map<number, never>();

/** The students that match [filter]; nobody is owned here, so no 보유 group. */
export function filterBook(students: readonly Student[], filter: StudentFilter): Student[] {
  return filterStudents(students, NO_ONE, filter);
}

const japanOnly = (student: Student) => !student.releasedGlobal;

/**
 * [students] in [order] (68.1): 최신순 puts the Japan-only students first, the newest id first (the
 * data has no Japanese release date), then the rest by 출시일 as 내 학생; 이름순 is 내 학생's.
 */
export function sortBook(students: readonly Student[], order: SortOrder): Student[] {
  if (order !== 'latest') return sortStudents(students, NO_ONE, order, false);
  const japan = students.filter(japanOnly).toSorted((a, b) => b.id - a.id);
  const rest = students.filter((student) => !japanOnly(student));
  return [...japan, ...sortStudents(rest, NO_ONE, order, false)];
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
] as const satisfies readonly (readonly [string, keyof StudentFilter, readonly string[]])[];

/**
 * The address of [filter] and [order], without "?": nothing for no filter and the default order,
 * so the plain page is `/students`.
 */
export function bookQuery(
  filter: StudentFilter,
  order: SortOrder,
  defaultOrder: SortOrder,
): string {
  const query = new URLSearchParams();
  if (filter.query !== '') query.set('q', filter.query);
  if (order !== defaultOrder) query.set('sort', order);
  for (const [key, field, values] of GROUPS) {
    const set = filter[field] as readonly string[];
    for (const value of values) if (set.includes(value)) query.append(key, value);
  }
  return query.toString();
}

/** The filter and order of an address; what it does not know is left out. */
export function parseBook(
  search: string,
  defaultOrder: SortOrder,
): { filter: StudentFilter; order: SortOrder } {
  const query = new URLSearchParams(search);
  const filter: Record<string, unknown> = { ...EMPTY_FILTER, query: query.get('q') ?? '' };
  for (const [key, field, values] of GROUPS) {
    const asked = query.getAll(key);
    filter[field] = values.filter((value) => asked.includes(value));
  }
  const sort = query.get('sort');
  const order = BOOK_ORDERS.find((each) => each === sort) ?? defaultOrder;
  return { filter: filter as StudentFilter, order };
}
