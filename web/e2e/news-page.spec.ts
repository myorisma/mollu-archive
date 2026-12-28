import { expect, type Page, test } from '@playwright/test';

// Pressing 소식 on /news itself (no anchor), scrolled down: back to the top and the h1, from the
// sidebar at 1280 and from the drawer at 390, in Chromium and WebKit. The press is a replace of
// the same address, so the page must not wait for the anchor or the path to change.

const scrolledNews = async (page: Page) => {
  await page.goto('/news');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
};

const expectTopAndHeading = async (page: Page) => {
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
};

test('소식 in the sidebar on /news goes back to the top and the h1', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await scrolledNews(page);
  await page.locator('.frame-side').getByRole('link', { name: '소식' }).click();
  await expectTopAndHeading(page);
});

test('소식 in the drawer on /news goes back to the top and the h1', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await scrolledNews(page);
  await page.locator('.frame-bar').getByRole('button', { name: '메뉴' }).click();
  await page.getByRole('dialog', { name: '메뉴' }).getByRole('link', { name: '소식' }).click();
  await expectTopAndHeading(page);
});
