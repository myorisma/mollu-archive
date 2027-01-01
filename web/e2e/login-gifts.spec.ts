import { expect, type Locator, type Page, test } from '@playwright/test';
import type { Home, HomeOffer } from '../src/api';
import { applyDarkTheme } from './theme-attribute';

// 접속 선물 in the browser (direction.md 89.11, 105): on 쿠폰 the two sections side by side with
// the nth coupon and gift cards equally high and their feet on one line, stacked on a phone; the
// home's 「쿠폰 · 접속 선물」 box with its rows and its link, no box while nothing is open; both
// themes with no sideways scroll. Coupons and gifts are made up and served by the test.

const main = (page: Page) => page.getByRole('main');
const section = (page: Page, name: string) =>
  main(page).locator('section.cp-section', {
    has: page.getByRole('heading', { level: 2, name, exact: true }),
  });

const COUPON = {
  code: 'SHORTCODE1',
  rewards: [{ item: 'pyroxene', amount: 300 }],
  startsAt: '2026-12-20T05:00:00+09:00',
  endsAt: '2027-01-05T23:59:00+09:00',
  sourceUrl: 'https://example.test/notice/1',
  pictureUrl: null,
};

const gift = (title: string, endsAt = '2027-01-08T23:59:00+09:00') => ({
  title,
  rewards: [
    { item: 'pyroxene', amount: 100 },
    { item: 'credit', amount: 1_000_000 },
  ],
  startsAt: '2027-01-01T10:00:00+09:00',
  endsAt,
  sourceUrl: `https://example.test/gift/${encodeURIComponent(title)}`,
  pictureUrl: null,
});

// 40 characters, the most a title holds (spec 6.2), words with spaces.
const LONG_TITLE = '새해 맞이 특별 접속 선물 이벤트 기간 한정 우편 지급 안내 보상 묶음 선물';

/** On 2027-01-02 12:00 in Korea: everything above is open. */
async function serveCoupons(page: Page, coupons: unknown[], gifts: unknown[]) {
  await page.clock.setFixedTime(new Date('2027-01-02T03:00:00Z'));
  await page.route('**/api/v1/coupons', (route) => route.fulfill({ json: coupons }));
  await page.route('**/api/v1/login-gifts', (route) => route.fulfill({ json: gifts }));
}

async function openCoupons(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/coupons');
  await expect(main(page).locator('.cp-card').first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

/** How far the page scrolls sideways (the measure of the other width checks). */
async function sideways(page: Page): Promise<number> {
  return page.evaluate(() => {
    window.scrollTo(9999, window.scrollY);
    const x = window.scrollX;
    window.scrollTo(0, window.scrollY);
    return x;
  });
}

/** How many lines the element's text takes: the rects of a range over it, by their tops. */
function lines(element: Locator): Promise<number> {
  return element.evaluate((each) => {
    const range = document.createRange();
    range.selectNodeContents(each);
    return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
  });
}

/** The part is drawn whole, inside its item: not cut and not past the item's edge. */
async function shownWhole(part: Locator, item: Locator): Promise<boolean> {
  const parent = await item.elementHandle();
  return part.evaluate(
    (each, edge) =>
      each.scrollWidth <= each.clientWidth + 1 &&
      each.getBoundingClientRect().right <= (edge as Element).getBoundingClientRect().right + 0.5,
    parent,
  );
}

type Card = { x: number; top: number; height: number; foot: number };

/** Each card's box and its foot's top, by section, whole pixels. */
function cardBoxes(page: Page): Promise<Card[][]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('.cp-section')].map((each) =>
      [...each.querySelectorAll<HTMLElement>('.cp-card')].map((card) => {
        const rect = card.getBoundingClientRect();
        const foot = (card.querySelector('.cp-foot') as HTMLElement).getBoundingClientRect();
        return {
          x: Math.round(rect.x),
          top: Math.round(rect.top),
          height: Math.round(rect.height),
          foot: Math.round(foot.top),
        };
      }),
    ),
  );
}

for (const theme of ['light', 'dark'] as const) {
  test(`89.11 ${theme}: a coupon and gifts side by side, the nth cards equally high, stacked on a phone`, async ({
    page,
  }) => {
    if (theme === 'dark') await applyDarkTheme(page);
    await serveCoupons(page, [COUPON], [gift(LONG_TITLE), gift('두 번째 선물')]);
    for (const width of [1280, 1440, 1920]) {
      await openCoupons(page, width);
      await expect(section(page, '쿠폰')).toBeVisible();
      await expect(section(page, '접속 선물').locator('.cp-card')).toHaveCount(2);
      const [[coupon], [first, second]] = (await cardBoxes(page)) as [[Card], [Card, Card]];
      // Side by side, 쿠폰 first; the first row equally high with its feet on one line.
      expect(first.x, `${width}`).toBeGreaterThan(coupon.x);
      expect(first.top, `${width}`).toBe(coupon.top);
      expect(first.height, `${width}`).toBe(coupon.height);
      expect(first.foot, `${width}`).toBe(coupon.foot);
      // The second gift under the first, 24px apart (whole pixels: WebKit lays out on fractions).
      expect(
        Math.abs(second.top - (first.top + first.height) - 24),
        `${width}`,
      ).toBeLessThanOrEqual(1);
      expect(await sideways(page), `${width}`).toBe(0);
    }
    for (const width of [320, 390]) {
      await openCoupons(page, width);
      const [[coupon], [first]] = (await cardBoxes(page)) as [[Card], [Card]];
      // One above the other: the gifts after the coupon, each card its own height.
      expect(first.top, `${width}`).toBeGreaterThan(coupon.top + coupon.height);
      // A 40-character title breaks between its words only.
      const title = section(page, '접속 선물').locator('.cp-gift-title').first();
      await expect(title).toHaveText(LONG_TITLE);
      expect(await sideways(page), `${width}`).toBe(0);
    }
  });
}

test('89.11: with no coupon 접속 선물 comes first, and 쿠폰 keeps its empty line', async ({
  page,
}) => {
  await serveCoupons(page, [], [gift('새해 선물')]);
  await openCoupons(page, 1440);
  const heads = main(page).locator('.cp-section > h2');
  await expect(heads).toHaveText(['접속 선물', '쿠폰']);
  await expect(section(page, '쿠폰')).toContainText('지금 쓸 수 있는 쿠폰이 없습니다.');
  await expect(section(page, '쿠폰').getByRole('link')).toHaveCount(0);
  // The empty line's box does not stretch to the gift card.
  const [box, card] = await Promise.all([
    section(page, '쿠폰').locator('.cp-box').boundingBox(),
    section(page, '접속 선물').locator('.cp-card').boundingBox(),
  ]);
  expect(box?.height ?? 0).toBeLessThan((card?.height ?? 0) / 2);
});

const HOME: Home = {
  birthdays: [],
  updateNews: { kr: [], jp: [] },
  mainStory: { kr: null, jp: null },
  officialMarks: { xBlackUrl: null, xWhiteUrl: null, youtubeUrl: null },
  campaigns: [],
  openOffers: [
    {
      kind: 'coupon',
      code: 'ABCDEFGH12345678',
      title: null,
      rewards: [{ item: 'pyroxene', amount: 300 }],
      endsAt: '2027-01-05T23:59:00+09:00',
    },
    {
      kind: 'gift',
      code: null,
      title: LONG_TITLE,
      rewards: [
        { item: 'pyroxene', amount: 100 },
        { item: 'credit', amount: 1_000_000 },
      ],
      endsAt: '2027-01-08T23:59:00+09:00',
    },
  ],
  openOffersTotal: 4,
};

async function openHome(page: Page, home: Home, width: number) {
  await page.clock.setFixedTime(new Date('2027-01-02T03:00:00Z'));
  await page.route('**/api/v1/home', (route) => route.fulfill({ json: home }));
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 2, name: /지금 진행 중/ })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

for (const theme of ['light', 'dark'] as const) {
  test(`105 ${theme}: the home box has a row per item, its one link, and fits from 320 to 1920`, async ({
    page,
  }) => {
    if (theme === 'dark') await applyDarkTheme(page);
    for (const width of [320, 390, 1280, 1920]) {
      await openHome(page, HOME, width);
      const box = page.getByRole('region', { name: '쿠폰 · 접속 선물' });
      await expect(box.locator('.home-offer')).toHaveCount(2);
      await expect(box.locator('.home-offer-label')).toHaveText(['쿠폰', '접속 선물']);
      await expect(box.getByRole('link')).toHaveText('쿠폰 페이지 · 외 2개 ›');
      await expect(box.getByRole('link')).toHaveAttribute('href', '/coupons');
      await expect(box.getByRole('button', { name: '쿠폰 코드 복사' })).toBeVisible();
      await expect(box.locator('.home-offer-end')).toHaveText(['2027.01.05까지', '2027.01.08까지']);
      // The 16-character code on one line inside the box, whatever the width.
      const code = box.locator('.home-offer-code');
      expect(await lines(code), `${width}`).toBe(1);
      const [codeBox, boxBox] = await Promise.all([code.boundingBox(), box.boundingBox()]);
      expect((codeBox?.x ?? 0) + (codeBox?.width ?? 0), `${width}`).toBeLessThanOrEqual(
        (boxBox?.x ?? 0) + (boxBox?.width ?? 0),
      );
      // Each row at least 36px high.
      for (const height of await box
        .locator('.home-offer')
        .evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().height)))
        expect(height, `${width}`).toBeGreaterThanOrEqual(36);
      expect(await sideways(page), `${width}`).toBe(0);
    }
  });
}

test('105: a 32-character code breaks inside the box, and a 20-character label ends in "…", at 320 and 390', async ({
  page,
}) => {
  const code = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ123456';
  const label = '가나다라마바사아자차카타파하가나다라마바';
  const home: Home = {
    ...HOME,
    openOffers: [
      {
        kind: 'coupon',
        code,
        title: null,
        rewards: [{ item: 'other', label, amount: 1_000_000 }],
        endsAt: '2027-01-05T23:59:00+09:00',
      },
    ],
    openOffersTotal: 1,
  };
  for (const width of [320, 390]) {
    await openHome(page, home, width);
    const box = page.getByRole('region', { name: '쿠폰 · 접속 선물' });
    const boxBox = await box.boundingBox();
    const right = (boxBox?.x ?? 0) + (boxBox?.width ?? 0);
    const codeText = box.locator('.home-offer-code');
    // Every character shown, inside the box: nothing cut, the copy button under it.
    await expect(codeText).toHaveText(code);
    const codeBox = await codeText.boundingBox();
    expect((codeBox?.x ?? 0) + (codeBox?.width ?? 0), `${width}`).toBeLessThanOrEqual(right);
    expect(
      await codeText.evaluate((each) => each.scrollWidth <= each.clientWidth + 1),
      `${width}`,
    ).toBe(true);
    const copy = await box.getByRole('button', { name: '쿠폰 코드 복사' }).boundingBox();
    expect((copy?.x ?? 0) + (copy?.width ?? 0), `${width}`).toBeLessThanOrEqual(right);
    // The copy button under the code, not beside it (its face: the button's hit area reaches out).
    const face = await box.locator('.copy-face').boundingBox();
    expect(face?.y ?? 0, `${width}`).toBeGreaterThanOrEqual(
      (codeBox?.y ?? 0) + (codeBox?.height ?? 0) - 1,
    );
    // Only the label is cut with "…", the amount whole, all inside the box; the whole in the title.
    const reward = box.locator('.home-offer-reward');
    await expect(reward).toHaveAttribute('title', `${label} ×1,000,000`);
    const rewardBox = await reward.boundingBox();
    expect((rewardBox?.x ?? 0) + (rewardBox?.width ?? 0), `${width}`).toBeLessThanOrEqual(right);
    const word = reward.locator('.reward-word');
    expect(await word.evaluate((each) => each.scrollWidth > each.clientWidth), `${width}`).toBe(
      true,
    );
    expect(await shownWhole(reward.locator('.reward-amount'), reward), `${width}`).toBe(true);
    expect(await sideways(page), `${width}`).toBe(0);
  }
});

test('105: a code of 25 or more characters goes one size down in the narrow box at 390 and 480', async ({
  page,
}) => {
  const code = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (const width of [390, 480]) {
    await openHome(
      page,
      {
        ...HOME,
        openOffers: [{ ...(HOME.openOffers[0] as HomeOffer), code }],
        openOffersTotal: 1,
      },
      width,
    );
    const box = page.getByRole('region', { name: '쿠폰 · 접속 선물' });
    const codeText = box.locator('.home-offer-code');
    // xs is tried at every narrow width (89.2 order: sm, xs, the copy button under it, then a break).
    const [size, xs] = await codeText.evaluate((each) => [
      getComputedStyle(each).fontSize,
      getComputedStyle(document.querySelector('.home-offer-end') as Element).fontSize,
    ]);
    expect(size, `${width}`).toBe(xs);
    expect(await sideways(page), `${width}`).toBe(0);
  }
});

test('105: a wrapped reward line never starts with 「·」 at 320', async ({ page }) => {
  const rewards = [
    { item: 'pyroxene' as const, amount: 1_200 },
    { item: 'credit' as const, amount: 1_000_000 },
    { item: 'other' as const, label: '활동 보고서(상급)', amount: 30 },
    { item: 'other' as const, label: '강화석', amount: 10 },
  ];
  await openHome(
    page,
    {
      ...HOME,
      openOffers: [{ ...(HOME.openOffers[0] as HomeOffer), rewards }],
      openOffersTotal: 1,
    },
    320,
  );
  const items = page.locator('.home-offer-reward');
  const tops = await items.evaluateAll((each) =>
    each.map((item) => Math.round(item.getBoundingClientRect().top)),
  );
  // The test is only worth it when the rewards take more than one line.
  expect(new Set(tops).size).toBeGreaterThan(1);
  const starts = await items.evaluateAll((each) =>
    each.map((item) => (item.textContent ?? '').trim().startsWith('·')),
  );
  expect(starts).not.toContain(true);
});

test('105: nothing open draws no box', async ({ page }) => {
  await openHome(page, { ...HOME, openOffers: [], openOffersTotal: 0 }, 1280);
  await expect(page.locator('.home-grid')).toBeVisible();
  await expect(page.getByRole('region', { name: '쿠폰 · 접속 선물' })).toHaveCount(0);
});
