import { ApiError, type MemberSpec, type MyStudent, type Student } from './api';
import { errorMessage } from './errorMessages';
import { FROM_FIVE, withValue } from './myStudents';
import { specProblem } from './tactic/editor/specRules';
import { TACTIC_LIMITS } from './tactic/limits';
import { hasSpec, readSpec, SPEC_PATHS, type SpecPath } from './tactic/spec';

// 몰루로그에서 가져오기 (my students plan 5, design standard 67.4): the member's own list read from
// Mollulog by this browser, with the key pasted for this one import. The key goes into the
// Authorization header of these reads and nowhere else: not to our server, an address, the storage,
// a log or an error. What comes back is another site's data: checked here, and shown as text only.

const API = 'https://api.mollulog.net/v1';
/** Their most a page. */
const PAGE_SIZE = 100;
/** Far above every student there is; it ends a cursor that would go on for ever. */
const MAX_PAGES = 20;

/** Why a read stopped, as a sentence for the person; [key] when the key is what is wrong. */
export class MollulogError extends Error {
  readonly key: boolean;

  constructor(message: string, key = false) {
    super(message);
    this.key = key;
  }
}

const unreadable = () =>
  new MollulogError('몰루로그의 응답을 읽지 못했습니다. 잠시 뒤 다시 시도해 주세요.');

/** One student as Mollulog sends it: its ID is checked, the other values are not yet. */
export type MollulogRow = { studentUid: string } & Record<string, unknown>;

const isRow = (value: unknown): value is MollulogRow =>
  typeof (value as MollulogRow | null)?.studentUid === 'string';

async function readPage(path: string, key: string, signal: AbortSignal) {
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${key}` },
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      redirect: 'error',
      signal,
    });
  } catch {
    throw new MollulogError('몰루로그에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
  }
  const { status } = response;
  if (status === 401 || status === 403)
    throw new MollulogError(`키를 확인해 주세요. (HTTP ${status})`, true);
  if (status === 429)
    throw new MollulogError('몰루로그 요청이 많습니다. 1분 뒤 다시 시도해 주세요.');
  if (!response.ok)
    throw new MollulogError(
      errorMessage(new ApiError(status, null), '몰루로그에서 불러오지 못했습니다.'),
    );
  const page = (await response.json().catch(() => null)) as {
    students?: unknown;
    nextCursor?: unknown;
  } | null;
  const rows = page?.students;
  const next = page?.nextCursor ?? null;
  if (!Array.isArray(rows) || !rows.every(isRow)) throw unreadable();
  if (next !== null && typeof next !== 'string') throw unreadable();
  return { rows, next };
}

/** Every page of [path], one after another (their limit is 60 reads a minute). */
async function readAll(path: string, key: string, signal: AbortSignal): Promise<MollulogRow[]> {
  const all: MollulogRow[] = [];
  let cursor: string | null = null;
  for (let at = 0; at < MAX_PAGES; at++) {
    const query: string = cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`;
    const page = await readPage(`${path}?limit=${PAGE_SIZE}${query}`, key, signal);
    all.push(...page.rows);
    cursor = page.next;
    if (cursor === null) return all;
  }
  throw unreadable();
}

/** What one import read: the member's students by ID, and the names of those not in [known]. */
export type MollulogStudents = {
  rows: ReadonlyMap<string, MollulogRow>;
  names: ReadonlyMap<string, string>;
};

/**
 * The member's students at Mollulog. Their list has no names, so a student we do not have
 * ([known]) is looked up in their student list, read only then; the import goes on without the
 * names when that read fails.
 *
 * @throws MollulogError
 */
export async function readMollulog(
  key: string,
  known: ReadonlySet<string>,
  signal: AbortSignal,
): Promise<MollulogStudents> {
  // Anything else is no key, and a header cannot carry it.
  if (!/^[\x21-\x7e]+$/.test(key)) throw new MollulogError('키를 확인해 주세요.', true);
  const mine = await readAll('/me/students', key, signal);
  const rows = new Map(mine.map((row) => [row.studentUid, row]));
  const names = new Map<string, string>();
  if ([...rows.keys()].some((uid) => !known.has(uid))) {
    const named = await readAll('/students', key, signal).catch(() => []);
    signal.throwIfAborted();
    for (const { studentUid, name } of named)
      if (rows.has(studentUid) && !known.has(studentUid) && typeof name === 'string')
        names.set(studentUid, name);
  }
  return { rows, names };
}

/**
 * Mollulog's field for each of our values, and its name in the preview. Their equip1Level to
 * equip3Level and bondExp have no place here.
 */
const FIELDS: Record<SpecPath, { field: string; label: string }> = {
  star: { field: 'tier', label: '성급' },
  weaponStar: { field: 'weaponTier', label: '전용무기 성급' },
  level: { field: 'level', label: '레벨' },
  weaponLevel: { field: 'weaponLevel', label: '전용무기 레벨' },
  bondRank: { field: 'bond', label: '인연 랭크' },
  'skills.ex': { field: 'skillEx', label: 'EX' },
  'skills.basic': { field: 'skillNormal', label: '기본' },
  'skills.enhanced': { field: 'skillEnhanced', label: '강화' },
  'skills.sub': { field: 'skillSub', label: '서브' },
  'equipmentTiers.0': { field: 'equip1', label: '장비 1' },
  'equipmentTiers.1': { field: 'equip2', label: '장비 2' },
  'equipmentTiers.2': { field: 'equip3', label: '장비 3' },
  uniqueItemTier: { field: 'equipSpecial', label: '애용품' },
  'potential.maxHp': { field: 'abilityHp', label: '능력 개방 체력' },
  'potential.attack': { field: 'abilityAtk', label: '능력 개방 공격력' },
  'potential.healing': { field: 'abilityHeal', label: '능력 개방 치유력' },
};

/** What 내 학생 takes only at ★5. */
const AT_FIVE: readonly SpecPath[] = ['weaponStar', ...FROM_FIVE];

/**
 * [row]'s values over [ours], and how many did not fit and were left empty: out of our range, an
 * equipment tier behind an empty slot, a ★5 value of a lower star, a 애용품 the student does not
 * have. A value Mollulog has not recorded leaves ours; its 0 for no 전용무기 takes our star and
 * level of it out.
 */
function importedSpec(
  ours: MemberSpec | undefined,
  row: MollulogRow,
  hasUniqueItem: boolean,
): { spec: MemberSpec; emptied: number } {
  let spec = ours ?? {};
  let emptied = 0;
  // The star is the first path, so it is known for the ones it opens.
  const shut = (path: SpecPath) =>
    AT_FIVE.includes(path) && readSpec(spec, 'star') !== TACTIC_LIMITS.STAR_MAX;
  for (const path of SPEC_PATHS) {
    const value = row[FIELDS[path].field] ?? null;
    if (value === null) {
      if (shut(path) || (path === 'weaponLevel' && row.weaponTier === 0))
        spec = withValue(spec, path, null);
      continue;
    }
    const fits =
      typeof value === 'number' &&
      specProblem(path, value) === null &&
      !shut(path) &&
      (path !== 'uniqueItemTier' || hasUniqueItem);
    spec = withValue(spec, path, fits ? value : null);
    const none = value === 0 && (path === 'weaponStar' || path === 'weaponLevel' || shut(path));
    if (!none && readSpec(spec, path) !== value) emptied++;
  }
  return { spec, emptied };
}

/**
 * A student the import would change: the new values, what the preview says of them ("레벨 80 → 90",
 * [cleared] when ours goes and none comes), and how many of Mollulog's did not fit and were left
 * empty.
 */
export type ImportChange = {
  student: Student;
  spec: MemberSpec;
  values: { text: string; cleared: boolean }[];
  emptied: number;
};

/**
 * What the import would do (my students plan 5): the students that change, by name; the IDs of
 * those we do not have; and how many are left out because the table holds values of theirs that are
 * not saved ([unsaved]). Our students missing at Mollulog are in none.
 */
export function importPreview(
  rows: ReadonlyMap<string, MollulogRow>,
  students: readonly Student[],
  owned: ReadonlyMap<number, MyStudent>,
  unsaved: ReadonlySet<number>,
): { changes: ImportChange[]; unknown: string[]; unsaved: number } {
  const changes: ImportChange[] = [];
  let leftOut = 0;
  const unknown = new Set(rows.keys());
  for (const student of students.toSorted((a, b) => a.name.localeCompare(b.name, 'ko'))) {
    const uid = String(student.id);
    const row = rows.get(uid);
    if (row === undefined) continue;
    unknown.delete(uid);
    const ours = owned.get(student.id);
    const { spec, emptied } = importedSpec(ours?.spec, row, student.hasUniqueItem);
    const values = SPEC_PATHS.flatMap((path) => {
      const [from, to] = [readSpec(ours?.spec, path), readSpec(spec, path)];
      const text = `${FIELDS[path].label} ${from ?? '없음'} → ${to ?? '없음'}`;
      return from === to ? [] : [{ text, cleared: to === undefined }];
    });
    if (ours !== undefined && values.length === 0) continue;
    if (unsaved.has(student.id)) {
      leftOut++;
      continue;
    }
    // With nothing of ours to compare, one word says it (67.4).
    const added = ours === undefined ? '새로 추가' : hasSpec(ours.spec) ? null : '값 새로 추가';
    changes.push({
      student,
      spec,
      values: added === null ? values : [{ text: added, cleared: false }],
      emptied,
    });
  }
  return { changes, unknown: [...unknown], unsaved: leftOut };
}
