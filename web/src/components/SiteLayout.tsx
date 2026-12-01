import { type MouseEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { useAccount } from '../account';
import logoNight from '../assets/logo/mollu-archive-r4b-small-night.svg';
import logoPaper from '../assets/logo/mollu-archive-r4b-small-paper.svg';
import { isEditorPath, siteNavFor } from '../siteNav';
import { AccountMenu } from './AccountMenu';
import { MenuToggle } from './MenuToggle';
import { SiteNav } from './SiteNav';
import { SiteNotices } from './SiteNotices';
import { ThemeToggle } from './ThemeToggle';

/**
 * The frame of every screen (docs/design/direction.md 4.6, 5.1, 5.1a, 5.6): the paper band with
 * the logo, the theme button and the account menu on top with a sky line under it, the sidebar and
 * the page in the middle, and the notices with the legal links at the bottom. The bands reach the
 * screen's edges and keep their content in a 78rem frame by their padding alone. From 64rem the
 * sidebar's column stands left of the page, also while it has no item (a visitor today, and while
 * the account is asked for), so nothing moves when the member arrives.
 */
export function SiteLayout({ path, children }: { path: string; children: ReactNode }) {
  const { account } = useAccount();
  // A failed logout of the menu: too long for the header band, so it goes in a band under it. Only a
  // member has the menu's logout, and after a successful logout or an ended session the button
  // that would clear the text is gone, so the band shows for a member only.
  const [logoutError, setLogoutError] = useState<string | null>(null);
  // Below 64rem the header folds its menu (the sidebar's items and the account's) behind a menu
  // button (direction.md 5.1 "폰 헤더", 5.1a). It
  // is open for the path it was opened on, so a new screen starts with it closed. Every screen is
  // a page load today (navigation.ts), which closes it too.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === path;
  const menuId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const groups = siteNavFor(account.status === 'member');
  const editor = isEditorPath(path);

  // The skip link moves the focus itself: following "#main" would be a history move, which the
  // router hears, and the editor would ask whether to leave. The page takes a tabindex only while
  // the focus put there stays: WebKit gives a pressed button's focus to the nearest focusable
  // ancestor, so a page that kept it would hold the focus after every press inside it, and the
  // editor would no longer move to a refused save's panel.
  const skip = (event: MouseEvent) => {
    event.preventDefault();
    const main = mainRef.current;
    if (!main) return;
    const done = () => {
      main.removeAttribute('tabindex');
      main.removeEventListener('blur', done);
      main.removeEventListener('pointerdown', done);
    };
    main.tabIndex = -1;
    main.addEventListener('blur', done);
    main.addEventListener('pointerdown', done);
    main.focus();
    main.scrollIntoView?.();
  };

  // Esc closes it and gives the focus back to the menu button.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpenOn(null);
      toggleRef.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return (
    <div className={editor ? 'site site-framed is-editor' : 'site site-framed'}>
      {/* biome-ignore lint/a11y/useValidAnchor: a real link to the page, see skip above */}
      <a className="skip-link" href="#main" onClick={skip}>
        본문으로 건너뛰기
      </a>
      <header className="site-header">
        <div className="site-band">
          {/* The home link is the logo, the small version S4 (direction.md 5.1). Its name is the
              label, so the images say nothing; styles.css shows the paper one in light and the
              night one in dark. Vite gives them a hashed name under /assets/. */}
          <a className="site-name" href="/" aria-label="몰루 아카이브">
            <img
              className="site-logo site-logo-paper"
              src={logoPaper}
              alt=""
              width={189}
              height={72}
            />
            <img
              className="site-logo site-logo-night"
              src={logoNight}
              alt=""
              width={189}
              height={72}
            />
          </a>
          {/* The theme button and the account menu, together at the band's end (direction.md 5.1).
              The button is not the account's, so it stays out of the menu's navigation. Below
              64rem the menu button shows and the menu, the sidebar's items over the account's,
              folds under the first line, inside the band and above its sky line; styles.css does
              the folding, and shows the menu's copy of the items there only. */}
          <div className="site-tools">
            <ThemeToggle />
            <MenuToggle
              ref={toggleRef}
              controls={menuId}
              expanded={open}
              onToggle={() => setOpenOn(open ? null : path)}
            />
            <div id={menuId} className="header-menu" data-open={open || undefined}>
              <SiteNav className="menu-nav" groups={groups} path={path} />
              <AccountMenu path={path} onLogoutError={setLogoutError} />
            </div>
          </div>
        </div>
        {account.status === 'member' && logoutError && (
          <p role="alert" className="header-alert">
            {logoutError}
          </p>
        )}
      </header>
      <div className="site-body">
        {/* A new screen is a new sidebar (the key): no panel of the rail stays open. */}
        <SiteNav key={path} className="sidebar" groups={groups} path={path} rail={editor} />
        <main id="main" ref={mainRef} className="page">
          {children}
        </main>
      </div>
      <footer className="site-footer">
        <SiteNotices />
        {/* The legal links, and the license text of the fonts the site serves
            (docs/design/direction.md 5.6): it carries the credit of GyeonggiTitle's rights holder,
            Gyeonggi Province, as the KOGL type 1 mark on the official page asks (whether that mark
            covers the files is unknown, NOTICE.txt), and the OFL 1.1 text that Pretendard asks to
            go with the font. */}
        <nav className="footer-links" aria-label="약관">
          <a href="/terms">이용약관</a>
          <a href="/privacy">개인정보처리방침</a>
          <a href="/licenses/fonts.txt">글꼴 라이선스</a>
        </nav>
      </footer>
    </div>
  );
}
