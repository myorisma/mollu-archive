/**
 * The site's light and dark (docs/design/direction.md 2.6, 5.1). Light is the default for everyone;
 * dark is for the person who presses the header's "다크 모드", and that browser remembers it.
 * The OS setting never changes anything.
 *
 * The inline script in index.html's <head> applies a remembered dark before the first paint, with
 * the same literals as below: theme.test.ts runs it and compares.
 */

export type Theme = 'light' | 'dark';

/** The localStorage key. It holds THEME_DARK, or nothing: no stored value is light. */
export const THEME_STORAGE_KEY = 'mollu-archive.theme';
export const THEME_DARK = 'dark';

/** `<meta name="theme-color">`: the phone browser's top bar continues the header band. */
export const THEME_COLORS: Record<Theme, string> = { light: '#FFFFFF', dark: '#0B1A2E' };

/** The SVG favicon of each theme, F1 and F3 (direction.md 5.1). The PNG icons stay F1. */
export const FAVICONS: Record<Theme, string> = {
  light: '/favicon-light.svg',
  dark: '/favicon-dark.svg',
};

/**
 * The browser's localStorage, or null where reading it throws (a SecurityError when site data is
 * blocked) or it is missing.
 */
export function storage(): Storage | null {
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

/** The CSS.supports query for light-dark(): without it the page stays light (styles.css). */
export const DARK_SUPPORT = ['color', 'light-dark(#fff, #000)'] as const;

/**
 * The theme this browser remembers. Light when nothing is stored, storage cannot be read, or the
 * browser cannot draw dark.
 */
export function storedTheme(): Theme {
  try {
    return CSS.supports(...DARK_SUPPORT) && storage()?.getItem(THEME_STORAGE_KEY) === THEME_DARK
      ? 'dark'
      : 'light';
  } catch {
    return 'light';
  }
}

/**
 * Remembers [theme]: dark is stored, light removes the value. Storage that throws (private mode,
 * quota, blocked) is left alone: the page keeps the theme until it is left.
 */
export function storeTheme(theme: Theme): void {
  try {
    const store = storage();
    if (theme === 'dark') store?.setItem(THEME_STORAGE_KEY, THEME_DARK);
    else store?.removeItem(THEME_STORAGE_KEY);
  } catch {
    // Not remembered; nothing else depends on it.
  }
}

/** The theme the page is drawn in now: the attribute on <html> is the one switch (styles.css). */
export function currentTheme(doc: Document = document): Theme {
  return doc.documentElement.getAttribute('data-theme') === THEME_DARK ? 'dark' : 'light';
}

/** Draws the page in [theme]: the attribute, the top bar's color and the SVG favicon. */
export function applyTheme(theme: Theme, doc: Document = document): void {
  if (theme === 'dark') doc.documentElement.setAttribute('data-theme', THEME_DARK);
  else doc.documentElement.removeAttribute('data-theme');
  doc.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLORS[theme]);
  doc
    .querySelector('link[rel="icon"][type="image/svg+xml"]')
    ?.setAttribute('href', FAVICONS[theme]);
}

/** What the header's button does: draw the page in [theme] and remember it. */
export function setTheme(theme: Theme): void {
  applyTheme(theme);
  storeTheme(theme);
}
