// The server's 천장 rule (server RecruitmentPity.kt; recruitment record plan 5.2 to 5.4), ported for
// the form's live result and warnings (plan 12.7: no preview endpoint). The server stays the
// reference: server/src/test/resources/recruitment/pity-vectors.json checks both.
import type { RecruitmentWarning } from './api';

export type PityTag = 'natural' | 'half' | 'ceiling';

export const HALF = 100;
export const CEILING = 200;

export type Derived = { tags: PityTag[]; halfFailures: number };

/**
 * Plan 5.2. [s] start stack, [n] all pulls on the banner, [e] end stack, [k] copies of this
 * banner's pickup student. Null when the rule cannot tell (k ≥ 2 beyond the bound): manual.
 */
export function derive(s: number, n: number, e: number, k: number): Derived | null {
  const i = n - e;
  const c = s + i;
  const failedAtEnd = e >= HALF ? 1 : 0;
  if (k === 0) return { tags: [], halfFailures: s < HALF && HALF <= s + n ? 1 : 0 };
  if (k === 1) {
    const tag: PityTag = c === HALF ? 'half' : c === CEILING ? 'ceiling' : 'natural';
    return { tags: [tag], halfFailures: (s < HALF && HALF < c ? 1 : 0) + failedAtEnd };
  }
  if (Math.max(s + i - k + 1, i - 1) < HALF) {
    return { tags: Array.from({ length: k }, () => 'natural'), halfFailures: failedAtEnd };
  }
  return null;
}

/**
 * The parts of a manual record's 반천장 실패 count with named students (design standard 94.3; server
 * RecruitmentPity.countedHalfFailures): [ceilings] the 천장 copies that failed their 100 here,
 * [end] the end stack past a 100 reached here, [passed] a lone 그냥 나옴 after a failed 100. [s] and
 * [e] are null when empty; [tags] one per copy of this banner's pickup in pull order. Only what
 * the numbers prove counts.
 */
export type CountedParts = { ceilings: number; end: boolean; passed: boolean };

export function countedParts(
  s: number | null,
  n: number,
  e: number | null,
  tags: readonly (PityTag | null)[],
): CountedParts {
  const k = tags.length;
  const earlier = s !== null && s >= HALF && tags[0] === 'ceiling' ? 1 : 0;
  return {
    ceilings: tags.filter((tag) => tag === 'ceiling').length - earlier,
    end: e !== null && e >= HALF && (k >= 1 || (s !== null && s < HALF)),
    passed:
      k === 1 && tags[0] === 'natural' && s !== null && e !== null && s < HALF && HALF < s + n - e,
  };
}

export function countedHalfFailures(
  s: number | null,
  n: number,
  e: number | null,
  tags: readonly (PityTag | null)[],
): number {
  const parts = countedParts(s, n, e, tags);
  return parts.ceilings + (parts.end ? 1 : 0) + (parts.passed ? 1 : 0);
}

/**
 * Plan 5.3, the warnings one record shows by itself. [others] is the number of ★3 entries that are
 * not this banner's pickup, null when the students are not named; [counted] a manual record's
 * count ([countedHalfFailures]), null: the rule's.
 */
export function pityWarnings(
  s: number,
  n: number,
  e: number,
  k: number,
  others: number | null,
  counted: number | null = null,
): RecruitmentWarning[] {
  const found: RecruitmentWarning[] = [];
  const c = s + n - e;
  if (k >= 1) {
    if (e < 0 || e > n - k) found.push({ code: 'endStackRange', value: n - k });
    if (k === 1 && c > CEILING) found.push({ code: 'pastCeiling', value: c });
  } else {
    if (e !== s + n) found.push({ code: 'endStackNoPickup', value: s + n });
    if (s + n >= CEILING) found.push({ code: 'ceilingMissed' });
  }
  const failures = counted ?? derive(s, n, e, k)?.halfFailures ?? 0;
  if (others !== null && failures > others) {
    found.push({ code: 'halfFailureWithoutOther', value: failures });
  }
  return found;
}
