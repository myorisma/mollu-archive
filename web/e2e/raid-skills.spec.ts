import { expect, type Page, test } from '@playwright/test';
import { expectFits } from './editor';
import { SKILLS, serve } from './raids-data';

// 보스 스킬 on the boss page (spec 11.1 "Exception: boss skill text"; direction.md 88.6), in
// Chromium and WebKit: the made-up skills in place of 기믹, name on one line and the text below,
// one column at 390 and 1280, beside 능력치 from a 52rem tab panel (1920; 88.16), and no section
// while the text is taken down. The skills are made up and served by the test.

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
    // Stacked under 능력치 (its table would scroll beside them), the skills take two columns
    // from a 52rem panel; otherwise one.
    const stacked = await main(page).locator('.raid-pair.is-stacked').count();
    expect(new Set(placed.map((each) => each.left)).size, 'columns').toBe(stacked ? 2 : 1);
    expect(
      placed.every((each) => each.oneLine),
      'names on one line',
    ).toBe(true);
    // 시즌 in its own tab (88.16).
    await expect(main(page).locator('.raid-seasons')).toHaveCount(0);
    // A card is at most 50rem in one column (rules §8); stacked in a 52rem panel the skills take
    // its width in their two columns (88.16).
    const skillsWidth = (await section(page).boundingBox())?.width ?? 0;
    if (!stacked) expect(skillsWidth, '보스 스킬 at most 50rem').toBeLessThanOrEqual(800);
    await expectFits(page, width, `boss skills ${width}`);
  });
}

test('from a 52rem tab panel (1920) 보스 스킬 and 능력치 stand side by side', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto('/raids/drum');
  await expect(section(page).locator('li')).toHaveCount(SKILLS.length);
  await expect(main(page).locator('.raid-pair')).not.toHaveClass(/is-stacked/);
  const skills = await section(page).boundingBox();
  const stats = await main(page).locator('.raid-pair > .raid-stats').boundingBox();
  expect(Math.round(stats?.y ?? 0), 'one row').toBe(Math.round(skills?.y ?? 0));
  expect(stats?.x ?? 0, '능력치 at the right').toBeGreaterThan(
    (skills?.x ?? 0) + (skills?.width ?? 0),
  );
  const placed = await items(page);
  expect(new Set(placed.map((each) => each.left)).size, 'the skills in one column').toBe(1);
});

test('while the text is taken down there is no 보스 스킬 section', async ({ page }) => {
  await serve(page, null);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/raids/drum');
  await expect(main(page).getByRole('tab', { name: '시즌' })).toBeVisible();
  await expect(section(page)).toHaveCount(0);
  await expect(main(page)).not.toContainText(SKILLS[0]?.name ?? '');
});
