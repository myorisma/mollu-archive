import { expect, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { createTactic, openEditor, titleBox } from './editor';

// The automatic draft in the browser, against the built JAR (plan step 9, section 6, tests 13 and
// 14). Nothing waits for a fixed time: every step waits for what it shows or for a request.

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

const SAVED = '편집할 택틱';

const saveButton = (page: Page) => page.getByRole('button', { name: '저장', exact: true });
const draftLine = (page: Page) => page.locator('.draft-note');
const notice = (page: Page) => page.locator('.draft-notice');
const heading = (page: Page) => page.getByRole('heading', { level: 1 });

/** Types a new title and waits until the server holds it as the draft. */
async function editAndKeep(page: Page, title: string): Promise<void> {
  await titleBox(page).fill(title);
  await expect(draftLine(page)).toHaveText(/^임시저장됨 \d\d:\d\d$/);
}

/** Reloads an editor with edits not saved: the browser asks, and the person leaves. */
async function reload(page: Page): Promise<void> {
  page.once('dialog', (dialog) => void dialog.accept());
  await page.reload();
  await expect(titleBox(page)).toBeVisible();
}

// Test 13: a draft stays through a reload and is offered over the saved tactic (spec 6.1, from
// 2026-12-06); the read screen does not show it until it is saved. "버리기" and the rest of the
// offer are in e2e/editor-open.spec.ts.
test('a draft is kept, offered again, and read only once saved', async ({ page, context }) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page);
  await openEditor(page, publicId);
  await expect(notice(page)).toHaveCount(0);

  await editAndKeep(page, '임시로 둔 제목');
  await reload(page);
  // The saved tactic, with the draft offered above it.
  await expect(titleBox(page)).toHaveValue(SAVED);
  await expect(notice(page)).toContainText(
    /^오늘 \d\d:\d\d에 저장하지 않은 편집 내용이 있습니다\./,
  );
  await expect(page.getByText('저장하지 않은 편집 내용이 있습니다', { exact: true })).toHaveCount(
    0,
  );

  await notice(page).getByRole('button', { name: '이어서 편집' }).click();
  await expect(titleBox(page)).toHaveValue('임시로 둔 제목');
  await expect(page.getByText('저장하지 않은 편집 내용이 있습니다', { exact: true })).toBeVisible();
  await expect(draftLine(page)).toHaveText(/^임시저장됨 /);

  const reader = await context.newPage();
  await reader.goto(`/tactics/${publicId}`);
  await expect(heading(reader)).toHaveText(SAVED);

  await saveButton(page).click();
  await expect(page.locator('.toasts').getByText('저장했습니다.', { exact: true })).toBeVisible();
  await expect(page.locator('.editor-state .saved')).toHaveText(/^저장됨 \d\d:\d\d$/);
  await expect(notice(page)).toHaveCount(0);
  await reader.reload();
  await expect(heading(reader)).toHaveText('임시로 둔 제목');
});

// Test 14: "저장" while a draft's answer is still on its way: the save waits for it and goes with
// its revision, so there is no conflict.
test('saving while a draft is on its way meets no conflict', async ({ page, context }) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page);
  await openEditor(page, publicId);

  const writes: string[] = [];
  const statuses: number[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'PUT') return;
    writes.push(new URL(request.url()).pathname.endsWith('/draft') ? 'draft' : 'save');
  });
  page.on('response', (response) => {
    if (response.request().method() === 'PUT') statuses.push(response.status());
  });
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  // The server takes the draft; only its answer waits.
  await page.route('**/api/v1/tactics/*/draft', async (route) => {
    const response = await route.fetch();
    await held;
    await route.fulfill({ response });
  });

  await titleBox(page).fill('초안 제목');
  await expect(draftLine(page)).toHaveText('임시저장하는 중');
  await titleBox(page).fill('저장할 제목');
  await expect(saveButton(page)).not.toHaveAttribute('aria-disabled', 'true');
  await saveButton(page).click();
  await expect(saveButton(page)).toHaveAttribute('aria-disabled', 'true');
  expect(writes, 'the save waits for the draft').toEqual(['draft']);

  release();
  await expect(page.locator('.toasts').getByText('저장했습니다.', { exact: true })).toBeVisible();
  await expect(page.locator('.conflict-panel')).toHaveCount(0);
  expect(writes).toEqual(['draft', 'save']);
  expect(statuses).toEqual([200, 200]);

  await page.goto(`/tactics/${publicId}`);
  await expect(heading(page)).toHaveText('저장할 제목');
});
