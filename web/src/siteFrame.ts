import { useSyncExternalStore } from 'react';

/*
 * The switch of the new site frame, 3안 (docs/design/direction.md 31; spec 7 "Site layout (3안)"),
 * and its preview on one device (31.5 "Rollout behind a switch").
 *
 * While NEW_SITE_FRAME is false, every page draws today's frame unless this browser turned the
 * preview on with `?preview=layout`. The last PR of the work sets the constant true and deletes it
 * together with the preview code below and the old frame (SiteLayout's ClassicFrame, SiteNav and
 * their styles), so nothing outside this file reads the preview.
 */

/** The new frame for everyone. False until the last PR of the 3안 work (31.5). */
export const NEW_SITE_FRAME = false;

/** The query key read on load: `layout` turns the preview on in this browser, `off` turns it off. */
export const PREVIEW_QUERY_KEY = 'preview';
export const PREVIEW_ON = 'layout';
export const PREVIEW_OFF = 'off';

/** The localStorage key, in the style of the theme's. It holds PREVIEW_ON, or nothing (off). */
export const PREVIEW_STORAGE_KEY = 'mollu-archive.preview-layout';

/** The browser's localStorage, or null where reading it throws (blocked site data) or it is gone. */
function storage(win: Window): Storage | null {
  try {
    return win.localStorage ?? null;
  } catch {
    return null;
  }
}

function readStored(win: Window): boolean {
  try {
    return storage(win)?.getItem(PREVIEW_STORAGE_KEY) === PREVIEW_ON;
  } catch {
    return false;
  }
}

/** Remembers the choice; with storage blocked it is not remembered and lasts for this page. */
function store(win: Window, on: boolean): void {
  try {
    const place = storage(win);
    if (on) place?.setItem(PREVIEW_STORAGE_KEY, PREVIEW_ON);
    else place?.removeItem(PREVIEW_STORAGE_KEY);
  } catch {
    // Not remembered: the page keeps the choice until it is left.
  }
}

/**
 * The address without the preview key: the other query keys (the tactic list's filters) and the
 * hash stay as they are. `null` when the address has no preview key of ours.
 */
export function withoutPreviewKey(href: string): string | null {
  const url = new URL(href);
  const value = url.searchParams.get(PREVIEW_QUERY_KEY);
  if (value !== PREVIEW_ON && value !== PREVIEW_OFF) return null;
  url.searchParams.delete(PREVIEW_QUERY_KEY);
  return `${url.pathname}${url.search}${url.hash}`;
}

let previewOn = false;
const listeners = new Set<() => void>();

function setPreview(on: boolean): void {
  if (previewOn === on) return;
  previewOn = on;
  for (const listener of listeners) listener();
}

/**
 * Reads the preview of this page load (main.tsx calls it once, before the router reads the
 * address): `?preview=layout` or `?preview=off` sets and stores the choice and leaves the address
 * by history.replaceState, so a shared link never carries it; with no key the stored choice holds.
 * An unknown value is not ours and stays in the address.
 */
export function readPreviewOnLoad(win: Window = window): boolean {
  const value = new URL(win.location.href).searchParams.get(PREVIEW_QUERY_KEY);
  let on: boolean;
  if (value === PREVIEW_ON || value === PREVIEW_OFF) {
    on = value === PREVIEW_ON;
    store(win, on);
    const tidy = withoutPreviewKey(win.location.href);
    if (tidy !== null) win.history.replaceState(win.history.state, '', tidy);
  } else {
    on = readStored(win);
  }
  setPreview(on);
  return on;
}

/** The preview note's 끄기: what `?preview=off` does, at once. */
export function turnPreviewOff(win: Window = window): void {
  store(win, false);
  setPreview(false);
}

/** Whether this page shows the preview (the note's own condition). */
export function usePreviewLayout(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => previewOn,
  );
}

/** Whether the page draws the new frame: the switch, or this device's preview. */
export function useNewSiteFrame(): boolean {
  const preview = usePreviewLayout();
  return NEW_SITE_FRAME || preview;
}
