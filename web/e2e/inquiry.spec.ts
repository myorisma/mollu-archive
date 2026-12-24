import { expect, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { expectFits } from './editor';
import { E2E_ADMIN_SUBJECT } from './fake-oidc';
import { READ_EXAMPLE_ID, readPath } from './tactics';

// 제안/문의 in the browser (direction.md 66; spec Step 11k): a member reports a tactic from its
// read screen and writes from the sidebar item, the admin handles it under 관리 > 문의, and a
// visitor gets the sign-in and mail surface. The inquiries go with the test accounts.

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
});

test.afterEach(async () => {
  await setSignupOpen(false);
  await resetAccounts();
});

const sidebar = (page: Page) => page.locator('.frame-side');
const toast = (page: Page) => page.locator('.toast');

/** Presses the chip or row of the radio [name], as a person does (the radio itself is hidden). */
const pick = (page: Page, name: string) =>
  page
    .locator('label')
    .filter({ has: page.getByRole('radio', { name, exact: true }) })
    .click();

/** Every chip on one line: none taller than its 40px. */
async function expectChipsOneLine(page: Page, width: number) {
  const heights = await page
    .locator('.inquiry-chip')
    .evaluateAll((chips) => chips.map((chip) => Math.round(chip.getBoundingClientRect().height)));
  expect(
    heights.every((height) => height <= 40),
    `chips at ${width}px: ${heights}`,
  ).toBe(true);
}

test('a member reports from the read screen and the admin handles it', async ({ page }) => {
  // Two sign-ups and axe at six widths: longer than the 30 s default.
  test.setTimeout(120_000);
  await test.step('신고 opens the form with 콘텐츠 신고 and the address', async () => {
    await signUp(page, MEMBER_SUBJECT, '문의회원');
    await page.goto(readPath(READ_EXAMPLE_ID));
    await page.getByRole('button', { name: '신고' }).click();
    await expect(page).toHaveURL('/inquiry');
    await expect(page.getByRole('radio', { name: '콘텐츠 신고' })).toBeChecked();
    await expect(page.getByRole('textbox', { name: '신고할 주소' })).toHaveValue(
      new URL(readPath(READ_EXAMPLE_ID), page.url()).href,
    );
    await expect(page.getByRole('radio', { name: '부적절한 내용' })).toBeFocused();
    await expect(page.getByText(`보낸 곳: ${readPath(READ_EXAMPLE_ID)}`)).toBeVisible();
    for (const width of [375, 1440, 1920]) {
      await expectFits(page, width, 'the report form');
      await expectChipsOneLine(page, width);
    }
  });

  await test.step('it sends, and a second report of the address waits', async () => {
    await pick(page, '스팸·도배');
    await page.getByRole('button', { name: '보내기' }).click();
    await expect(toast(page)).toHaveText('문의를 보냈습니다.');
    const row = page.locator('.inquiry-row').first();
    await expect(row.locator('.inquiry-kind')).toHaveText('콘텐츠 신고');
    await expect(row.locator('.inquiry-status')).toHaveText('접수');

    await page.goto(readPath(READ_EXAMPLE_ID));
    await page.getByRole('button', { name: '신고' }).click();
    await pick(page, '스팸·도배');
    await page.getByRole('button', { name: '보내기' }).click();
    await expect(page.getByRole('alert')).toHaveText(
      '이미 신고한 주소입니다. 관리자가 확인하고 있습니다.',
    );
  });

  await test.step('the admin sees it with its badge and moves it to 처리 완료', async () => {
    await sidebar(page).getByRole('button', { name: '로그아웃' }).click();
    await expect(sidebar(page).getByRole('button', { name: '로그인' })).toBeVisible();
    await signUp(page, E2E_ADMIN_SUBJECT, '관리선생');
    await page.goto('/admin/inquiries');
    const item = page.getByRole('region', { name: /문의회원 선생님/ });
    await expect(item.locator('.inquiry-meta')).toContainText('스팸·도배');
    await expect(sidebar(page).locator('.nav-badge')).toHaveText('1');
    for (const width of [375, 1440, 1920]) await expectFits(page, width, 'the admin list');
    await page.setViewportSize({ width: 1440, height: 800 });
    await item.getByRole('button', { name: '처리 완료' }).click();
    await expect(page.getByText('접수된 문의가 없습니다.')).toBeVisible();
    await expect(sidebar(page).locator('.nav-badge')).toHaveCount(0);
  });
});

test('the sidebar item takes the page it was pressed on as 보낸 곳', async ({ page }) => {
  await signUp(page, MEMBER_SUBJECT, '문의회원');
  await page.goto('/tactics');
  // The foot adds the member's name row once GET /api/v1/me answers, which moves 제안/문의 up by
  // about 51px; a press that lands before that misses the link (the release is off it).
  await expect(sidebar(page).locator('.frame-account')).toBeVisible();
  await sidebar(page).getByRole('link', { name: '제안/문의' }).click();
  await expect(page).toHaveURL('/inquiry');
  await expect(page.getByText('보낸 곳: /tactics')).toBeVisible();
  await expect(sidebar(page).getByRole('link', { name: '제안/문의' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await pick(page, '제안');
  await page.getByRole('textbox', { name: '내용' }).fill('편성 복사 기능이 있으면 좋겠습니다');
  await page.getByRole('button', { name: '보내기' }).click();
  await expect(toast(page)).toHaveText('문의를 보냈습니다.');
  await expect(page.locator('.inquiry-row-line').first()).toHaveText(
    '편성 복사 기능이 있으면 좋겠습니다',
  );
  // The row follows its column (rules §8), not the window: one line once the column is its whole
  // 40rem, at a 720px window too (the top bar, no sidebar); two lines under it.
  const summary = page.locator('.inquiry-row summary').first();
  for (const [width, areas] of [
    [720, '"kind line date status"'],
    [375, '"kind . status" "line line line" "date date date"'],
  ] as const) {
    await page.setViewportSize({ width, height: 800 });
    await expect(summary, `${width}`).toHaveCSS('grid-template-areas', areas);
  }
});

test('a visitor gets the sign-in and the mail address', async ({ page }) => {
  await page.goto('/inquiry');
  await expect(page.getByText('제안/문의는 회원이 보낼 수 있습니다.')).toBeVisible();
  await expect(page.getByRole('button', { name: '주소 복사' })).toBeVisible();
  for (const width of [320, 375, 1440, 1920]) await expectFits(page, width, 'the guest page');
});
