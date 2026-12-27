import { useEffect, useRef, useState } from 'react';
import { useBlocker } from 'react-router';
import { useAccount } from '../../account';
import { clockText } from '../../tactic/format';
import { Dialog } from '../Dialog';
import { useGameButton } from '../GameButton';

/**
 * Leaving with edits not saved (plan step 8, section 4.7): a move by the router to another
 * address (a menu item included) is held by `useBlocker` and asks first; so does 로그아웃 (the
 * account's `mayLogOut`), after which the editor would be gone. A reload, a closed tab, the logo
 * or a footer link (an `<a href>`, a whole new page) is held by the browser's own `beforeunload`
 * question. A move inside the same address (a hash, a search) is not held.
 *
 * The site's own window says what becomes of the edits (direction.md 5.8 "떠나기 확인"): whether
 * the server's draft holds them. [onAsk] sends the draft as the window opens, and as the page goes
 * away or out of sight (the browser's question, a closed tab, a phone that switches apps), so that
 * the last edits do not wait for the pause before a draft.
 */
export function LeaveGuard({
  dirty,
  keptAt,
  onAsk,
  onLeave,
}: {
  dirty: boolean;
  /** When the draft that holds the content as it is now was written, or null when none does. */
  keptAt: string | null;
  onAsk: () => void;
  /** The page goes away: sends the draft even past a write on its way. */
  onLeave: () => void;
}) {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && currentLocation.pathname !== nextLocation.pathname,
  );
  const { setLogoutQuestion } = useAccount();
  // A logout that waits for the answer: called with true to go on with it.
  const [logout, setLogout] = useState<((leave: boolean) => void) | null>(null);
  const blocked = blocker.state === 'blocked';
  const asking = blocked || logout !== null;
  // The two answers are one family (direction.md 5.2 "Four colours by role"): 계속 편집 the small
  // white ig-sub; 나가기 the yellow ig-final with the draft kept, else the red ig-danger (edits lost).
  const finalLook = useGameButton('final', { small: true });
  const dangerLook = useGameButton('danger', { small: true });
  const subLook = useGameButton('sub', { small: true });

  const ask = useRef(onAsk);
  ask.current = onAsk;
  const leaving = useRef(onLeave);
  leaving.current = onLeave;
  useEffect(() => {
    if (!dirty) return;
    const hold = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      ask.current();
    };
    // Not on beforeunload: the visitor may stay, and the draft sent past the line would meet the
    // write after it with a 409.
    const gone = () => leaving.current();
    const hidden = () => {
      if (document.visibilityState === 'hidden') ask.current();
    };
    window.addEventListener('beforeunload', hold);
    window.addEventListener('pagehide', gone);
    document.addEventListener('visibilitychange', hidden);
    return () => {
      window.removeEventListener('beforeunload', hold);
      window.removeEventListener('pagehide', gone);
      document.removeEventListener('visibilitychange', hidden);
    };
  }, [dirty]);

  useEffect(() => {
    if (!dirty) return;
    setLogoutQuestion(() => new Promise<boolean>((resolve) => setLogout(() => resolve)));
    return () => setLogoutQuestion(null);
  }, [dirty, setLogoutQuestion]);

  useEffect(() => {
    if (asking) ask.current();
  }, [asking]);

  // Saved meanwhile (or the edits went back): a held move or logout goes on by itself.
  useEffect(() => {
    if (blocker.state === 'blocked' && !dirty) blocker.proceed();
  }, [blocker, dirty]);
  useEffect(() => {
    if (logout && !dirty) {
      logout(true);
      setLogout(null);
    }
  }, [logout, dirty]);
  // An editor that goes away while a logout waits (the page behind the window is inert, so hardly
  // ever) lets that logout go: there are no edits left to keep.
  const waiting = useRef(logout);
  waiting.current = logout;
  useEffect(() => () => waiting.current?.(true), []);

  if (!asking) return null;
  const answer = (leave: boolean) => {
    if (logout) {
      logout(leave);
      setLogout(null);
    } else if (leave) blocker.proceed?.();
    else blocker.reset?.();
  };
  const kept = keptAt !== null;
  // Keys, so that the button with the focus stays the same element when the two change places.
  const stay = (
    <button
      key="stay"
      type="button"
      className={`${subLook.className} dialog-cancel`}
      style={subLook.style}
      onClick={() => answer(false)}
    >
      계속 편집
    </button>
  );
  const leave = (
    <button
      key="leave"
      type="button"
      className={(kept ? finalLook : dangerLook).className}
      style={(kept ? finalLook : dangerLook).style}
      onClick={() => answer(true)}
    >
      나가기
    </button>
  );
  return (
    <Dialog
      title="편집기에서 나갈까요?"
      onClose={() => answer(false)}
      initialFocus=".dialog-cancel"
    >
      <div className="dialog-body">
        <p>
          저장하지 않은 편집 내용이 있습니다.{' '}
          {keptAt === null
            ? '임시저장하지 못한 편집 내용은 사라집니다.'
            : `임시저장본(${clockText(keptAt, new Date(), true)})은 남아, 다음에 열면 이어서 편집할 수 있습니다.`}{' '}
          택틱 페이지에는 저장해야 보입니다.
        </p>
      </div>
      <p className="dialog-actions">{kept ? [stay, leave] : [leave, stay]}</p>
    </Dialog>
  );
}
