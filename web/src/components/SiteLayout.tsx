import { type ReactNode, useId, useRef, useState } from 'react';
import { useAccount, viewerOf } from '../account';
import { useNewSiteFrame } from '../siteFrame';
import { isEditorPath, siteNavFor } from '../siteNav';
import { MenuToggle } from './MenuToggle';
import { SiteFrame } from './SiteFrame';
import { SiteFooter, SiteLogoLink, SkipLink, useNarrowMenu } from './SiteFrameParts';
import { SiteNav } from './SiteNav';
import { ThemeToggle } from './ThemeToggle';

/**
 * The frame of every screen: the new frame, 3안 (SiteFrame, docs/design/direction.md 31), where
 * the switch or this device's preview turns it on (siteFrame.ts), else today's (ClassicFrame).
 */
export function SiteLayout({ path, children }: { path: string; children: ReactNode }) {
  const newFrame = useNewSiteFrame();
  return newFrame ? (
    <SiteFrame path={path}>{children}</SiteFrame>
  ) : (
    <ClassicFrame path={path}>{children}</ClassicFrame>
  );
}

/**
 * Today's frame, until 3안 is on for everyone (direction.md 31.5; the last PR of that work deletes
 * it with SiteNav and its styles): docs/design/direction.md 4.6, 5.1, 5.1a, 5.6 as until
 * 2026-12-07. The paper band with the logo and the theme button on top with a sky line under it
 * (from 2026-12-04 the account lives in the sidebar, 5.1a), the sidebar and the page in the middle,
 * and the notices with the legal links at the bottom. The bands reach the screen's edges and keep
 * their content in a 78rem frame by their padding alone. From 64rem the sidebar's column stands
 * left of the page.
 */
function ClassicFrame({ path, children }: { path: string; children: ReactNode }) {
  const { account } = useAccount();
  // A failed logout of the account place: too long for its row, so it goes in a band under the
  // header (5.1). Only a member has the logout, and after a successful logout or an ended session
  // the button that would clear the text is gone, so the band shows for a member only.
  const [logoutError, setLogoutError] = useState<string | null>(null);
  // Below 64rem the header folds its menu (the sidebar's items with the account place) behind a
  // menu button (direction.md 5.1 "폰 헤더", 5.1a).
  const menu = useNarrowMenu(path);
  const menuId = useId();
  const mainRef = useRef<HTMLElement>(null);
  const groups = siteNavFor(viewerOf(account));
  const editor = isEditorPath(path);

  return (
    <div className={editor ? 'site site-framed is-editor' : 'site site-framed'}>
      <SkipLink target={mainRef} />
      <header className="site-header">
        <div className="site-band">
          <SiteLogoLink />
          {/* The theme button alone at the band's end (direction.md 5.1, from 2026-12-04). Below
              64rem the menu button shows and the menu, the sidebar's items with the account place,
              folds under the first line, inside the band and above its sky line; styles.css does
              the folding, and shows the menu's copy of the items there only. */}
          <div className="site-tools">
            <ThemeToggle />
            <MenuToggle
              ref={menu.toggleRef}
              controls={menuId}
              expanded={menu.open}
              onToggle={menu.toggle}
            />
            <div id={menuId} className="header-menu" data-open={menu.open || undefined}>
              <SiteNav
                className="menu-nav"
                groups={groups}
                path={path}
                onLogoutError={setLogoutError}
                onNavigate={menu.closeByItem}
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
      <SiteFooter />
    </div>
  );
}
