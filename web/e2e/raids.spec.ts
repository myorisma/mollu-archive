import { expect, type Page, test } from '@playwright/test';
import { expectFits, expectNamesOneLine } from './editor';
import { BOSSES, SEASONS, serve } from './raids-data';
import { applyDarkTheme } from './theme-attribute';

// 시즌·보스 정보 in the browser (spec 7; direction.md 88.5): the list's groups, paging and filters
// in the address, the boss page's facts and gimmicks, an unknown boss, and both pages at
// 320 to 1920 in both themes with no sideways scroll, no axe finding and no name wrapped. The
// bosses and seasons are made up and served by the test; the clock is 2026-12-18 (KST).

const main = (page: Page) => page.getByRole('main');
const group = (page: Page, name: string) => main(page).getByRole('region', { name });
const rows = (page: Page, name: string) => group(page, name).locator('.raid-row');

test('the list groups every season, pages 지난 시즌 by 20, and links each row', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/raids');
  await expect(main(page).getByRole('heading', { level: 1, name: '시즌·보스 정보' })).toBeVisible();
  // Every beta page: the soft beta tag right after the h1.
  await expect(main(page).locator('h1 + *')).toHaveText('beta');
  // Only there: no card carries one (88.6).
  await expect(main(page).getByText('beta', { exact: true })).toHaveCount(1);
  await expect(main(page).getByRole('heading', { level: 2 })).toHaveText([
    '진행 중',
    '예정',
    '지난 시즌',
  ]);
  await expect(rows(page, '진행 중')).toHaveCount(1);
  await expect(rows(page, '예정')).toHaveCount(2);
  // 예정 soonest first; the forecast is dashed and says 예상.
  await expect(rows(page, '예정').nth(0)).toContainText('KAITEN FX Mk.0');
  await expect(rows(page, '예정').nth(1)).toHaveClass(/is-forecast/);
  await expect(rows(page, '예정').nth(1)).toContainText('예상');
  await expect(rows(page, '지난 시즌')).toHaveCount(20);
  // 「{shown} / {total}」 beside 더 보기, as the rows shown.
  await expect(group(page, '지난 시즌').locator('.raid-count')).toHaveText('20 / 24');
  await main(page).getByRole('button', { name: '더 보기' }).click();
  await expect(rows(page, '지난 시즌')).toHaveCount(24);
  await expect(main(page).getByRole('button', { name: '더 보기' })).toHaveCount(0);

  const now = rows(page, '진행 중').first();
  // 「이 보스 택틱 보기」, by boss only (88.6).
  await expect(now.getByRole('link', { name: '이 보스 택틱 보기' })).toHaveAttribute(
    'href',
    '/tactics?boss=drum',
  );
  await expect(main(page).getByRole('link', { name: '이 시즌 택틱 보기' })).toHaveCount(0);
  const grand = rows(page, '예정').first();
  // 대결전: one item per armor, its icon, the armor and the Bold difficulty.
  const open = grand.getByRole('list', { name: '방어 타입별 열린 난이도' }).getByRole('listitem');
  await expect(open).toHaveCount(3);
  await expect(open.first().locator('b')).toHaveText('토먼트');
  // The shared armor icon is a masked span (direction.md 2.5), not an img or svg.
  await expect(open.first().locator('.type-icon')).toHaveCount(1);
  await expect(grand.getByRole('link', { name: '이 보스 택틱 보기' })).toHaveAttribute(
    'href',
    '/tactics?boss=kaiten',
  );
  await grand.getByRole('link', { name: '보스 정보' }).click();
  await expect(page).toHaveURL('/raids/kaiten');
  await expect(main(page).getByRole('heading', { level: 1, name: 'KAITEN FX Mk.0' })).toBeFocused();
});

test('the filters go to the address, come back on reload, and 초기화 clears both', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/raids');
  await main(page).getByRole('button', { name: '대결전' }).click();
  await expect(page).toHaveURL('/raids?content=grand_assault');
  await main(page).getByRole('combobox', { name: '보스' }).click();
  await page.getByRole('option', { name: /시로&쿠로/ }).click();
  await expect(page).toHaveURL('/raids?content=grand_assault&boss=shirokuro');
  await page.reload();
  await expect(main(page).getByRole('button', { name: '대결전' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(main(page).locator('.raid-row')).toHaveCount(
    SEASONS.filter((s) => s.bossKey === 'shirokuro' && s.content === 'grand_assault').length,
  );
  await expect(
    main(page).getByRole('link', { name: '보스 정보', exact: true }).first(),
  ).toHaveAttribute('href', '/raids/shirokuro');
  await main(page).getByRole('button', { name: '초기화' }).click();
  await expect(page).toHaveURL('/raids');
});

test('a boss page: facts, gimmicks and its seasons, no 난이도; the menu item stays current', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/raids/drum');
  await expect(page).toHaveTitle('드럼통 게 · 몰루 아카이브');
  // The h1 and its beta tag in a title row; the head card has neither (88.6).
  await expect(main(page).locator('.raid-title > h1 + *')).toHaveText('beta');
  await expect(main(page).getByText('beta', { exact: true })).toHaveCount(1);
  await expect(main(page).locator('.raid-head .future-card h1')).toHaveCount(0);
  // No 난이도 table and no 최고 난이도 (88.6); the head card keeps its one attack chip.
  await expect(main(page).getByRole('table')).toHaveCount(0);
  await expect(main(page).getByRole('heading', { name: '난이도' })).toHaveCount(0);
  await expect(main(page).locator('.raid-facts dt')).toHaveText(['콘텐츠', '방어 타입', '지형']);
  await expect(main(page).locator('.raid-head .future-card')).toContainText('관통');
  // One tactic link, the page's: no per-season link (88.6).
  await expect(main(page).getByRole('link', { name: /택틱 보기/ })).toHaveCount(1);
  await expect(main(page).locator('.raid-gimmicks .block-gimmick')).toHaveText([
    '그로기 게이지',
    /방어 자세/,
  ]);
  await expect(main(page).getByRole('link', { name: '이 보스 택틱 보기' })).toHaveAttribute(
    'href',
    '/tactics?boss=drum',
  );
  // The sidebar's menu; the closed drawer holds the same menu.
  await expect(
    page.locator('.frame-side a[aria-current="page"]', { hasText: '시즌·보스 정보' }),
  ).toHaveCount(1);
  // No skill text anywhere: only our own words and the facts.
  await expect(main(page)).not.toContainText('스킬');

  await page.goto('/raids/kaiten');
  await expect(main(page).getByRole('heading', { name: '기믹' })).toHaveCount(0);
  await expect(main(page).getByRole('group', { name: '콘텐츠' })).toBeVisible();

  // The beta tag beside the h1 only: no tag in any boss card (88.6; seen on this page).
  await page.goto('/raids/shirokuro');
  await expect(main(page).locator('.raid-row').first()).toBeVisible();
  await expect(main(page).locator('.future-card.is-boss .plate-tag')).toHaveCount(0);
  await expect(main(page).locator('.raid-title > h1 + .plate-tag')).toHaveText('beta');
  await expect(main(page).getByText('beta', { exact: true })).toHaveCount(1);
});

test('an unknown boss says so and stays at its address', async ({ page }) => {
  await serve(page);
  await page.goto('/raids/nope');
  await expect(
    main(page).getByRole('heading', { level: 1, name: '없는 보스입니다.' }),
  ).toBeVisible();
  await expect(page).toHaveURL('/raids/nope');
  await expect(page).toHaveTitle('없는 보스 · 몰루 아카이브');
});

for (const theme of ['light', 'dark'] as const)
  for (const path of ['/raids', '/raids/drum', '/raids/kaiten'])
    test(`${path} fits from 320 to 1920 with no wrapped name, ${theme}`, async ({ page }) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await serve(page);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(path);
      await expect(main(page).locator('.raid-row').first()).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      for (const width of [320, 390, 1024, 1280, 1440, 1920]) {
        await expectFits(page, width, `${path} ${theme}`);
        await expectNamesOneLine(page, `${path} ${theme} ${width}`);
        const sideways = await page.evaluate(() => {
          window.scrollTo(9999, window.scrollY);
          const x = window.scrollX;
          window.scrollTo(0, window.scrollY);
          return x;
        });
        expect.soft(sideways, `${path} ${theme} ${width}: sideways scroll`).toBe(0);
      }
    });

for (const width of [1440, 1920]) {
  test(`a single 진행 중 row is the hero card at ${width}`, async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/raids');
    const row = rows(page, '진행 중').first();
    const [box, card, actions] = await Promise.all([
      row.boundingBox(),
      row.locator('.future-card').boundingBox(),
      row.locator('.raid-actions').boundingBox(),
    ]);
    // At most 80rem; the card left (at most 40rem), the links right of it.
    expect(box?.width ?? 0).toBeLessThanOrEqual(80 * 16);
    expect(card?.width ?? 0).toBeLessThanOrEqual(40 * 16);
    expect(actions?.x ?? 0).toBeGreaterThan((card?.x ?? 0) + (card?.width ?? 0));
    // The right column is at most 28rem.
    expect(actions?.width ?? 0).toBeLessThanOrEqual(28 * 16);
  });
}

// The links sit at each card's foot (design, after PR 455): in a grid row taller than the card,
// e.g. beside a 대결전 card with its open difficulties, they line up with the next card's.
for (const [path, width] of [
  ['/raids', 1440],
  ['/raids', 1920],
] as const) {
  test(`${path} at ${width}: every card's links sit at its foot`, async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(path);
    await expect(main(page).locator('.raid-row').first()).toBeVisible();
    const gaps = await main(page)
      .locator('.raid-list:not(.is-single) > .raid-row')
      .evaluateAll((each) =>
        each.map((row) => {
          const style = getComputedStyle(row);
          const foot =
            row.getBoundingClientRect().bottom -
            Number.parseFloat(style.paddingBottom) -
            Number.parseFloat(style.borderBottomWidth);
          const links = (row.querySelector('.raid-actions') as HTMLElement).getBoundingClientRect();
          return Math.round(Math.abs(foot - links.bottom));
        }),
      );
    expect(gaps.length).toBeGreaterThan(1);
    expect(gaps.filter((gap) => gap > 0)).toEqual([]);
  });
}

for (const [width, count] of [
  [1024, 1],
  [1440, 1],
  [1920, 2],
] as const) {
  test(`at ${width} the boss page puts its seasons in ${count} column(s)`, async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/raids/kaiten');
    const list = group(page, '지난 시즌').locator('.raid-list');
    await expect(list).toBeVisible();
    const columns = await list.evaluate(
      (e) => getComputedStyle(e).gridTemplateColumns.split(' ').length,
    );
    expect(columns).toBe(count);
  });
}

// A boss page's season card has no links, so its foot is as deep as its top (PR 501 review).
test("a boss page's season cards keep as much space under the content as above it", async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/raids/kaiten');
  await expect(main(page).locator('.raid-row').first()).toBeVisible();
  const gaps = await main(page)
    .locator('.raid-row')
    .evaluateAll((each) =>
      each.map((row) => {
        const box = row.getBoundingClientRect();
        const style = getComputedStyle(row);
        const border = Number.parseFloat(style.borderTopWidth);
        const first = (row.firstElementChild as HTMLElement).getBoundingClientRect();
        const last = (row.lastElementChild as HTMLElement).getBoundingClientRect();
        return [
          Math.round(first.top - box.top - border),
          Math.round(box.bottom - last.bottom - border),
        ];
      }),
    );
  expect(gaps.length).toBeGreaterThan(1);
  expect(gaps.filter(([top, bottom]) => Math.abs((top ?? 0) - (bottom ?? 0)) > 1)).toEqual([]);
});

test("at 390 a long boss name stays one line in the h1, cut with '…', beside its beta tag", async ({
  page,
}) => {
  await serve(page);
  const long = BOSSES.map((each) =>
    each.key === 'drum' ? { ...each, name: '아주 길고 긴 가짜 보스 이름 열두 글자 넘게' } : each,
  );
  await page.route('**/api/v1/bosses', (route) => route.fulfill({ json: { bosses: long } }));
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/raids/drum');
  const h1 = main(page).locator('.raid-title > h1');
  await expect(h1).toHaveAttribute('title', '아주 길고 긴 가짜 보스 이름 열두 글자 넘게');
  const shape = await h1.evaluate((e) => {
    // One line box per line of the text.
    const range = document.createRange();
    range.selectNodeContents(e);
    const tops = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
    return {
      cut: e.scrollWidth > e.clientWidth,
      lines: tops.size,
      ellipsis: getComputedStyle(e).textOverflow,
    };
  });
  expect(shape).toEqual({ cut: true, lines: 1, ellipsis: 'ellipsis' });
  await expect(main(page).locator('.raid-title > h1 + .plate-tag')).toBeInViewport({ ratio: 1 });
});

test("the boss page's left part sticks only while it fits the window", async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/raids/drum');
  const side = main(page).locator('.raid-side');
  await expect(side).toHaveClass(/is-sticky/);
  await expect(side).toHaveCSS('position', 'sticky');
  await page.setViewportSize({ width: 1440, height: 360 });
  await expect(side).not.toHaveClass(/is-sticky/);
});

test('both pages fit with forced colours and reduced motion', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  await serve(page);
  for (const path of ['/raids', '/raids/drum']) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(path);
    await expect(main(page).locator('.raid-row').first()).toBeVisible();
    await expectFits(page, 390, `${path} forced colours`);
    await expectFits(page, 1440, `${path} forced colours`);
  }
});
