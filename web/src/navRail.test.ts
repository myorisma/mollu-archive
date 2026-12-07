import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  chooseRail,
  isEditorScreen,
  isWidePage,
  NAV_RAIL_STORAGE_KEY,
  railFor,
  readStoredRail,
  resetRailForTest,
  useChosenRail,
  useMediaQuery,
} from './navRail';

afterEach(() => {
  localStorage.clear();
  resetRailForTest();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the rail state (direction.md 31.2)', () => {
  it('reads the stored choice, and nothing for anything else', () => {
    expect(readStoredRail()).toBeNull();
    localStorage.setItem(NAV_RAIL_STORAGE_KEY, 'collapsed');
    expect(readStoredRail()).toBe(true);
    localStorage.setItem(NAV_RAIL_STORAGE_KEY, 'expanded');
    expect(readStoredRail()).toBe(false);
    localStorage.setItem(NAV_RAIL_STORAGE_KEY, 'yes');
    expect(readStoredRail()).toBeNull();
  });

  it('remembers a press and tells the screen', () => {
    const { result } = renderHook(() => useChosenRail());
    expect(result.current).toBeNull();
    act(() => chooseRail(true));
    expect(result.current).toBe(true);
    expect(localStorage.getItem(NAV_RAIL_STORAGE_KEY)).toBe('collapsed');
    act(() => chooseRail(false));
    expect(result.current).toBe(false);
    expect(localStorage.getItem(NAV_RAIL_STORAGE_KEY)).toBe('expanded');
  });

  it('keeps the choice for the page when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const { result } = renderHook(() => useChosenRail());
    expect(result.current).toBeNull();
    act(() => chooseRail(true));
    expect(result.current).toBe(true);
  });

  it('names the editor screens and the wide pages', () => {
    expect(isEditorScreen('/tactics/new')).toBe(true);
    expect(isEditorScreen('/tactics/12/edit')).toBe(true);
    expect(isEditorScreen('/tactics/12')).toBe(false);
    expect(isEditorScreen('/tactics')).toBe(false);
    for (const path of ['/tactics/new', '/tactics/12/edit', '/tactics', '/me/tactics']) {
      expect(isWidePage(path)).toBe(true);
    }
    for (const path of ['/', '/tactics/12', '/raids', '/me', '/future']) {
      expect(isWidePage(path)).toBe(false);
    }
  });

  it('is the rail by the choice, else on the editor below 80rem, and never as the drawer', () => {
    const wide = { besidePage: true, narrowForEditor: false };
    const narrow = { besidePage: true, narrowForEditor: true };
    expect(railFor(null, '/tactics/new', narrow)).toBe(true);
    expect(railFor(null, '/tactics/3/edit', narrow)).toBe(true);
    expect(railFor(null, '/tactics/new', wide)).toBe(false);
    expect(railFor(null, '/tactics', narrow)).toBe(false);
    expect(railFor(false, '/tactics/new', narrow)).toBe(false);
    expect(railFor(true, '/', wide)).toBe(true);
    expect(railFor(true, '/', { besidePage: false, narrowForEditor: true })).toBe(false);
    expect(railFor(null, '/tactics/new', { besidePage: false, narrowForEditor: true })).toBe(false);
  });

  it('answers a media query, and false without matchMedia', () => {
    expect(renderHook(() => useMediaQuery('(width >= 64rem)')).result.current).toBe(false);
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === '(width >= 64rem)',
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      })),
    );
    expect(renderHook(() => useMediaQuery('(width >= 64rem)')).result.current).toBe(true);
    expect(renderHook(() => useMediaQuery('(width < 80rem)')).result.current).toBe(false);
  });
});
