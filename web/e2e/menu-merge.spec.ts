import { expect, type Locator, type Page, test } from '@playwright/test';
import { EXTRA_SEASONS, serve as serveStats } from './boss-stats-data';
import { expectFits } from './editor';
import { SEASONS } from './ranking-data';

// 보스 통계 joins 시즌 정보 (direction.md 88.19), in Chromium and WebKit: the menu, the ways in on
// /raids and /bosses, the season list's grid and running card, and the back link on /stats. Made-up
// seasons of boss-stats-data.ts, each given a Korean run here, on a clock of 2026-12-18 (KST):
// 비나 93 running and 92 past, KAITEN 40 and 39 past (all four with ranking data), 호드 7 past
// without any.

const main = (page: Page) => page.getByRole('main');
const rows = (page: Page) => main(page).locator('.raid-row');
const rowOf = (page: Page, season: string) => rows(page).filter({ hasText: `시즌 ${season}` });
const back = (page: Page) => main(page).locator('.back-link');

const korea = (display: string, start: string, end: string) => ({
  display,
  startsAt: `${start}T02:00:00Z`,
  endsAt: `${end}T19:00:00Z`,
});
const KOREA: Record<number, ReturnType<typeof korea>> = {
  93: korea('90', '2026-12-15', '2026-12-22'),
  92: korea('89', '2026-11-03', '2026-11-10'),
  40: korea('37', '2026-10-20', '2026-10-27'),
  39: korea('36', '2026-08-04', '2026-08-11'),
  7: korea('5', '2022-06-01', '2022-06-08'),
};

async function serve(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-18T03:00:00Z'));
  await serveStats(page);
  // Later routes go first: the same seasons, each with its Korean run, so /raids lists them.
  const seasons = [...SEASONS, ...EXTRA_SEASONS].map((season) => ({
    ...season,
    global: KOREA[season.id] ?? null,
  }));
  await page.route('**/api/v1/seasons', (route) => route.fulfill({ json: { seasons } }));
  await page.route('**/api/v1/forecast', (route) =>
    route.fulfill({
      json: { lastImportAt: null, collectingSince: null, hiddenKinds: [], items: [] },
    }),
  );
  await page.route('**/api/v1/multi-floor-raids', (route) =>
    route.fulfill({ json: { bosses: [] } }),
  );
  await page.route('**/api/v1/drills', (route) => route.fulfill({ json: { drills: [] } }));
  await page.route('**/api/v1/bosses/*/skills', (route) => route.fulfill({ json: { skills: [] } }));
  await page.route('**/api/v1/bosses/*/rewards', (route) =>
    route.fulfill({ json: { rankRewards: [], trophies: [], scoreRewards: [] } }),
  );
}

/** Scrolls [target] to the window's top and gives the place, which must be below the top. */
async function scrollToTop(target: Locator): Promise<number> {
  await target.evaluate((element) => element.scrollIntoView({ block: 'start' }));
  const place = await target.page().evaluate(() => window.scrollY);
  expect(place, 'a place below the top').toBeGreaterThan(0);
  return place;
}

async function openRaids(page: Page, address = '/raids') {
  await page.goto(address);
  await expect(main(page).getByRole('heading', { level: 1, name: '시즌 정보' })).toBeVisible();
  await expect(main(page).locator('.raid-jpcut').first()).toBeVisible();
}

test('the menu has no 보스 통계, and on /stats 시즌 정보 is current', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/stats');
  await expect(main(page).getByRole('heading', { level: 1, name: '보스 통계' })).toBeVisible();
  const menu = page.locator('.frame-side');
  await expect(menu.getByRole('link', { name: /^보스 통계/ })).toHaveCount(0);
  await expect(menu.getByRole('link', { name: /^시즌 정보/ })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

test('a season card leads into its statistics only with ranking data', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await openRaids(page);
  for (const [season, boss, id] of [
    ['90', 'binah', 93],
    ['89', 'binah', 92],
    ['37', 'kaiten', 40],
    ['36', 'kaiten', 39],
  ] as const) {
    const link = rowOf(page, season).getByRole('link', { name: '통계 보기' });
    await expect(link).toHaveAttribute('href', `/stats?boss=${boss}&season=${id}`);
  }
  // 호드 has no stored season: neither the cut line nor the link.
  const hod = rowOf(page, '5');
  await expect(hod).toHaveCount(1);
  await expect(hod.locator('.raid-jpcut')).toHaveCount(0);
  await expect(hod.getByRole('link', { name: '통계 보기' })).toHaveCount(0);
});

for (const width of [320, 390]) {
  test(`at ${width} the head links stay on the h1's row and the card link takes its own line`, async ({
    page,
  }) => {
    await serve(page);
    await page.setViewportSize({ width, height: 800 });
    for (const address of ['/raids', '/bosses']) {
      await page.goto(address);
      const head = main(page).locator('.raid-title');
      const link = head.getByRole('link', { name: '보스 통계 ›' });
      await expect(link).toHaveAttribute('href', '/stats');
      const [h1, box] = await Promise.all([head.locator('h1').boundingBox(), link.boundingBox()]);
      if (!h1 || !box) throw new Error(`${address}: no head`);
      // One row: the link's middle on the h1's middle.
      expect(Math.abs(box.y + box.height / 2 - (h1.y + h1.height / 2)), address).toBeLessThan(4);
    }
    await openRaids(page);
    for (const row of await rows(page)
      .filter({ has: page.locator('.raid-jpcut') })
      .all()) {
      const cut = await row.locator('.raid-jpcut > b').boundingBox();
      const link = await row.getByRole('link', { name: '통계 보기' }).boundingBox();
      if (!cut || !link) throw new Error('no cut line');
      expect(link.y, 'the link under the cut').toBeGreaterThanOrEqual(cut.y + cut.height - 1);
    }
    await expectFits(page, width, `/raids at ${width}`, { axe: false });
  });
}

test('the list has one column at 390 and 1280 and two at 1920, the running card across', async ({
  page,
}) => {
  await serve(page);
  const columns = async () =>
    new Set(
      await main(page)
        .locator('.raid-list:not(.is-single) > .raid-row')
        .evaluateAll((all) => all.map((row) => Math.round(row.getBoundingClientRect().left))),
    ).size;
  for (const [width, count] of [
    [390, 1],
    [1280, 1],
    [1920, 2],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await openRaids(page);
    expect(await columns(), `${width}`).toBe(count);
  }
  // At 1920 the running card has two equal halves, its picture as tall as the card's inside.
  const hero = main(page).locator('.raid-list.is-single > .raid-row');
  const halves = await hero.evaluate((row) => {
    const card = row.querySelector('.future-card') as Element;
    const facts = row.querySelector('.raid-kind') as Element;
    const style = getComputedStyle(row);
    const inside =
      row.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
    return {
      card: card.getBoundingClientRect().width,
      facts: facts.getBoundingClientRect().width,
      height: card.getBoundingClientRect().height,
      inside,
    };
  });
  expect(Math.abs(halves.card - halves.facts)).toBeLessThan(2);
  expect(Math.abs(halves.height - halves.inside)).toBeLessThan(2);
});

test.describe('the back link of 보스 통계', () => {
  test('names 시즌 정보 and opens /raids as it was, after picker changes', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 1280, height: 400 });
    await openRaids(page, '/raids?content=grand_assault');
    const way = rowOf(page, '37').getByRole('link', { name: '통계 보기' });
    const place = await scrollToTop(way);
    await way.click();
    await expect(page).toHaveURL(/\/stats\?boss=kaiten&season=40$/);
    await expect(back(page)).toHaveText('‹ 시즌 정보');
    // A tab (replaces) and a type (pushes) keep the origin.
    await page.getByRole('tab', { name: '학생 사용률' }).click();
    await page
      .getByRole('radiogroup', { name: '방어 타입' })
      .locator('label', { hasText: '중장' })
      .click();
    await expect(page).toHaveURL(/armor=heavy/);
    await expect(back(page)).toHaveAttribute('href', '/raids?content=grand_assault');
    await back(page).click();
    await expect(page).toHaveURL(/\/raids\?content=grand_assault$/);
    await expect(main(page).locator('.raid-jpcut').first()).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(place);
  });

  test('names 보스 정보 from /bosses and from a boss page', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 1280, height: 400 });
    await page.goto('/bosses');
    await main(page).locator('.raid-title').getByRole('link', { name: '보스 통계 ›' }).click();
    await expect(page).toHaveURL(/\/stats$/);
    await expect(back(page)).toHaveText('‹ 보스 정보');
    await page.getByRole('tab', { name: '순위별' }).click();
    await expect(back(page)).toHaveAttribute('href', '/bosses');

    await page.goto('/raids/binah');
    const way = main(page).getByRole('link', { name: '보스 통계 ›' });
    // Once the cut card is in, as the page puts its place back then.
    await expect(main(page).locator('.raid-glance-cut')).toBeVisible();
    const place = await scrollToTop(way);
    await way.click();
    await expect(page).toHaveURL(/\/stats\?boss=binah$/);
    await expect(back(page)).toHaveText('‹ 보스 정보');
    await expect(back(page)).toHaveAttribute('href', '/raids/binah');
    await back(page).click();
    await expect(page).toHaveURL(/\/raids\/binah$/);
    await expect(main(page).locator('.raid-glance-cut')).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(place);
    // The h1 takes the focus without scrolling to the top.
    await expect(main(page).getByRole('heading', { level: 1 })).toBeFocused();
  });

  test('names 시즌 정보 to /raids without a page of ours before', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/stats?boss=binah&season=92');
    await expect(back(page)).toHaveText('‹ 시즌 정보');
    await expect(back(page)).toHaveAttribute('href', '/raids');
  });
});

// 「이 보스의 지난 플래티넘 컷」 (88.17): the season link's words start on the column's left edge, with
// the head 「시즌」 in the table and with the 종합 and type lines in the narrow form.
for (const width of [1280, 390]) {
  test(`at ${width} the past cuts' season link starts on its column's edge`, async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/stats?boss=kaiten&season=40');
    const table = main(page).locator('.stat-past');
    await expect(table.locator('.stat-past-season').first()).toBeVisible();
    const edges = await table.evaluate((root) => {
      const textLeft = (element: Element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getBoundingClientRect().left;
      };
      const contentLeft = (element: Element) =>
        element.getBoundingClientRect().left + parseFloat(getComputedStyle(element).paddingLeft);
      const row = root.querySelector('tbody tr') as Element;
      const head = root.querySelector('thead th') as Element;
      return {
        link: textLeft(row.querySelector('.stat-past-season') as Element),
        head: getComputedStyle(head).position === 'absolute' ? null : textLeft(head),
        headShown: (root.querySelector('thead') as HTMLElement).getBoundingClientRect().width > 1,
        lines: [...row.querySelectorAll('td')].slice(0, 2).map(contentLeft),
      };
    });
    if (edges.headShown && edges.head !== null)
      expect(Math.abs(edges.link - edges.head), 'with the head').toBeLessThanOrEqual(1);
    if (width === 390)
      for (const line of edges.lines)
        expect(Math.abs(edges.link - line), 'with the lines').toBeLessThanOrEqual(1);
    const link = await table.locator('.stat-past-season').first().boundingBox();
    expect(link?.height ?? 0, 'the 44px target').toBeGreaterThanOrEqual(44);
  });
}

// At 1440 two cards share a row (88.19): a 총력전 card beside a 대결전 one grows, its words staying
// inside its picture, and both cut lines end at the same bottom.
test('at 1440 two cards in a row keep their words inside and end their cut lines together', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openRaids(page);
  const cards = await main(page)
    .locator('.raid-list:not(.is-single) > .raid-row')
    .evaluateAll((all) =>
      all.map((row) => {
        const card = (row.querySelector('.future-card') as Element).getBoundingClientRect();
        const words = (
          row.querySelector('.future-card .ig-text') as Element
        ).getBoundingClientRect();
        const cut = row.querySelector('.raid-jpcut')?.getBoundingClientRect() ?? null;
        return {
          top: Math.round(row.getBoundingClientRect().top),
          inside: words.top >= card.top - 0.5 && words.bottom <= card.bottom + 0.5,
          cut: cut && cut.bottom,
        };
      }),
    );
  // 비나 92 (총력전) beside KAITEN 40 (대결전), both with a cut line.
  const [first, second] = cards;
  expect(first?.top).toBe(second?.top);
  expect(cards.map((card) => card.inside)).toEqual(cards.map(() => true));
  expect(Math.abs((first?.cut ?? 0) - (second?.cut ?? -99))).toBeLessThan(1);
});
