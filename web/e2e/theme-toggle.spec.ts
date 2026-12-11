import { expect, type Page, test } from '@playwright/test';

// The header's theme button (docs/design/direction.md 2.6, 5.1): one button for the whole site,
// named by the mode a press brings, "다크 모드" in light and "라이트 모드" in dark.
// Light is the default; dark is for the person who presses it, and the browser remembers it in
// localStorage. index.html's inline script applies a remembered dark before the first paint. The
// OS setting changes nothing. These tests pick the theme themselves, so they run in the `chromium`
// project only (playwright.config.ts): the `chromium-dark` one adds the attribute by hand.

/** src/theme.ts. Repeated here on purpose: the test checks what the browser stores. */
const STORAGE_KEY = 'mollu-archive.theme';

type Theme = 'light' | 'dark';

/** What the page says about its theme, as index.html and src/theme.ts set it. */
const DRAWN: Record<
  Theme,
  { attribute: string | null; themeColor: string; favicon: string; background: string }
> = {
  light: {
    attribute: null,
    themeColor: '#FFFFFF',
    favicon: '/favicon-light.svg',
    background: 'rgb(255, 255, 255)',
  },
  dark: {
    attribute: 'dark',
    themeColor: '#0B1A2E',
    favicon: '/favicon-dark.svg',
    background: 'rgb(11, 26, 46)',
  },
};

async function drawn(page: Page) {
  return page.evaluate(() => ({
    attribute: document.documentElement.getAttribute('data-theme'),
    themeColor: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
    favicon: document.querySelector('link[rel="icon"][type="image/svg+xml"]')?.getAttribute('href'),
    background: getComputedStyle(document.body).backgroundColor,
  }));
}

async function expectDrawn(page: Page, theme: Theme): Promise<void> {
  expect(await drawn(page)).toEqual(DRAWN[theme]);
  // The PNG icons are F1 in both themes.
  await expect(page.locator('link[rel="icon"][type="image/png"]')).toHaveAttribute(
    'href',
    '/favicon-32.png',
  );
}

/** The button as it is named while the page is drawn in [theme]: the sidebar foot's (31.1). */
function toggleOf(page: Page, theme: Theme) {
  const name = theme === 'light' ? '다크 모드' : '라이트 모드';
  return page.locator('.frame-side .frame-foot').getByRole('button', { name });
}

async function stored(page: Page): Promise<string | null> {
  return page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);
}

async function openHome(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('몰루 아카이브');
}

/** Fails the test on any error the page throws. */
function failOnPageErrors(page: Page): Error[] {
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  return errors;
}

test('with nothing stored the site is light and the button offers dark', async ({ page }) => {
  await openHome(page);
  expect(await stored(page)).toBeNull();
  await expectDrawn(page, 'light');
  await expect(toggleOf(page, 'light')).toHaveText('다크 모드');
  await expect(toggleOf(page, 'light')).not.toHaveAttribute('aria-pressed');
});

test('pressing turns the site dark, a reload keeps it, and pressing again forgets it', async ({
  page,
}) => {
  const errors = failOnPageErrors(page);
  await openHome(page);

  await toggleOf(page, 'light').click();
  await expect(toggleOf(page, 'dark')).toBeVisible();
  await expectDrawn(page, 'dark');
  expect(await stored(page)).toBe('dark');

  // Remembered, on a reload and on a screen reached by a link, which is a new document.
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('몰루 아카이브');
  await expectDrawn(page, 'dark');
  await expect(toggleOf(page, 'dark')).toHaveText('라이트 모드');
  await page.getByRole('contentinfo').getByRole('link', { name: '서비스 이용 약관' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('서비스 이용 약관');
  await expectDrawn(page, 'dark');

  await toggleOf(page, 'dark').click();
  await expect(toggleOf(page, 'light')).toBeVisible();
  await expectDrawn(page, 'light');
  expect(await stored(page)).toBeNull();

  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('서비스 이용 약관');
  await expectDrawn(page, 'light');
  expect(errors).toEqual([]);
});

// The site's own JavaScript (Vite's bundle under /assets/) is a module script, run after the page is
// parsed. With it refused, only index.html's inline script in <head> can make the page dark, and
// it runs before <body> is parsed, so before anything is painted. The style sheet still loads, so
// the body is drawn on the night paper.
test('a stored dark is applied by the head script, before the app runs', async ({ page }) => {
  await openHome(page);
  await page.evaluate((key) => localStorage.setItem(key, 'dark'), STORAGE_KEY);

  await page.route('**/assets/*.js', (route) => route.abort());
  // The attribute as the parser reaches <body>: what the first paint gets.
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      (window as unknown as { themeAtParse: string | null }).themeAtParse =
        document.documentElement.getAttribute('data-theme');
    });
  });
  await page.reload();

  // No app: the frame and the button are not there.
  await expect(page.locator('.site-frame')).toHaveCount(0);
  expect(
    await page.evaluate(() => (window as unknown as { themeAtParse: unknown }).themeAtParse),
  ).toBe('dark');
  await expectDrawn(page, 'dark');
});

test('a dark OS setting with nothing stored leaves the site light', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openHome(page);

  expect(await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(true);
  await expectDrawn(page, 'light');
  await expect(toggleOf(page, 'light')).toBeVisible();
});

// Storage the browser refuses (blocked site data, some private modes): reading localStorage itself
// throws a SecurityError. The page must still draw, in light, and the button still switch it.
test('with storage blocked the site is light and the button still switches it', async ({
  page,
}) => {
  const errors = failOnPageErrors(page);
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('The access is denied for this document.', 'SecurityError');
      },
    });
  });
  await openHome(page);
  // The block is on.
  expect(
    await page.evaluate(() => {
      try {
        return typeof window.localStorage;
      } catch (error) {
        return (error as DOMException).name;
      }
    }),
  ).toBe('SecurityError');
  await expectDrawn(page, 'light');

  await toggleOf(page, 'light').click();
  await expect(toggleOf(page, 'dark')).toBeVisible();
  await expectDrawn(page, 'dark');
  await toggleOf(page, 'dark').click();
  await expect(toggleOf(page, 'light')).toBeVisible();
  await expectDrawn(page, 'light');

  // Not remembered: a reload is light again.
  await toggleOf(page, 'light').click();
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('몰루 아카이브');
  await expectDrawn(page, 'light');
  expect(errors).toEqual([]);
});
