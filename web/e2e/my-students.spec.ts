import { expect, type Locator, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { expectFits } from './editor';

// 내 학생 in the browser (direction.md 67; spec Step 11l): a member adds a grey card, writes its
// values in the edit dialog and the 표 view, and the filters move with the width of the main
// column: the side panel, the sidebar's collapse that stores nothing, the dropdown, the sheet.
// The member's rows go with the test account (on delete cascade).

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
});

test.afterEach(async () => {
  await setSignupOpen(false);
  await resetAccounts();
});

const STUDENT = '학생10001';
/** A card's name: Chromium puts a space after the name block before the hidden words. */
const card = (rest: string) => new RegExp(`^${STUDENT} ?${rest}$`);
const main = (page: Page) => page.getByRole('main');
const sidePanel = (page: Page) => page.getByRole('region', { name: '필터 및 정렬' });
const filterButton = (page: Page) => main(page).getByRole('button', { name: /^필터 및 정렬/ });

/** The card grid's columns as laid out now. */
const gridColumns = (page: Page) =>
  page
    .locator('.mys-grid')
    .evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(' ').length);

/**
 * Every control of the filter in [place] is 56px and holds its words with 14px at each side
 * (direction.md 51.2c, 67.1a).
 */
async function expectPlates(place: Locator, where: string): Promise<void> {
  const found = await place.evaluate((root) => {
    const box = (e: Element) => e.getBoundingClientRect();
    return {
      heights: [...root.querySelectorAll('.mys-plate, .mys-part, .mys-search')].map(
        (e) => box(e).height,
      ),
      tight: [...root.querySelectorAll('.mys-part')]
        .filter((e) => box(e.firstElementChild as Element).width + 28 > box(e).width + 0.5)
        .map((e) => e.textContent),
      rows: Object.fromEntries(
        [...root.querySelectorAll('fieldset')].map((group) => [
          group.querySelector('legend')?.textContent ?? '',
          [...group.querySelectorAll('.mys-plate')].map((plate) => plate.children.length),
        ]),
      ),
    };
  });
  expect(new Set(found.heights), `control heights ${where}`).toEqual(new Set([56]));
  expect(found.tight, `parts too narrow for their words ${where}`).toEqual([]);
  expect(found.rows.역할, `역할 rows ${where}`).toEqual([3, 2]);
}

const height = (control: Locator) => control.evaluate((e) => e.getBoundingClientRect().height);

test('a member adds a student, writes its values, and the table saves a row', async ({ page }) => {
  test.setTimeout(120_000);
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/me/students');
  await expect(page.getByRole('heading', { level: 1, name: '내 학생' })).toBeVisible();
  await expect(
    main(page).getByText('아직 보유한 학생이 없습니다.', { exact: false }),
  ).toBeVisible();

  await test.step('a grey card adds the student and opens its edit dialog', async () => {
    await main(page)
      .getByRole('button', { name: card(', 미보유, 눌러서 보유로 추가') })
      .click();
    const dialog = page.getByRole('dialog', { name: STUDENT });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: '추가 취소' })).toBeVisible();
    // Added today (KST): the date field holds it.
    await expect(dialog.getByRole('textbox', { name: '모집한 날' })).toHaveValue(
      /^\d{4}-\d{2}-\d{2}$/,
    );
    await dialog.getByRole('radio', { name: '5성' }).click();
    await dialog.getByRole('textbox', { name: 'Lv 레벨' }).fill('90');
    await dialog.getByRole('textbox', { name: '모집한 날' }).fill('2025-03-01');
    await dialog.getByRole('button', { name: '저장' }).click();
    await expect(dialog).toBeHidden();
    await expect(main(page).getByRole('button', { name: card(', ★5') })).toBeVisible();
  });

  await test.step('the table saves a changed row once focus leaves it', async () => {
    await sidePanel(page).getByRole('button', { name: '자세히' }).click();
    const level = main(page).getByRole('textbox', { name: `${STUDENT} 레벨` });
    await expect(level).toHaveValue('90');
    await level.fill('85');
    // Focus leaves the row: the name search is outside the table.
    await sidePanel(page).getByRole('textbox', { name: '이름 검색' }).focus();
    await expect(page.getByText('저장했습니다.')).toBeVisible();
    await page.reload();
    await expect(main(page).getByRole('textbox', { name: `${STUDENT} 레벨` })).toHaveValue('85');
    await expect(
      main(page).getByRole('textbox', { name: `${STUDENT} 모집한 날 YYYY-MM-DD` }),
    ).toHaveValue('2025-03-01');
  });
});

test('the filters follow the main column at each width', async ({ page }) => {
  test.setTimeout(120_000);
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  await page.goto('/me/students');
  await expect(page.getByRole('heading', { level: 1, name: '내 학생' })).toBeVisible();
  const frame = page.locator('.site-frame');

  await test.step('wide: the side panel beside the grid, 12 cards a row at most', async () => {
    for (const [width, columns] of [
      [1920, 12],
      [1440, 8],
      [1280, 6],
    ] as const) {
      await expectFits(page, width, '내 학생');
      await expect(sidePanel(page)).toBeVisible();
      await expect(frame).not.toHaveAttribute('data-rail', /.*/);
      expect(await gridColumns(page), `cards a row at ${width}`).toBe(columns);
      await expectPlates(sidePanel(page), `panel at ${width}`);
    }
  });

  await test.step('step 1: the sidebar collapses and nothing is stored', async () => {
    await page.setViewportSize({ width: 1100, height: 800 });
    await expect(frame).toHaveAttribute('data-rail', 'true');
    await expect(sidePanel(page)).toBeVisible();
    expect(await gridColumns(page)).toBeGreaterThanOrEqual(5);
    expect(await page.evaluate(() => localStorage.getItem('mollu-archive.nav-collapsed'))).toBe(
      null,
    );
    await page.setViewportSize({ width: 1440, height: 800 });
    await expect(frame).not.toHaveAttribute('data-rail', /.*/);
  });

  await test.step('step 2: 보기 방식 and the dropdown', async () => {
    await expectFits(page, 800, '내 학생');
    await expect(sidePanel(page)).toHaveCount(0);
    const button = filterButton(page);
    await button.click();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(await height(button)).toBe(56);
    await expectPlates(main(page).locator('.mys-dropdown'), 'dropdown');
    await main(page).getByRole('button', { name: 'STRIKER 스트라이커' }).click();
    await expect(button).toHaveAccessibleName(/필터 1/);
    await page.keyboard.press('Escape');
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(button).toBeFocused();
  });

  await test.step('phone: the floating button and the sheet', async () => {
    for (const [width, columns] of [
      [390, 4],
      [320, 3],
    ] as const) {
      await expectFits(page, width, '내 학생');
      expect(await gridColumns(page), `cards a row at ${width}`).toBe(columns);
      expect(await height(filterButton(page))).toBe(56);
      await filterButton(page).click();
      const sheet = page.getByRole('dialog', { name: '필터 및 정렬' });
      await expect(sheet).toBeVisible();
      await expectFits(page, width, '내 학생 sheet');
      await expectPlates(sheet, `sheet at ${width}`);
      await sheet.getByRole('button', { name: '초기화' }).click();
      await sheet.getByRole('button', { name: /명 보기$/ }).click();
      await expect(sheet).toBeHidden();
    }
  });
});
