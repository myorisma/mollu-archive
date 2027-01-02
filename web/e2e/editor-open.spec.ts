import { type BrowserContext, expect, type Page, type TestInfo, test } from '@playwright/test';
import { csrfToken, MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { createTactic, editPath, expectFits, openEditor, SMALL_DOCUMENT, titleBox } from './editor';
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
  expect(await rowOf(page)).toEqual(['버리기', '이어서 편집']);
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
  await expect(page.locator('.toast')).toHaveCount(0);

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
  await expect(page.locator('.toasts').getByText('저장했습니다.', { exact: true })).toBeVisible();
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
  await expect(
    page.locator('.toasts').getByText('임시저장본을 버렸습니다.', { exact: true }),
  ).toBeVisible();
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
  await expect(
    page.locator('.toasts').getByText('임시저장본을 버렸습니다.', { exact: true }),
  ).toBeVisible();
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
  // A done toast that stays until 닫기 (direction.md 65.4, 65.5).
  const reread = page.locator('.toast', {
    hasText:
      '다른 곳에서 이 택틱이 바뀌어 임시저장본을 버리지 않았습니다. 바뀐 내용을 다시 불러왔습니다.',
  });
  await expect(reread).toBeVisible();
  await expect(reread.getByRole('button', { name: '닫기' })).toBeVisible();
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
  await expect(noticeButton(page, '버리기')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(noticeButton(page, '이어서 편집')).toBeFocused();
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
  await expect(page.locator('.toasts').getByText('저장했습니다.', { exact: true })).toHaveCount(0);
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
      // Firefox gives 43.99997 when the box starts at a fractional y (the bar's saved line).
      expect(box?.height, `${name} is 44px high`).toBeGreaterThanOrEqual(43.99);
      // The compact size (direction.md 29.1): the one 36px drawn plate inside the 44px press box (96).
      const plate = await noticeButton(page, name).evaluate(
        (button) => getComputedStyle(button, '::before').height,
      );
      expect(plate, `${name} draws a 36px plate`).toBe('36px');
    }
    // 버리기 is the red ig-danger, its word the same red-brown in both themes (direction.md 5.2).
    await expect(noticeButton(page, '버리기')).toHaveCSS('color', 'rgb(74, 11, 3)');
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

// The locked look, variant E (direction.md 5.8 "Locked editor", 2026-12-06): the controls inside
// the frame look off while the content keeps full ink, a chip on the frame stays under the bar,
// and the 택틱 정보 summary and the chip's button stay live.
const chip = (page: Page) => page.locator('.lock-chip');
const box = async (locator: ReturnType<Page['locator']>) => {
  const found = await locator.boundingBox();
  expect(found).not.toBeNull();
  return found as NonNullable<typeof found>;
};

/** Scrolls the party area to the top of the window, as an author reading the saved 편성 does. */
async function scrollToParties(page: Page) {
  await page.evaluate(() => {
    const area = document.querySelector('.party-area');
    if (area) window.scrollTo(0, area.getBoundingClientRect().top + window.scrollY - 40);
  });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200);
}

test('the chip sits on the frame, stays under the bar at 1280 and at the top at 390', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openOnOffer(page, context);
  await expect(chip(page)).toHaveText('저장된 내용 · 읽기 전용 · 선택하러 가기');

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.evaluate(() => window.scrollTo(0, 0));
    // Unscrolled: the chip's middle is on the frame's top edge (the outline, --space-2 out).
    const lock = await box(page.locator('.editor-lock'));
    const resting = await box(chip(page));
    expect(
      Math.abs(resting.y + resting.height / 2 - (lock.y - 8)),
      `${width}: on the frame`,
    ).toBeLessThanOrEqual(1);
    expect(resting.x + resting.width, `${width}: on the right`).toBeLessThanOrEqual(
      lock.x + lock.width,
    );

    // Scrolled: under the sticky bar at 1280 (73px), at the top plus --space-2 at 390.
    await scrollToParties(page);
    const bar = await box(page.locator('.editor-bar'));
    const stuck = await box(chip(page));
    const top = width === 1280 ? bar.y + bar.height : 8;
    if (width === 1280) expect(bar.y + bar.height).toBe(73);
    expect(Math.abs(stuck.y - top), `${width}: the chip's top when scrolled`).toBeLessThanOrEqual(
      0.5,
    );
    await expect(chip(page)).toBeInViewport();
  }
});

test('the chip covers nothing, and locking wraps the boss line no more', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openOnOffer(page, context);
  /** What the chip overlaps among the locked area's content, unscrolled. */
  const covered = () =>
    page.evaluate(() => {
      window.scrollTo(0, 0);
      const tag = document.querySelector('.lock-chip')?.getBoundingClientRect();
      const lock = document.querySelector('.editor-lock');
      if (!tag || !lock) return ['missing'];
      return [...lock.querySelectorAll('*')]
        .filter((each) => each.closest('.lock-tag') === null)
        .filter(
          (each) =>
            each.children.length === 0 || each.matches('button, input, select, textarea, img'),
        )
        .map((each) => ({
          what: `${each.tagName.toLowerCase()}.${each.className} ${each.textContent ?? ''}`.trim(),
          rect: each.getBoundingClientRect(),
        }))
        .filter(
          ({ rect }) =>
            rect.width > 0 &&
            rect.height > 0 &&
            rect.bottom > tag.top + 0.5 &&
            rect.top < tag.bottom - 0.5 &&
            rect.right > tag.left + 0.5 &&
            rect.left < tag.right - 0.5,
        )
        .map(({ what }) => what);
    });
  const bossLine = () =>
    page.locator('.boss-line').evaluate((line) => line.getBoundingClientRect().height);

  const locked = new Map<number, number>();
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await covered(), `${width}: nothing under the chip`).toEqual([]);
    // Above the frame, the chip clears the draft notice's focus ring (2px out, 2px wide) by 8px.
    const above = await box(notice(page));
    const resting = await box(chip(page));
    expect(
      resting.y - (above.y + above.height + 4),
      `${width}: room between the notice's focus ring and the chip`,
    ).toBeGreaterThanOrEqual(7.5);
    locked.set(width, await bossLine());
  }

  // The same widths unlocked: the boss line is no taller locked than unlocked.
  await noticeButton(page, '이어서 편집').click();
  await expect(chip(page)).toHaveCount(0);
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    expect(locked.get(width), `${width}: the boss line's height locked`).toBeLessThanOrEqual(
      (await bossLine()) + 0.5,
    );
  }
});

// The steps box's header while locked (direction.md 29.9): the page scrolls past it, and at no
// point of the scroll does the sticky chip lie over 실행 취소, 다시 실행 or the adders.
test('the chip never covers the steps header controls while the page scrolls', async ({
  page,
  context,
}) => {
  // Many scroll steps, each with a frame of its own, which WebKit draws slowly on a busy machine.
  test.slow();
  await openOnOffer(page, context);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    const covered = await page.evaluate(async () => {
      const found: string[] = [];
      const end = document.documentElement.scrollHeight - window.innerHeight;
      const buttons = () => [
        ...document.querySelectorAll<HTMLElement>('.party-panel:not([hidden]) .steps-head button'),
      ];
      const onScreen = (button: HTMLElement) => {
        const { top, bottom } = button.getBoundingClientRect();
        return bottom > 0 && top < window.innerHeight;
      };
      for (let y = 0; y <= end; y += 8) {
        window.scrollTo(0, y);
        // With every button off the screen there is nothing to cover, so no frame to wait for.
        if (!buttons().some(onScreen)) continue;
        await new Promise((done) => requestAnimationFrame(() => done(null)));
        for (const button of buttons()) {
          const rect = button.getBoundingClientRect();
          // Each corner, 3px in, and the middle, where they are on the screen.
          const points = [
            [rect.left + 3, rect.top + 3],
            [rect.right - 3, rect.top + 3],
            [rect.left + 3, rect.bottom - 3],
            [rect.right - 3, rect.bottom - 3],
            [(rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2],
          ].filter(([, top]) => top > 0 && top < window.innerHeight);
          for (const [left, top] of points) {
            const over = document.elementFromPoint(left, top);
            if (over?.closest('.lock-tag')) found.push(`${y}: ${button.textContent}`);
          }
        }
      }
      return [...new Set(found)];
    });
    expect(covered, `${width}: header controls under the chip`).toEqual([]);
  }
});

test('the 택틱 정보 summary opens and closes while locked; only its fields are inert', async ({
  page,
  context,
}) => {
  await openOnOffer(page, context);
  const summary = page.locator('.cover > summary');
  const description = page.getByLabel('설명', { exact: true });
  await expect(description).toBeHidden();
  await summary.click();
  await expect(description).toBeVisible();
  await expect(notice(page).locator('.draft-hint')).toHaveText('');
  // The fields still take nothing: a press falls through to the lock.
  await description.click({ force: true });
  await expect(notice(page)).toBeFocused();
  await expect(notice(page).locator('.draft-hint')).toHaveText(HINT);
  await summary.click();
  await expect(description).toBeHidden();
});

test('the locked controls look off, the content keeps its ink, and only the live parts point', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openOnOffer(page, context);
  const style = (locator: ReturnType<Page['locator']>) =>
    locator.evaluate((element) => {
      const css = getComputedStyle(element);
      return {
        borderStyle: css.borderTopStyle,
        color: css.color,
        opacity: css.opacity,
        cursor: css.cursor,
      };
    });
  const muted = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--ink-muted)';
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  for (const control of [
    page.getByRole('button', { name: '보스 조건 바꾸기' }),
    page.locator('.skill-toggle'),
    page.locator('.party-remove'),
    page.locator('.party-name-edit').first(),
  ]) {
    expect(await style(control)).toMatchObject({ borderStyle: 'dashed', color: muted });
  }
  // The content: the 편성 cards stay as they are.
  expect((await style(page.locator('.fcards li').first())).opacity).toBe('1');

  // What the pointer meets: the default cursor on the locked content (51.4: no not-allowed), the
  // hand on the two live controls.
  const cursorAt = async (locator: ReturnType<Page['locator']>) => {
    const at = await box(locator);
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    return page.evaluate(
      ({ x, y }) => {
        const hit = document.elementFromPoint(x, y);
        return hit ? getComputedStyle(hit).cursor : null;
      },
      { x: at.x + at.width / 2, y: at.y + at.height / 2 },
    );
  };
  expect(await cursorAt(page.locator('.fcards li').first())).toBe('default');
  expect(await cursorAt(page.getByRole('button', { name: '보스 조건 바꾸기' }))).toBe('default');
  expect(await cursorAt(page.locator('.cover > summary'))).toBe('pointer');
  const specSummary = page.locator('details.growth > summary').first();
  await specSummary.scrollIntoViewIfNeeded();
  expect(await cursorAt(specSummary)).toBe('pointer');
  expect(await cursorAt(page.getByRole('button', { name: '선택하러 가기' }))).toBe('pointer');
  // No hover on the locked content.
  await page.mouse.move(0, 0);
  const remove = page.locator('.party-remove');
  await remove.hover({ force: true });
  expect(await remove.evaluate((element) => element.matches(':hover'))).toBe(false);

  // The chip's button does a press while locked.
  await page.getByRole('tab').first().focus();
  await page.getByRole('button', { name: '선택하러 가기' }).click();
  await expect(notice(page)).toBeFocused();
  await expect(notice(page).locator('.draft-hint')).toHaveText(HINT);

  // Gone once the author chose.
  await noticeButton(page, '이어서 편집').click();
  await expect(chip(page)).toHaveCount(0);
  expect((await style(page.locator('.party-remove'))).borderStyle).not.toBe('dashed');
});

test('in forced colors the frame, the dashed controls and the chip stay', async ({
  page,
  context,
}, testInfo) => {
  await page.emulateMedia({ forcedColors: 'active' });
  test.skip(
    !(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)),
    `${testInfo.project.name} cannot emulate forced colors`,
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await openOnOffer(page, context);
  const grayText = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'GrayText';
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  await expect(chip(page)).toBeVisible();
  const look = await page.evaluate(() => {
    const css = (selector: string) => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const style = getComputedStyle(element);
      return {
        style: style.borderTopStyle,
        width: style.borderTopWidth,
        border: style.borderTopColor,
        color: style.color,
        outline: style.outlineStyle,
      };
    };
    return {
      lock: css('.editor-lock'),
      chip: css('.lock-chip'),
      control: css('.party-remove'),
    };
  });
  expect(look.lock?.outline).toBe('dashed');
  expect(look.chip).toMatchObject({ style: 'dashed', border: grayText });
  expect(look.chip?.width).not.toBe('0px');
  expect(look.control).toMatchObject({ style: 'dashed', border: grayText, color: grayText });
});

// The locked look's screens for the review by eye (MOLLU_SCREENSHOTS=1): 1280 and 390, light and
// dark, unscrolled and scrolled, and one in forced colors.
test('the locked look screens', async ({ page, context }, testInfo) => {
  test.skip(!SHOTS, 'screens only on request');
  test.setTimeout(3 * 60_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await openOnOffer(page, context);
  const take = async (name: string) => {
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        [...document.images].map((image) =>
          image.complete ? null : new Promise((done) => image.addEventListener('load', done)),
        ),
      );
    });
    await page.screenshot({
      path: testInfo.outputPath(`${testInfo.project.name}-locked-${name}.png`),
      animations: 'disabled',
    });
  };
  for (const theme of ['light', 'dark'] as const) {
    await page.evaluate((dark) => {
      if (dark) document.documentElement.setAttribute('data-theme', 'dark');
    }, theme === 'dark');
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 800 });
      await page.evaluate(() => window.scrollTo(0, 0));
      await take(`${theme}-${width}`);
      await scrollToParties(page);
      await take(`${theme}-${width}-scrolled`);
    }
  }
  await page.emulateMedia({ forcedColors: 'active' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await take('forced-1280');
});

// The way back to the read page (direction.md 5.8, 51.3): "‹ 택틱 페이지로 가기", a text action on a
// top line of its own above the sticky bar (not sticky), one 44px line inside the window at every
// width, its "‹" where the title's text starts; read and reached by Tab first, then the title, then
// 단축키; a same-tab link. At 1280 the bar stays one row under 88px with the unsaved-state lines.
test('택틱 페이지로 가기 sits on its own line above the bar at 1280, 768, 390 and 320, and goes back', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page);
  await openEditor(page, publicId);
  const back = page.getByRole('link', { name: '택틱 페이지로 가기' });
  const title = page.getByRole('textbox', { name: '택틱 제목' });
  // Unsaved edits show the state lines, the widest the bar gets.
  await title.fill('고친 이름');
  await expect(page.locator('.editor-state')).toContainText('저장하지 않은 편집 내용이 있습니다');
  for (const width of [1280, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(back).toBeVisible();
    const box = await back.evaluate((link) => {
      const rect = link.getBoundingClientRect();
      const bar = document.querySelector('.editor-bar') as HTMLElement;
      const barBox = bar.getBoundingClientRect();
      return {
        height: Math.round(rect.height),
        left: rect.left,
        right: rect.right,
        room: document.documentElement.getBoundingClientRect().width,
        aboveBar: rect.bottom <= barBox.top + 0.5,
        startsWithBar: Math.abs(rect.left - barBox.left) < 1,
        // The "‹" (the link's first text) starts where the title's text does.
        textOffset: (() => {
          const range = document.createRange();
          range.selectNodeContents(link);
          const text = range.getClientRects()[0]?.left ?? Number.NaN;
          const field = document.querySelector('.editor-title-input') as HTMLElement;
          const style = getComputedStyle(field);
          const titleText =
            field.getBoundingClientRect().left +
            Number.parseFloat(style.borderLeftWidth) +
            Number.parseFloat(style.paddingLeft);
          return text - titleText;
        })(),
        inBar: link.closest('.editor-bar') !== null,
        bar: barBox.height,
      };
    });
    expect(box.height, `${width}`).toBe(44);
    expect(box.left, `${width}`).toBeGreaterThanOrEqual(0);
    expect(box.right, `${width}`).toBeLessThanOrEqual(box.room);
    expect(box.inBar, `${width}`).toBe(false);
    expect(box.aboveBar, `${width}`).toBe(true);
    expect(box.startsWithBar, `${width}`).toBe(true);
    expect(Math.abs(box.textOffset), `${width} text offset ${box.textOffset}`).toBeLessThan(2);
    // At 1280 the bar keeps one row, the unsaved state lines showing. At 768 those lines already
    // wrap the actions without the link (title 10rem + lines + actions are wider than the page).
    if (width === 1280) expect(box.bar, `${width} bar height`).toBeLessThan(88);
    await expectFits(page, width, `the editor head with 택틱 페이지로 가기`, { axe: false });
  }
  // The link is not sticky: scrolled, the bar stays at the top and the link goes with the page.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.mouse.wheel(0, 600);
  await expect.poll(async () => (await back.boundingBox())?.y ?? 0).toBeLessThan(0);
  await page.mouse.wheel(0, -2000);
  await expect.poll(async () => (await back.boundingBox())?.y ?? -1).toBeGreaterThanOrEqual(0);
  // Tab: the link, the title, then 단축키.
  await back.focus();
  await page.keyboard.press('Tab');
  await expect(title).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: '단축키' })).toBeFocused();
  // The edit is unsaved: save it so the link leaves at once.
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.locator('.editor-state')).not.toContainText(
    '저장하지 않은 편집 내용이 있습니다',
  );
  await back.click();
  await expect(page).toHaveURL(`/tactics/${publicId}`);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
});

// At 320 the 단축키 list is 288px: the key labels stay one line, the descriptions wrap inside it,
// and nothing pokes out of the list or the window.
test('the 단축키 list fits at 320, its descriptions wrapping inside it', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page);
  await page.setViewportSize({ width: 320, height: 800 });
  await openEditor(page, publicId);
  await page.getByRole('button', { name: /단축키/ }).click();
  const list = page.locator('.keys-menu-list');
  await expect(list).toBeVisible();
  // Ctrl+V is listed too, last (direction.md 32.4), and fits with the others.
  await expect(list.locator('dt').last()).toHaveText('Ctrl+V');
  await expect(list.locator('dd').last()).toHaveText('고른 카드에 그림 붙여넣기');
  const found = await list.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const inside = [...element.querySelectorAll('dt, dd')].map((each) => {
      const rect = each.getBoundingClientRect();
      return { left: rect.left >= box.left - 0.5, right: rect.right <= box.right + 0.5 };
    });
    // One line: the keys and the "+" between them are centred on one line, so their middles
    // differ by less than half the tallest piece (their tops differ, as the keys are taller).
    const keyLines = [...element.querySelectorAll('dt')].map((each) => {
      const range = document.createRange();
      range.selectNodeContents(each);
      const rects = [...range.getClientRects()];
      const middles = rects.map((rect) => rect.top + rect.height / 2);
      const tallest = Math.max(...rects.map((rect) => rect.height));
      return Math.max(...middles) - Math.min(...middles) < tallest / 2 ? 1 : 2;
    });
    return {
      left: box.left,
      right: box.right,
      room: document.documentElement.getBoundingClientRect().width,
      overflow: element.scrollWidth - element.clientWidth,
      inside,
      keyLines,
    };
  });
  expect(found.left).toBeGreaterThanOrEqual(0);
  expect(found.right).toBeLessThanOrEqual(found.room);
  expect(found.overflow).toBeLessThanOrEqual(0);
  for (const each of found.inside) expect(each).toEqual({ left: true, right: true });
  for (const lines of found.keyLines) expect(lines).toBe(1);
  await expectFits(page, 320, 'the 단축키 list at 320', { axe: false });
});

// Below 48rem 단축키 may sit anywhere in the wrapped row, so its list hangs off the editor bar's
// right end, where it always fits (direction.md 32.8); 700px is between the 40rem and 48rem rules.
test('the 단축키 list hangs off the editor bar right end at 700', async ({ page, context }) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page);
  await page.setViewportSize({ width: 700, height: 800 });
  await openEditor(page, publicId);
  await page.getByRole('button', { name: /단축키/ }).click();
  const list = page.locator('.keys-menu-list');
  await expect(list).toBeVisible();
  const edges = await list.evaluate((element) => ({
    list: element.getBoundingClientRect().right,
    bar: (element.closest('.editor-bar') as HTMLElement).getBoundingClientRect().right,
  }));
  expect(Math.abs(edges.list - edges.bar)).toBeLessThanOrEqual(1);
});

// The editor's second skip link (direction.md 46): right after the first one, at its place, to the
// shown party's steps, with no address change; not drawn while the draft notice locks the editor.
test('택틱 수정으로 건너뛰기 follows the first skip link and goes to the steps, not while locked', async ({
  page,
  context,
}) => {
  const publicId = await openOnOffer(page, context);
  const first = page.getByRole('link', { name: '본문으로 건너뛰기' });
  const second = page.getByRole('link', { name: '택틱 수정으로 건너뛰기' });
  await expect(first).toHaveCount(1);
  await expect(second).toHaveCount(0);

  await noticeButton(page, '이어서 편집').click();
  await expect(second).toHaveCount(1);
  const order = await page.evaluate(() =>
    [...document.querySelectorAll('a[href], button')].slice(0, 2).map((each) => each.textContent),
  );
  expect(order).toEqual(['본문으로 건너뛰기', '택틱 수정으로 건너뛰기']);
  // Folded until it has the focus, then drawn where the first one is.
  expect((await second.boundingBox())?.width).toBe(1);
  await first.focus();
  const firstBox = await first.boundingBox();
  await second.focus();
  await expect(second).toBeInViewport();
  const secondBox = await second.boundingBox();
  expect(secondBox?.x).toBe(firstBox?.x);
  expect(secondBox?.y).toBe(firstBox?.y);
  expect(secondBox?.height).toBe(44);

  // With an unsaved edit: a history move would ask whether to leave.
  await titleBox(page).fill('건너뛰기 시험 제목');
  await second.focus();
  await page.keyboard.press('Enter');
  const steps = page.locator('.party-panel:not([hidden]) .steps-box');
  await expect(steps).toBeFocused();
  await expect(page).toHaveURL(editPath(publicId));
  await expect(page.getByRole('dialog')).toHaveCount(0);
  // The next Tab goes into the section, which then lets its tabindex go.
  await page.keyboard.press('Tab');
  expect(
    await steps.evaluate(
      (box) => box !== document.activeElement && box.contains(document.activeElement),
    ),
  ).toBe(true);
  await expect(steps).not.toHaveAttribute('tabindex');
});

// A closed card whose draft picture the worker gave up on (direction.md 32.10, from 2026-12-24):
// 「그림 실패」 after its band, on the band's line; opened, the slot's reason is plain text.
test('a closed card with a given-up picture shows 그림 실패 after its band; open, no alert', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page);
  const { tactic } = await editResponse(page, publicId);
  const [party] = SMALL_DOCUMENT.parties;
  const card = {
    kind: 'card',
    id: 's1',
    // The longest 시점 word, so the 320 check has the band at its widest.
    timing: { type: 'timeRemaining', value: '59:59.999' },
    blocks: [],
    // A made-up ID the server has no picture for: only in the draft, so it reads as given up.
    picture: { id: 'p_00000000000000aa' },
  };
  const document = { ...SMALL_DOCUMENT, parties: [{ ...party, steps: [card] }] };
  await putDraft(context, page, publicId, { v: 2, tactic: { ...tactic, document } });
  await openEditor(page, publicId);
  await noticeButton(page, '이어서 편집').click();

  const item = page.locator('#card-s1');
  const tag = item.locator('.card-toggle > .timing-band + .plate-tag');
  await expect(tag).toHaveText('그림 실패');
  await expect(tag).toHaveClass(/is-warn/);
  // On the band's line, after it, one line, short of the trash at the card's right; at 320 too.
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const band = await item.locator('.timing-band').boundingBox();
    const tagBox = await tag.boundingBox();
    const trash = await item.locator('.card-move').boundingBox();
    if (!band || !tagBox || !trash) throw new Error('no band, tag or trash');
    expect(tagBox.x, String(width)).toBeGreaterThanOrEqual(band.x + band.width);
    expect(tagBox.height, String(width)).toBe(18);
    expect(
      Math.abs(tagBox.y + tagBox.height / 2 - (band.y + band.height / 2)),
      String(width),
    ).toBeLessThanOrEqual(1);
    expect(tagBox.x + tagBox.width, String(width)).toBeLessThanOrEqual(trash.x);
  }
  await expectFits(page, 320, 'a closed card with 그림 실패 at 320', { axe: false });
  await page.setViewportSize({ width: 1280, height: 800 });

  await item.locator('.card-toggle').click();
  await expect(item.locator('.picture-reason')).toHaveText(
    '그림을 저장하지 못했습니다. 다시 골라 주세요.',
  );
  await expect(item.getByRole('alert')).toHaveCount(0);
  await expect(item.locator('.plate-tag')).toHaveCount(0);
});
