import { afterEach, describe, expect, it, vi } from 'vitest';
import { NAMES_STORAGE_KEY, storedNamesShown, storeNamesShown } from './nameVisibility';

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('the name view', () => {
  it('hides the names when nothing is stored', () => {
    expect(storedNamesShown()).toBe(false);
  });

  it('shows them when "shown" is stored, and hides them when "hidden" is', () => {
    window.localStorage.setItem(NAMES_STORAGE_KEY, 'shown');
    expect(storedNamesShown()).toBe(true);
    window.localStorage.setItem(NAMES_STORAGE_KEY, 'hidden');
    expect(storedNamesShown()).toBe(false);
    // A value it never wrote is off too.
    window.localStorage.setItem(NAMES_STORAGE_KEY, 'yes');
    expect(storedNamesShown()).toBe(false);
  });

  it('remembers names turned on, and turned off again', () => {
    storeNamesShown(true);
    expect(window.localStorage.getItem(NAMES_STORAGE_KEY)).toBe('shown');
    expect(storedNamesShown()).toBe(true);

    storeNamesShown(false);
    expect(window.localStorage.getItem(NAMES_STORAGE_KEY)).toBe('hidden');
    expect(storedNamesShown()).toBe(false);
  });

  it('hides the names when storage throws, and does not throw itself', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });

    expect(storedNamesShown()).toBe(false);
    expect(() => storeNamesShown(true)).not.toThrow();
  });
});
