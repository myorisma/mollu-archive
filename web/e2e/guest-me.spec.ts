import { expect, test } from '@playwright/test';

// A guest's one GET /api/v1/me answers 401 and finishes, so the page goes network-idle.
test("a guest's GET /me is asked once and finishes", async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/v1/me') asked.push(request.method());
  });
  const finished = page.waitForEvent('requestfinished', {
    predicate: (request) => new URL(request.url()).pathname === '/api/v1/me',
    timeout: 10_000,
  });

  await page.goto('/');

  expect((await (await finished).response())?.status()).toBe(401);
  await expect(page.locator('.frame-side').getByRole('button', { name: '로그인' })).toBeVisible();
  await page.waitForLoadState('networkidle', { timeout: 10_000 });
  expect(asked).toEqual(['GET']);
});
