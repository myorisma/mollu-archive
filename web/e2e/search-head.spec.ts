import { expect, test } from '@playwright/test';
import { READ_BOSS, READ_STUDENTS } from './tactics';

const SITE_URL = 'https://mollu-archive.app';

// The title the server fills into index.html for an open page (plan 2026-12-31-search-opening,
// section 3) is the one the screen sets itself once its data is loaded. The page is served here
// without the server's title, so the only title left is the screen's; while loading, some
// screens show another, so the check waits for it. Events and tactics: ScreenHeadTest.
const OPEN = [
  '/',
  '/future',
  '/raids',
  '/bosses',
  `/raids/${READ_BOSS.key}`,
  '/students',
  `/students/${READ_STUDENTS[0].id}`,
  '/stories/events',
  '/stories/main',
  '/coupons',
  '/tactics',
  '/news',
  '/guides/recruitment',
  '/references',
  '/terms',
  '/privacy',
];

/** The text of the head's one title, entities read back. */
function servedTitle(html: string): string {
  const title = /<title>(.*?)<\/title>/.exec(html)?.[1] ?? '';
  return title
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&amp;', '&');
}

for (const path of OPEN) {
  test(`${path}: the served title is the screen's own`, async ({ page, request }) => {
    const html = await (await request.get(path)).text();
    expect(html).toContain(`<link rel="canonical" href="${SITE_URL}${path}" />`);
    const served = servedTitle(html);
    await page.route(
      (url) => url.pathname === path,
      async (route) => {
        const response = await route.fetch();
        const body = (await response.text()).replace(/<title>.*?<\/title>/, '');
        await route.fulfill({ response, body });
      },
    );
    await page.goto(path);
    await expect(page).toHaveTitle(served);
  });
}

// The served head belongs to the first page only (plan section 4): after a move inside the app,
// the canonical goes and the next screen's own title shows.
test("a move to another page inside the app drops the first page's head", async ({ page }) => {
  const student = READ_STUDENTS[0];
  await page.goto('/students');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    `${SITE_URL}/students`,
  );
  await page.getByRole('link', { name: new RegExp(`^${student.name}(, 예정)?$`) }).click();

  await expect(page).toHaveURL(`/students/${student.id}`);
  await expect(page).toHaveTitle(`${student.name} · 학생부 · 몰루 아카이브`);
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
});
