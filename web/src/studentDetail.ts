import type { StudentDetail, StudentStatsRow } from './api';
import { TACTIC_ROLE_LABELS } from './labels';
import { EMPTY_FILTER, filterQuery, type ListFilter } from './tactic/listFilter';

// The student detail (spec 7 "Student"; Step 12 plan 5.2, 5.3; direction.md 68.2, 68.3): what the
// page draws from `GET /students/{id}` and `GET /stats/students/{id}`.

/** The rows shown at first and added by each 더 보기 (68.3). */
export const ROW_STEP = 10;

/** The id in `/students/{id}`: digits from 1, small enough for the server's Int; else null. */
export function parseStudentId(value: string | undefined): number | null {
  if (value === undefined || !/^[1-9][0-9]{0,8}$/.test(value)) return null;
  return Number(value);
}

/**
 * The rows newest first by `latestAt` (decision 8). The server sends them so; equal times keep its
 * order (boss order, content, difficulty).
 */
export function sortRows(rows: readonly StudentStatsRow[]): StudentStatsRow[] {
  return rows.toSorted((a, b) => Date.parse(b.latestAt) - Date.parse(a.latestAt));
}

const listHref = (filter: Partial<ListFilter>) =>
  `/tactics?${filterQuery({ ...EMPTY_FILTER, ...filter })}`;

/** The tactic list with the row's five filters and the student included (plan 3.2). */
export function rowHref(row: StudentStatsRow, studentId: number): string {
  return listHref({
    boss: row.bossKey,
    content: row.content,
    terrain: row.terrain,
    armorTypes: [row.armorType],
    difficulty: row.difficulty,
    include: [{ id: studentId, grade: null }],
  });
}

/** "이 학생이 나오는 택틱 전체 보기" (decision 11): the list with the student included. */
export function allTacticsHref(studentId: number): string {
  return listHref({ include: [{ id: studentId, grade: null }] });
}

/** The block's sample line (spec 6.4 sample size; 68.3). */
export function sampleLine(tacticCount: number): string {
  return `공개 택틱 ${tacticCount}개 기준 · 최근에 올라온 순`;
}

/** The short aliases shown (5.11): eight, then "외 N개"; null for no line. */
export function aliasLine(aliases: readonly string[]): { shown: string[]; more: number } | null {
  if (aliases.length === 0) return null;
  return { shown: aliases.slice(0, 8), more: Math.max(0, aliases.length - 8) };
}

export type PictureView = 'upper' | 'full';

/**
 * The picture to draw (5.11, decision 5, plan 5.3): the chosen one when both are there, with the
 * switch; else the one there is, with no switch; else none. A picture that failed to load counts as
 * not there.
 */
export function pictureView(
  chosen: PictureView,
  upper: boolean,
  full: boolean,
): { view: PictureView | null; both: boolean } {
  if (upper && full) return { view: chosen, both: true };
  return { view: upper ? 'upper' : full ? 'full' : null, both: false };
}

export type FormPart = {
  id: number;
  label: string;
  /** The tactic role whose icon goes before [label], when the parts are told apart by role. */
  tacticRole: StudentDetail['tacticRole'];
};

/**
 * The two parts of the 폼 plate in id order (68.2 "폼 swap"): the names when they differ, else the
 * tactic roles, the rule of spec 6.2's names; the 폼 number when even those are the same.
 */
export function formParts(one: StudentDetail, other: StudentDetail): FormPart[] {
  const pair = [one, other].toSorted((a, b) => a.id - b.id);
  const [a, b] = pair;
  const byName = a.name !== b.name;
  const byRole = !byName && a.tacticRole && b.tacticRole && a.tacticRole !== b.tacticRole;
  return pair.map((each, index) => {
    if (byName) return { id: each.id, label: each.name, tacticRole: null };
    if (byRole && each.tacticRole) {
      return {
        id: each.id,
        label: TACTIC_ROLE_LABELS[each.tacticRole],
        tacticRole: each.tacticRole,
      };
    }
    return { id: each.id, label: `폼 ${each.formNo ?? index + 1}`, tacticRole: null };
  });
}

/**
 * The entry state of a detail opened from 학생부's grid: its "‹ 학생부" goes back to that entry, with
 * its filters and scroll place, as the browser's Back does (68.2).
 */
export const FROM_BOOK = { fromBook: true } as const;

/** Whether the entry's [state] says it was opened from 학생부. */
export function openedFromBook(state: unknown): boolean {
  return typeof state === 'object' && state !== null && 'fromBook' in state;
}
