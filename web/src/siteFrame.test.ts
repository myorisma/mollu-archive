import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  NEW_SITE_FRAME,
  PREVIEW_STORAGE_KEY,
  readPreviewOnLoad,
  turnPreviewOff,
  useNewSiteFrame,
  usePreviewLayout,
  withoutPreviewKey,
} from './siteFrame';

/** The page's address as the browser shows it: path, query and hash. */
const address = () => `${location.pathname}${location.search}${location.hash}`;

function goTo(path: string) {
  window.history.replaceState({ idx: 3 }, '', path);
}

afterEach(() => {
  turnPreviewOff();
  localStorage.clear();
  goTo('/');
  vi.restoreAllMocks();
});

/** A window whose localStorage throws, as with site data blocked; the rest is the page's. */
function blockedWindow(): Window {
  return {
    location: window.location,
    history: window.history,
    get localStorage(): Storage {
      throw new DOMException('blocked', 'SecurityError');
    },
  } as unknown as Window;
}

describe('the switch', () => {
  it('is off until the last PR of the 3안 work (direction.md 31.5)', () => {
    expect(NEW_SITE_FRAME).toBe(false);
  });

  it('draws the new frame only with the preview while it is off', () => {
    const { result } = renderHook(() => useNewSiteFrame());
    expect(result.current).toBe(false);
    goTo('/?preview=layout');
    act(() => {
      readPreviewOnLoad();
    });
    expect(result.current).toBe(true);
    act(() => turnPreviewOff());
    expect(result.current).toBe(false);
  });
});

describe('withoutPreviewKey', () => {
  it('drops the key alone, keeping the other keys in their order and the hash', () => {
    expect(
      withoutPreviewKey('https://x.test/tactics?boss=binah&preview=layout&sort=likes#top'),
    ).toBe('/tactics?boss=binah&sort=likes#top');
    expect(withoutPreviewKey('https://x.test/future?preview=off')).toBe('/future');
    expect(withoutPreviewKey('https://x.test/?preview=layout#a')).toBe('/#a');
  });

  it('leaves an address without a value of ours alone', () => {
    expect(withoutPreviewKey('https://x.test/tactics?boss=binah')).toBeNull();
    expect(withoutPreviewKey('https://x.test/tactics?preview=yes')).toBeNull();
  });
});

describe('readPreviewOnLoad', () => {
  it('is off by default', () => {
    goTo('/tactics');
    expect(readPreviewOnLoad()).toBe(false);
    expect(localStorage.getItem(PREVIEW_STORAGE_KEY)).toBeNull();
  });

  it('turns on with ?preview=layout, remembers it and leaves the address', () => {
    goTo('/tactics?boss=binah&preview=layout&sort=likes#list');
    const replace = vi.spyOn(window.history, 'replaceState');
    expect(readPreviewOnLoad()).toBe(true);
    expect(localStorage.getItem(PREVIEW_STORAGE_KEY)).toBe('layout');
    expect(address()).toBe('/tactics?boss=binah&sort=likes#list');
    // A replace, not a push: Back does not bring the key back. The router's state stays.
    expect(replace).toHaveBeenCalledTimes(1);
    expect(window.history.state).toEqual({ idx: 3 });
  });

  it('keeps the remembered choice on the next load without the key', () => {
    goTo('/?preview=layout');
    readPreviewOnLoad();
    goTo('/future');
    const replace = vi.spyOn(window.history, 'replaceState');
    expect(readPreviewOnLoad()).toBe(true);
    expect(replace).not.toHaveBeenCalled();
  });

  it('turns off with ?preview=off, forgets it and leaves the address', () => {
    localStorage.setItem(PREVIEW_STORAGE_KEY, 'layout');
    goTo('/me?preview=off#name');
    expect(readPreviewOnLoad()).toBe(false);
    expect(localStorage.getItem(PREVIEW_STORAGE_KEY)).toBeNull();
    expect(address()).toBe('/me#name');
  });

  it('leaves an unknown value in the address and keeps the stored choice', () => {
    localStorage.setItem(PREVIEW_STORAGE_KEY, 'layout');
    goTo('/tactics?preview=maybe');
    expect(readPreviewOnLoad()).toBe(true);
    expect(address()).toBe('/tactics?preview=maybe');
  });

  it('lasts for the page alone when storage is blocked', () => {
    goTo('/tactics?preview=layout&boss=hod');
    const blocked = blockedWindow();
    expect(readPreviewOnLoad(blocked)).toBe(true);
    expect(address()).toBe('/tactics?boss=hod');
    const { result } = renderHook(() => usePreviewLayout());
    expect(result.current).toBe(true);
    // The next load knows nothing of it.
    act(() => {
      expect(readPreviewOnLoad(blocked)).toBe(false);
    });
    expect(result.current).toBe(false);
  });

  it('turns off by 끄기 with storage blocked, without throwing', () => {
    goTo('/?preview=layout');
    readPreviewOnLoad(blockedWindow());
    expect(() => turnPreviewOff(blockedWindow())).not.toThrow();
  });
});

describe('turnPreviewOff', () => {
  it('forgets the choice and draws the old frame at once', () => {
    goTo('/?preview=layout');
    readPreviewOnLoad();
    const { result } = renderHook(() => usePreviewLayout());
    expect(result.current).toBe(true);
    act(() => turnPreviewOff());
    expect(result.current).toBe(false);
    expect(localStorage.getItem(PREVIEW_STORAGE_KEY)).toBeNull();
  });
});
