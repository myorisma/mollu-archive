import { type BrowserContext, expect, type Page, type TestInfo, test } from '@playwright/test';
import { csrfToken, MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { createTactic, expectFits, openEditor, SMALL_DOCUMENT, titleBox } from './editor';
import { applyDarkTheme } from './theme-attribute';

// The editor opens the saved tactic and offers the draft (spec 6.1, 14 item 79; direction.md 5.8
// "Draft notice", from 2026-12-06): the offer and its lock, "이어서 편집", "버리기", the unreadable
// draft, the empty saved 편성, a 409 while discarding, the widths, the keyboard and axe. Nothing
// waits for a fixed time: every step waits for what it shows or for a request.
//
// With MOLLU_SCREENSHOTS=1 the notice's screens are also taken, at 1280 and 390, light and dark,
// into this test's folder under test-results/.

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
const SHOTS = Boolean(process.env.MOLLU_SCREENSHOTS);

const notice = (page: Page) => page.locator('.draft-notice');
const noticeButton = (page: Page, name: string) =>
  notice(page).getByRole('button', { name, exact: true });
const saveButton = (page: Page) => page.getByRole('button', { name: '저장', exact: true });
const OFFER =
  /^(오늘 \d\d:\d\d)에 저장하지 않은 편집 내용이 있습니다\. 아래는 저장된 내용입니다\. 이어서 편집할지 버릴지 선택하면 편집할 수 있습니다\.$/;
const HINT =
  '먼저 이어서 편집 또는 버리기를 선택해 주세요. 저장된 내용은 미리보기로 볼 수 있습니다.';

/** The tactic to edit as the server holds it now (`GET /edit`). */
async function editResponse(page: Page, publicId: string) {
  const response = await page.request.get(`/api/v1/tactics/${publicId}/edit`);
  expect(response.status()).toBe(200);
  return (await response.json()) as {
    revision: number;
    draft: unknown;
    tactic: Record<string, unknown> & { title: string };
  };
}

/** Puts [draft] on the server as another tab would, over the revision it holds now. */
async function putDraft(context: BrowserContext, page: Page, publicId: string, draft: unknown) {
  const { revision } = await editResponse(page, publicId);
  const headers = { 'X-XSRF-TOKEN': await csrfToken(context, page) };
  const put = await page.request.put(`/api/v1/tactics/${publicId}/draft`, {
    headers,
    data: { revision, draft },
  });
  expect(put.status(), await put.text()).toBe(200);
}

/** The editor's own draft of the saved tactic with [changes]. */
async function draftWith(page: Page, publicId: string, changes: Record<string, unknown>) {
  const { tactic } = await editResponse(page, publicId);
  return { v: 2, tactic: { ...tactic, ...changes } };
}

/** Records the tactic's writes (drafts, discards, saves) from now on. */
function watchWrites(page: Page): string[] {
  const writes: string[] = [];
  page.on('request', (request) => {
    const method = request.method();
    if (method === 'GET' || !request.url().includes('/api/v1/tactics/')) return;
    writes.push(`${method} ${new URL(request.url()).pathname.replace(/^.*\/tactics\/[^/]+/, '')}`);
  });
  return writes;
}

/** A saved tactic with a draft whose title differs, its editor open on the offer. */
async function openOnOffer(page: Page, context: BrowserContext, title = '임시로 둔 제목') {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page);
  await putDraft(context, page, publicId, await draftWith(page, publicId, { title }));
  await openEditor(page, publicId);
  await expect(notice(page)).toBeVisible();
  return publicId;
}

/** The window's own name (`[browser]-[theme]-[name]-[width].png`), for the review by eye. */
async function shoot(page: Page, testInfo: TestInfo, theme: string, name: string) {
  if (!SHOTS) return;
  const width = page.viewportSize()?.width ?? 0;
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.screenshot({
    path: testInfo.outputPath(`${testInfo.project.name}-${theme}-${name}-${width}.png`),
    animations: 'disabled',
  });
}

/** The labels of the buttons on the notice's row, in order. */
const rowOf = (page: Page) => notice(page).locator('.draft-actions button').allTextContents();

test('the offer shows the saved tactic, locked, and sends nothing until a choice', async ({
  page,
  context,
}) => {
  const publicId = await openOnOffer(page, context);
  const writes = watchWrites(page);

  await expect(titleBox(page)).toHaveValue(SAVED);
  await expect(notice(page).locator('.draft-text')).toHaveText(OFFER);
  expect(await rowOf(page)).toEqual(['이어서 편집', '버리기']);
  await expect(notice(page)).toBeFocused();
  await expect(page.locator('.editor-state .dirty')).toHaveCount(0);
  await expect(saveButton(page)).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByRole('button', { name: '+ 파티 추가' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await expect(page.locator('.editor-lock.is-locked')).toBeVisible();
  // The palette and the growth table still scroll: inert is on their content, not on them.
  await expect(page.locator('.growth-table')).toHaveAttribute('inert', '');
  await expect(page.locator('.party-panel:not([hidden]) .growth-scroll')).not.toHaveAttribute(
    'inert',
    '',
  );

  // The read screen shows the saved tactic.
  const reader = await context.newPage();
  await reader.goto(`/tactics/${publicId}`);
  await expect(reader.getByRole('heading', { level: 1 })).toHaveText(SAVED);
  await reader.close();

  // Leaving asks nothing: nothing is unsaved, and the draft stays for the next open.
  const asked: string[] = [];
  page.on('dialog', (dialog) => {
    asked.push(dialog.type());
    void dialog.dismiss();
  });
  await page
    .getByRole('navigation', { name: '사이트' })
    .getByRole('link', { name: '내 택틱' })
    .click();
  await expect(page).toHaveURL('/me/tactics');
  expect(asked).toEqual([]);
  expect(writes).toEqual([]);
  await openEditor(page, publicId);
  await expect(notice(page).locator('.draft-text')).toHaveText(OFFER);
});

test('a press while locked changes nothing, moves the focus to the notice and shows the hint', async ({
  page,
  context,
}) => {
  await openOnOffer(page, context);
  const writes = watchWrites(page);
  await page.getByRole('tab').first().focus();

  // A press on a formation card, which would take the student out: it falls through the inert
  // content to the lock.
  const card = page.locator('.party-panel:not([hidden]) .fcards li').first();
  await card.click({ force: true });
  await expect(notice(page)).toBeFocused();
  await expect(notice(page).locator('.draft-hint')).toHaveText(HINT);
  await expect(page.locator('.party-status')).toHaveText('');

  // 저장 too.
  await page.getByRole('tab').first().focus();
  await saveButton(page).click({ force: true });
  await expect(notice(page)).toBeFocused();
  await expect(titleBox(page)).toHaveValue(SAVED);
  expect(writes).toEqual([]);
});

test('이어서 편집 opens the draft without a write, then an edit is drafted and saved', async ({
  page,
  context,
}) => {
  const publicId = await openOnOffer(page, context);
  const writes = watchWrites(page);
  await noticeButton(page, '이어서 편집').click();

  await expect(titleBox(page)).toHaveValue('임시로 둔 제목');
  await expect(notice(page).locator('.draft-text')).toHaveText(
    /^임시저장본\(오늘 \d\d:\d\d\)을 이어서 편집하고 있습니다\. 택틱 페이지에는 저장해야 보입니다\.$/,
  );
  expect(await rowOf(page)).toEqual(['저장된 내용 보기', '버리기']);
  await expect(notice(page)).toBeFocused();
  await expect(page.locator('.draft-note')).toHaveText(/^임시저장됨 \d\d:\d\d$/);
  await expect(page.locator('.editor-lock.is-locked')).toHaveCount(0);
  expect(writes, '이어서 편집 sends nothing').toEqual([]);

  const kept = page.waitForResponse(
    (response) => response.url().endsWith('/draft') && response.request().method() === 'PUT',
  );
  await titleBox(page).fill('이어서 고친 제목');
  expect((await kept).status()).toBe(200);
  expect(await rowOf(page)).toEqual(['버리기']);

  await saveButton(page).click();
  await expect(page.getByText('저장했습니다.')).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  await page.reload();
  await expect(titleBox(page)).toHaveValue('이어서 고친 제목');
  await expect(notice(page)).toHaveCount(0);
  expect((await editResponse(page, publicId)).draft).toBeNull();
});

test('버리기 asks first, and the draft is gone after a reload', async ({ page, context }) => {
  const publicId = await openOnOffer(page, context);
  await noticeButton(page, '버리기').click();
  const dialog = page.getByRole('dialog', { name: '임시저장본을 버릴까요?' });
  await expect(dialog).toContainText(
    '저장하지 않은 편집 내용이 사라지고, 되돌릴 수 없습니다. 저장된 내용은 바뀌지 않습니다.',
  );
  await expect(dialog.getByRole('button', { name: '취소' })).toBeFocused();

  const discarded = page.waitForResponse(
    (response) =>
      /\/draft\?revision=\d+$/.test(response.url()) && response.request().method() === 'DELETE',
  );
  await dialog.getByRole('button', { name: '버리기' }).click();
  expect((await discarded).status()).toBe(200);
  await expect(page.getByText('임시저장본을 버렸습니다.')).toBeVisible();
  await expect(notice(page)).toHaveCount(0);
  await expect(saveButton(page)).toBeFocused();
  await expect(titleBox(page)).toHaveValue(SAVED);

  await page.reload();
  await expect(titleBox(page)).toHaveValue(SAVED);
  await expect(notice(page)).toHaveCount(0);
  expect((await editResponse(page, publicId)).draft).toBeNull();
});

test('an unreadable draft is said, locks the editor, and only 버리기 frees it', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page);
  await putDraft(context, page, publicId, { v: 99, tactic: { title: '새 판의 초안' } });
  const writes = watchWrites(page);
  await openEditor(page, publicId);

  await expect(notice(page).locator('.draft-text')).toHaveText(
    /^임시저장본\(오늘 \d\d:\d\d\)을 열 수 없습니다\. 아래는 저장된 내용입니다\. 새로 고쳐도 열리지 않으면 임시저장본을 버려야 편집할 수 있습니다\.$/,
  );
  expect(await rowOf(page)).toEqual(['버리기']);
  await expect(notice(page)).toBeFocused();
  await saveButton(page).click({ force: true });
  await expect(notice(page).locator('.draft-hint')).toHaveText(
    '임시저장본을 버려야 편집할 수 있습니다. 저장된 내용은 미리보기로 볼 수 있습니다.',
  );
  expect(writes).toEqual([]);

  await noticeButton(page, '버리기').click();
  await page
    .getByRole('dialog', { name: '임시저장본을 버릴까요?' })
    .getByRole('button', { name: '버리기' })
    .click();
  await expect(page.getByText('임시저장본을 버렸습니다.')).toBeVisible();
  await titleBox(page).fill('이제 고침');
  await expect(page.locator('.draft-note')).toHaveText(/^임시저장됨 /);
});

test('a draft over an empty saved 편성 opens directly, with its own notice and dialog', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const empty = { schemaVersion: 2, parties: [] };
  const publicId = await createTactic(context, page, { document: empty });
  await putDraft(
    context,
    page,
    publicId,
    await draftWith(page, publicId, { title: '편성한 초안', document: SMALL_DOCUMENT }),
  );
  await openEditor(page, publicId);

  await expect(titleBox(page)).toHaveValue('편성한 초안');
  await expect(notice(page).locator('.draft-text')).toHaveText(
    /^임시저장본\(오늘 \d\d:\d\d\)을 이어서 편집하고 있습니다\. 저장된 편성은 아직 비어 있습니다\. 택틱 페이지에는 저장해야 보입니다\.$/,
  );
  expect(await rowOf(page)).toEqual(['버리기']);
  await expect(page.locator('.editor-lock.is-locked')).toHaveCount(0);
  await expect(
    page.locator('.party-panel:not([hidden])').getByRole('button', { name: /빼기$/ }),
  ).toHaveCount(3);

  await noticeButton(page, '버리기').click();
  await expect(page.getByRole('dialog', { name: '임시저장본을 버릴까요?' })).toContainText(
    '저장된 편성은 비어 있습니다. 버리면 저장하지 않은 편집 내용이 모두 사라지고, 되돌릴 수 없습니다.',
  );
});

test('a 409 while discarding reads the tactic again and discards nothing', async ({
  page,
  context,
}) => {
  const publicId = await openOnOffer(page, context);
  // Another tab writes a draft meanwhile.
  await putDraft(context, page, publicId, await draftWith(page, publicId, { title: '다른 탭' }));

  await noticeButton(page, '버리기').click();
  const conflicted = page.waitForResponse(
    (response) => /\/draft\?revision=\d+$/.test(response.url()) && response.status() === 409,
  );
  await page
    .getByRole('dialog', { name: '임시저장본을 버릴까요?' })
    .getByRole('button', { name: '버리기' })
    .click();
  await conflicted;
  await expect(
    page.getByText(
      '다른 곳에서 이 택틱이 바뀌어 임시저장본을 버리지 않았습니다. 바뀐 내용을 다시 불러왔습니다.',
    ),
  ).toBeVisible();
  await expect(page.locator('.conflict-panel')).toHaveCount(0);
  await expect(notice(page).locator('.draft-text')).toHaveText(OFFER);
  await expect(notice(page)).toBeFocused();
  await noticeButton(page, '이어서 편집').click();
  await expect(titleBox(page)).toHaveValue('다른 탭');
});

test('the keyboard goes from the notice to its buttons, and Enter twice publishes nothing', async ({
  page,
  context,
}) => {
  const publicId = await openOnOffer(page, context);
  await expect(notice(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(noticeButton(page, '이어서 편집')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(noticeButton(page, '버리기')).toBeFocused();
  // On from the notice, the keyboard skips the locked content: never into an inert part.
  for (let step = 0; step < 4; step += 1) {
    await page.keyboard.press('Tab');
    const inside = await page.evaluate(() => document.activeElement?.closest('[inert]') != null);
    expect(inside, 'the focus stays out of the locked content').toBe(false);
  }
  await noticeButton(page, '이어서 편집').focus();

  // Enter on 이어서 편집, and Enter again: the focus is on the notice, not on 저장.
  await page.keyboard.press('Enter');
  await expect(titleBox(page)).toHaveValue('임시로 둔 제목');
  await expect(notice(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('저장했습니다.')).toHaveCount(0);
  expect((await editResponse(page, publicId)).tactic.title).toBe(SAVED);

  // The editing regions come back to the keyboard after the choice.
  await page.keyboard.press('Tab');
  await expect(noticeButton(page, '저장된 내용 보기')).toBeFocused();
  await titleBox(page).focus();
  await expect(titleBox(page)).toBeFocused();
});

for (const theme of ['light', 'dark'] as const) {
  test(`the notice's screens fit at 1280 and 390 and pass axe in ${theme}`, async ({
    page,
    context,
  }, testInfo) => {
    test.setTimeout(3 * 60_000);
    if (theme === 'dark') await applyDarkTheme(page);
    await openOnOffer(page, context);
    const look = async (what: string, name: string) => {
      for (const width of [1280, 390]) {
        await expectFits(page, width, what);
        if (name) await shoot(page, testInfo, theme, name);
      }
    };

    // The offer: at 390 the buttons wrap on their own row and keep 44px.
    await look('the draft offer', 'offer');
    await page.setViewportSize({ width: 390, height: 844 });
    for (const name of ['이어서 편집', '버리기']) {
      const box = await noticeButton(page, name).boundingBox();
      expect(box?.height, `${name} is 44px high`).toBeGreaterThanOrEqual(44);
    }
    await page.setViewportSize({ width: 1280, height: 800 });

    // The hint after a press on the locked area.
    await saveButton(page).click({ force: true });
    await expect(notice(page).locator('.draft-hint')).toHaveText(HINT);
    await look('the locked hint', 'locked-hint');

    // The discard dialog.
    await noticeButton(page, '버리기').click();
    const dialog = page.getByRole('dialog', { name: '임시저장본을 버릴까요?' });
    await expect(dialog).toBeVisible();
    await look('the discard dialog', 'discard-dialog');
    await dialog.getByRole('button', { name: '취소' }).click();

    // Continuing.
    await noticeButton(page, '이어서 편집').click();
    await expect(titleBox(page)).toHaveValue('임시로 둔 제목');
    await look('continuing the draft', 'continuing');

    // The empty saved 편성, in a page of its own.
    const other = await context.newPage();
    if (theme === 'dark') await applyDarkTheme(other);
    const publicId = await createTactic(context, other, {
      document: { schemaVersion: 2, parties: [] },
    });
    await putDraft(
      context,
      other,
      publicId,
      await draftWith(other, publicId, { title: '편성한 초안', document: SMALL_DOCUMENT }),
    );
    await other.setViewportSize({ width: 1280, height: 800 });
    await openEditor(other, publicId);
    await expect(notice(other)).toContainText('저장된 편성은 아직 비어 있습니다.');
    for (const width of [1280, 390]) {
      await expectFits(other, width, 'the empty saved 편성');
      await shoot(other, testInfo, theme, 'empty-saved');
    }
  });
}
