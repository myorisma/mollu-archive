import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  NAV_FOLD_STORAGE_KEY,
  readStoredFolds,
  resetFoldsForTest,
  toggleFold,
  useFoldedGroups,
} from './navFold';

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  resetFoldsForTest();
});

/** Storage that throws, as with site data blocked. */
function blockStorage() {
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('blocked', 'SecurityError');
  });
}

describe('the folds of the 3안 menu (direction.md 31.1 "Groups fold")', () => {
  it('are none on the first visit: every group open', () => {
    const { result } = renderHook(() => useFoldedGroups());
    expect(result.current).toEqual([]);
    expect(localStorage.getItem(NAV_FOLD_STORAGE_KEY)).toBeNull();
  });

  it('remember a folded group on the device, and forget it when it opens again', () => {
    const { result } = renderHook(() => useFoldedGroups());
    act(() => toggleFold('story'));
    expect(result.current).toEqual(['story']);
    expect(JSON.parse(localStorage.getItem(NAV_FOLD_STORAGE_KEY) ?? '')).toEqual(['story']);

    act(() => toggleFold('raids'));
    expect(result.current).toEqual(['story', 'raids']);

    act(() => toggleFold('story'));
    act(() => toggleFold('raids'));
    expect(result.current).toEqual([]);
    expect(localStorage.getItem(NAV_FOLD_STORAGE_KEY)).toBeNull();
  });

  it('come back on the next load of the page', () => {
    act(() => toggleFold('office'));
    resetFoldsForTest();
    const { result } = renderHook(() => useFoldedGroups());
    expect(result.current).toEqual(['office']);
  });

  it('ignore a stored value that is not a list of ids', () => {
    localStorage.setItem(NAV_FOLD_STORAGE_KEY, '{"story":true}');
    expect(readStoredFolds()).toEqual([]);
    localStorage.setItem(NAV_FOLD_STORAGE_KEY, 'not json');
    expect(readStoredFolds()).toEqual([]);
    localStorage.setItem(NAV_FOLD_STORAGE_KEY, '["story", 3]');
    expect(readStoredFolds()).toEqual(['story']);
  });

  it('last for the page alone when storage is blocked', () => {
    blockStorage();
    const { result } = renderHook(() => useFoldedGroups());
    expect(result.current).toEqual([]);
    act(() => toggleFold('story'));
    expect(result.current).toEqual(['story']);
    // The next load knows nothing of it.
    act(() => resetFoldsForTest());
    expect(result.current).toEqual([]);
  });
});
