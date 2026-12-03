import { useEffect, useRef } from 'react';
import { useBlocker } from 'react-router';
import { clockText } from '../../tactic/format';
import { Dialog } from '../Dialog';

/**
 * Leaving with edits not saved (plan step 8, section 4.7): a move by the router to another
 * address (a menu item included) is held by `useBlocker` and asks first; a reload, a closed tab,
 * the logo or a footer link (an `<a href>`, a whole new page) is held by the browser's own `beforeunload` question. A move
 * inside the same address (a hash, a search) is not held.
 *
 * The site's own window says what becomes of the edits (direction.md 5.8 "떠나기 확인"): whether
 * the server's draft holds them. [onAsk] sends the draft as the window opens.
 */
export function LeaveGuard({
  dirty,
  keptAt,
  onAsk,
}: {
  dirty: boolean;
  /** When the draft that holds the content as it is now was written, or null when none does. */
  keptAt: string | null;
  onAsk: () => void;
}) {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && currentLocation.pathname !== nextLocation.pathname,
  );
  const blocked = blocker.state === 'blocked';

  useEffect(() => {
    if (!dirty) return;
    const hold = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', hold);
    return () => window.removeEventListener('beforeunload', hold);
  }, [dirty]);

  const ask = useRef(onAsk);
  ask.current = onAsk;
  useEffect(() => {
    if (blocked) ask.current();
  }, [blocked]);

  // Saved meanwhile (or the edits went back): a held move goes on by itself.
  useEffect(() => {
    if (blocker.state === 'blocked' && !dirty) blocker.proceed();
  }, [blocker, dirty]);

  if (blocker.state !== 'blocked') return null;
  const kept = keptAt !== null;
  // Keys, so that the button with the focus stays the same element when the two change places.
  const stay = (
    <button
      key="stay"
      type="button"
      className={`${kept ? 'tool-button' : 'primary-button'} dialog-cancel`}
      onClick={() => blocker.reset()}
    >
      계속 편집
    </button>
  );
  const leave = (
    <button
      key="leave"
      type="button"
      className={kept ? 'primary-button' : 'tool-button danger'}
      onClick={() => blocker.proceed()}
    >
      떠나기
    </button>
  );
  return (
    <Dialog
      title="편집기를 떠날까요?"
      onClose={() => blocker.reset()}
      initialFocus=".dialog-cancel"
    >
      <div className="dialog-body">
        <p>
          저장하지 않은 편집이 있습니다.{' '}
          {keptAt === null
            ? '임시저장하지 못한 편집은 사라집니다.'
            : `임시저장본(${clockText(keptAt)})은 남아, 다음에 열면 이어서 고칠 수 있습니다.`}{' '}
          읽기 화면에는 저장해야 보입니다.
        </p>
      </div>
      <p className="dialog-actions">{kept ? [stay, leave] : [leave, stay]}</p>
    </Dialog>
  );
}
