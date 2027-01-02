import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { fetchMe, logout, type Me, type WriteSuspension } from './api';
import type { Viewer } from './siteNav';

/** Who is looking at the screen, from `GET /api/v1/me`. */
export type Account =
  | { status: 'loading' }
  | { status: 'member'; me: Me }
  /**
   * `sessionEnded`: a member a moment ago, until the server said 401. `loggedOut`: a member a
   * moment ago, who pressed 로그아웃 on this page. `withdrawn`: a member a moment ago, who left the
   * service on 내 정보 (direction.md 5.10b).
   */
  | { status: 'visitor'; sessionEnded?: true; loggedOut?: true; withdrawn?: true }
  | { status: 'failed'; error: unknown };

type AccountValue = {
  account: Account;
  /** After a change the server answered with the member (a new display name). */
  setMe: (me: Me) => void;
  /** After the server said 401 to a member's request: the session ended. */
  setSessionEnded: () => void;
  /** After `DELETE /me` answered 204: a visitor, who left the service. */
  setWithdrawn: () => void;
  /**
   * After home showed "탈퇴했습니다.": a visitor like one who logged out, so a member page reached
   * again (back) goes home without the notice.
   */
  setWithdrawnShown: () => void;
  /** `POST /logout`, then a visitor. Throws when the server did not log out. */
  logOut: () => Promise<void>;
  /**
   * Whether 로그아웃 may go on: the screen's question when it set one (the editor with edits not
   * saved asks whether to leave them), else true at once, so that a logout with no question
   * starts in the same task as the press. [say] shows why not where the press was, for a press in
   * the menu drawer, whose modal covers the page's toasts; null takes the words back.
   */
  mayLogOut: (say?: Say) => true | Promise<boolean>;
  /** The screen's question for [mayLogOut], or null to take it back. */
  setLogoutQuestion: (ask: LogoutQuestion | null) => void;
  /**
   * Takes the last failed logout's error toast away and, for a member still, raises the next by
   * [raise] (LogoutButton), which answers its dismiss. It goes once the person is no longer a
   * member, not with the button, which folding the rail unmounts. Null only takes it away.
   */
  holdLogoutFailure: (raise: (() => () => void) | null) => void;
};

type Say = (message: string | null) => void;
type LogoutQuestion = (say?: Say) => Promise<boolean>;

const AccountContext = createContext<AccountValue | null>(null);

/**
 * Asks the server once per page load. The account menu and the pages share the answer, so a new
 * display name shows in both at once.
 */
export function AccountProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<Account>({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    fetchMe(controller.signal)
      .then((me) => setAccount(me ? { status: 'member', me } : { status: 'visitor' }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setAccount({ status: 'failed', error });
      });
    return () => controller.abort();
  }, []);

  // An answer may come after a logout that was quicker (a rename sent just before it): it is
  // about a session that is gone, so it changes only a member.
  const setMe = useCallback(
    (me: Me) => setAccount((now) => (now.status === 'member' ? { status: 'member', me } : now)),
    [],
  );
  const setSessionEnded = useCallback(
    () =>
      setAccount((now) =>
        now.status === 'member' ? { status: 'visitor', sessionEnded: true } : now,
      ),
    [],
  );
  const setWithdrawn = useCallback(() => setAccount({ status: 'visitor', withdrawn: true }), []);
  const setWithdrawnShown = useCallback(
    () =>
      setAccount((now) =>
        now.status === 'visitor' && now.withdrawn ? { status: 'visitor', loggedOut: true } : now,
      ),
    [],
  );
  const logOut = useCallback(async () => {
    await logout();
    setAccount({ status: 'visitor', loggedOut: true });
  }, []);

  // A ref, not state: setting the question draws nothing.
  const question = useRef<LogoutQuestion | null>(null);
  const mayLogOut = useCallback((say?: Say) => question.current?.(say) ?? true, []);
  const setLogoutQuestion = useCallback((ask: LogoutQuestion | null) => {
    question.current = ask;
  }, []);

  const logoutFailure = useRef<(() => void) | null>(null);
  // Whether the account is a member's now: a logout may fail after another request ended the
  // session, and a visitor gets no toast about it.
  const memberNow = useRef(false);
  const holdLogoutFailure = useCallback((raise: (() => () => void) | null) => {
    logoutFailure.current?.();
    logoutFailure.current = raise !== null && memberNow.current ? raise() : null;
  }, []);
  const member = account.status === 'member';
  useEffect(() => {
    memberNow.current = member;
    if (!member) holdLogoutFailure(null);
  }, [member, holdLogoutFailure]);

  const value = useMemo(
    () => ({
      account,
      setMe,
      setSessionEnded,
      setWithdrawn,
      setWithdrawnShown,
      logOut,
      mayLogOut,
      setLogoutQuestion,
      holdLogoutFailure,
    }),
    [
      account,
      setMe,
      setSessionEnded,
      setWithdrawn,
      setWithdrawnShown,
      logOut,
      mayLogOut,
      setLogoutQuestion,
      holdLogoutFailure,
    ],
  );
  return <AccountContext value={value}>{children}</AccountContext>;
}

/** The account as the menu and the page guards see it (siteNav.ts): a failed /me is a guest. */
export function viewerOf(account: Account): Viewer {
  if (account.status === 'loading') return 'loading';
  if (account.status !== 'member') return 'guest';
  return account.me.role === 'admin' ? 'admin' : 'member';
}

export function useAccount(): AccountValue {
  const value = use(AccountContext);
  if (!value) throw new Error('useAccount needs an AccountProvider above it');
  return value;
}

/** The signed-in member's write suspension (spec 11.3), or null for anyone who may write. */
export function useWriteSuspension(): WriteSuspension | null {
  const { account } = useAccount();
  return account.status === 'member' ? (account.me.writeSuspension ?? null) : null;
}
