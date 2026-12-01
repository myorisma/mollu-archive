import type { Page } from '@playwright/test';

/**
 * Adds data-theme="dark" to <html> in every document this page loads: the first one, a reload, and
 * a screen reached by a link. That is how the site opens in dark for the person who picked it
 * (docs/design/direction.md 2.6); the OS setting never does it.
 */
export async function applyDarkTheme(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const set = () => document.documentElement.setAttribute('data-theme', 'dark');
    // Init scripts run when the document is created, before the parser has made <html>.
    if (document.documentElement) set();
    else
      new MutationObserver((_, observer) => {
        if (document.documentElement) {
          set();
          observer.disconnect();
        }
      }).observe(document, { childList: true });
  });
}
