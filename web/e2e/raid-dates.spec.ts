import { expect, type Page, test } from '@playwright/test';
import { expectFits } from './editor';
import { serve } from './raids-data';
import { expectSoonTag, expectSoonTagForced } from './soon-tag';
import { applyDarkTheme } from './theme-attribute';

// Each season row's Japan and Korean dates on both 시즌 정보 pages (direction.md 88.6): the
// Korean run first, the 예정 tag when it is a confirmed run ahead, 「예상」 after a forecast date,
// nothing once it has started; the Japan run on a second line whenever the season has one. Made-up
// seasons (raids-data.ts) on a clock of 2026-12-18 (KST).

const main = (page: Page) => page.getByRole('main');
const rows = (page: Page, name: string) =>
  main(page).getByRole('region', { name }).locator('.raid-row');

for (const width of [390, 1280]) {
  test(`the list shows each season's Korean and Japan dates at ${width}`, async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/raids');

    // Open now, Korea only: the Korean dates, no mark, no Japan line.
    const now = rows(page, '진행 중').first();
    await expect(now.locator('.raid-date')).toHaveText('한국2026.12.15 ~ 12.22');
    await expect(now.locator('.raid-jp')).toHaveCount(0);

    // A confirmed Korean run ahead has the 예정 tag only; the forecast also says 예상.
    const [confirmed, forecast] = [rows(page, '예정').nth(0), rows(page, '예정').nth(1)];
    await expect(confirmed.locator('.raid-kind')).toContainText('예정');
    await expect(confirmed.locator('.raid-date')).toHaveText('한국2027.01.05 ~ 01.12');
    await expect(confirmed.locator('.raid-jp')).toHaveText('일본 2026.09.01 ~ 09.08');
    await expect(forecast.locator('.raid-date')).toHaveText('한국2027.12.28 ~ 2028.01.04예상');
    await expect(forecast.locator('.raid-jp')).toHaveText('일본 2025.12.30 ~ 2026.01.06');

    // A past season shows its Japan run too, and no mark.
    const past = rows(page, '지난 시즌').first();
    await expect(past.locator('.raid-date')).toHaveText(/^한국\d{4}\.\d{2}\.\d{2} ~ \d{2}\.\d{2}$/);
    await expect(past.locator('.raid-jp')).toHaveText(/^일본 \d{4}\.\d{2}\.\d{2} ~ \d{2}\.\d{2}$/);

    await expectFits(page, width, `/raids dates ${width}`, { axe: false });
  });

  test(`a boss page shows its seasons' Korean and Japan dates at ${width}`, async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/raids/kaiten?tab=seasons');
    // One dated list, newest first, no tactic link in it (88.6 "Boss page layout").
    const seasons = main(page).locator('.raid-seasons');
    const items = seasons.locator('ol > li');
    await expect(items).toHaveCount(9);
    // The one link is 「시즌 정보에서 보기」 in the heading row (88.12).
    await expect(seasons.getByRole('link')).toHaveText(['시즌 정보에서 보기']);
    // The confirmed run ahead: the 예정 tag, the start's year always, no 예상.
    const ahead = items.first();
    await expect(ahead).toContainText('예정');
    await expect(ahead.locator('.raid-dated-jp')).toHaveText('일본2026.09.01 ~ 09.08');
    await expect(ahead.locator('.raid-dated-kr')).toHaveText('한국2027.01.05 ~ 01.12');
    // Each date range is one unbroken line.
    for (const date of await seasons.locator('.raid-dated-date').all()) {
      const box = await date.boundingBox();
      expect(box?.height ?? 0).toBeLessThan(30);
    }
    // From 44rem of the section: the header row, each row one line; below it the labels show.
    const wide = (await seasons.evaluate((e) => e.clientWidth)) >= 44 * 16;
    await expect(seasons.locator('.raid-dated-head')).toBeVisible({ visible: wide });
    const label = ahead.locator('.raid-dated-label').first();
    expect(await label.evaluate((e) => e.getBoundingClientRect().width > 1)).toBe(!wide);
    if (wide) expect((await ahead.boundingBox())?.height ?? 0).toBeLessThanOrEqual(48);
    await expectFits(page, width, `/raids/kaiten dates ${width}`, { axe: false });

    // A forecast on the boss page: dashed, no number, 예상 after the Korean date.
    await page.goto('/raids/shirokuro?tab=seasons');
    const forecast = main(page).locator('.raid-seasons ol > li.is-forecast');
    await expect(forecast).toHaveCount(1);
    await expect(forecast.locator('.raid-dated-kr')).toHaveText('한국2027.12.28 ~ 2028.01.04예상');
    await expect(forecast).toHaveCSS('border-top-style', 'dashed');
  });
}

test('the 시즌 grid starts after 46rem and holds the widest dates in their cells, unwrapped', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 1920, height: 900 });
  await page.goto('/raids/shirokuro?tab=seasons');
  const seasons = main(page).locator('.raid-seasons');
  // The forecast crosses a year in both runs and adds 예상: the widest cells (design, PR 504).
  await expect(seasons.locator('li.is-forecast .raid-dated-kr')).toHaveText(
    '한국2027.12.28 ~ 2028.01.04예상',
  );
  const sized = (width: string) =>
    seasons.evaluate((e, w) => {
      e.style.width = w;
      e.style.maxWidth = 'none';
    }, width);
  // At 46rem: still the three-line form, labels shown, no header row.
  await sized('46rem');
  await expect(seasons.locator('.raid-dated-head')).toBeHidden();
  const label = seasons.locator('li.is-forecast .raid-dated-label').first();
  expect(await label.evaluate((e) => e.getBoundingClientRect().width)).toBeGreaterThan(1);
  // From 46.125rem, 46rem plus the forecast row's two 1px borders: the grid.
  await sized('46.125rem');
  await expect(seasons.locator('.raid-dated-head')).toBeVisible();
  const cells = await seasons.locator('.raid-dated-jp, .raid-dated-kr').evaluateAll((all) =>
    all.map((cell) => ({
      text: cell.textContent,
      over: cell.scrollWidth - cell.clientWidth,
      lines: [...cell.querySelectorAll('.raid-dated-date')].map((d) => d.getClientRects().length),
      tall: cell.getBoundingClientRect().height,
    })),
  );
  // The dashed forecast row's 1px borders make its box 2px narrower: its grid must still fit.
  const row = await seasons
    .locator('li.is-forecast')
    .evaluate((e) => ({ scroll: e.scrollWidth, client: e.clientWidth }));
  expect.soft(row.scroll, 'the forecast row overflows').toBeLessThanOrEqual(row.client);
  expect(cells.length).toBeGreaterThan(2);
  for (const cell of cells) {
    expect.soft(cell.over, `${cell.text}: overflows its cell`).toBeLessThanOrEqual(0);
    expect.soft(cell.lines, `${cell.text}: wraps`).toEqual([1]);
    expect.soft(cell.tall, `${cell.text}: more than one line`).toBeLessThan(30);
  }
});

for (const theme of ['light', 'dark'] as const) {
  test(`the 예정 tag is the solid ink plate on both 시즌·보스 정보 pages (${theme})`, async ({
    page,
    browserName,
  }) => {
    await serve(page);
    if (theme === 'dark') await applyDarkTheme(page);
    for (const [path, tags] of [
      ['/raids', main(page).locator('.raid-kind .plate-tag.is-soon')],
      ['/raids/kaiten?tab=seasons', main(page).locator('.raid-dated-season .plate-tag.is-soon')],
    ] as const) {
      await page.goto(path);
      for (const width of [390, 1280, 1440, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        await expectSoonTag(tags.first(), theme, `${path} ${theme} ${width}`);
      }
      if (browserName === 'chromium') await expectSoonTagForced(page, tags.first());
    }
  });
}

test('a cross-year forecast stays inside its card and its season row at 320', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 320, height: 900 });
  for (const [path, line, box] of [
    ['/raids', '.raid-row.is-forecast .raid-date', '.raid-row.is-forecast'],
    [
      '/raids/shirokuro?tab=seasons',
      'li.is-forecast .raid-dated-kr',
      '.raid-seasons li.is-forecast',
    ],
  ] as const) {
    await page.goto(path);
    const dates = main(page).locator(line);
    await expect(dates).toContainText('예상');
    const edge = await main(page)
      .locator(box)
      .evaluate((e) => {
        const style = getComputedStyle(e);
        return (
          e.getBoundingClientRect().right -
          Number.parseFloat(style.paddingRight) -
          Number.parseFloat(style.borderRightWidth)
        );
      });
    // Every part of the line (label, date, tag), wherever it wraps.
    const right = await dates.evaluate((e) =>
      Math.max(...[...e.children].map((child) => child.getBoundingClientRect().right)),
    );
    expect.soft(right, `${path}: past the edge`).toBeLessThanOrEqual(edge + 0.5);
    // A date is never broken. The parts are flex items (one box each), so count their text's lines.
    const broken = await dates.evaluate((e) =>
      [...e.children]
        .filter((child) => {
          const range = document.createRange();
          range.selectNodeContents(child);
          const rects = [...range.getClientRects()];
          // A second line starts below the first one's bottom.
          return (
            Math.max(...rects.map((rect) => rect.top)) >=
            Math.min(...rects.map((rect) => rect.bottom)) - 1
          );
        })
        .map((child) => child.textContent),
    );
    expect.soft(broken, `${path}: a part wraps`).toEqual([]);
  }
});
