import type { Member, MemberSpec, MyStudent, Student, TacticContent } from './api';
import { changedSpec, setMemberSpec } from './tactic/editor/edit';
import { specProblem } from './tactic/editor/specRules';
import { TACTIC_LIMITS } from './tactic/limits';
import { EQUIPMENT_PATHS, hasSpec, readSpec, SPEC_PATHS, type SpecPath } from './tactic/spec';
import { matchStudent } from './tactic/studentSearch';

// 내 학생 (spec Step 11l; design standard 67; my students plan): the page's filters, sorts, counts
// and checks, apart from the screen so the tests reach them.

export const MY_STUDENTS_PATH = '/me/students';

/** 학생부 (direction.md 68.1): 내 학생's page without the member, so its filters and sidebar step. */
export const BOOK_PATH = '/students';

/** The pages with 내 학생's filter panel, which collapse the sidebar where it would not fit (67.1, 68.1). */
export function hasStudentPanel(path: string): boolean {
  return path === MY_STUDENTS_PATH || path === BOOK_PATH;
}

/** The four orders of 67.1 "Sort": 최신순, 이름순, ★순, 모집순. */
export type SortOrder = 'latest' | 'name' | 'star' | 'recruited';

export const SORT_LABELS: Record<SortOrder, string> = {
  latest: '최신순',
  name: '이름순',
  star: '★순',
  recruited: '모집순',
};

export const SORT_ORDERS: readonly SortOrder[] = ['latest', 'name', 'star', 'recruited'];

/** 보기 방식 (67.1a): 간략히 the cards, 자세히 the table. */
export type ViewMode = 'cards' | 'table';

export type Ownership = 'owned' | 'missing';
export type Position = NonNullable<Student['position']>;
export type TacticRole = NonNullable<Student['tacticRole']>;

/** The filter groups of 67.1a: none pressed in a group is every value; AND across groups. */
export type StudentFilter = {
  query: string;
  ownership: readonly Ownership[];
  roles: readonly Student['role'][];
  attackTypes: readonly Student['attackType'][];
  defenseTypes: readonly Student['defenseType'][];
  positions: readonly Position[];
  tacticRoles: readonly TacticRole[];
};

export const EMPTY_FILTER: StudentFilter = {
  query: '',
  ownership: [],
  roles: [],
  attackTypes: [],
  defenseTypes: [],
  positions: [],
  tacticRoles: [],
};

/**
 * How many groups are set, for the 필터 및 정렬 button's badge (67.1b); the name counts as one.
 * The 표 view has no 보유 group ([table]), so a 보유 left pressed from the cards does not count.
 */
export function filterCount(filter: StudentFilter, table: boolean): number {
  return (
    (filter.query.trim() === '' ? 0 : 1) +
    [
      table ? [] : filter.ownership,
      filter.roles,
      filter.attackTypes,
      filter.defenseTypes,
      filter.positions,
      filter.tacticRoles,
    ].filter((group) => group.length > 0).length
  );
}

/** [values] with [value] pressed or let go. */
export function toggled<T>(values: readonly T[], value: T): T[] {
  return values.includes(value) ? values.filter((each) => each !== value) : [...values, value];
}

const inGroup = <T>(values: readonly T[], value: T | null | undefined) =>
  values.length === 0 || (value != null && values.includes(value));

/**
 * The students that match [filter]. [table] is the 표 view: owned students only, and the 보유
 * group, hidden there, is not applied (67.2).
 */
export function filterStudents(
  students: readonly Student[],
  owned: ReadonlyMap<number, MyStudent>,
  filter: StudentFilter,
  table = false,
): Student[] {
  const query = filter.query.trim();
  return students.filter((student) => {
    const own: Ownership = owned.has(student.id) ? 'owned' : 'missing';
    if (table ? own !== 'owned' : !inGroup(filter.ownership, own)) return false;
    return (
      inGroup(filter.roles, student.role) &&
      inGroup(filter.attackTypes, student.attackType) &&
      inGroup(filter.defenseTypes, student.defenseType) &&
      inGroup(filter.positions, student.position) &&
      inGroup(filter.tacticRoles, student.tacticRole) &&
      (query === '' || matchStudent(student, query) !== null)
    );
  });
}

/** The default order: 최신순 once some student has a 출시일, 이름순 until then (plan 3). */
export function defaultSort(anyReleasedOn: boolean): SortOrder {
  return anyReleasedOn ? 'latest' : 'name';
}

/**
 * [students] with both 폼 of a two-폼 student (`linkedStudentId`, a link on one 폼 alone is enough)
 * dated by the earlier 출시일 of the two, and the earlier first run in Japan (`jpReleasedOn`, 학생부
 * 최신순, 68.1): they are one student (spec 6.5), and a banner names one 폼 only. For 최신순, before the filters, so a filter that keeps one 폼 keeps the date; the recruitment
 * pages keep the server's dates (keptIdOf).
 */
export function withFormDates<S extends Student>(students: readonly S[]): S[] {
  const byId = new Map(students.map((student) => [student.id, student]));
  const pair = new Map<number, S>();
  for (const student of students) {
    const other = student.linkedStudentId == null ? undefined : byId.get(student.linkedStudentId);
    if (other === undefined || other.id === student.id) continue;
    pair.set(student.id, other);
    if (!pair.has(other.id)) pair.set(other.id, student);
  }
  // A pair with one 폼 out in Korea: the server gives that 폼 no jpReleasedOn, so the 예정 one
  // stays undated and stands on top of 최신순; no such pair exists as of 2027-01-01.
  const earlier = (own: string | null | undefined, other: string | null | undefined) =>
    other != null && (own == null || other < own) ? other : own;
  return students.map((student) => {
    const other = pair.get(student.id);
    if (other === undefined) return student;
    const releasedOn = earlier(student.releasedOn, other.releasedOn);
    const jpReleasedOn = earlier(student.jpReleasedOn, other.jpReleasedOn);
    return releasedOn === student.releasedOn && jpReleasedOn === student.jpReleasedOn
      ? student
      : { ...student, releasedOn, jpReleasedOn };
  });
}

const byName = (a: Student, b: Student) => a.name.localeCompare(b.name, 'ko') || a.id - b.id;

/** Newest first, an empty date last. */
const byDateDesc = (a: string | null | undefined, b: string | null | undefined) =>
  a && b ? b.localeCompare(a) : a ? -1 : b ? 1 : 0;

/** Higher first, an empty value last. */
const byNumberDesc = (a: number | undefined, b: number | undefined) =>
  a !== undefined && b !== undefined ? b - a : a !== undefined ? -1 : b !== undefined ? 1 : 0;

/**
 * [students] in [order] (67.1 "Sort"). With no 보유 chip pressed ([ownedFirst]) the owned students
 * come first in every order. An unknown date or star sorts last; ties go by name.
 */
export function sortStudents(
  students: readonly Student[],
  owned: ReadonlyMap<number, MyStudent>,
  order: SortOrder,
  ownedFirst: boolean,
): Student[] {
  const spec = (student: Student) => owned.get(student.id)?.spec;
  const compare = (a: Student, b: Student): number => {
    if (order === 'latest') return byDateDesc(a.releasedOn, b.releasedOn);
    if (order === 'recruited')
      return byDateDesc(owned.get(a.id)?.recruitedOn, owned.get(b.id)?.recruitedOn);
    if (order === 'star')
      return (
        byNumberDesc(readSpec(spec(a), 'star'), readSpec(spec(b), 'star')) ||
        byNumberDesc(readSpec(spec(a), 'weaponStar'), readSpec(spec(b), 'weaponStar'))
      );
    return 0;
  };
  const owns = (student: Student) => (owned.has(student.id) ? 0 : 1);
  return students.toSorted(
    (a, b) => (ownedFirst ? owns(a) - owns(b) : 0) || compare(a, b) || byName(a, b),
  );
}

/** The result count's line (67.1 "Result count"). */
export function countLine(
  shown: readonly Student[],
  owned: ReadonlyMap<number, MyStudent>,
  order: SortOrder,
  table: boolean,
): { count: string; detail: string } {
  const count = `${shown.length}명`;
  if (table) return { count, detail: `보유 학생 · ${SORT_LABELS[order]}` };
  const mine = shown.filter((student) => owned.has(student.id)).length;
  return {
    count,
    detail: `보유 ${mine} · 미보유 ${shown.length - mine} · ${SORT_LABELS[order]}`,
  };
}

/** The values that open at ★5 (the editor's 성장 표, plan 3.3). */
export const FROM_FIVE: readonly SpecPath[] = [
  'weaponLevel',
  'potential.maxHp',
  'potential.attack',
  'potential.healing',
];

/** [spec] with one value set or (null) taken out, as the editor's 성장 표 writes it. */
export function withValue(
  spec: MemberSpec | null | undefined,
  path: SpecPath,
  value: number | null,
): MemberSpec {
  return changedSpec(spec ?? {}, path, value);
}

/**
 * The star cell's choice: "" none, "1" to "5" the star, "w1" to "w4" ★5 and the weapon's star. A
 * star under 5 takes out the values that open at 5, as in the editor.
 */
export function withStarChoice(spec: MemberSpec | null | undefined, choice: string): MemberSpec {
  let next = withValue(withValue(spec, 'star', null), 'weaponStar', null);
  if (choice === '') return next;
  if (choice.startsWith('w')) {
    next = withValue(next, 'star', TACTIC_LIMITS.STAR_MAX);
    return withValue(next, 'weaponStar', Number(choice.slice(1)));
  }
  const star = Number(choice);
  next = withValue(next, 'star', star);
  if (star < TACTIC_LIMITS.STAR_MAX)
    for (const path of FROM_FIVE) next = withValue(next, path, null);
  return next;
}

/** The star cell's value for [spec]. */
export function starChoice(spec: MemberSpec | null | undefined): string {
  const weapon = readSpec(spec, 'weaponStar');
  if (weapon !== undefined) return `w${weapon}`;
  const star = readSpec(spec, 'star');
  return star === undefined ? '' : String(star);
}

/**
 * 내 학생으로 채우기 (67.5, plan 7): [content] with the values of the party's owned students in their
 * rows, but for a 조력자, who is another player's student. A value 내 학생 leaves empty keeps the row's; the star and the weapon's star are one value,
 * and a star under 5 takes out the values that open at 5, as when it is picked.
 */
export function fillParty(
  content: TacticContent,
  index: number,
  owned: ReadonlyMap<number, MyStudent>,
): TacticContent {
  const members = content.document.parties[index]?.members ?? [];
  return members.reduce((now, member) => {
    const mine = owned.get(member.studentId)?.spec;
    if (member.assist || !hasSpec(mine)) return now;
    let next: MemberSpec = member.spec ?? {};
    for (const path of SPEC_PATHS) {
      const value = readSpec(mine, path);
      if (value !== undefined) next = withValue(next, path, value);
    }
    next = withStarChoice(next, starChoice(mine) || starChoice(member.spec));
    return setMemberSpec(now, index, member.slot, next);
  }, content);
}

/**
 * What 내 학생으로 채우기 did to [before], for its toast (67.5): "3명을 채웠습니다. 1명은 내 학생에
 * 없습니다.", the rows that changed and the students not owned, or why nothing changed. A 조력자 is in
 * neither number.
 */
export function fillLine(
  before: readonly Member[],
  after: readonly Member[],
  owned: ReadonlyMap<number, MyStudent>,
): string {
  const own = before.filter((member) => !member.assist);
  if (own.length === 0) return '채울 학생이 없습니다.';
  const changed = before.filter((member, at) => member !== after[at]).length;
  const missing = own.filter(({ studentId }) => !owned.has(studentId)).length;
  const written = own.some(({ studentId }) => hasSpec(owned.get(studentId)?.spec));
  const said: string[] = [];
  if (changed > 0) said.push(`${changed}명을 채웠습니다.`);
  else if (written) said.push('바꿀 값이 없습니다.');
  else if (missing < own.length) said.push('내 학생에 적은 값이 없습니다.');
  if (missing > 0) said.push(`${missing}명은 내 학생에 없습니다.`);
  return said.join(' ');
}

export const DATE_PROBLEM = '날짜를 YYYY-MM-DD로 입력해 주세요.';

/**
 * 모집한 날 as typed (67.3): empty is none (null), a real YYYY-MM-DD date is itself, anything else
 * is wrong (undefined).
 */
export function parseRecruitedOn(text: string): string | null | undefined {
  const typed = text.trim();
  if (typed === '') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typed);
  if (!match) return undefined;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
    ? typed
    : undefined;
}

/** The owned students by student ID. */
export function ownedMap(students: readonly MyStudent[]): Map<number, MyStudent> {
  return new Map(students.map((student) => [student.studentId, student]));
}

/**
 * The card's accessible name (67.2): "아루, 미보유, 눌러서 보유로 추가", "아루, ★5", "아루, 전무
 * ★3", or the name alone for an owned student with no star written. In the selection mode
 * ([selecting], 84.4) a press only picks: "아루, 미보유".
 */
export function cardLabel(name: string, mine: MyStudent | undefined, selecting = false): string {
  if (mine === undefined)
    return selecting ? `${name}, 미보유` : `${name}, 미보유, 눌러서 보유로 추가`;
  const weapon = readSpec(mine.spec, 'weaponStar');
  if (weapon !== undefined) return `${name}, 전무 ★${weapon}`;
  const star = readSpec(mine.spec, 'star');
  return star === undefined ? name : `${name}, ★${star}`;
}

/**
 * The 필터 및 정렬 place by the main column's content width (67.1): the side panel from 52.5rem
 * beside the cards and from 94rem beside the table, where both fit whole; the dropdown under it,
 * the sheet under 40rem of window.
 */
export type FilterPlace = 'side' | 'dropdown' | 'sheet';

export function filterPlace(
  contentWidth: number,
  rem: number,
  phone: boolean,
  table: boolean,
): FilterPlace {
  if (phone) return 'sheet';
  return contentWidth >= (table ? 94 : 52.5) * rem ? 'side' : 'dropdown';
}

/**
 * The sides of the 표 view with hidden columns (67.2 "Scroll cue"), from how far it is scrolled, the
 * room it has and the table's width; 1px or less is not hidden.
 */
export function scrollCue(
  left: number,
  room: number,
  width: number,
): { start: boolean; end: boolean } {
  return { start: left > 1, end: width - room - left > 1 };
}

/** A typed value column of the edit dialog and the 표 view, in the editor's 성장 표 order. */
export type SpecColumn = { path: SpecPath; head: string; name: string };

/** The column groups after 성급 (the editor's 성장 표, direction.md 27), 애용품 last of 장비. */
export const SPEC_GROUPS: readonly { head: string; columns: readonly SpecColumn[] }[] = [
  {
    head: '기본 정보',
    columns: [
      { path: 'level', head: 'Lv', name: '레벨' },
      { path: 'weaponLevel', head: '전무 레벨', name: '전무 레벨' },
    ],
  },
  { head: '인연', columns: [{ path: 'bondRank', head: '랭크', name: '인연 랭크' }] },
  {
    head: '스킬',
    columns: [
      { path: 'skills.ex', head: 'EX', name: 'EX 스킬' },
      { path: 'skills.basic', head: '기본', name: '기본 스킬' },
      { path: 'skills.enhanced', head: '강화', name: '강화 스킬' },
      { path: 'skills.sub', head: '서브', name: '서브 스킬' },
    ],
  },
  {
    head: '장비',
    columns: [
      ...EQUIPMENT_PATHS.map((path, at) => ({
        path,
        head: String(at + 1),
        name: `장비 ${at + 1}칸 티어`,
      })),
      { path: 'uniqueItemTier', head: '애용품', name: '애용품 티어' },
    ],
  },
  {
    head: '능력 개방',
    columns: [
      { path: 'potential.maxHp', head: '체력', name: '능력 개방 체력' },
      { path: 'potential.attack', head: '공격력', name: '능력 개방 공격력' },
      { path: 'potential.healing', head: '치유력', name: '능력 개방 치유력' },
    ],
  },
];

export const SPEC_COLUMNS: readonly SpecColumn[] = SPEC_GROUPS.flatMap((group) => group.columns);

/** What is wrong in a form, by the value (or 모집한 날, 'date') it is at. */
export type FormProblems = Partial<Record<SpecPath | 'date', FormProblem>>;

/** A problem's sentence, and whether it names its value itself ("레벨은 90까지입니다."). */
type FormProblem = { text: string; named: boolean };

/** One student's values as typed: the star cell's choice, each value's text, 모집한 날's text. */
export type SpecForm = { star: string; texts: Partial<Record<SpecPath, string>>; date: string };

export function specForm(mine: MyStudent): SpecForm {
  return {
    star: starChoice(mine.spec),
    texts: Object.fromEntries(
      SPEC_COLUMNS.map(({ path }) => [path, String(readSpec(mine.spec, path) ?? '')]),
    ),
    date: mine.recruitedOn ?? '',
  };
}

/** [form] with the star cell's choice; under ★5 the values that open at 5 are emptied. */
export function withStar(form: SpecForm, star: string): SpecForm {
  const low = star !== '' && !star.startsWith('w') && Number(star) < TACTIC_LIMITS.STAR_MAX;
  if (!low) return { ...form, star };
  const texts = { ...form.texts };
  for (const path of FROM_FIVE) texts[path] = '';
  return { ...form, star, texts };
}

/** The first equipment slot with nothing typed in it. */
function emptySlot(form: SpecForm): number {
  const at = EQUIPMENT_PATHS.findIndex((path) => (form.texts[path] ?? '').trim() === '');
  return at < 0 ? EQUIPMENT_PATHS.length : at;
}

/**
 * [form] once an equipment cell is left: an emptied slot takes out those behind it, as the editor's
 * 성장 표 does. Until then they come back with a new number typed over the old one.
 */
export function withoutGaps(form: SpecForm): SpecForm {
  const behind = EQUIPMENT_PATHS.slice(emptySlot(form) + 1).filter((path) => form.texts[path]);
  if (behind.length === 0) return form;
  const texts = { ...form.texts };
  for (const path of behind) texts[path] = '';
  return { ...form, texts };
}

/** The [problems] of [before] that [after] still has: not at a value changed or turned off. */
export function keptProblems(
  problems: FormProblems,
  before: SpecForm,
  after: SpecForm,
  hasUniqueItem: boolean,
): FormProblems {
  return Object.fromEntries(
    Object.entries(problems).filter(([at]) => {
      if (at === 'date') return after.date === before.date;
      const path = at as SpecPath;
      return (
        after.texts[path] === before.texts[path] && offReason(after, path, hasUniqueItem) === null
      );
    }),
  );
}

/**
 * Why a value cannot be typed now, or null (the editor's 성장 표 rules): under ★5 the values that
 * open at 5, a student without a 애용품, an equipment slot behind an empty one.
 */
export function offReason(form: SpecForm, path: SpecPath, hasUniqueItem: boolean): string | null {
  const low = form.star !== '' && !form.star.startsWith('w');
  if (low && Number(form.star) < TACTIC_LIMITS.STAR_MAX && FROM_FIVE.includes(path))
    return '5성부터 입력할 수 있습니다.';
  if (path === 'uniqueItemTier' && !hasUniqueItem) return '애용품이 없는 학생입니다.';
  const at = EQUIPMENT_PATHS.indexOf(path as (typeof EQUIPMENT_PATHS)[number]);
  if (at > 0 && emptySlot(form) < at) return `${at}칸을 먼저 입력하세요.`;
  return null;
}

/**
 * The values to send for [form], or what is wrong where: a text that is no whole number, a value
 * out of its range, an equipment slot after an empty one, 모집한 날 not a date ('date').
 */
export function readForm(
  form: SpecForm,
  hasUniqueItem: boolean,
):
  | { ok: true; spec: MemberSpec; recruitedOn: string | null }
  | { ok: false; problems: FormProblems } {
  const problems: FormProblems = {};
  let spec = withStarChoice({}, form.star);
  for (const { path } of SPEC_COLUMNS) {
    const text = (form.texts[path] ?? '').trim();
    if (text === '' || offReason(form, path, hasUniqueItem) !== null) continue;
    if (!/^\d+$/.test(text)) {
      problems[path] = { text: '숫자만 입력해 주세요.', named: false };
      continue;
    }
    const value = Number(text);
    const problem = specProblem(path, value);
    if (problem !== null) problems[path] = { text: problem, named: true };
    else spec = withValue(spec, path, value);
  }
  const recruitedOn = parseRecruitedOn(form.date);
  if (recruitedOn === undefined) problems.date = { text: DATE_PROBLEM, named: false };
  if (Object.keys(problems).length > 0 || recruitedOn === undefined) return { ok: false, problems };
  return { ok: true, spec, recruitedOn };
}

/** Whether [form] differs from what [mine] holds, as the server would store it. */
export function formChanged(form: SpecForm, mine: MyStudent, hasUniqueItem: boolean): boolean {
  const read = readForm(form, hasUniqueItem);
  if (!read.ok) return true;
  return (
    read.recruitedOn !== (mine.recruitedOn ?? null) ||
    SPEC_PATHS.some((path) => readSpec(read.spec, path) !== readSpec(mine.spec, path))
  );
}
