import { type RefObject, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { hasStudentPanel } from './myStudents';
import { isEditorPath } from './siteNav';
import { storage } from './theme';

/*
 * The collapsed sidebar of 3안, the 72px rail (docs/design/direction.md 31.2). By default it is
 * expanded on every screen, except the editor, which starts collapsed below 80rem. Once the person
 * presses collapse or expand, that choice is remembered on the device (not per account) and wins
 * at every width; the editor's own start is never stored. With storage blocked the choice lasts
 * for the page.
 */

/** The localStorage key: NAV_COLLAPSED or NAV_EXPANDED, or nothing (the default of the screen). */
export const NAV_RAIL_STORAGE_KEY = 'mollu-archive.nav-collapsed';
export const NAV_COLLAPSED = 'collapsed';
export const NAV_EXPANDED = 'expanded';

/** The width from which the sidebar stands beside the page and can be the rail; below it is a drawer. */
export const RAIL_SCREEN_QUERY = '(width >= 64rem)';

/** The width under which the editor starts collapsed (31.2 "Collapse default"). */
export const EDITOR_RAIL_QUERY = '(width < 80rem)';

/** The editor: the 보스 정보 screen that starts a tactic, and a tactic's edit screen. */
export function isEditorScreen(path: string): boolean {
  return path === '/tactics/new' || isEditorPath(path);
}

/** The stored choice: true collapsed, false expanded, null none. */
export function readStoredRail(): boolean | null {
  try {
    const value = storage()?.getItem(NAV_RAIL_STORAGE_KEY);
    if (value === NAV_COLLAPSED) return true;
    if (value === NAV_EXPANDED) return false;
    return null;
  } catch {
    return null;
  }
}

let chosen: boolean | null | undefined;
const listeners = new Set<() => void>();

function current(): boolean | null {
  if (chosen === undefined) chosen = readStoredRail();
  return chosen;
}

/** The person's press of collapse (true) or expand (false): remembered, and it wins from now on. */
export function chooseRail(collapsed: boolean): void {
  chosen = collapsed;
  try {
    storage()?.setItem(NAV_RAIL_STORAGE_KEY, collapsed ? NAV_COLLAPSED : NAV_EXPANDED);
  } catch {
    // Not remembered: the page keeps the choice until it is left.
  }
  for (const listener of listeners) listener();
}

/** Forgets what this page read, so the next read is the stored state again (tests). */
export function resetRailForTest(): void {
  chosen = undefined;
  for (const listener of listeners) listener();
}

/** The person's choice on this device, or null when there is none. */
export function useChosenRail(): boolean | null {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, current);
}

/** Whether [query] matches now, following changes; false where matchMedia is missing. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (listener) => {
      const list = window.matchMedia?.(query);
      list?.addEventListener('change', listener);
      return () => list?.removeEventListener('change', listener);
    },
    () => window.matchMedia?.(query).matches ?? false,
  );
}

/**
 * Whether the sidebar is the rail on [path]: never below 64rem, where it is the drawer; else the
 * person's choice, else the editor's start below 80rem, else the collapse of 내 학생 and 학생부 when
 * their filter panel would not fit beside the open sidebar (direction.md 67.1 "Step 1", 68.1).
 * Neither is stored.
 */
export function railFor(
  chosenRail: boolean | null,
  path: string,
  screen: { besidePage: boolean; narrowForEditor: boolean; narrowForPanel?: boolean },
): boolean {
  if (!screen.besidePage) return false;
  return (
    chosenRail ??
    ((isEditorScreen(path) && screen.narrowForEditor) ||
      (hasStudentPanel(path) && screen.narrowForPanel === true))
  );
}

/** The main column 내 학생's side panel needs: 5 cards, the gap and the panel (67.1). */
export const PANEL_PAGE_REM = 52.5;
/** What the open sidebar takes more than the rail: 15rem less 4.5rem. */
const SIDEBAR_OVER_RAIL_REM = 10.5;

/**
 * Whether the main column is under [PANEL_PAGE_REM], measured as if the sidebar were open (67.1
 * "The thresholds"): with the rail up, its width less the open sidebar's extra. Measuring the
 * collapsed width would say "fits", open the sidebar and flip back and forth.
 */
export function narrowForPanel(contentWidth: number, rem: number, railNow: boolean): boolean {
  const open = railNow ? contentWidth - SIDEBAR_OVER_RAIL_REM * rem : contentWidth;
  return open < PANEL_PAGE_REM * rem;
}

/**
 * [narrowForPanel] of [main]'s content box while [active], kept up with as it resizes; false
 * otherwise and where ResizeObserver is missing. [railNow] is the rail as last drawn.
 */
export function usePanelNarrow(
  main: RefObject<HTMLElement | null>,
  active: boolean,
  railNow: RefObject<boolean>,
): boolean {
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const element = main.current;
    if (!active || element === null || typeof ResizeObserver !== 'function') {
      setNarrow(false);
      return;
    }
    const observer = new ResizeObserver(() => {
      const style = getComputedStyle(element);
      const width =
        element.clientWidth -
        Number.parseFloat(style.paddingLeft) -
        Number.parseFloat(style.paddingRight);
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setNarrow(narrowForPanel(width, rem, railNow.current));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [main, active, railNow]);
  return narrow;
}
