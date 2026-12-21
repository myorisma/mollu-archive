import { expect, type Locator, type Page, test } from '@playwright/test';
import type { StudentDetail } from '../src/api';
import { detailStudent, statsRow, studentStats } from '../src/testing/studentDetail';

// The student detail in the browser (spec 7 "Student"; Step 12 plan A2.2, A10 W5; direction.md
// 68.6–68.8): the tabs in the address with replace, the growth state kept across tabs and reset by
// a 폼 swap that keeps the tab and one history entry, the 능력치 aside on a wide screen only, and the
// names on one line from 320 to 1920. Every answer is made up and served by the test.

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

const ROWS = Array.from({ length: 7 }, (_, at) =>
  statsRow(at + 1, { tacticCount: at + 1, publicTacticCount: 10, assistOnlyCount: at % 2 }),
);

const PARTNERS = ['미사카 미코토', '쇼쿠호 미사키', '사쿠라코(아이돌)', '주리(아르바이트)'];

async function serve(page: Page): Promise<void> {
  const json = (body: unknown) => ({ json: body });
  const student = (detail: StudentDetail) => json(detail);
  await page.route('**/api/v1/students', (route) =>
    route.fulfill(
      json({
        anyReleasedOn: false,
        students: PARTNERS.map((name, at) => ({ ...detailStudent(96_100 + at, name), imageUrl: null })),
      }),
    ),
  );
  await page.route('**/api/v1/students/96001', (route) => route.fulfill(student(FORM_1)));
  await page.route('**/api/v1/students/96002', (route) => route.fulfill(student(FORM_2)));
  await page.route('**/api/v1/stats/students/*/partners', (route) =>
    route.fulfill(
      json({
        studentId: 96_001,
        tacticCount: 28,
        partners: PARTNERS.map((_, at) => ({ studentId: 96_100 + at, tacticCount: 20 - at * 4 })),
      }),
    ),
  );
  await page.route('**/api/v1/stats/students/9600[12]', (route) =>
    route.fulfill(json(studentStats(96_001, ROWS))),
  );
}

const main = (page: Page) => page.getByRole('main');
const tab = (page: Page, name: string) => main(page).getByRole('tab', { name });

/** The lines among [lines] that wrap or are wider than their box. */
const cutLines = (lines: Locator) =>
  lines.evaluateAll((all) =>
    all
      .filter((e) => {
        const range = document.createRange();
        range.selectNodeContents(e);
        const rects = Array.from(range.getClientRects());
        const tops = new Set(rects.map((rect) => Math.round(rect.top)));
        return tops.size > 1 || e.scrollWidth > e.clientWidth + 1;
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
  await main(page).getByRole('button', { name: '레벨 줄이기' }).click();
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

test('the 능력치 aside shows five rows on a wide screen only', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/students/96001');
  const aside = main(page).getByRole('complementary', { name: '이 학생이 쓰인 보스' });
  await expect(aside.locator('.sd-row')).toHaveCount(5);
  await expect(aside.locator('.sd-rate').first()).toHaveText(/10개 중 7개 · 70%/);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(aside).toBeHidden();
});

for (const width of [320, 390, 768, 1440, 1920]) {
  test(`names stay on one line at ${width}`, async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/students/96001');
    await expect(main(page).locator('.sd-base')).toHaveText('세리나');
    expect(await cutLines(main(page).locator('.sd-base, .sd-variant'))).toEqual([]);
    expect(await cutLines(main(page).locator('.sd-badges > li'))).toEqual([]);
    expect(await cutLines(main(page).locator('.sd-form-plate > .segment'))).toEqual([]);
    expect(await cutLines(main(page).locator('.sd-tab'))).toEqual([]);
    await tab(page, '택틱 통계').click();
    await expect(main(page).locator('.sd-partner-name')).toHaveCount(PARTNERS.length);
    expect(await cutLines(main(page).locator('.sd-partner-name, .sd-rate'))).toEqual([]);
    // Nothing runs past the window sideways.
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  });
}
