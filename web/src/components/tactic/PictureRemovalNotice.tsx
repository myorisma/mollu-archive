import type { PictureRemoval } from '../../api';

/** The address the author writes to for a picture to be put back (spec 11.4). */
const CONTACT = 'molluarchive.app@gmail.com';

/** How many pictures [removals] name, over all of them. */
export const removedCount = (removals: readonly PictureRemoval[] | null | undefined) =>
  (removals ?? []).reduce((sum, each) => sum + each.pictureIds.length, 0);

/** The reasons, each once, in the order given (newest removal first). */
const reasonsOf = (removals: readonly PictureRemoval[]) => [
  ...new Set(removals.map((each) => each.reason)),
];

/** "n장" line of My tactics and the notice (design standard 60). */
export const removedLine = (count: number) => `관리자가 카드 그림 ${count}장을 지웠습니다`;

/**
 * The note for the author of a tactic whose card pictures an admin removed (design standard 60):
 * what happened, why, and how to ask for the picture to be put back. Nothing when there is no
 * removal, as for a reader who is not the author. [className] adds the editor's spacing.
 */
export function PictureRemovalNotice({
  removals,
  className = 'read-notice',
}: {
  removals: readonly PictureRemoval[] | null | undefined;
  className?: string;
}) {
  const count = removedCount(removals);
  if (!removals || count === 0) return null;
  return (
    <p role="note" className={className}>
      {removedLine(count)}. 다른 사람에게는 그림 없이 보입니다.
      <span className="read-notice-reason">지운 이유: {reasonsOf(removals).join(' · ')}</span>
      <span className="read-notice-reason read-notice-small">
        권리가 있다면{' '}
        <a className="nowrap" href={`mailto:${CONTACT}`}>
          {CONTACT}
        </a>
        으로 다시 게시를 요청할 수 있습니다.
      </span>
    </p>
  );
}
