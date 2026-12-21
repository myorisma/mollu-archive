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
 * Plan 5.3, the warnings one record shows by itself. [others] is the number of ★3 entries that are
 * not this banner's pickup, null when the students are not named.
 */
export function pityWarnings(
  s: number,
  n: number,
  e: number,
  k: number,
  others: number | null,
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
  const failures = derive(s, n, e, k)?.halfFailures ?? 0;
  if (others !== null && failures > others) {
    found.push({ code: 'halfFailureWithoutOther', value: failures });
  }
  return found;
}
