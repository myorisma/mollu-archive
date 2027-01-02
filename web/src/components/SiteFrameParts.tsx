import { createContext, type MouseEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import logoNight from '../assets/logo/mollu-archive-r4b-small-night.svg';
import logoPaper from '../assets/logo/mollu-archive-r4b-small-paper.svg';
import { REFERENCES_PATH, REFERENCES_TITLE } from '../references';
import { SiteNotices } from './SiteNotices';

/*
 * Parts of the site frame (SiteFrame, docs/design/direction.md 31) kept apart from it: the skip
 * link, the logo link, the footer and the drawer's open state.
 */

/**
 * "본문으로 건너뛰기", the first tab stop (direction.md 5.1a, 31.1). It moves the focus itself:
 * following "#main" would be a history move, which the router hears, and the editor would ask
 * whether to leave. The page takes a tabindex only while the focus put there stays: WebKit gives a
 * pressed button's focus to the nearest focusable ancestor, so a page that kept it would hold the
 * focus after every press inside it, and the editor would no longer move to a refused save's panel.
 * The editor's second link, "택틱 수정으로 건너뛰기" (direction.md 46), is one too, with its own
 * [target], [href] and words.
 */
export function SkipLink({
  target,
  href = '#main',
  children = '본문으로 건너뛰기',
}: {
  target: () => HTMLElement | null;
  href?: string;
  children?: ReactNode;
}) {
  const skip = (event: MouseEvent) => {
    event.preventDefault();
    const main = target();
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
  return (
    // biome-ignore lint/a11y/useValidAnchor: a real link to the page, see skip above
    <a className="skip-link" href={href} onClick={skip}>
      {children}
    </a>
  );
}

/**
 * Where a page puts a skip link of its own, right after the first one (direction.md 46): only the
 * editor has it, and draws its link there with a portal.
 */
export const SkipSlot = createContext<HTMLElement | null>(null);

/**
 * The home link: the logo, the small version S4 (direction.md 5.1). Its name is the label, so the
 * images say nothing; styles.css shows the paper one in light and the night one in dark. Vite
 * gives them a hashed name under /assets/. [width] × [height] is the box the logo is drawn in.
 */
export function SiteLogoLink({
  className = 'site-name',
  width = 189,
  height = 72,
}: {
  className?: string;
  width?: number;
  height?: number;
}) {
  return (
    <a className={className} href="/" aria-label="몰루 아카이브">
      <img
        className="site-logo site-logo-paper"
        src={logoPaper}
        alt=""
        width={width}
        height={height}
      />
      <img
        className="site-logo site-logo-night"
        src={logoNight}
        alt=""
        width={width}
        height={height}
      />
    </a>
  );
}

/** The notices with the legal links at the bottom of every screen (direction.md 5.6). */
export function SiteFooter() {
  return (
    <footer className="site-footer">
      <SiteNotices />
      {/* The legal links, and the references page, which holds the data source and the license
          text of the fonts the site serves (docs/design/direction.md 5.6, 5.12). */}
      <nav className="footer-links" aria-label="약관">
        <a href="/terms">서비스 이용 약관</a>
        <a href="/privacy">개인정보처리방침</a>
        <a href={REFERENCES_PATH}>{REFERENCES_TITLE}</a>
      </nav>
    </footer>
  );
}

/**
 * The drawer behind the "메뉴" button below 64rem (direction.md 31.3, 5.1 "폰 헤더"). It is
 * open for the path it was opened on, so a new screen starts with it closed. Esc closes it and
 * gives the focus back to the button; so does a press on one of its items (`closeByItem`), the
 * current page's included: a new screen reached by the press (a PUSH) then takes the focus on to
 * its h1 (useArrivalFocus); a move that brings no h1 focus leaves it on the button.
 */
export function useNarrowMenu(path: string) {
  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === path;
  const toggleRef = useRef<HTMLButtonElement>(null);

  const closeByItem = () => {
    setOpenOn(null);
    toggleRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      // An Esc used already (the 시작 스킬 mode, a bubble) is not the flyout's, as in SiteFrame.tsx.
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      // Esc in a dialog over the page (the login popup) closes that dialog alone.
      if ((event.target as Element | null)?.closest?.('dialog')) return;
      // Used here, so a listener after this one leaves it.
      event.preventDefault();
      setOpenOn(null);
      toggleRef.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return {
    open,
    toggleRef,
    toggle: () => setOpenOn(open ? null : path),
    closeByItem,
    /** Closes it and leaves the focus alone (the drawer places it). */
    close: () => setOpenOn(null),
  };
}
