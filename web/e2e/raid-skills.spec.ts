import { expect, type Page, test } from '@playwright/test';
import { expectFits } from './editor';
import { SKILLS, serve } from './raids-data';

// 보스 스킬 on the boss page (spec 11.1 "Exception: boss skill text"; direction.md 88.6), in
// Chromium and WebKit: the made-up skills in place of 기믹, name on one line and the text below,
// one column at 390 and 1280 and two from 52rem of the right part (1920), and no section while the
// text is taken down. The skills are made up and served by the test.

const main = (page: Page) => page.getByRole('main');
const section = (page: Page) => main(page).locator('section.raid-skills');

/** Each item's left edge and top, and whether its name runs on one line. */
async function items(page: Page) {
  return section(page)
    .locator('li')
    .evaluateAll((list) =>
      list.map((li) => {
        const name = li.querySelector('h3') as HTMLElement;
        const box = li.getBoundingClientRect();
        return {
          left: Math.round(box.left),
          top: Math.round(box.top),
          oneLine: name.getClientRects().length === 1 && name.scrollWidth <= name.clientWidth + 1,
        };
      }),
    );
}

for (const width of [390, 1280]) {
  test(`at ${width} 보스 스킬 replaces 기믹 above 시즌, one column, names on one line`, async ({
    page,
  }) => {
    await serve(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/raids/drum');
    await expect(section(page).getByRole('heading', { level: 2 })).toHaveText('보스 스킬');
    await expect(main(page).getByRole('heading', { name: '기믹' })).toHaveCount(0);
    await expect(section(page).getByRole('heading', { level: 3 })).toHaveText(
      SKILLS.map((each) => each.name),
    );
    // The mark as its word, no icon, cost or kind.
    await expect(section(page).locator('li p').first()).toHaveText(
      '가짜 능력치이 오르는 가짜 설명입니다.',
    );
    await expect(section(page).locator('img, svg, .tag')).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);

    const placed = await items(page);
    expect(new Set(placed.map((each) => each.left)).size, 'one column').toBe(1);
    expect(
      placed.every((each) => each.oneLine),
      'names on one line',
    ).toBe(true);
    const skillsTop = (await section(page).boundingBox())?.y ?? 0;
    const seasonsTop = (await main(page).locator('.raid-seasons').boundingBox())?.y ?? 0;
    expect(skillsTop, '보스 스킬 above 시즌').toBeLessThan(seasonsTop);
    // A card is at most 50rem in the one-column form (rules §8): at 1280 the content is about 60rem.
    const skillsWidth = (await section(page).boundingBox())?.width ?? 0;
    expect(skillsWidth, '보스 스킬 at most 50rem').toBeLessThanOrEqual(800);
    await expectFits(page, width, `boss skills ${width}`);
  });
}

test('from 52rem of the right part (1920) the skills run in two columns', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto('/raids/drum');
  await expect(section(page).locator('li')).toHaveCount(SKILLS.length);
  const placed = await items(page);
  expect(new Set(placed.map((each) => each.left)).size, 'two columns').toBe(2);
  expect(placed[0]?.top, 'the first two share a row').toBe(placed[1]?.top);
});

test('while the text is taken down there is no 보스 스킬 section', async ({ page }) => {
  await serve(page, null);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/raids/drum');
  await expect(main(page).getByRole('heading', { level: 2, name: '시즌' })).toBeVisible();
  await expect(section(page)).toHaveCount(0);
  await expect(main(page)).not.toContainText(SKILLS[0]?.name ?? '');
});
