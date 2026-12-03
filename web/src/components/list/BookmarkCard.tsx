import { useRef, useState } from 'react';
import { setBookmark, type TacticListItem } from '../../api';
import {
  BOOKMARKED,
  type BookmarkRow,
  pressRow,
  rowAnswered,
  rowFailed,
  rowNotice,
} from '../../tactic/bookmarkRow';
import { BookmarkIcon } from '../icons';
import { SummaryCard } from '../tactic/SummaryCard';

/**
 * A card of the list with the bookmark filter on, with "북마크 빼기" at its bottom (direction.md 5.9
 * "북마크 filter"): pressed, the bookmark goes in place and the card stays as "다시 북마크" with the
 * status line beside it until the list is fetched again. A failure brings the name back and says
 * why in the card's notice place; 401 is the login popup (5.10).
 */
export function BookmarkCard({
  item,
  onSessionEnded,
}: {
  item: TacticListItem;
  onSessionEnded: (button: HTMLElement | null) => void;
}) {
  const [row, setRow] = useState<BookmarkRow>(BOOKMARKED);
  const button = useRef<HTMLButtonElement>(null);
  const waiting = useRef(false);
  const notice = rowNotice(row);

  async function press() {
    if (waiting.current) return;
    waiting.current = true;
    const before = row;
    setRow(pressRow(before));
    try {
      const answer = await setBookmark(item.publicId, !before.bookmarked);
      setRow((now) => rowAnswered(now, answer));
    } catch (error: unknown) {
      const failed = rowFailed(pressRow(before), before, error);
      setRow(failed.row);
      if (failed.login) onSessionEnded(button.current);
    } finally {
      waiting.current = false;
    }
  }

  return (
    <SummaryCard item={item}>
      <div className="summary-tools">
        <button
          ref={button}
          type="button"
          className="tool-button"
          // No aria-pressed: the name is the action and changes with it. The title tells the cards'
          // buttons apart; the words shown come first (WCAG 2.5.3).
          aria-label={`${row.bookmarked ? '북마크 빼기' : '다시 북마크'}: ${item.title.trim() || '(제목 없음)'}`}
          onClick={press}
        >
          <BookmarkIcon on={row.bookmarked} />
          {row.bookmarked ? '북마크 빼기' : '다시 북마크'}
        </button>
        <span className="summary-status" role="status">
          {notice && !notice.alert ? notice.text : ''}
        </span>
        {notice?.alert && (
          <p role="alert" className="summary-failure">
            {notice.text}
          </p>
        )}
      </div>
    </SummaryCard>
  );
}
