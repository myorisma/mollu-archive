import { Link } from 'react-router';

/** The recruitment guide's address (plan 2026-12-22 9; the route table reads it). */
export const RECRUITMENT_GUIDE_PATH = '/guides/recruitment';

/**
 * A link to the recruitment guide (direction.md 72.8): "모집 규칙 안내" at the right of the h1 row,
 * or "자세히 보기" at the end of a help bubble. From the form it opens a new tab, so the typed
 * record stays (design answer on R3, 2026-12-23); the hidden "(새 탭)" says so (51.2b).
 */
export function GuideLink({
  words = '모집 규칙 안내',
  newTab,
  className = 'text-action is-compact rr-guide-link',
}: {
  words?: string;
  newTab: boolean;
  className?: string;
}) {
  return (
    <Link
      className={className}
      to={RECRUITMENT_GUIDE_PATH}
      target={newTab ? '_blank' : undefined}
      rel={newTab ? 'noopener' : undefined}
    >
      {words}
      {newTab && (
        <>
          {' '}
          <span className="visually-hidden">(새 탭)</span>
        </>
      )}
    </Link>
  );
}
