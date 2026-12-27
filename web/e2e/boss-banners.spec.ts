import { expect, type Locator, type Page, test } from '@playwright/test';
import { table, withDatabase } from './accounts';
import { expectBreaksAtSpaces, expectFits } from './editor';
import { bossBannerKey } from './global-setup';
import { READ_BOSS, waitFilterReady } from './tactics';

// The boss banners (step 11e, direction.md 20). The run's asset folder has a 1×1 PNG as the run's
// boss's banner (global-setup.ts), as the upload and fill commands would leave it. The list filter
// is open to anyone, so it stands for the four places that share the picker.

const box = (page: Page) => page.getByRole('combobox', { name: '보스' });

test('the bosses api names the banner, and the banner is served as png', async ({ request }) => {
  const response = await request.get('/api/v1/bosses');
  expect(response.status()).toBe(200);
  const { bosses } = (await response.json()) as {
    bosses: { key: string; bannerUrl: string | null }[];
  };
  expect(bosses.find((boss) => boss.key === READ_BOSS.key)?.bannerUrl).toBe(
    `/images/${bossBannerKey(READ_BOSS.key)}`,
  );

  const picture = await request.get(`/images/${bossBannerKey(READ_BOSS.key)}`);
  expect(picture.status()).toBe(200);
  expect(picture.headers()['content-type']).toBe('image/png');
});

test('the list filter picks a boss from banner rows with the keys', async ({ page }) => {
  await page.goto('/tactics');
  await waitFilterReady(page);
  await expect(box(page)).toContainText('전체');
  await expect(box(page)).toHaveAttribute('aria-expanded', 'false');

  // ↓ opens the list on the picked row ("전체"); the rows are the boss's banner and name.
  await box(page).focus();
  await page.keyboard.press('ArrowDown');
  await expect(box(page)).toHaveAttribute('aria-expanded', 'true');
  const list = page.getByRole('listbox', { name: '보스' });
  await expect(list.getByRole('option')).toHaveCount(2);
  const row = list.getByRole('option', { name: READ_BOSS.name, exact: true });
  await expect(row).toHaveAttribute('aria-selected', 'false');
  const banner = row.locator('img');
  await expect(banner).toHaveAttribute('alt', '');
  await expect(banner).toHaveAttribute('src', `/images/${bossBannerKey(READ_BOSS.key)}`);
  await expect.poll(() => banner.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1);
  expect((await row.boundingBox())?.height).toBe(72);
  await expectFits(page, 1280, 'the open boss list');

  // Esc closes without a pick; ↓ ↓ Enter picks the boss and the address follows.
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(box(page)).toHaveAttribute(
    'aria-activedescendant',
    (await row.getAttribute('id')) ?? '',
  );
  await page.keyboard.press('Enter');
  await expect(list).toBeHidden();
  await expect(box(page)).toContainText(READ_BOSS.name);
  await expect(box(page).locator('img')).toHaveAttribute('alt', '');
  // 44px and 240px in a filter; its open list keeps 384px (direction.md 40.1b).
  const closed = await box(page).boundingBox();
  expect(closed?.width).toBeCloseTo(240, 2);
  expect(closed?.height).toBeCloseTo(44, 2);
  await box(page).click();
  expect((await list.boundingBox())?.width).toBeCloseTo(384, 2);
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(new RegExp(`[?&]boss=${READ_BOSS.key}(&|$)`));
});

test('a phone draws the rows 56px and the filter box 44px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto(`/tactics?boss=${READ_BOSS.key}`);
  await waitFilterReady(page);
  await page.locator('details.filter-fold > summary').click();
  await expect(box(page)).toContainText(READ_BOSS.name);
  expect((await box(page).boundingBox())?.height).toBeCloseTo(44, 2);
  await box(page).click();
  const row = page.getByRole('option', { name: READ_BOSS.name, exact: true });
  await expect(row).toHaveAttribute('aria-selected', 'true');
  expect((await row.boundingBox())?.height).toBe(56);
  await expectFits(page, 375, 'the open boss list on a phone');
});

// The filter's box gives the name its room first and the picture the rest (direction.md 40.1b). The
// run's banner is 1×1, so the boss gets one of the real shape here.
test('the picked boss name ends where its picture starts, and stands alone without one', async ({
  page,
}) => {
  const name = '와카모 & 호버크래프트';
  let picture = true;
  await page.route('**/api/v1/bosses', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { bosses: object[] };
    const [boss] = body.bosses;
    await route.fulfill({
      json: { ...body, bosses: [{ ...boss, name, bannerUrl: '/images/e2e-wide-banner.svg' }] },
    });
  });
  await page.route('**/images/e2e-wide-banner.svg', (route) =>
    picture
      ? route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="468" height="144"><rect width="468" height="144" fill="#4a90d9"/></svg>',
        })
      : route.fulfill({ status: 404 }),
  );
  for (const width of [1280, 320]) {
    const open = async (query: string) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`/tactics${query}`);
      await waitFilterReady(page);
      if (width < 768) await page.locator('details.filter-fold > summary').click();
    };
    const places = () =>
      box(page).evaluate((element) => {
        const words = document.createRange();
        words.selectNodeContents(element.querySelector('.boss-row-name') as Element);
        const outer = element.getBoundingClientRect();
        const caret = element.querySelector('.boss-picker-caret')?.getBoundingClientRect();
        return {
          start: words.getBoundingClientRect().left - outer.left,
          end: words.getBoundingClientRect().right,
          caretEnd: outer.right - (caret?.right ?? 0),
          caretWidth: caret?.width,
        };
      });

    picture = true;
    await open(`?boss=${READ_BOSS.key}`);
    await expect(box(page)).toContainText(name);
    const image = box(page).locator('img');
    await expect
      .poll(() => image.evaluate((each: HTMLImageElement) => each.naturalWidth))
      .toBe(468);
    const start = (await image.boundingBox())?.x ?? 0;
    const picked = await places();
    expect(picked.end, `${width}: the name is clear of the picture`).toBeLessThanOrEqual(
      start + 0.1,
    );

    // A picture that fails to load, and "전체": the name at the left, the chevron in its place.
    picture = false;
    await open(`?boss=${READ_BOSS.key}`);
    await expect(box(page)).toContainText(name);
    await expect(image).toHaveCount(0);
    const failed = await places();
    await open('');
    await expect(box(page)).toContainText('전체');
    for (const each of [picked, failed, await places()]) {
      expect(each.start, `${width}: name start`).toBeCloseTo(16, 0);
      expect(each.caretEnd, `${width}: chevron end`).toBeCloseTo(0, 0);
      expect(each.caretWidth, `${width}: chevron column`).toBeCloseTo(32, 0);
    }
  }
});

// A long name is not cut to one line (direction.md 20 "이름 줄"):
// it takes two lines, its row and the box grow with it, and the name keeps a gap from the banner's
// side of the row. The lines break at spaces (direction.md 3.4 "긴 글자 줄바꿈
// 규칙"); a name without spaces breaks inside its one word only as the last resort. A boss of this
// test only, taken out again at its end.
const LONG_BOSSES = [
  { key: 'e2e-long-boss', name: '아주아주긴이름을가진시험보스', spaces: false },
  { key: 'e2e-long-spaced-boss', name: '아주 아주 긴 이름을 가진 시험 보스', spaces: true },
] as const;

for (const LONG_BOSS of LONG_BOSSES) {
  for (const width of [1280, 390]) {
    test(`the long boss name ${LONG_BOSS.name} takes two lines in the open list at ${width}px`, async ({
      page,
    }) => {
      await longBossTest(page, LONG_BOSS, width);
    });
  }
}

async function longBossTest(
  page: Page,
  LONG_BOSS: (typeof LONG_BOSSES)[number],
  width: number,
): Promise<void> {
  await withDatabase((db) =>
    db.query(
      `insert into ${table('bosses')}
           (key, origin, name, supports_total_assault, supports_grand_assault, armor_type,
            sub_armor_type, max_difficulty_jp, max_difficulty_global, created_at, updated_at)
         values ($1, 'manual', $2, true, false, 'light', null, 'lunatic', 'lunatic', now(), now())`,
      [LONG_BOSS.key, LONG_BOSS.name],
    ),
  );
  try {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/tactics');
    await waitFilterReady(page);
    if (width < 768) await page.locator('details.filter-fold > summary').click();
    await box(page).click();
    const row = page.getByRole('option', { name: LONG_BOSS.name, exact: true });
    const short = page.getByRole('option', { name: READ_BOSS.name, exact: true });
    const minimum = width < 768 ? 56 : 72;
    await expectWholeName(row.locator('.boss-row-name'));
    if (LONG_BOSS.spaces) await expectBreaksAtSpaces(row.locator('.boss-row-name'), 2);
    expect((await row.boundingBox())?.height).toBeGreaterThan(minimum);
    // Only that row grows.
    expect((await short.boundingBox())?.height).toBe(minimum);
    await expectGapFromBanner(row, width < 768 ? 0.5 : 0.4);
    await expectFits(page, width, 'the open boss list with a long name');

    // The filter's closed box stays 44px with the name on one line (40.1b).
    await row.click();
    expect((await box(page).boundingBox())?.height).toBeCloseTo(44, 2);
    await expect(box(page).locator('.boss-row-name')).toHaveCSS('white-space', 'nowrap');
  } finally {
    await withDatabase((db) =>
      db.query(`delete from ${table('bosses')} where key = $1`, [LONG_BOSS.key]),
    );
  }
}

/** The name is on two lines and none of it is clipped. */
async function expectWholeName(name: Locator): Promise<void> {
  const size = await name.evaluate((element) => ({
    lines: Math.round(
      element.clientHeight / Number.parseFloat(getComputedStyle(element).lineHeight),
    ),
    clipped: element.scrollHeight > element.clientHeight + 1,
  }));
  expect(size).toEqual({ lines: 2, clipped: false });
}

/** The text ends at least 8px before where the banner may start (its share of the row's width). */
async function expectGapFromBanner(row: Locator, textShare: number): Promise<void> {
  const rowBox = await row.boundingBox();
  const textBox = await row.locator('.boss-row-text').boundingBox();
  if (!rowBox || !textBox) throw new Error('no row or text box');
  const bannerStart = rowBox.x + rowBox.width * textShare;
  expect(textBox.x + textBox.width).toBeLessThanOrEqual(bannerStart - 8);
}

// Filter parts write 14px (direction.md 96): the boss box's words as the 난이도 box's, empty and
// picked.
for (const width of [1280, 390]) {
  test(`the boss box writes its words as the 난이도 box does at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    const sizes = (name: string) =>
      page.getByRole('combobox', { name }).evaluate((element) => {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        const found = new Set<string>();
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const holder = node.parentElement as Element;
          if (node.textContent?.trim() && holder.getClientRects().length > 0)
            found.add(getComputedStyle(holder).fontSize);
        }
        return [...found];
      });
    for (const query of ['', `?boss=${READ_BOSS.key}`]) {
      await page.goto(`/tactics${query}`);
      await waitFilterReady(page);
      if (width < 768) await page.locator('details.filter-fold > summary').click();
      await expect(box(page)).toContainText(query ? READ_BOSS.name : '전체');
      expect(await sizes('난이도'), query).toEqual(['14px']);
      expect(await sizes('보스'), query).toEqual(['14px']);
    }
  });
}
