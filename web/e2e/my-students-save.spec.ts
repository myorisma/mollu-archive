import { expect, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';

// 내 학생's 표 view saves what is typed into it, and keeps a focused cell in sight (direction.md 67.2). In WebKit too: a pressed star
// takes the focus there only because it has a tabindex, and the row is saved as the focus leaves.

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
});

test.afterEach(async () => {
  await setSignupOpen(false);
  await resetAccounts();
});

const STUDENT = '학생10001';
const STOPPED = '저장하지 못한 값이 있어 로그아웃하지 않았습니다. 표에서 값을 확인해 주세요.';

/** Owned students, the longest real name among them, with every column open, in the 표 view; a save fails. */
async function serveTable(page: Page): Promise<void> {
  const students = ['학생0', '학생1', '세리나(크리스마스)'].map((name, i) => ({
    id: 91_000 + i,
    name,
    aliases: [],
    attackType: 'explosion',
    defenseType: 'light',
    exTags: [],
    hasUniqueItem: true,
    releasedGlobal: true,
    releasedJp: true,
    role: 'striker',
    tacticRole: 'dealer',
  }));
  const owned = students.map(({ id }) => ({
    studentId: id,
    spec: { star: 5, weaponStar: 3, level: 90, equipmentTiers: [10, 10, 10] },
    recruitedOn: '2025-03-01',
    updatedAt: '2026-12-20T00:00:00Z',
  }));
  await page.route('**/api/v1/students', (route) =>
    route.fulfill({ json: { students, anyReleasedOn: false } }),
  );
  await page.route('**/api/v1/me/students', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: { students: owned } })
      : route.fulfill({ status: 500, contentType: 'application/problem+json', body: '{}' }),
  );
  await page.evaluate(() => localStorage.setItem('mollu-archive.my-students-view', 'table'));
}

test('a pressed star is saved once focus leaves its row, and a reload with edits waiting asks first', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/me/students');
  const panel = page.getByRole('region', { name: '필터 및 정렬' });
  await page
    .getByRole('main')
    .getByRole('button', { name: new RegExp(`^${STUDENT} ?, 미보유`) })
    .click();
  await page
    .getByRole('dialog', { name: STUDENT })
    .getByRole('button', { name: '취소', exact: true })
    .click();
  await panel.getByRole('button', { name: '자세히' }).click();
  const star = page
    .getByRole('main')
    .getByRole('radiogroup', { name: `${STUDENT} 성급` })
    .getByRole('radio', { name: '4성' });
  await star.click();
  await panel.getByRole('textbox').focus();
  await expect(page.getByText('저장했습니다.').first()).toBeVisible();

  // Three digits are whole in the table's narrow cell, in its thicker error edge too.
  const level = page.getByRole('main').getByRole('textbox', { name: `${STUDENT} 레벨` });
  const hidden = () => level.evaluate((e) => e.scrollWidth - e.clientWidth);
  await level.fill('100');
  expect(await hidden()).toBeLessThanOrEqual(0);
  await panel.getByRole('textbox').focus();
  await expect(level).toHaveAttribute('aria-invalid', 'true');
  expect(await hidden()).toBeLessThanOrEqual(0);

  await level.fill('77');
  const asked = page.waitForEvent('dialog');
  const reload = page.reload().catch(() => null);
  const question = await asked;
  expect(question.type()).toBe('beforeunload');
  await question.accept();
  await reload;
  await page.goto('/me/students');
  await expect(star).toHaveAttribute('aria-checked', 'true');
});

test('a logout the wrong value stops says so in the menu drawer', async ({ page }) => {
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  await serveTable(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/me/students');
  const level = page.getByRole('main').getByRole('textbox', { name: '학생0 레벨' });
  const drawer = page.getByRole('dialog', { name: '메뉴' });
  const band = drawer.locator('.frame-alert');
  // A wrong value, then a right one whose save fails.
  for (const value of ['100', '80']) {
    await level.fill(value);
    await page.locator('.frame-bar').getByRole('button', { name: '메뉴' }).click();
    await drawer.getByRole('button', { name: '로그아웃' }).click();
    await expect(band).toHaveText(STOPPED);
    // Seen, not behind anything, and said once.
    expect(
      await band.evaluate((e) => {
        const box = e.getBoundingClientRect();
        return e.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      }),
    ).toBe(true);
    await expect(page.getByRole('alert').filter({ hasText: STOPPED })).toHaveCount(1);
    await expect(page.locator('.toast-text', { hasText: STOPPED })).toHaveCount(0);
    await drawer.getByRole('button', { name: '메뉴 닫기' }).click();
    await expect(drawer).toBeHidden();
  }
});

test('a cell focused by Tab stands clear of the names and of the shade', async ({ page }) => {
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  await serveTable(page);
  for (const width of [800, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/me/students');
    const main = page.getByRole('main');
    await main.getByRole('textbox', { name: '학생0 레벨' }).focus();
    const top = await page.evaluate(() => window.scrollY);
    const covered: string[] = [];
    for (const key of ['Tab', 'Shift+Tab']) {
      for (let at = 0; at < 14; at++) {
        await page.keyboard.press(key);
        const found = await page.evaluate(async () => {
          // After the browser's own scroll and the one that answers it.
          for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
          const cell = document.activeElement as HTMLElement;
          const scroller = cell.closest('.mys-table-scroll') as HTMLElement;
          const box = cell.getBoundingClientRect();
          const frame = scroller.getBoundingClientRect();
          const names = cell.closest('tr')?.querySelector('.growth-who') as HTMLElement;
          const start = names.getBoundingClientRect().right;
          const more = scroller.scrollWidth - scroller.clientWidth - scroller.scrollLeft > 1;
          const end = frame.right - (more ? 16 : 1);
          // 모집한 날 is wider than the room at 320 beside the longest name: only its start is clear.
          const fits = box.width <= end - start;
          const clear = box.left >= start - 0.5 && (!fits || box.right <= end + 0.5);
          return clear ? null : `${cell.ariaLabel}: ${box.left - start}, ${end - box.right}`;
        });
        if (found) covered.push(`${key} ${found}`);
        if (key === 'Tab' && at === 13)
          await expect(main.getByRole('textbox', { name: '학생0 모집한 날' })).toBeFocused();
      }
    }
    expect(covered, `cells covered at ${width}`).toEqual([]);
    expect(await page.evaluate(() => window.scrollY), `the page at ${width}`).toBe(top);
  }
});
