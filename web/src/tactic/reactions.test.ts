import { describe, expect, it } from 'vitest';
import { ApiError } from '../api';
import { codeMessage } from '../errorMessages';
import {
  bookmarkReverted,
  failureOf,
  GONE,
  HIDDEN_FORK,
  likeAnswered,
  likeReverted,
  loginText,
  pressBookmark,
  pressLike,
  type Reactions,
} from './reactions';

const NONE: Reactions = { liked: false, likeCount: 4, bookmarked: false };

describe('the like and the bookmark at the press', () => {
  it('turns the like on and counts one more, then off and one less', () => {
    const on = pressLike(NONE);
    expect(on).toEqual({ liked: true, likeCount: 5, bookmarked: false });
    expect(pressLike(on)).toEqual(NONE);
  });

  it('never counts below zero', () => {
    expect(pressLike({ liked: true, likeCount: 0, bookmarked: false }).likeCount).toBe(0);
  });

  it('takes the count of the answer, not the one counted at the press', () => {
    const pressed = pressLike(NONE);
    expect(likeAnswered(pressed, { liked: true, likeCount: 9 })).toEqual({
      liked: true,
      likeCount: 9,
      bookmarked: false,
    });
  });

  it('goes back to before the press, and leaves the other button as it is', () => {
    const both = pressBookmark(pressLike(NONE));
    expect(likeReverted(both, NONE)).toEqual({ ...NONE, bookmarked: true });
    expect(bookmarkReverted(both, NONE)).toEqual({ ...NONE, liked: true, likeCount: 5 });
  });
});

describe('failureOf', () => {
  it.each(['like', 'bookmark', 'fork'] as const)(
    'opens the login window on a 401 (%s)',
    (press) => {
      expect(failureOf(new ApiError(401, 'unauthenticated'), press)).toEqual({ kind: 'login' });
    },
  );

  it.each(['like', 'bookmark', 'fork'] as const)(
    'says the tactic is gone on a 404 (%s)',
    (press) => {
      expect(failureOf(new ApiError(404, 'tacticNotFound'), press)).toEqual({
        kind: 'line',
        text: GONE,
      });
      expect(GONE).toBe('이 택틱을 더 볼 수 없습니다. 화면을 새로 고쳐 주세요.');
    },
  );

  it("says a fork's tacticHidden in the hidden sentence, and marks it", () => {
    expect(failureOf(new ApiError(403, 'tacticHidden'), 'fork')).toEqual({
      kind: 'line',
      text: HIDDEN_FORK,
      hidden: true,
    });
  });

  it('says another 403 in the common sentence', () => {
    expect(failureOf(new ApiError(403, 'csrf'), 'like')).toEqual({
      kind: 'line',
      text: codeMessage('csrf'),
    });
    expect(failureOf(new ApiError(403, 'tacticHidden'), 'like')).toEqual({
      kind: 'line',
      text: codeMessage('tacticHidden'),
    });
  });

  it('says no answer and a 5xx in the common sentence', () => {
    expect(failureOf(new TypeError('Failed to fetch'), 'bookmark')).toEqual({
      kind: 'line',
      text: '서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
    });
    expect(failureOf(new ApiError(503, null), 'fork')).toEqual({
      kind: 'line',
      text: '요청을 처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요. (HTTP 503)',
    });
  });
});

describe('loginText', () => {
  it('names what the press would have done', () => {
    expect(loginText('like', false)).toBe('로그인하면 좋아요를 누를 수 있습니다.');
    expect(loginText('bookmark', false)).toBe('로그인하면 북마크할 수 있습니다.');
    expect(loginText('fork', false)).toBe('로그인하면 복제해서 쓸 수 있습니다.');
  });

  it('says first that the session ended', () => {
    expect(loginText('like', true)).toBe(
      '로그인이 끝났습니다. 로그인하면 좋아요를 누를 수 있습니다.',
    );
  });
});
