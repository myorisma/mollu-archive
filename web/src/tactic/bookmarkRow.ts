import type { BookmarkResponse } from '../api';
import { failureOf } from './reactions';

// A card of the bookmark screen (direction.md 5.9 "북마크"): "북마크 빼기" takes the bookmark back
// in place and the card stays, as "다시 북마크", so a wrong press can be undone and the focus
// keeps its place. The name changes at the press; a failure brings it back (5.10).

export type BookmarkRow = {
  bookmarked: boolean;
  /** A press waits for its answer: another press is let go until it comes (5.10). */
  waiting: boolean;
  /** The failure's sentence in the card's notice place, until the next press. */
  failure: string | null;
};

export const BOOKMARKED: BookmarkRow = { bookmarked: true, waiting: false, failure: null };

/** The sentence beside the button after "북마크 빼기" (5.9). */
export const UNBOOKMARKED = '북마크에서 뺐습니다. 새로 고치면 목록에서 사라집니다.';

/** The press: the other way at once, waiting for the answer. */
export function pressRow(row: BookmarkRow): BookmarkRow {
  return { bookmarked: !row.bookmarked, waiting: true, failure: null };
}

/** The server's answer. */
export function rowAnswered(row: BookmarkRow, answer: BookmarkResponse): BookmarkRow {
  return { ...row, bookmarked: answer.bookmarked, waiting: false };
}

/**
 * A failed press: the bookmark as it was before, and the failure as the read screen's row has it
 * (5.10): the login window for 401 (`login`), the 404's sentence or the common one otherwise.
 */
export function rowFailed(
  row: BookmarkRow,
  before: BookmarkRow,
  error: unknown,
): { row: BookmarkRow; login: boolean } {
  const failure = failureOf(error, 'bookmark');
  const back = { ...row, bookmarked: before.bookmarked, waiting: false };
  if (failure.kind === 'login') return { row: { ...back, failure: null }, login: true };
  return { row: { ...back, failure: failure.text }, login: false };
}

/** What the card's notice place says: the failure, else the line of a bookmark taken back. */
export function rowNotice(row: BookmarkRow): { text: string; alert: boolean } | null {
  if (row.failure !== null) return { text: row.failure, alert: true };
  return row.bookmarked ? null : { text: UNBOOKMARKED, alert: false };
}
