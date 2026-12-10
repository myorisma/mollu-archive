import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyTheme,
  currentTheme,
  DARK_SUPPORT,
  FAVICONS,
  setTheme,
  storedTheme,
  storeTheme,
  THEME_COLORS,
  THEME_DARK,
  THEME_STORAGE_KEY,
} from './theme';

// A path, not a URL: under jsdom, URL is jsdom's, which node:fs does not take.
const INDEX_HTML = readFileSync(join(import.meta.dirname, '../index.html'), 'utf8');

/** The tags of index.html's <head>, its inline script among them (innerHTML does not run it). */
const HEAD = /<head>([\s\S]*)<\/head>/.exec(INDEX_HTML)?.[1] ?? '';

/** The one classic inline script of index.html: the one with no attributes. */
const INLINE_SCRIPTS = [...INDEX_HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);

/** What the page says about its theme: the attribute, the top bar's color, the SVG favicon. */
function drawn() {
  return {
    attribute: document.documentElement.getAttribute('data-theme'),
    themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
    favicon: document.querySelector('link[rel="icon"][type="image/svg+xml"]')?.getAttribute('href'),
    pngFavicon: document.querySelector('link[rel="icon"][type="image/png"]')?.getAttribute('href'),
  };
}

/** A fresh <head> from index.html, and no attribute on <html>. */
function loadHead() {
  document.documentElement.removeAttribute('data-theme');
  document.head.innerHTML = HEAD;
}

/** Runs index.html's inline script as the browser would, in this document. */
function runInlineScript() {
  new Function(INLINE_SCRIPTS[0])();
}

/** Makes the localStorage getter itself throw, as Chromium does when site data is blocked. */
function blockStorage() {
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('The access is denied for this document.', 'SecurityError');
  });
}

/** jsdom has no CSS.supports; [darkable] says whether this browser knows light-dark(). */
function stubSupport(darkable: boolean) {
  vi.stubGlobal('CSS', {
    supports: (...query: string[]) => darkable && query.join() === DARK_SUPPORT.join(),
  });
}

beforeEach(() => {
  localStorage.clear();
  loadHead();
  stubSupport(true);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('storedTheme', () => {
  it('is light when nothing is stored', () => {
    expect(storedTheme()).toBe('light');
  });

  it('is dark when dark is stored, and light for any other value', () => {
    localStorage.setItem(THEME_STORAGE_KEY, THEME_DARK);
    expect(storedTheme()).toBe('dark');
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    expect(storedTheme()).toBe('light');
  });

  it('is light for a stored dark where the browser cannot draw dark (no light-dark())', () => {
    stubSupport(false);
    localStorage.setItem(THEME_STORAGE_KEY, THEME_DARK);
    expect(storedTheme()).toBe('light');
  });

  it('is light when reading throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    expect(storedTheme()).toBe('light');
  });

  it('is light when the storage itself cannot be reached', () => {
    blockStorage();
    expect(storedTheme()).toBe('light');
  });
});

describe('storeTheme', () => {
  it('stores dark, and removes the value for light', () => {
    storeTheme('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe(THEME_DARK);
    storeTheme('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it('does not throw when writing throws', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('denied', 'SecurityError');
    });
    expect(() => storeTheme('dark')).not.toThrow();
    expect(() => storeTheme('light')).not.toThrow();
  });

  it('does not throw when the storage itself cannot be reached', () => {
    blockStorage();
    expect(() => storeTheme('dark')).not.toThrow();
  });
});

describe('applyTheme and setTheme', () => {
  it('starts light: no attribute, white top bar, the light favicon', () => {
    expect(currentTheme()).toBe('light');
    expect(drawn()).toEqual({
      attribute: null,
      themeColor: '#FFFFFF',
      favicon: '/favicon-light.svg',
      pngFavicon: '/favicon-32.png',
    });
  });

  it('draws dark and back to light, leaving the PNG icon as it is', () => {
    applyTheme('dark');
    expect(currentTheme()).toBe('dark');
    expect(drawn()).toEqual({
      attribute: 'dark',
      themeColor: THEME_COLORS.dark,
      favicon: FAVICONS.dark,
      pngFavicon: '/favicon-32.png',
    });

    applyTheme('light');
    expect(currentTheme()).toBe('light');
    expect(drawn()).toEqual({
      attribute: null,
      themeColor: THEME_COLORS.light,
      favicon: FAVICONS.light,
      pngFavicon: '/favicon-32.png',
    });
  });

  it('still switches the page when storage cannot be reached', () => {
    blockStorage();
    setTheme('dark');
    expect(currentTheme()).toBe('dark');
    setTheme('light');
    expect(currentTheme()).toBe('light');
  });
});

describe("index.html's inline script", () => {
  it('is there once, in <head>, with the storage key and value of theme.ts', () => {
    expect(INLINE_SCRIPTS).toHaveLength(1);
    expect(HEAD).toContain(INLINE_SCRIPTS[0]);
    expect(INLINE_SCRIPTS[0]).toContain(`'${THEME_STORAGE_KEY}'`);
    expect(INLINE_SCRIPTS[0]).toContain(`'${THEME_DARK}'`);
    expect(INLINE_SCRIPTS[0]).toContain(`CSS.supports('${DARK_SUPPORT[0]}', '${DARK_SUPPORT[1]}')`);
  });

  it('comes after the tags it changes', () => {
    const script = HEAD.indexOf('<script>');
    expect(HEAD.indexOf('name="theme-color"')).toBeLessThan(script);
    expect(HEAD.indexOf('type="image/svg+xml"')).toBeLessThan(script);
  });

  it('draws a stored dark exactly as applyTheme does', () => {
    applyTheme('dark');
    const expected = drawn();
    loadHead();

    localStorage.setItem(THEME_STORAGE_KEY, THEME_DARK);
    runInlineScript();

    expect(drawn()).toEqual(expected);
    expect(currentTheme()).toBe('dark');
  });

  it('leaves the page light with nothing stored, or another value', () => {
    const light = drawn();
    runInlineScript();
    expect(drawn()).toEqual(light);

    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    runInlineScript();
    expect(drawn()).toEqual(light);
  });

  it('leaves the page light for a stored dark where the browser cannot draw dark', () => {
    const light = drawn();
    stubSupport(false);
    localStorage.setItem(THEME_STORAGE_KEY, THEME_DARK);
    runInlineScript();
    expect(drawn()).toEqual(light);
  });

  it('leaves the page light, and throws nothing, when storage cannot be reached', () => {
    const light = drawn();
    blockStorage();
    expect(runInlineScript).not.toThrow();
    expect(drawn()).toEqual(light);
  });
});
