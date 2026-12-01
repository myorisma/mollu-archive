import { describe, expect, it } from 'vitest';
import { ApiError } from '../api';
import {
  BOOKMARKED,
  pressRow,
  rowAnswered,
  rowFailed,
  rowNotice,
  UNBOOKMARKED,
} from './bookmarkRow';
import { GONE } from './reactions';

describe('a card of the bookmark screen', () => {
  it('takes the bookmark back at the press and says so', () => {
    const pressed = pressRow(BOOKMARKED);
    expect(pressed).toEqual({ bookmarked: false, waiting: true, failure: null });
    expect(rowNotice(pressed)).toEqual({ text: UNBOOKMARKED, alert: false });
    const answered = rowAnswered(pressed, { bookmarked: false });
    expect(answered.waiting).toBe(false);
    expect(rowNotice(answered)?.text).toBe('북마크에서 뺐습니다. 새로 고치면 목록에서 사라집니다.');
  });

  it('bookmarks again, with nothing beside the button', () => {
    const back = rowAnswered(pressRow(rowAnswered(pressRow(BOOKMARKED), { bookmarked: false })), {
      bookmarked: true,
    });
    expect(back).toEqual(BOOKMARKED);
    expect(rowNotice(back)).toBeNull();
  });

  it('brings the name back on a failure and says why in the notice place', () => {
    const before = BOOKMARKED;
    const gone = rowFailed(pressRow(before), before, new ApiError(404, 'tacticNotFound'));
    expect(gone).toEqual({
      row: { bookmarked: true, waiting: false, failure: GONE },
      login: false,
    });
    expect(rowNotice(gone.row)).toEqual({ text: GONE, alert: true });

    const offline = rowFailed(pressRow(before), before, new TypeError('Failed to fetch'));
    expect(offline.row.failure).toBe('서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
    const csrf = rowFailed(pressRow(before), before, new ApiError(403, 'csrf'));
    expect(csrf.row.failure).toBe(
      '요청을 확인하지 못했습니다. 화면을 새로 고친 뒤 다시 시도해 주세요.',
    );
    // The next press takes the failure away.
    expect(pressRow(gone.row).failure).toBeNull();
  });

  it('asks for the login when the session ended (401), with no line', () => {
    const before = rowAnswered(pressRow(BOOKMARKED), { bookmarked: false });
    const ended = rowFailed(pressRow(before), before, new ApiError(401, 'unauthenticated'));
    expect(ended).toEqual({
      row: { bookmarked: false, waiting: false, failure: null },
      login: true,
    });
  });
});
