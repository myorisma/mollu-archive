import { expect, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { createTactic, openEditor, openPreview, SMALL_DOCUMENT, titleBox } from './editor';
import { readPath } from './tactics';

// A member's spec, against the built JAR (plan 3.3, 3.4 and 4.1): written in the party's growth
// table, "퍼펙트" included, saved, and shown in the preview window and on the read screen. All three
// browsers.

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
});

test.afterEach(async () => {
  await setSignupOpen(false);
});

test.afterAll(async () => {
  await resetAccounts();
});

const table = (page: Page) => page.getByRole('group', { name: '파티1 성장' });
const cell = (page: Page, name: string) => table(page).getByRole('textbox', { name });
const star = (page: Page, who: string) =>
  table(page).getByRole('combobox', { name: `${who} 성급` });
const save = (page: Page) => page.getByRole('button', { name: '저장', exact: true });

/** The stars of the party shown's cards, as each card says them. */
const chipLines = (page: Page) =>
  page.locator('.party-panel:not([hidden]) .fcard-label > .visually-hidden');
const tableRows = (page: Page) => page.locator('.party-panel:not([hidden]) .spec-table tbody tr');

async function open(page: Page, context: Parameters<typeof createTactic>[0]) {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, { document: SMALL_DOCUMENT });
  await openEditor(page, publicId);
  return publicId;
}

test('a row is filled with 퍼펙트, saved and shown in the preview and on the read screen', async ({
  page,
  context,
}) => {
  const publicId = await open(page, context);
  const preview = await openPreview(page);
  await expect(preview.getByRole('tabpanel')).toContainText('학생10001');
  await expect(preview.getByText('구성원 스펙 자세히')).toHaveCount(0);

  await expect(table(page).getByRole('rowheader')).toHaveCount(3);
  await page.getByRole('button', { name: '학생10001 퍼펙트 넣기' }).click();
  await expect(page.getByText('학생10001에 퍼펙트 값을 넣었습니다.')).toBeVisible();
  await expect(star(page, '학생10001')).toHaveValue('w4');
  await expect(cell(page, '학생10001 레벨 1~90')).toHaveValue('90');
  await expect(cell(page, '학생10001 애용품 티어 1~2')).toHaveValue('2');
  // The bond and the potential are left to type.
  await cell(page, '학생10001 인연 랭크 1~100').fill('50');
  await cell(page, '학생10001 능력 개방 치유력 0~25').fill('0');

  // A value out of range says why at its cell, and "고칠 곳" goes back to it.
  const ex = cell(page, '학생10001 EX 스킬 1~5');
  await ex.fill('6');
  await expect(ex).toHaveAttribute('aria-invalid', 'true');
  await expect(ex).toHaveAccessibleDescription('EX 스킬은 5까지입니다.');
  await page.getByRole('button', { name: '고칠 곳 1곳' }).click();
  await expect(ex).toBeFocused();
  await ex.fill('5');
  await expect(page.locator('.editor-state .problems')).toHaveCount(0);

  // The preview draws the edits before the save.
  await expect(preview.locator('.fcard-label > .visually-hidden')).toHaveText([', 5성, 전무 4성']);
  await preview.getByText('구성원 스펙 자세히').click();
  await expect(preview.locator('.spec-table tbody tr').first()).toContainText('4성 Lv60');
  await preview.close();

  await save(page).click();
  await expect(page.getByText('저장했습니다.')).toBeVisible();

  // The editor opens with what was saved.
  await page.reload();
  await expect(titleBox(page)).toBeVisible();
  await expect(star(page, '학생10001')).toHaveValue('w4');
  await expect(cell(page, '학생10001 장비 3칸 티어 1~10')).toHaveValue('10');
  await expect(cell(page, '학생10001 능력 개방 치유력 0~25')).toHaveValue('0');

  await page.goto(readPath(publicId));
  await expect(chipLines(page)).toHaveText([', 5성, 전무 4성']);
  const details = page.locator('.party-panel:not([hidden]) .spec-details');
  await expect(details).not.toHaveAttribute('open');
  await details.getByText('구성원 스펙 자세히').click();
  await expect(details.locator('thead th')).toHaveText([
    '학생',
    'Lv',
    '성급',
    '전용무기',
    '스킬 EX/기본/강화/서브',
    '장비',
    '애용품',
    '인연',
    '능력 개방 체력/공격/치유',
  ]);
  await expect(tableRows(page)).toHaveCount(3);
  await expect(tableRows(page).first().locator('td')).toHaveText([
    '90',
    '5성',
    '4성 Lv60',
    '5/10/10/10',
    'T10 T10 T10',
    '2단계',
    '50',
    '—/—/0',
  ]);
});

test('the growth table scrolls alone on a phone, the student column staying', async ({
  page,
  context,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, context);
  const box = page.locator('.party-panel:not([hidden]) .growth-scroll');
  await expect(box).toBeVisible();
  const spare = () => box.evaluate((element) => element.scrollWidth - element.clientWidth);
  await expect.poll(spare).toBeGreaterThan(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
  const head = box.getByRole('rowheader').first();
  // For the review by eye (MOLLU_SCREENSHOTS=1, as e2e/screens.spec.ts).
  const shoot = async (name: string) => {
    if (!process.env.MOLLU_SCREENSHOTS) return;
    await box.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`${testInfo.project.name}-${name}.png`) });
  };
  await shoot('growth-390');
  const before = await head.boundingBox();
  await box.evaluate((element) => {
    element.scrollLeft = 400;
  });
  await expect.poll(() => box.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  const after = await head.boundingBox();
  expect(after?.x).toBe(before?.x);
  await shoot('growth-390-scrolled');
});

test('an emptied equipment slot takes those behind it when it is left', async ({
  page,
  context,
}) => {
  await open(page, context);
  const one = cell(page, '학생10001 장비 1칸 티어 1~10');
  const two = cell(page, '학생10001 장비 2칸 티어 1~10');
  await expect(two).toHaveAccessibleDescription('1칸을 먼저 적으세요.');
  await one.fill('9');
  await two.fill('8');

  // Typed over: emptied for a moment, and the second slot stays.
  await one.press('ControlOrMeta+a');
  await one.press('Backspace');
  await expect(one).toHaveValue('');
  await expect(two).toHaveValue('8');
  await one.pressSequentially('10');
  await expect(two).toHaveValue('8');
  await expect(two).not.toHaveAttribute('aria-disabled');

  await one.fill('');
  await one.press('Tab');
  await expect(two).toHaveValue('');
  await expect(two).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByText('학생10001: 2칸도 비웠습니다.')).toBeAttached();
});
