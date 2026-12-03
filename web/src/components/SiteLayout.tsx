import { type MouseEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { useAccount, viewerOf } from '../account';
import logoNight from '../assets/logo/mollu-archive-r4b-small-night.svg';
import logoPaper from '../assets/logo/mollu-archive-r4b-small-paper.svg';
import { REFERENCES_PATH, REFERENCES_TITLE } from '../references';
import { isEditorPath, siteNavFor } from '../siteNav';
import { MenuToggle } from './MenuToggle';
import { SiteNav } from './SiteNav';
import { SiteNotices } from './SiteNotices';
import { ThemeToggle } from './ThemeToggle';

/**
 * The frame of every screen (docs/design/direction.md 4.6, 5.1, 5.1a, 5.6): the paper band with
 * the logo and the theme button on top with a sky line under it (from 2026-12-04 the account lives
 * in the sidebar, 5.1a), the sidebar and the page in the middle, and the notices with the legal
 * links at the bottom. The bands reach the screen's edges and keep their content in a 78rem frame
 * by their padding alone. From 64rem the sidebar's column stands left of the page.
 */
export function SiteLayout({ path, children }: { path: string; children: ReactNode }) {
  const { account } = useAccount();
  // A failed logout of the account place: too long for its row, so it goes in a band under the
  // header (5.1). Only a member has the logout, and after a successful logout or an ended session
  // the button that would clear the text is gone, so the band shows for a member only.
  const [logoutError, setLogoutError] = useState<string | null>(null);
  // Below 64rem the header folds its menu (the sidebar's items with the account place) behind a
  // menu button (direction.md 5.1 "폰 헤더", 5.1a). It is open for the path it was opened on, so a
  // new screen starts with it closed. A press on one of its items closes it as well, the current
  // page's included.
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === path;
  const menuId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const groups = siteNavFor(viewerOf(account));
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

  // A press on an item closes the menu, which hides the item that had the focus: the focus goes
  // to the menu button, as on Esc. A new screen reached by the press (a PUSH) then takes it on to
  // its h1 (useArrivalFocus); a move that brings no h1 focus leaves it here: the current page's
  // item (a replace), a guard's redirect (a replace), or the editor's leave question, which gives
  // it back here on "계속 편집".
  const closeByItem = () => {
    setOpenOn(null);
    toggleRef.current?.focus();
  };

  // Esc closes it and gives the focus back to the menu button.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Esc in a dialog over the page (the login popup) closes that dialog alone.
      if ((event.target as Element | null)?.closest?.('dialog')) return;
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
          {/* The theme button alone at the band's end (direction.md 5.1, from 2026-12-04). Below
              64rem the menu button shows and the menu, the sidebar's items with the account place,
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
              <SiteNav
                className="menu-nav"
                groups={groups}
                path={path}
                onLogoutError={setLogoutError}
                onNavigate={closeByItem}
              />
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
        <SiteNav
          key={path}
          className="sidebar"
          groups={groups}
          path={path}
          rail={editor}
          onLogoutError={setLogoutError}
        />
        <main id="main" ref={mainRef} className="page">
          {children}
        </main>
      </div>
      <footer className="site-footer">
        <SiteNotices />
        {/* The legal links, and the references page, which holds the data source and the license
            text of the fonts the site serves (docs/design/direction.md 5.6, 5.12). */}
        <nav className="footer-links" aria-label="약관">
          <a href="/terms">이용약관</a>
          <a href="/privacy">개인정보처리방침</a>
          <a href={REFERENCES_PATH}>{REFERENCES_TITLE}</a>
        </nav>
      </footer>
    </div>
  );
}
