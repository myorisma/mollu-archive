import { afterEach, describe, expect, it, vi } from 'vitest';
import { NAMES_STORAGE_KEY, storedNamesShown, storeNamesShown } from './nameVisibility';

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('the name view', () => {
  it('shows the names when nothing is stored', () => {
    expect(storedNamesShown()).toBe(true);
  });

  it('remembers names turned off, and forgets that when they are on again', () => {
    storeNamesShown(false);
    expect(window.localStorage.getItem(NAMES_STORAGE_KEY)).toBe('hidden');
    expect(storedNamesShown()).toBe(false);

    storeNamesShown(true);
    expect(window.localStorage.getItem(NAMES_STORAGE_KEY)).toBeNull();
    expect(storedNamesShown()).toBe(true);
  });

  it('shows the names when storage throws, and does not throw itself', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });

    expect(storedNamesShown()).toBe(true);
    expect(() => storeNamesShown(false)).not.toThrow();
  });
});
