import { expect, type Locator, type Page, test } from '@playwright/test';
import type { StudentDetail } from '../src/api';
import { detailStudent } from '../src/testing/studentDetail';

// The student detail in the browser (spec 7 "Student"; Step 12 plan A2.2, A10 W5; direction.md
// 68.6–68.8): the tabs in the address with replace, the growth state kept across tabs and reset by
// a 폼 swap that keeps the tab and one history entry, the three parts from 96rem with the student
// sticky only while it fits, and the names on one line from 320 to 1920. Every answer is made up
// and served by the test.

const FORM_1 = detailStudent(96_001, '세리나(크리스마스)', {
  formNo: 1,
  linkedStudentId: 96_002,
  shortAliases: ['크세리', '산타세리'],
  alts: [{ id: 96_003, name: '하나에(크리스마스)', imageUrl: null }],
  collectionUrl: null,
  portraitUrl: null,
  imageUrl: null,
  recruitKind: 'limited',
  favoriteGifts: [
    { id: 1, name: '가짜 선물 하나', grade: 'best', iconUrl: null },
    { id: 2, name: '가짜 선물 둘', grade: 'love', iconUrl: null },
    { id: 3, name: '가짜 선물 셋', grade: 'love', iconUrl: null },
    { id: 4, name: '가짜 선물 넷', grade: 'like', iconUrl: null },
  ],
});
const FORM_2 = detailStudent(96_002, '세리나(크리스마스)', {
  formNo: 2,
  linkedStudentId: 96_001,
  tacticRole: 'healer',
  collectionUrl: null,
  portraitUrl: null,
  imageUrl: null,
});

async function serve(page: Page): Promise<void> {
  const json = (body: unknown) => ({ json: body });
  const student = (detail: StudentDetail) => json(detail);
  await page.route('**/api/v1/students/96001', (route) => route.fulfill(student(FORM_1)));
  await page.route('**/api/v1/students/96002', (route) => route.fulfill(student(FORM_2)));
}

const main = (page: Page) => page.getByRole('main');
const tab = (page: Page, name: string) => main(page).getByRole('tab', { name });

/** The lines among [lines] that wrap or are wider than their box. */
const cutLines = (lines: Locator) =>
  lines.evaluateAll((all) =>
    all
      .filter((e) => {
        // The drawn text only: a visually hidden word is not a line, and boxes (icons) are not text.
        const rects: DOMRect[] = [];
        const walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (node.parentElement?.closest('.visually-hidden') || !node.textContent?.trim())
            continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          rects.push(...Array.from(range.getClientRects()));
        }
        // A second line starts below the first one's bottom.
        const wraps =
          rects.length > 1 &&
          Math.max(...rects.map((rect) => rect.top)) >=
            Math.min(...rects.map((rect) => rect.bottom)) - 1;
        return wraps || e.scrollWidth > e.clientWidth + 1;
      })
      .map((e) => e.textContent),
  );

test('the tabs keep one growth state; a 폼 swap keeps the tab, one history entry and resets it', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/students');
  await page.goto('/students/96001');
  await expect(tab(page, '능력치')).toHaveAttribute('aria-selected', 'true');
  await main(page).getByRole('button', { name: '레벨 낮추기' }).click();
  await expect(main(page).getByRole('textbox', { name: '레벨' })).toHaveValue('89');
  await expect(main(page).getByText('Lv90·고유 무기 ★1부터 적용')).toBeVisible();

  await tab(page, '스킬').click();
  await expect(page).toHaveURL(/\/students\/96001\?tab=skill$/);
  await expect(main(page).getByText('Lv.89 · ★5 · 고유 무기 ★4 · 인연 50')).toBeVisible();
  await tab(page, '고유 무기').click();
  await expect(main(page).getByText('Lv.89 · ★5 · 고유 무기 ★4 · 인연 50')).toBeVisible();

  await main(page).getByRole('group', { name: '폼' }).getByRole('link', { name: /폼 2/ }).click();
  await expect(page).toHaveURL(/\/students\/96002\?tab=weapon$/);
  await expect(main(page).getByText('Lv.90 · ★5 · 고유 무기 ★4 · 인연 50')).toBeVisible();
  // The tabs and the swap replaced the entry: Back leaves the detail.
  await page.goBack();
  await expect(page).toHaveURL(/\/students$/);
});

test('three parts from 96rem; the student sticks only while it fits the window', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto('/students/96001');
  await expect(main(page).locator('.sd.is-wide')).toBeVisible();
  await expect(
    main(page).locator('.sd-part2').getByRole('heading', { name: '능력치' }),
  ).toBeVisible();
  await expect(tab(page, '스킬')).toHaveAttribute('aria-selected', 'true');
  const part1 = main(page).locator('.sd-part1');
  await expect(part1).toHaveCSS('position', 'sticky');
  // A window lower than the student part: it scrolls with the page.
  await page.setViewportSize({ width: 1920, height: 240 });
  await expect(part1).toHaveCSS('position', 'static');
  // Below 96rem the tabs alone, 능력치 first.
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(main(page).locator('.sd.is-wide')).toHaveCount(0);
  await expect(tab(page, '능력치')).toHaveAttribute('aria-selected', 'true');
});

for (const width of [320, 390, 768, 1440, 1920]) {
  test(`names stay on one line at ${width}`, async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/students/96001');
    await expect(main(page).locator('.sd-base')).toHaveText('세리나');
    expect(await cutLines(main(page).locator('.sd-base, .sd-variant'))).toEqual([]);
    expect(await cutLines(main(page).locator('.sd-badges > li'))).toEqual([]);
    expect(await cutLines(main(page).locator('.sd-tags .plate-tag, .sd-terrain > li'))).toEqual([]);
    // 장비 values stay whole beside their stat names (68.12).
    expect(await cutLines(main(page).locator('.sd-item-stat b'))).toEqual([]);
    expect(await cutLines(main(page).locator('.sd-form-plate > .segment'))).toEqual([]);
    expect(await cutLines(main(page).locator('.sd-tab'))).toEqual([]);
    expect(await cutLines(main(page).locator('.sd-tactic-link a'))).toEqual([]);
    // Nothing runs past the window sideways.
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  });
}
