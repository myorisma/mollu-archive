import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { fetchMe, logout, type Me } from './api';

/** Who is looking at the screen, from `GET /api/v1/me`. */
export type Account =
  | { status: 'loading' }
  | { status: 'member'; me: Me }
  /** `sessionEnded`: a member a moment ago, until the server said 401. */
  | { status: 'visitor'; sessionEnded?: true }
  | { status: 'failed'; error: unknown };

type AccountValue = {
  account: Account;
  /** After a change the server answered with the member (a new display name). */
  setMe: (me: Me) => void;
  /** After the server said 401 to a member's request: the session ended. */
  setSessionEnded: () => void;
  /** `POST /logout`, then a visitor. Throws when the server did not log out. */
  logOut: () => Promise<void>;
};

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
  const logOut = useCallback(async () => {
    await logout();
    setAccount({ status: 'visitor' });
  }, []);

  const value = useMemo(
    () => ({ account, setMe, setSessionEnded, logOut }),
    [account, setMe, setSessionEnded, logOut],
  );
  return <AccountContext value={value}>{children}</AccountContext>;
}

export function useAccount(): AccountValue {
  const value = use(AccountContext);
  if (!value) throw new Error('useAccount needs an AccountProvider above it');
  return value;
}
