import { ApiError, type LikeResponse } from '../api';
import { errorMessage } from '../errorMessages';

// The read screen's button row (direction.md 5.10 "읽기 화면 버튼 줄"): the like and the bookmark
// change at the press, before the answer, and go back when the server says no.

/** What the row shows of the viewer's like and bookmark. */
export type Reactions = { liked: boolean; likeCount: number; bookmarked: boolean };

/** The like as it is the moment it is pressed: the other way, the count one more or one less. */
export function pressLike(now: Reactions): Reactions {
  return {
    ...now,
    liked: !now.liked,
    likeCount: Math.max(0, now.likeCount + (now.liked ? -1 : 1)),
  };
}

export function pressBookmark(now: Reactions): Reactions {
  return { ...now, bookmarked: !now.bookmarked };
}

/** The server's answer: its count, not the one counted at the press (5.10). */
export function likeAnswered(now: Reactions, answer: LikeResponse): Reactions {
  return { ...now, liked: answer.liked, likeCount: answer.likeCount };
}

/** The like as it was before the press, after a failure; the bookmark is left as it is. */
export function likeReverted(now: Reactions, before: Reactions): Reactions {
  return { ...now, liked: before.liked, likeCount: before.likeCount };
}

/** The bookmark as it was before the press; the like is left as it is. */
export function bookmarkReverted(now: Reactions, before: Reactions): Reactions {
  return { ...now, bookmarked: before.bookmarked };
}

/** The 404's sentence: the tactic went away, or out of the viewer's reach, after it was opened. */
export const GONE = '이 택틱을 더 볼 수 없습니다. 화면을 새로 고쳐 주세요.';

/** Why a hidden tactic's fork is off, under the row and as a failure (5.10 "숨긴 택틱의 복제"). */
export const HIDDEN_FORK = '숨긴 택틱은 복제할 수 없습니다.';

/** What the row does when a press of it fails. */
export type Failure =
  /** The session ended (401): the login window, with "로그인이 끝났습니다." before its words. */
  | { kind: 'login' }
  /** The line under the row; [hidden]: the fork of a tactic hidden since it was opened (403). */
  | { kind: 'line'; text: string; hidden?: true };

/**
 * The failure of a like, a bookmark or a fork (direction.md 5.10): 401 is the login window, 404 the
 * row's own sentence, the fork's 403 `tacticHidden` the hidden one, and anything else (another 403
 * such as `csrf`, no answer, 5xx) the common sentence of the error list.
 */
export function failureOf(error: unknown, press: 'like' | 'bookmark' | 'fork'): Failure {
  if (error instanceof ApiError) {
    if (error.status === 401) return { kind: 'login' };
    if (error.status === 404) return { kind: 'line', text: GONE };
    if (press === 'fork' && error.status === 403 && error.code === 'tacticHidden') {
      return { kind: 'line', text: HIDDEN_FORK, hidden: true };
    }
  }
  return { kind: 'line', text: errorMessage(error) };
}

/** What the login window says logging in gives, by the button pressed (5.10). */
export const LOGIN_FOR = {
  like: '좋아요를 누를 수 있습니다.',
  bookmark: '북마크할 수 있습니다.',
  fork: '복제해서 쓸 수 있습니다.',
} as const;

/** The share window's failure line when the session ended (401; 5.10), before the login link. */
export const SHARE_SESSION_ENDED =
  '로그인이 끝났습니다. 다시 로그인하면 공개 범위를 바꿀 수 있습니다.';

/** The login window's words. A session that ended says so first (5.10). */
export function loginText(press: keyof typeof LOGIN_FOR, ended: boolean): string {
  return `${ended ? '로그인이 끝났습니다. ' : ''}로그인하면 ${LOGIN_FOR[press]}`;
}
