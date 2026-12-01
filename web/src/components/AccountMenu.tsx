import { useAccount } from '../account';
import { teacherName } from '../displayName';
import { LogoutButton } from './LogoutButton';

type Props = {
  /** The screen's path (the router's, tidied by navigation.ts `tidyPath`): its item is marked as the current page. */
  path: string;
  /** A failed logout's text, and `null` when logout is pressed again (SiteLayout shows it). */
  onLogoutError: (message: string | null) => void;
};

/**
 * The account menu in the header: "{name} 선생님" and "로그아웃" for a member, "로그인" for anyone
 * else; the member's screens are in the sidebar (docs/design/direction.md 5.1, 5.1a). Spaces part
 * them, not a separator, and "로그인" is `aria-current="page"` on its screen. No item while the
 * server has not answered yet, so a member does not see "로그인" flash.
 */
export function AccountMenu({ path, onLogoutError }: Props) {
  const { account } = useAccount();

  return (
    <nav className="account-menu" aria-label="계정">
      {account.status === 'member' ? (
        <>
          <span className="account-name">{teacherName(account.me)}</span>
          <LogoutButton className="link-button" onError={onLogoutError} />
        </>
      ) : account.status === 'loading' ? (
        // The narrow menu's account rows, opened before the server answers: one line of text in
        // their place, not an empty space under the dotted line. styles.css shows it below 64rem
        // only; the wide header still shows nothing (direction.md 5.1a).
        <span className="account-loading">불러오는 중입니다.</span>
      ) : (
        // Also when /me failed: logging in again is the one thing the menu can offer.
        <a href="/login" aria-current={path === '/login' ? 'page' : undefined}>
          로그인
        </a>
      )}
    </nav>
  );
}
