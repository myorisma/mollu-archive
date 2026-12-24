import { ApiError, type MemberSpec, type MyStudent, type Student } from './api';
import { errorMessage } from './errorMessages';
import { FROM_FIVE, withValue } from './myStudents';
import { SPEC_RANGES, specProblem } from './tactic/editor/specRules';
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
  weaponStar: { field: 'weaponTier', label: '전무 ★' },
  level: { field: 'level', label: '레벨' },
  weaponLevel: { field: 'weaponLevel', label: '전무 Lv' },
  bondRank: { field: 'bond', label: '인연' },
  'skills.ex': { field: 'skillEx', label: 'EX' },
  'skills.basic': { field: 'skillNormal', label: '기본' },
  'skills.enhanced': { field: 'skillEnhanced', label: '강화' },
  'skills.sub': { field: 'skillSub', label: '서브' },
  'equipmentTiers.0': { field: 'equip1', label: '장비 1' },
  'equipmentTiers.1': { field: 'equip2', label: '장비 2' },
  'equipmentTiers.2': { field: 'equip3', label: '장비 3' },
  uniqueItemTier: { field: 'equipSpecial', label: '애용품' },
  'potential.maxHp': { field: 'abilityHp', label: '개방 체력' },
  'potential.attack': { field: 'abilityAtk', label: '개방 공격력' },
  'potential.healing': { field: 'abilityHeal', label: '개방 치유력' },
};

/** What 내 학생 takes only at ★5. */
const AT_FIVE: readonly SpecPath[] = ['weaponStar', ...FROM_FIVE];

/**
 * One value the import changes (direction.md 93.3): ours [from], Mollulog's [to]. up and down are
 * written; kept is a lower one of Mollulog's that the switch leaves out (ours is saved, [to] is
 * only shown); emptied is ours cleared because Mollulog's does not fit here.
 */
export type ImportValue = {
  label: string;
  from: number | undefined;
  to: number | undefined;
  kind: 'up' | 'down' | 'kept' | 'emptied';
};

/**
 * [row]'s values over [ours], what changes, and how many did not fit and were left empty: out of
 * our range, an equipment tier behind an empty slot, a ★5 value of a lower star, a 애용품 the
 * student does not have. A value Mollulog has not recorded leaves ours; a number of theirs under our
 * range is their "none" (0 for no 전용무기 takes our star and level of it out). With [keepLower] a
 * value of ours that Mollulog's would lower stays (93.5), and so does one where theirs does not fit;
 * the star goes first, so the ★5 rules read the star that is kept.
 */
function importedSpec(
  ours: MemberSpec | undefined,
  row: MollulogRow,
  hasUniqueItem: boolean,
  keepLower: boolean,
): { spec: MemberSpec; emptied: number; misfits: number; values: ImportValue[] } {
  let spec = ours ?? {};
  let emptied = 0;
  // Values of ours where Mollulog's does not fit: kept with the switch on, emptied with it off.
  let misfits = 0;
  const lowered = new Set<SpecPath>();
  const kept = new Map<SpecPath, number | undefined>();
  // The star is the first path, so it is known for the ones it opens.
  const shut = (path: SpecPath) =>
    AT_FIVE.includes(path) && readSpec(spec, 'star') !== TACTIC_LIMITS.STAR_MAX;
  for (const path of SPEC_PATHS) {
    const value = row[FIELDS[path].field] ?? null;
    const weapon = path === 'weaponStar' || path === 'weaponLevel';
    // Mollulog's own "none": a number under our range (its 0 for no 전용무기 or no equipment), or
    // no 전용무기 there. Lower than any value of ours, so the switch keeps ours (93.5).
    const none =
      (typeof value === 'number' && value < SPEC_RANGES[path].min) ||
      (weapon && value === null && row.weaponTier === 0);
    let next: MemberSpec;
    if (value === null) {
      if (!shut(path) && !none) continue;
      next = withValue(spec, path, null);
    } else {
      const fits =
        typeof value === 'number' &&
        specProblem(path, value) === null &&
        !shut(path) &&
        (path !== 'uniqueItemTier' || hasUniqueItem);
      next = withValue(spec, path, fits ? value : null);
      if (readSpec(next, path) !== value && !none && !(value === 0 && shut(path))) {
        // With the switch on a value that does not fit never empties ours, nor the tiers behind it.
        if (readSpec(spec, path) !== undefined) misfits++;
        if (keepLower && readSpec(spec, path) !== undefined) {
          kept.set(path, typeof value === 'number' ? value : undefined);
          continue;
        }
        emptied++;
        spec = next;
        continue;
      }
    }
    const [mine, to] = [readSpec(spec, path), readSpec(next, path)];
    const lower = mine !== undefined && (to === undefined ? none : to < mine);
    if (lower && keepLower) {
      kept.set(path, to);
      continue;
    }
    if (lower) lowered.add(path);
    spec = next;
  }
  const values = SPEC_PATHS.flatMap((path): ImportValue[] => {
    const label = FIELDS[path].label;
    const from = readSpec(ours, path);
    if (kept.has(path)) return [{ label, from, to: kept.get(path), kind: 'kept' }];
    const to = readSpec(spec, path);
    if (from === to) return [];
    const kind =
      to === undefined
        ? lowered.has(path)
          ? 'down'
          : 'emptied'
        : from === undefined || to > from
          ? 'up'
          : 'down';
    return [{ label, from, to, kind }];
  });
  return { spec, emptied, misfits, values };
}

/**
 * A student the import would write: the new values, what the preview says of them, [blank] for an
 * owned student with no value of ours (67.4 「값 새로 추가」), and how many of Mollulog's did not fit
 * and were left empty.
 */
export type ImportChange = {
  student: Student;
  spec: MemberSpec;
  values: ImportValue[];
  blank: boolean;
  emptied: number;
};

/** The counts of the switch's sub-line (direction.md 93.5). */
export type KeepCounts = { students: number; values: number; misfits: number; only: number };

/**
 * The switch's sub-line: a lower value of Mollulog's is "더 낮음", one that does not fit is not, so
 * each has its line and both together a third; on, the lower-only students are named.
 */
export function keepLine({ students, values, misfits, only }: KeepCounts, keepLower: boolean) {
  const first =
    misfits === 0
      ? `${students}명의 값 ${values}개가 몰루로그 쪽이 더 낮습니다.`
      : values === 0
        ? `${students}명의 값 ${misfits}개는 몰루로그 값이 맞지 않습니다.`
        : `${students}명의 값 ${values + misfits}개가 더 낮거나 맞지 않습니다. (더 낮음 ${values} · 맞지 않음 ${misfits})`;
  if (!keepLower || only === 0) return first;
  // A student left as is may hold only values that do not fit: not "lower" then.
  const who = misfits === 0 ? '낮아지는 값만 있는' : '바뀌는 값이 없는';
  return `${first} ${who} ${only}명은 그대로 둡니다.`;
}

/**
 * What the import would do (my students plan 5, direction.md 93): the owned students that change
 * ([updates]) and the new ones ([adds]), by name; the IDs of those we do not have; how many are left
 * out because the table holds values of theirs that are not saved ([unsaved]); and the lower values
 * of 93.5's sub-line: the students with values the switch keeps, the values Mollulog would lower
 * ([values]) and those of ours where Mollulog's does not fit ([misfits]), and the students with
 * nothing else ([only], who drop out with [keepLower]). Our students missing at Mollulog are in none.
 */
export function importPreview(
  rows: ReadonlyMap<string, MollulogRow>,
  students: readonly Student[],
  owned: ReadonlyMap<number, MyStudent>,
  unsaved: ReadonlySet<number>,
  keepLower: boolean,
): {
  updates: ImportChange[];
  adds: ImportChange[];
  unknown: string[];
  unsaved: number;
  lower: KeepCounts;
} {
  const updates: ImportChange[] = [];
  const adds: ImportChange[] = [];
  const lower = { students: 0, values: 0, misfits: 0, only: 0 };
  let leftOut = 0;
  const unknown = new Set(rows.keys());
  for (const student of students.toSorted((a, b) => a.name.localeCompare(b.name, 'ko'))) {
    const uid = String(student.id);
    const row = rows.get(uid);
    if (row === undefined) continue;
    unknown.delete(uid);
    const ours = owned.get(student.id);
    const found = importedSpec(ours?.spec, row, student.hasUniqueItem, keepLower);
    const { values, misfits } = found;
    if (ours !== undefined && values.length === 0) continue;
    // Counted before the held-back and lower-only students leave, so they are in the switch's line.
    // A turn recounts it (93.5): a ★ kept keeps its ★5 values, which can then be lower too.
    const lowers =
      values.filter(({ kind }) => kind === 'kept' || kind === 'down').length -
      (keepLower ? misfits : 0);
    if (lowers + misfits > 0) {
      lower.students++;
      lower.values += lowers;
      lower.misfits += misfits;
    }
    if (unsaved.has(student.id)) {
      leftOut++;
      continue;
    }
    if (values.length > 0 && values.every(({ kind }) => kind === 'kept')) {
      lower.only++;
      continue;
    }
    const change = { student, ...found, blank: ours !== undefined && !hasSpec(ours.spec) };
    (ours === undefined ? adds : updates).push(change);
  }
  return { updates, adds, unknown: [...unknown], unsaved: leftOut, lower };
}
