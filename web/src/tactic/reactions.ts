import { ApiError, type LikeResponse } from '../api';
import { codeMessage, errorMessage, suspendedText } from '../errorMessages';

// The read screen's button row (direction.md 5.10 "읽기 화면 버튼 줄"): the like changes at the
// press, before the answer, and goes back when the server says no. It also keeps the tactic in the
// member's liked list (the list's "좋아요한 택틱", 5.9; bookmarks were merged into likes).

/** What the row shows of the viewer's like. */
export type Reactions = { liked: boolean; likeCount: number };

/** The like as it is the moment it is pressed: the other way, the count one more or one less. */
export function pressLike(now: Reactions): Reactions {
  return {
    ...now,
    liked: !now.liked,
    likeCount: Math.max(0, now.likeCount + (now.liked ? -1 : 1)),
  };
}

/** The server's answer: its count, not the one counted at the press (5.10). */
export function likeAnswered(now: Reactions, answer: LikeResponse): Reactions {
  return { ...now, liked: answer.liked, likeCount: answer.likeCount };
}

/** The like as it was before the press, after a failure. */
export function likeReverted(now: Reactions, before: Reactions): Reactions {
  return { ...now, liked: before.liked, likeCount: before.likeCount };
}

/** The 404's sentence: the tactic went away, or out of the viewer's reach, after it was opened. */
export const GONE = '이 택틱을 더 볼 수 없습니다. 화면을 새로 고쳐 주세요.';

/** Why a hidden tactic's fork is off, under the row and as a failure (5.10 "숨긴 택틱의 복제"). */
export const HIDDEN_FORK = codeMessage('tacticHidden');

/** What the row does when a press of it fails. */
export type Failure =
  /** The session ended (401): the login window, with "로그인이 끝났습니다." before its words. */
  | { kind: 'login' }
  /** The line under the row; [hidden]: the fork of a tactic hidden since it was opened (403). */
  | { kind: 'line'; text: string; hidden?: true };

/**
 * The failure of a like or a fork (direction.md 5.10): 401 is the login window, 404 the
 * row's own sentence, the fork's 403 `tacticHidden` the hidden one, a 403 `writeSuspended` the
 * suspended member's (design standard 59.5), and anything else (another 403
 * such as `csrf`, no answer, 5xx) the common sentence of the error list.
 */
export function failureOf(error: unknown, press: 'like' | 'fork'): Failure {
  if (error instanceof ApiError) {
    if (error.status === 401) return { kind: 'login' };
    if (error.status === 404) return { kind: 'line', text: GONE };
    if (press === 'fork' && error.status === 403 && error.code === 'tacticHidden') {
      return { kind: 'line', text: HIDDEN_FORK, hidden: true };
    }
    if (error.status === 403 && error.code === 'writeSuspended') {
      return { kind: 'line', text: suspendedText(press === 'fork' ? '복제할' : '좋아요를 누를') };
    }
  }
  return { kind: 'line', text: errorMessage(error) };
}

/** What the login window says logging in gives, by the button pressed (5.10). */
export const LOGIN_FOR = {
  like: '좋아요를 누를 수 있습니다.',
  fork: '복제해서 쓸 수 있습니다.',
  report: '신고할 수 있습니다.',
} as const;

/** The share window's failure line when the session ended (401; 5.10), before the login link. */
export const SHARE_SESSION_ENDED =
  '로그인이 만료되었습니다. 다시 로그인하면 공개 범위를 바꿀 수 있습니다.';

/** The login window's words. A session that ended says so first (5.10). */
export function loginText(press: keyof typeof LOGIN_FOR, ended: boolean): string {
  return `${ended ? '로그인이 만료되었습니다. ' : ''}로그인하면 ${LOGIN_FOR[press]}`;
}
