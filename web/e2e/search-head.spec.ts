import { expect, test } from '@playwright/test';
import { READ_BOSS, READ_STUDENTS } from './tactics';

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
    const served = servedTitle(await (await request.get(path)).text());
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
