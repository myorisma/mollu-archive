import { expect, type Locator, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import {
  createTactic,
  openEditor,
  openPreview,
  pickStudent,
  SMALL_DOCUMENT,
  titleBox,
} from './editor';
import { readPath } from './tactics';

// A member's spec, against the built JAR (plan step 9, section 6, test 15): written in the editor's
// window, saved, and shown in the preview window and on the read screen. All three browsers.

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

const pill = (page: Page, name: string) =>
  page.getByRole('button', { name: `${name} 스펙 고치기` });
const specWindow = (page: Page, name: string) => page.getByRole('dialog', { name: `${name} 스펙` });
const field = (window: Locator, name: string) => window.getByRole('textbox', { name });
const group = (window: Locator, name: string) => window.getByRole('group', { name, exact: true });
// Not exact: the picked box's name starts with its drawn check mark.
const radio = (window: Locator, name: string, choice: string) =>
  group(window, name).getByRole('radio', { name: choice });
/** Presses a choice's box: the radio itself is drawn away under it. */
const pick = (window: Locator, name: string, choice: string) =>
  group(window, name).locator('label', { hasText: choice }).click();
const save = (page: Page) => page.getByRole('button', { name: '저장', exact: true });

/** The members of the party shown, each as its chip line says it. */
const chipLines = (page: Page) => page.locator('.party-panel:not([hidden]) .chip-spec');
const tableRows = (page: Page) => page.locator('.party-panel:not([hidden]) .spec-table tbody tr');

async function open(page: Page, context: Parameters<typeof createTactic>[0]) {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, { document: SMALL_DOCUMENT });
  await openEditor(page, publicId);
  return publicId;
}

test('a spec is written, saved and shown in the preview and on the read screen', async ({
  page,
  context,
}) => {
  const publicId = await open(page, context);
  const preview = await openPreview(page);
  await expect(preview.getByRole('tabpanel')).toContainText('학생10001');
  await expect(preview.getByText('구성원 스펙 자세히')).toHaveCount(0);

  const opener = pill(page, '학생10001');
  await opener.click();
  const window = specWindow(page, '학생10001');
  await expect(window).toBeVisible();
  // The first thing to press is the first group's choice.
  await expect(radio(window, '성급', '고르지 않음')).toBeFocused();
  await pick(window, '성급', '5성');
  await expect(radio(window, '성급', '5성')).toBeChecked();
  await pick(window, '전용무기', '4성');
  await field(window, '전용무기 레벨 1~60').fill('60');
  await field(window, 'EX 1~5').fill('6');
  await expect(field(window, 'EX 1~5')).toHaveAttribute('aria-invalid', 'true');
  await expect(field(window, 'EX 1~5')).toHaveAccessibleDescription('EX 스킬은 5까지입니다.');
  await field(window, '기본 1~10').fill('10');
  await expect(field(window, '2칸 1~10')).toHaveAccessibleDescription('1칸을 먼저 적으세요.');
  await field(window, '1칸 1~10').fill('9');
  await field(window, '2칸 1~10').fill('9');
  await field(window, '3칸 1~10').fill('8');
  await pick(window, '애용품', '2단계');
  await field(window, '인연 랭크 1~100').fill('50');
  await field(window, '최대 체력 0~25').fill('25');
  await field(window, '치유력 0~25').fill('0');
  await window.getByRole('button', { name: '닫기' }).click();
  await expect(window).toBeHidden();
  await expect(opener).toBeFocused();
  await expect(opener).toContainText('5성 · 전무 4');

  // "고칠 곳" goes into the closed window, to the field.
  await page.getByRole('button', { name: '고칠 곳 1곳' }).click();
  await expect(field(window, 'EX 1~5')).toBeFocused();
  await field(window, 'EX 1~5').fill('5');
  await expect(page.locator('.editor-state .problems')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(window).toBeHidden();
  await expect(opener).toBeFocused();

  // The preview draws the edits before the save.
  await expect(preview.locator('.chip-spec')).toHaveText(['5성 · 전무 4']);
  await preview.getByText('구성원 스펙 자세히').click();
  await expect(preview.locator('.spec-table tbody tr').first()).toContainText('4성 Lv60');
  await preview.close();

  await save(page).click();
  await expect(page.getByText('저장했습니다.')).toBeVisible();

  // The editor opens with what was saved.
  await page.reload();
  await expect(titleBox(page)).toBeVisible();
  await opener.click();
  await expect(radio(window, '전용무기', '4성')).toBeChecked();
  await expect(radio(window, '전용무기', '4성')).toBeVisible();
  await expect(field(window, '3칸 1~10')).toHaveValue('8');
  await expect(field(window, '치유력 0~25')).toHaveValue('0');

  await page.goto(readPath(publicId));
  await expect(chipLines(page)).toHaveText(['5성 · 전무 4']);
  await expect(
    page.getByRole('list', { name: '스트라이커' }).getByRole('listitem').first(),
  ).toContainText('5성, 전용무기 4성');
  const details = page.locator('.party-panel:not([hidden]) .spec-details');
  await expect(details).not.toHaveAttribute('open');
  await details.getByText('구성원 스펙 자세히').click();
  await expect(tableRows(page)).toHaveCount(3);
  await expect(tableRows(page).first().locator('td')).toHaveText([
    '5성',
    '4성 Lv60',
    '5/10/—/—',
    'T9 T9 T8',
    '2단계',
    '50',
    '25/—/0',
  ]);
  // The table fits the text column on a PC, and scrolls alone on a phone.
  const wrap = details.locator('.spec-table-wrap');
  const spare = () => wrap.evaluate((box) => box.scrollWidth - box.clientWidth);
  expect(await spare()).toBeLessThanOrEqual(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(spare).toBeGreaterThan(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
});

test('an emptied equipment slot takes those behind it when it is left', async ({
  page,
  context,
}) => {
  await open(page, context);
  await pill(page, '학생10001').click();
  const window = specWindow(page, '학생10001');
  const one = field(window, '1칸 1~10');
  const two = field(window, '2칸 1~10');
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
  await expect(window.getByText('2칸도 비웠습니다.')).toBeAttached();

  await window.getByRole('button', { name: '스펙 모두 지우기' }).click();
  await expect(window.getByText('스펙을 모두 지웠습니다.')).toBeAttached();
});

test('the composition window opens a spec window over itself', async ({ page, context }) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, {
    document: { schemaVersion: 1, parties: [] },
  });
  await openEditor(page, publicId);
  const compose = page.getByRole('dialog', { name: '1파티 편성' });
  await compose.getByRole('button', { name: '스트라이커 1번 자리 고르기' }).click();
  await pickStudent(page.getByRole('dialog', { name: '1파티 스트라이커 고르기' }), '학생10001');

  const opener = compose.getByRole('button', { name: '학생10001 스펙 고치기' });
  await opener.click();
  const window = specWindow(page, '학생10001');
  await field(window, '인연 랭크 1~100').fill('20');
  await page.keyboard.press('Escape');

  // Only the window on top goes, and the focus is back on the pill in the one under it.
  await expect(window).toBeHidden();
  await expect(compose).toBeVisible();
  await expect(opener).toBeFocused();
  await opener.click();
  await expect(field(window, '인연 랭크 1~100')).toHaveValue('20');
});
