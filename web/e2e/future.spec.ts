import { expect, type Page, type TestInfo, test } from '@playwright/test';
import { sampleForecast } from '../src/testing/forecastFixtures';
import { expectFits } from './editor';
import { applyDarkTheme } from './theme-attribute';

// The 미래시 (docs/design/direction.md 5.14, 5.15): the answer of GET /forecast is the made-up one
// of the unit tests, given by a route, and so are its pictures: drawn shapes of the pictures'
// sizes, no game pictures. Checked at 1280, 390, 360 and 320px in light and dark, with no
// horizontal overflow and axe (plan section 8). With MOLLU_SCREENSHOTS=1 each width and theme is
// also taken for the review by eye, into this test's folder under test-results/.

const THEMES = ['light', 'dark'] as const;
const SHOTS = Boolean(process.env.MOLLU_SCREENSHOTS);

/** A drawn picture of [width] by [height], standing in for an asset. */
function svg(width: number, height: number, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
}

const PICTURES: Record<string, string> = {
  // An event banner (612 by 288): a card lower in the picture, room above it.
  banner: svg(
    612,
    288,
    '<rect x="30" y="60" width="560" height="220" rx="16" fill="#7fa8d8"/><circle cx="120" cy="70" r="60" fill="#e9b0c4"/>',
  ),
  // A round event picture (273 by 299): a circle on a clear ground.
  enter: svg(
    273,
    299,
    '<circle cx="136" cy="150" r="130" fill="#f2c94c" stroke="#fff" stroke-width="8"/>',
  ),
  // An upper-body picture (200 by 226) and a face icon (128 by 128).
  collection: svg(
    200,
    226,
    '<rect width="200" height="226" fill="#9cc3e6"/><circle cx="100" cy="80" r="45" fill="#f6d9c2"/><rect x="40" y="140" width="120" height="86" rx="40" fill="#4a6fa5"/>',
  ),
  icon: svg(
    128,
    128,
    '<rect width="128" height="128" fill="#c6e2f7"/><circle cx="64" cy="58" r="34" fill="#f6d9c2"/>',
  ),
};

async function serveForecast(page: Page): Promise<void> {
  await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: sampleForecast() }));
  const picture = (kind: string) => (route: Parameters<Parameters<Page['route']>[1]>[0]) =>
    route.fulfill({ contentType: 'image/svg+xml', body: PICTURES[kind] });
  await page.route('**/images/events/banner/**', picture('banner'));
  await page.route('**/images/events/enter/**', picture('enter'));
  await page.route('**/images/students/collection/**', picture('collection'));
  await page.route('**/images/students/icon/**', picture('icon'));
}

/** Waits for the rows and for every picture to have loaded or failed. */
async function waitForRows(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 2, name: '날짜 예상 전' })).toBeVisible();
  await page.evaluate(() =>
    Promise.all(
      [...document.images].map(
        (image) =>
          image.complete ||
          new Promise((resolve) => {
            image.addEventListener('load', resolve, { once: true });
            image.addEventListener('error', resolve, { once: true });
          }),
      ),
    ),
  );
}

async function shoot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  if (!SHOTS) return;
  await page.screenshot({ path: testInfo.outputPath(`future-${name}.png`), fullPage: true });
}

test('the menu item opens the 미래시 and takes the focus to its heading', async ({ page }) => {
  await serveForecast(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await page
    .getByRole('navigation', { name: '사이트' })
    .getByRole('link', { name: '미래시' })
    .click();

  await expect(page).toHaveURL(/\/future$/);
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toHaveText('미래시');
  await expect(heading).toBeFocused();
  await expect(page).toHaveTitle('미래시 · 몰루 아카이브');
  await expect(
    page.getByRole('navigation', { name: '사이트' }).getByRole('link', { name: '미래시' }),
  ).toHaveAttribute('aria-current', 'page');
  await waitForRows(page);
  await expect(page.getByRole('heading', { level: 2 })).toHaveText([
    '진행 중',
    '다가오는 일정',
    '날짜 예상 전',
  ]);
  await expect(page.getByText('종합전술시험: 일정 확인 중')).toBeVisible();
});

for (const theme of THEMES) {
  test(`the 미래시 fits and passes axe in ${theme}`, async ({ page }, testInfo) => {
    if (theme === 'dark') await applyDarkTheme(page);
    await serveForecast(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/future');
    await waitForRows(page);

    for (const width of [1280, 390, 360, 320]) {
      await expectFits(page, width, `the 미래시 in ${theme}`);
      if (width === 1280 || width === 390) await shoot(page, testInfo, `${width}-${theme}`);
    }
  });
}

test('at 1280 a row is the 8rem date cell, the content and the state tag at its right', async ({
  page,
}) => {
  await serveForecast(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/future');
  await waitForRows(page);

  const rows = page.locator('.future-row');
  const first = rows.first();
  const date = await first.locator('.future-date').boundingBox();
  const head = await first.locator('.future-head').boundingBox();
  const state = await first.locator('.future-state').boundingBox();
  expect(date && head && state).toBeTruthy();
  if (!date || !head || !state) return;
  expect(Math.round(head.x - date.x)).toBe(128 + 16);
  expect(state.x).toBeGreaterThan(head.x);
  expect(Math.abs(state.y - date.y)).toBeLessThan(4);

  // The banner box is 28rem wide at the banner's ratio, with or without the picture.
  const arts = page.locator('.future-art');
  for (const index of [0, 1]) {
    const box = await arts.nth(index).boundingBox();
    expect(Math.round(box?.width ?? 0)).toBe(448);
    expect(Math.round(box?.height ?? 0)).toBe(Math.round(448 / (612 / 288)));
  }
  await expect(arts.nth(1).locator('.future-banner-fallback')).toBeVisible();

  // A banner is drawn alone: no round picture over it, and the kind tag right under its box.
  await expect(arts.nth(0).locator('.future-banner')).toBeVisible();
  await expect(arts.nth(0).locator('.future-round')).toHaveCount(0);
  const bannerBox = await arts.nth(0).boundingBox();
  const bannerTag = await arts
    .nth(0)
    .locator('xpath=following-sibling::*[1]')
    .locator('.tag')
    .first()
    .boundingBox();
  if (!bannerBox || !bannerTag) throw new Error('the banner row is not drawn');
  const gap = bannerTag.y - (bannerBox.y + bannerBox.height);
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThanOrEqual(8);
  // Neither picture: the card alone, nothing else in the box.
  await expect(arts.nth(1).locator('> *')).toHaveCount(1);
  await expect(arts.nth(1).locator('.future-round')).toHaveCount(0);
  // No banner, a round picture: the round picture inside the card, at its left.
  const card = arts.nth(2).locator('.future-banner-fallback.has-round');
  const cardBox = await card.boundingBox();
  const roundBox = await card.locator('.future-round').boundingBox();
  const nameBox = await card.locator('> span').boundingBox();
  if (!cardBox || !roundBox || !nameBox) throw new Error('the card is not drawn');
  expect(roundBox.x).toBeGreaterThanOrEqual(cardBox.x);
  expect(roundBox.y).toBeGreaterThanOrEqual(cardBox.y - 0.5);
  expect(roundBox.y + roundBox.height).toBeLessThanOrEqual(cardBox.y + cardBox.height + 0.5);
  expect(nameBox.x).toBeGreaterThanOrEqual(roundBox.x + roundBox.width);

  // The portraits are 6rem.
  const portrait = await page.locator('.portrait').first().boundingBox();
  expect(Math.round(portrait?.width ?? 0)).toBe(96);
});

test('at 390 the date is one line with the state tag at its right, and the content below', async ({
  page,
}) => {
  await serveForecast(page);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/future');
  await waitForRows(page);

  const upcoming = page.getByRole('region', { name: '다가오는 일정' }).locator('.future-row');
  const row = upcoming.nth(1);
  const date = await row.locator('.future-date').boundingBox();
  const head = await row.locator('.future-head').boundingBox();
  const state = await row.locator('.future-state').boundingBox();
  if (!date || !head || !state) throw new Error('the row is not drawn');
  expect(Math.abs(state.y - date.y)).toBeLessThan(4);
  expect(head.y).toBeGreaterThanOrEqual(date.y + date.height - 1);
  // "12월 8일 (화) 점검 후 ~12월 22일" on one line.
  expect(date.height).toBeLessThan(30);

  // The banner is as wide as the content.
  const art = await row.locator('.future-art').boundingBox();
  expect(Math.round(art?.width ?? 0)).toBe(Math.round(head.width));

  // The Japan-only students' row draws no date line, and its state tag sits by the tag line.
  const students = page.locator('.future-row.no-date');
  await expect(students.locator('.future-date')).toBeHidden();
  const tag = await students.locator('.future-line > .tag').boundingBox();
  const studentsState = await students.locator('.future-state').boundingBox();
  expect(Math.abs((tag?.y ?? 0) - (studentsState?.y ?? 100))).toBeLessThan(6);

  // The portraits are 5rem.
  const portrait = await page.locator('.portrait').first().boundingBox();
  expect(Math.round(portrait?.width ?? 0)).toBe(80);
});

test('a picture that fails falls back to CSS, and the row keeps its height', async ({ page }) => {
  await serveForecast(page);
  await page.route('**/images/events/banner/**', (route) => route.fulfill({ status: 404 }));
  await page.route('**/images/students/collection/**', (route) => route.fulfill({ status: 404 }));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/future');
  await waitForRows(page);

  const first = page.locator('.future-art').first();
  await expect(first.locator('.future-banner-fallback')).toHaveText('시험 이벤트 하나');
  const box = await first.boundingBox();
  expect(Math.round(box?.height ?? 0)).toBe(Math.round(448 / (612 / 288)));
  // The first portrait had only its upper body: now the drawn shape, its name kept.
  const portrait = page.locator('.portrait').first();
  await expect(portrait.locator('.portrait-shape')).toBeAttached();
  await expect(portrait.locator('.portrait-name')).toHaveText('시험학생가');
});
