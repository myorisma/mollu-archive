import { join } from 'node:path';
import { type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';
import {
  csrfToken,
  MEMBER_SUBJECT,
  READER_SUBJECT,
  resetAccounts,
  setSignupOpen,
  signUp,
  table,
  withDatabase,
} from './accounts';
import {
  createTactic,
  expectFits,
  openEditor,
  pageWidth,
  SMALL_DOCUMENT,
  titleBox,
} from './editor';
import { settledBox } from './ink';
import { READ_EXAMPLE_ID, readPath } from './tactics';
import { applyDarkTheme } from './theme-attribute';

// Step 11's read screen in the browser (plan step 11, section 10, test 7; direction.md 5.10, 5.10c):
// the share window, the head's strip (score, like, "▶ 참고 영상") and the button row (편집, 공유,
// fork, popup), the original of a fork, the popup window, and the reference video's player with its
// mini player. Each test saves its own tactics as its members, which
// resetAccounts() takes away with them; the seeded tactics are not touched.

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
});

test.afterEach(async () => {
  await setSignupOpen(false);
});

const VIDEO_ID = 'dQw4w9WgXcQ';
const VIDEO = `https://www.youtube.com/watch?v=${VIDEO_ID}&t=65`;
const PLAYER = `https://www.youtube-nocookie.com/embed/${VIDEO_ID}?autoplay=1&start=65`;

/** Where the screenshots go when the run names a folder (SR_SHOTS); none are taken without it. */
async function shot(page: Page, name: string): Promise<void> {
  const folder = process.env.SR_SHOTS;
  if (!folder || test.info().project.name !== 'chromium') return;
  await page.screenshot({ path: join(folder, `${name}.png`), fullPage: true });
}

/**
 * Every request [page] makes to YouTube, answered here with a page of its own: the browser reaches
 * no other host in these tests anyway (playwright.config.ts), and this sees that none was tried.
 */
async function watchYouTube(page: Page): Promise<string[]> {
  const seen: string[] = [];
  await page.route(
    /^https?:\/\/([a-z0-9-]+\.)*(youtube(-nocookie)?\.com|youtu\.be|ytimg\.com)\//,
    (route) => {
      seen.push(route.request().url());
      return route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: '<!doctype html><title>player</title><p>player</p>',
      });
    },
  );
  return seen;
}

async function setVisibility(
  context: BrowserContext,
  page: Page,
  publicId: string,
  visibility: 'private' | 'link' | 'public',
): Promise<void> {
  const headers = { 'X-XSRF-TOKEN': await csrfToken(context, page) };
  const answer = await page.request.patch(`/api/v1/tactics/${publicId}/visibility`, {
    headers,
    data: { visibility },
  });
  expect(answer.status(), await answer.text()).toBe(200);
}

async function openTactic(page: Page, publicId: string): Promise<void> {
  await page.goto(readPath(publicId));
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: '복제해서 쓰기' })).toBeVisible();
}

/** Logs out from the sidebar's account place (direction.md 5.1a). */
async function logOut(page: Page): Promise<void> {
  const sidebar = page.locator('.frame-side');
  await sidebar.getByRole('button', { name: '로그아웃' }).click();
  await expect(sidebar.getByRole('button', { name: '로그인' })).toBeVisible();
}

const likeButton = (page: Page) => page.getByRole('button', { name: /^좋아요, / });

test('the author shares from the editor by keyboard, and a visitor reads the link', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, { title: '공유할 택틱' });
  await openEditor(page, publicId);

  const share = page.getByRole('button', { name: '공유 설정' });
  await share.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: '공유 설정' });
  await expect(dialog).toBeVisible();
  const privately = dialog.getByRole('radio', { name: /^비공개/ });
  await expect(privately).toBeFocused();
  await expect(privately).toBeChecked();
  const change = dialog.getByRole('button', { name: '바꾸기' });
  await expect(change).toHaveAttribute('aria-disabled', 'true');
  await expect(change).toHaveAccessibleDescription('지금 범위와 같습니다.');
  await expect(dialog.getByRole('textbox', { name: '링크' })).toHaveCount(0);

  await page.keyboard.press('ArrowDown');
  await expect(dialog.getByRole('radio', { name: /^링크 공유/ })).toBeChecked();
  await expect(change).not.toHaveAttribute('aria-disabled', 'true');
  await change.focus();
  await page.keyboard.press('Enter');
  await expect(dialog.getByText('링크 공유로 바꿨습니다.')).toBeVisible();
  await expect(dialog.getByRole('radio', { name: '링크 공유 지금' })).toBeChecked();
  const link = dialog.getByRole('textbox', { name: '링크' });
  await expect(link).toHaveValue(new URL(readPath(publicId), page.url()).href);

  await dialog.getByRole('button', { name: '링크 복사' }).click();
  // Chromium may refuse the clipboard to a page that was not granted it: the address is then chosen.
  await expect(dialog.locator('.share-copied')).toHaveText(
    /^(링크를 복사했습니다\.|링크를 직접 복사해 주세요\.)$/,
  );
  for (const width of [1280, 1024]) await expectFits(page, width, 'the share window in the editor');
  await shot(page, 'share-editor-1280');

  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(share).toBeFocused();
  // Opened by the mouse too: WebKit does not focus a clicked button, and the window still gives the
  // focus back to it.
  await share.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(share).toBeFocused();

  // The visibility went to the server: logged out, the link reads.
  await page.goto(readPath(publicId));
  await logOut(page);
  await openTactic(page, publicId);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('공유할 택틱');
  await expect(page.getByText('내가 쓴 택틱')).toHaveCount(0);
  await expect(page.getByRole('link', { name: '편집', exact: true })).toHaveCount(0);
  await likeButton(page).click();
  const login = page.getByRole('dialog', { name: '로그인' });
  await expect(login.getByText('로그인하면 좋아요를 누를 수 있습니다.')).toBeVisible();
  // The login comes back to this tactic (spec 8).
  await expect(login.getByRole('link', { name: 'Google 계정으로 계속하기' })).toHaveAttribute(
    'href',
    `/oauth2/authorization/google?return=${encodeURIComponent(readPath(publicId))}`,
  );
  await login.getByRole('button', { name: '닫기' }).click();
  await expect(login).toHaveCount(0);
  await expect(likeButton(page)).toBeFocused();
  await expect(likeButton(page)).toHaveAttribute('aria-pressed', 'false');
});

test('a member likes, finds it in the liked filter, opens the popup and forks a public tactic', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const original = await createTactic(context, page, { title: '원본 택틱', videoUrl: VIDEO });
  await setVisibility(context, page, original, 'public');
  await page.goto('/');
  await logOut(page);
  await signUp(page, READER_SUBJECT, '다른회원');
  await openTactic(page, original);

  await expect(likeButton(page)).toHaveAccessibleName('좋아요, 0 개');
  // The like is pressed on the head's strip (5.10c), its count the only visible text.
  await expect(page.locator('.read-strip').getByRole('button', { name: /^좋아요, / })).toHaveCount(
    1,
  );
  await expect(likeButton(page)).toHaveText('0');
  await likeButton(page).click();
  await expect(likeButton(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(likeButton(page)).toHaveText('1');
  await expect(likeButton(page)).toHaveAccessibleName('좋아요, 1 개');
  // Bookmarks were merged into likes (5.10, 2026-12-05): the like is the one button.
  await expect(page.getByRole('button', { name: /북마크/ })).toHaveCount(0);
  // It reached the server: a new load shows it, and the liked filter of the list holds it.
  await expect.poll(() => likesOf(original)).toBe(1);
  await page.reload();
  await expect(likeButton(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(likeButton(page)).toHaveAccessibleName('좋아요, 1 개');
  await page.goto('/tactics?liked=true');
  await expect(page.getByRole('link', { name: /원본 택틱/ })).toBeVisible();
  await openTactic(page, original);
  await likeButton(page).click();
  await expect(likeButton(page)).toHaveAccessibleName('좋아요, 0 개');
  await expect.poll(() => likesOf(original)).toBe(0);

  const opening = page.waitForEvent('popup');
  await page.getByRole('button', { name: /^팝업 창으로 보기/ }).click();
  const popup = await opening;
  await expect(popup.getByRole('heading', { level: 1 })).toHaveText('원본 택틱');
  await expect(popup.getByRole('link', { name: /^택틱 페이지에서 열기/ })).toHaveAttribute(
    'href',
    readPath(original),
  );
  await expect(popup.locator('.read-actions')).toHaveCount(0);
  // The same head band; its like is the card's text mark, not a button (5.10c "Popup").
  await expect(popup.locator('header.read-band')).toBeVisible();
  await expect(popup.getByRole('button', { name: /좋아요/ })).toHaveCount(0);
  await expect(popup.locator('.read-strip .read-like-mark')).toHaveText('좋아요 0');
  await expect(
    popup.locator('.read-strip').getByRole('button', { name: '참고 영상' }),
  ).toBeVisible();
  await expect(popup.locator('.site-frame')).toHaveCount(0);
  // No footer in the window (user request 2026-12-15).
  await expect(popup.getByRole('contentinfo')).toHaveCount(0);
  await expectFits(popup, 480, 'the popup window');
  await shot(popup, 'popup-480');
  await popup.close();

  await page.getByRole('button', { name: '복제해서 쓰기' }).click();
  // It asks first (direction.md 5.10 "Confirm before duplicating").
  const ask = page.getByRole('dialog', { name: '택틱을 복제할까요?' });
  await expect(ask.getByRole('button', { name: '취소' })).toBeFocused();
  await ask.getByRole('button', { name: '복제', exact: true }).click();
  await expect(page).toHaveURL(/\/tactics\/[A-Za-z0-9_-]+\/edit$/);
  await expect(titleBox(page)).toHaveValue('원본 택틱');
  const fork = new URL(page.url()).pathname.split('/')[2];
  expect(fork).not.toBe(original);

  await openTactic(page, fork);
  await expect(page.getByText('비공개 택틱입니다. 나만 볼 수 있습니다.')).toBeVisible();
  const line = page.locator('.read-fork');
  await expect(line).toHaveText('복제한 택틱입니다. 원본: 원본 택틱');
  await expect(line.getByRole('link', { name: '원본 택틱' })).toHaveAttribute(
    'href',
    readPath(original),
  );
  // One row of tools: 공유 설정, the fork, the popup; no label (5.10c, 29.7).
  await expect(page.getByText('내가 쓴 택틱')).toHaveCount(0);
  await expect(page.locator('.read-actions-row').locator('a, button')).toHaveText([
    '편집',
    '공유 설정',
    '복제해서 쓰기',
    /^팝업 창으로 보기/,
  ]);
  // The author's 편집: the row's first plate, 44px high, to the editor (5.10c "One tone for the row").
  const edit = page.locator('.read-actions-row').getByRole('link', { name: '편집', exact: true });
  await expect(edit).toHaveClass(/(^| )ig-sub( |$)/);
  await expect(edit).toHaveAttribute('href', `/tactics/${fork}/edit`);
  expect((await edit.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  const popupButton = page.getByRole('button', { name: /^팝업 창으로 보기/ });
  expect((await popupButton.boundingBox())?.height).toBeGreaterThanOrEqual(44);
});

test('the video player comes only after the press, and nothing goes to YouTube before', async ({
  page,
  context,
}) => {
  const seen = await watchYouTube(page);
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, { title: '영상 택틱', videoUrl: VIDEO });
  await openTactic(page, publicId);
  await page.waitForLoadState('networkidle');

  await expect(page.locator('iframe')).toHaveCount(0);
  expect(seen, 'requests to YouTube before the press').toEqual([]);

  const play = page.getByRole('button', { name: '참고 영상' });
  await expect(play).toHaveAttribute('aria-expanded', 'false');
  await play.click();
  const frame = page.locator('iframe[title="참고 영상"]');
  await expect(frame).toBeVisible();
  await expect(frame).toHaveAttribute('src', PLAYER);
  await expect(frame).toBeFocused();
  await expect(play).toHaveAttribute('aria-expanded', 'true');
  await expect.poll(() => seen).toEqual([PLAYER]);

  await page.getByRole('button', { name: '영상 닫기' }).click();
  await expect(frame).toHaveCount(0);
  await expect(play).toBeFocused();
  await expect(play).toHaveAttribute('aria-expanded', 'false');
});

test('a hidden tactic cannot be forked, and says why', async ({ page, context }) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, { title: '숨긴 택틱' });
  await withDatabase(async (db) => {
    await db.query(`update ${table('tactics')} set hidden_at = now() where public_id = $1`, [
      publicId,
    ]);
  });
  await openTactic(page, publicId);
  // The notice goes above the head band (5.10c).
  const notice = page.locator('.read-notice').filter({ hasText: '관리자가' });
  await expect(notice).toHaveText('관리자가 숨긴 택틱입니다. 다른 사람에게는 보이지 않습니다.');
  expect(
    await notice.evaluate((element) => {
      const band = document.querySelector('header.read-band');
      return (
        band !== null &&
        !!(element.compareDocumentPosition(band) & Node.DOCUMENT_POSITION_FOLLOWING)
      );
    }),
  ).toBe(true);

  const fork = page.getByRole('button', { name: '복제해서 쓰기' });
  await expect(fork).toHaveAttribute('aria-disabled', 'true');
  await expect(fork).toHaveClass(/(^| )ig-sub( |$)/);
  // Off, its plate is the family's dashed edge (direction.md 5.2).
  expect(await fork.evaluate((button) => getComputedStyle(button, '::before').outlineStyle)).toBe(
    'dashed',
  );
  await expect(fork).toHaveAccessibleDescription('숨긴 택틱은 복제할 수 없습니다.');
  // Playwright waits for an aria-disabled button to turn on; the press is forced to see it do nothing.
  await fork.click({ force: true });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(readPath(publicId));
});

for (const theme of ['light', 'dark'] as const) {
  test(`the row, the share window and the player fit (${theme})`, async ({ page, context }) => {
    await watchYouTube(page);
    if (theme === 'dark') await applyDarkTheme(page);
    await signUp(page, MEMBER_SUBJECT, '작성자');
    const original = await createTactic(context, page, { title: '원본 택틱' });
    await setVisibility(context, page, original, 'link');
    const publicId = await createTactic(context, page, { title: '폭을 볼 택틱', videoUrl: VIDEO });
    await withDatabase(async (db) => {
      const ids = await db.query<{ id: number }>(
        `select id from ${table('tactics')} where public_id = $1`,
        [original],
      );
      await db.query(
        `update ${table('tactics')} set is_fork = true, forked_from_id = $1 where public_id = $2`,
        [ids.rows[0].id, publicId],
      );
    });
    await openTactic(page, publicId);
    await expect(page.locator('.read-fork')).toHaveText('복제한 택틱입니다. 원본: 원본 택틱');
    await likeButton(page).click();
    await expect(likeButton(page)).toHaveAccessibleName('좋아요, 1 개');

    for (const width of [1280, 1024, 390]) await expectFits(page, width, `read screen (${theme})`);
    await page.setViewportSize({ width: 390, height: 844 });
    await shot(page, `read-row-390-${theme}`);

    await page.getByRole('button', { name: '참고 영상' }).click();
    await expect(page.locator('iframe[title="참고 영상"]')).toBeVisible();
    for (const width of [1280, 1024, 390]) await expectFits(page, width, `player (${theme})`);
    await page.setViewportSize({ width: 1280, height: 800 });
    await shot(page, `read-player-1280-${theme}`);
    await page.getByRole('button', { name: '영상 닫기' }).click();

    await page.getByRole('button', { name: '공유' }).click();
    const dialog = page.getByRole('dialog', { name: '공유 설정' });
    await expect(dialog.getByRole('radio', { name: '비공개 지금' })).toBeChecked();
    for (const width of [1280, 1024, 390]) await expectFits(page, width, `share (${theme})`);
    await page.setViewportSize({ width: 390, height: 844 });
    await shot(page, `share-390-${theme}`);
  });
}

test("the author's row stays on one line on a phone (5.10c)", async ({ page, context }) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  await openTactic(page, await createTactic(context, page, { title: '한 줄 택틱' }));
  const popup = page.getByRole('button', { name: '팝업 창으로 보기' });
  for (const width of [320, 390, 480, 512]) {
    await page.setViewportSize({ width, height: 844 });
    if (width < 512) await expect(popup).toBeHidden();
    else await expect(popup).toBeVisible();
    const tops = await rowWords(page).evaluateAll((all) =>
      all.filter((each) => each.checkVisibility()).map((each) => each.getBoundingClientRect().top),
    );
    expect(tops, `the row at ${width}`).toHaveLength(width < 512 ? 3 : 4);
    expect(Math.max(...tops) - Math.min(...tops), `the row at ${width}`).toBeLessThanOrEqual(1);
    await expectFits(page, width, "the author's row");
  }
});

/** The row's buttons and links, by their visible words. */
const rowWords = (page: Page) => page.locator('.read-actions-row').locator('a, button');

test('the head and the row for the author, a member and a visitor (5.10c)', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const full = await createTactic(context, page, {
    title: '점수와 영상',
    score: '39528000',
    document: {
      schemaVersion: 2,
      parties: [{ ...SMALL_DOCUMENT.parties[0], clearTime: '03:12.345' }],
    },
    videoUrl: VIDEO,
  });
  const bare = await createTactic(context, page, { title: '점수도 영상도 없음' });
  for (const publicId of [full, bare]) await setVisibility(context, page, publicId, 'link');

  // The author: the strip holds the score, the like and the video; 편집, 공유 설정, the fork and the
  // popup are in the row.
  await openTactic(page, full);
  const strip = page.locator('header.read-band .read-strip');
  await expect(strip.locator('.read-score')).toHaveText('점수 39,528,000');
  await expect(strip.getByRole('button', { name: '좋아요, 0 개' })).toBeVisible();
  await expect(strip.getByRole('button', { name: '참고 영상' })).toBeVisible();
  await expect(page.locator('.read-head')).not.toContainText('03:12.345');
  await expect(page.locator('.party-panel:not([hidden]) .read-clear-time')).toHaveText(
    '점수 39,528,000 클리어 타임 03:12.345',
  );
  await expect(rowWords(page)).toHaveText([
    '편집',
    '공유 설정',
    '복제해서 쓰기',
    /^팝업 창으로 보기/,
  ]);
  await expect(strip.locator('a, button')).toHaveText(['0', '참고 영상']);
  // Without a score and a video the author has no strip either: the like ends line 3.
  await openTactic(page, bare);
  await expect(page.locator('.read-strip')).toHaveCount(0);
  await expect(
    page
      .locator('.read-band .ig-meta .read-like-end')
      .getByRole('button', { name: '좋아요, 0 개' }),
  ).toBeVisible();
  await expect(page.locator('.read-clear-time')).toHaveCount(0);

  // A member: the quiet fork, the popup and 신고 last (59.1), and no 편집.
  await logOut(page);
  await signUp(page, READER_SUBJECT, '다른회원');
  await openTactic(page, full);
  await expect(rowWords(page)).toHaveText(['복제해서 쓰기', /^팝업 창으로 보기/, '신고']);
  await expect(page.locator('.read-strip .read-score')).toHaveText('점수 39,528,000');
  await expect(page.getByRole('link', { name: '편집', exact: true })).toHaveCount(0);
  // No strip without a score and a video: the like ends line 3.
  await openTactic(page, bare);
  await expect(page.locator('.read-strip')).toHaveCount(0);
  await expect(
    page
      .locator('.read-band .ig-meta .read-like-end')
      .getByRole('button', { name: '좋아요, 0 개' }),
  ).toBeVisible();

  // A visitor: the same row, 신고 included (it asks for a login), and strip; the like opens the login popup.
  await logOut(page);
  await openTactic(page, bare);
  await expect(rowWords(page)).toHaveText(['복제해서 쓰기', /^팝업 창으로 보기/, '신고']);
  await expect(page.locator('.read-strip')).toHaveCount(0);
  await likeButton(page).click();
  await expect(page.getByRole('dialog', { name: '로그인' })).toBeVisible();
});

// direction.md 29.7: the delete left the editor for the word 「삭제」 at the very end of the read
// screen, author only, not in the popup; its dialog is 32rem with "취소" first.
test('the author deletes the tactic from the end of the read screen', async ({ page, context }) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, { title: '지울 택틱' });

  // Not in the popup, and the popup's head has no 편집.
  await page.goto(`${readPath(publicId)}/popup`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('지울 택틱');
  await expect(page.getByRole('button', { name: '택틱 삭제' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: '편집', exact: true })).toHaveCount(0);

  await page.setViewportSize({ width: 1280, height: 800 });
  await openTactic(page, publicId);
  const remove = page.getByRole('button', { name: '택틱 삭제' });
  await expect(remove).toHaveText('삭제');
  const section = page.locator('.read-delete');
  // The page's last part, after a 1px rule, like 내 정보's 탈퇴.
  expect(
    await section.evaluate((element) => ({
      last: element.nextElementSibling === null,
      rule: getComputedStyle(element).borderTopWidth,
      afterView: !!(
        (document.querySelector('.tactic-view')?.compareDocumentPosition(element) ?? 0) &
        Node.DOCUMENT_POSITION_FOLLOWING
      ),
    })),
  ).toEqual({ last: true, rule: '1px', afterView: true });
  // Firefox gives 43.9999.
  expect((await remove.boundingBox())?.height).toBeGreaterThanOrEqual(43.99);

  await remove.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: '택틱을 삭제할까요?' });
  await expect(dialog.getByRole('button', { name: '취소' })).toBeFocused();
  await expect(dialog.getByText('지울 택틱', { exact: true })).toHaveCSS('font-weight', '700');
  await expect(dialog).toContainText(
    '삭제하면 내 택틱에서 사라지고 링크로도 볼 수 없습니다. 되돌릴 수 없습니다.',
  );
  const width = await dialog.evaluate(
    (element) =>
      element.getBoundingClientRect().width /
      Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
  );
  expect(width).toBeCloseTo(32, 1);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(remove).toBeFocused();

  await remove.click();
  await dialog.getByRole('button', { name: '삭제', exact: true }).click();
  await expect(page).toHaveURL('/me/tactics');
  await expect(page.locator('.toast', { hasText: '택틱을 삭제했습니다.' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: '내 택틱' })).toBeFocused();
  await page.goto(readPath(publicId));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('없거나 볼 수 없는 택틱입니다');
});

// direction.md 5.10c: below 40rem the like and "▶ 참고 영상" sit side by side on the strip; the
// video does not jump to the strip's right end (the phone, and the 520px popup window).
test('below 40rem the video button sits right after the like', async ({ page }) => {
  await watchYouTube(page);
  const cases = [
    { path: readPath(READ_EXAMPLE_ID), width: 390, like: '.read-strip .read-like' },
    { path: `${readPath(READ_EXAMPLE_ID)}/popup`, width: 520, like: '.read-strip .read-like-mark' },
  ];
  for (const { path, width, like } of cases) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    // The font and the counts settle the row's line first; a box read before that is off by 2px.
    await page.evaluate(() => document.fonts.ready);
    const likeBox = await settledBox(page.locator(like));
    const playBox = await settledBox(
      page.locator('.read-strip').getByRole('button', { name: '참고 영상' }),
    );
    const gap = playBox.x - (likeBox.x + likeBox.width);
    expect(gap, `the gap after the like at ${width}`).toBeGreaterThanOrEqual(0);
    expect(gap, `the gap after the like at ${width}`).toBeLessThanOrEqual(16);
    expect(
      Math.abs(playBox.y + playBox.height / 2 - (likeBox.y + likeBox.height / 2)),
    ).toBeLessThan(2);
  }
});

// Forced colours: liked and not liked stay apart in the popup's mark by shape, not colour alone. The
// drawn heart is CanvasText, filled or an outline; the game's picture gives way to it.
for (const [scheme, ink] of [
  ['light', 'rgb(0, 0, 0)'],
  ['dark', 'rgb(255, 255, 255)'],
] as const)
  for (const [kind, picture] of [
    ['drawn', null],
    // The run uploads no game heart; the test serves a made-up one.
    ['game', '/images/ui/sprite/test-heart.png'],
  ] as const)
    for (const liked of [true, false])
      test(`in forced ${scheme} the popup's ${kind} heart, liked ${liked}`, async ({
        page,
        browserName,
      }) => {
        test.skip(browserName !== 'chromium', 'only Chromium paints forced colours');
        await page.route('**/api/v1/icons', async (route) => {
          const icons = await (await route.fetch()).json();
          await route.fulfill({ json: { ...icons, common: { undo: null, heart: picture } } });
        });
        await page.route('**/images/ui/sprite/test-heart.png', (route) =>
          route.fulfill({
            contentType: 'image/svg+xml',
            body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><path d="M16 29 3 14a7 7 0 0 1 13-7 7 7 0 0 1 13 7z" fill="#e2457a"/></svg>',
          }),
        );
        await page.route(`**/api/v1/tactics/${READ_EXAMPLE_ID}`, async (route) => {
          const tactic = await (await route.fetch()).json();
          await route.fulfill({ json: { ...tactic, liked, likeCount: liked ? 1 : 0 } });
        });
        await page.emulateMedia({ forcedColors: 'active', colorScheme: scheme });
        await page.goto(`${readPath(READ_EXAMPLE_ID)}/popup`);
        const mark = page.locator('.read-strip .read-like-mark');
        // The game picture, once the icons are in, is there but not shown.
        if (picture) {
          await expect(mark.locator('.like-heart')).toHaveCount(1);
          await expect(mark.locator('.like-heart')).toBeHidden();
        }
        const heart = mark.locator('.react-icon');
        await expect(heart).toBeVisible();
        // The band alone: a full-page shot paints without the forced colours.
        const folder = process.env.SR_SHOTS;
        const state = liked ? 'liked' : 'not-liked';
        if (folder)
          await page.locator('.read-band').screenshot({
            path: join(folder, `popup-${kind}-${state}-heart-forced-${scheme}.png`),
          });
        await expect(heart).toHaveCSS('color', ink);
        await expect(heart.locator('path')).toHaveCSS('fill', liked ? ink : 'none');
      });

/** The player's link and 영상 닫기 on one line, neither past the bar (direction.md 5.10c). */
async function expectBarFits(page: Page, where: string) {
  const bar = await page.locator('.read-player .video-bar').evaluate((element) => {
    const [link, close] = [...element.children].map((each) => each.getBoundingClientRect());
    const own = element.getBoundingClientRect();
    return {
      lines: Math.abs(link.top - close.top),
      before: own.left - link.left,
      between: link.right - close.left,
      after: close.right - own.right,
    };
  });
  expect(bar.lines, `${where}: one line`).toBeLessThanOrEqual(1);
  for (const part of ['before', 'between', 'after'] as const) {
    expect(bar[part], `${where}: past the bar, ${part}`).toBeLessThanOrEqual(0.5);
  }
}

test('the player docks when scrolled away on a phone, keeps playing, and closes back to its button', async ({
  page,
}) => {
  const seen = await watchYouTube(page);
  const requested: string[] = [];
  page.on('request', (request) => {
    if (/youtube|youtu\.be|ytimg/.test(new URL(request.url()).hostname)) {
      requested.push(request.url());
    }
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(readPath(READ_EXAMPLE_ID));
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForLoadState('load');
  expect(requested, 'requests to YouTube before the press').toEqual([]);
  expect(seen).toEqual([]);

  const play = page.locator('.read-strip').getByRole('button', { name: '참고 영상' });
  await play.click();
  const frame = page.locator('iframe[title="참고 영상"]');
  await expect(frame).toBeFocused();
  expect(requested.length, 'the player after the press').toBeGreaterThan(0);
  // The box is exactly its column's width (border-box), as wide as the band.
  const widths = await page.evaluate(() => ({
    box: document.querySelector('.video-box')?.getBoundingClientRect().width,
    band: document.querySelector('header.read-band')?.getBoundingClientRect().width,
  }));
  expect(widths.box).toBeCloseTo(widths.band ?? 0, 1);
  await frame.evaluate((element) => {
    element.dataset.kept = 'yes';
  });

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const player = page.locator('.read-player');
  await expect(player).toHaveClass('read-player is-mini is-dock');
  // The same iframe: never moved, so the video keeps playing.
  await expect(frame).toHaveAttribute('data-kept', 'yes');
  // Measured once its entry animation (a short slide) is over.
  await settled(player);
  const dock = await player.boundingBox();
  if (dock === null) throw new Error('no dock');
  expect(dock.width).toBeCloseTo(Math.min(370, (await pageWidth(page)) - 20), 0);
  expect(dock.x + dock.width).toBeCloseTo((await pageWidth(page)) - 12, 0);
  expect(dock.y + dock.height).toBeLessThanOrEqual(844 - 11);
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(player).toHaveClass('read-player is-mini is-dock');
    await expectBarFits(page, `the dock at ${width}`);
  }
  // The footer leaves room for the dock at its end, and the scroll padding does too.
  // The page measures it on the resize event, which WebKit may send after the resize has answered.
  const room = `${Math.round(dock.height) + 24}px`;
  await expect(page.locator('.site-footer')).toHaveCSS('padding-bottom', room);
  await expect(page.locator('html')).toHaveCSS('scroll-padding-bottom', room);
  // The footer can be scrolled clear of the dock.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const footer = await page.locator('.site-footer p').last().boundingBox();
  if (footer === null) throw new Error('no footer');
  expect(footer.y + footer.height).toBeLessThanOrEqual(dock.y);

  const before = await page.evaluate(() => window.scrollY);
  await player.getByRole('button', { name: '영상 닫기' }).click();
  await expect(frame).toHaveCount(0);
  await expect(play).toBeFocused();
  await expect(play).toHaveAttribute('aria-expanded', 'false');
  // The way back does not scroll the page to the button.
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(before / 2);
  await expect(page.locator('html')).not.toHaveClass(/has-video-dock/);
});

// YouTube's smallest player is 200 by 200 (direction.md 5.10c): in the body and in the mini player.
for (const width of [320, 360, 375, 390, 1280, 1920]) {
  test(`the player is at least 200 by 200 at ${width}px, in the body and mini`, async ({
    page,
  }) => {
    await watchYouTube(page);
    await page.setViewportSize({ width, height: width < 640 ? 844 : 500 });
    await page.goto(readPath(READ_EXAMPLE_ID));
    await page.locator('.read-strip').getByRole('button', { name: '참고 영상' }).click();
    const frame = page.locator('iframe[title="참고 영상"]');
    await expect(frame).toBeFocused();
    const player = page.locator('.read-player');

    const check = async (where: string) => {
      const size = await frame.boundingBox();
      if (size === null) throw new Error(`no iframe ${where}`);
      expect(size.width, `iframe width ${where}`).toBeGreaterThanOrEqual(199.99);
      expect(size.height, `iframe height ${where}`).toBeGreaterThanOrEqual(199.99);
      await expectBarFits(page, where);
      const heights = await player
        .locator('.video-bar > *')
        .evaluateAll((all) => all.map((each) => each.getBoundingClientRect().height));
      const sideways = await page.evaluate(() => {
        const y = window.scrollY;
        window.scrollTo(9999, y);
        return window.scrollX;
      });
      expect(sideways, `sideways scroll ${where}`).toBe(0);
      return { size, heights };
    };

    await check(`in the body at ${width}`);
    await page.evaluate(() => {
      const slot = document.querySelector('.read-player-slot');
      if (slot) window.scrollBy(0, slot.getBoundingClientRect().bottom + 50);
    });
    await expect(player).toHaveClass(/is-mini/);
    await settled(player);
    const mini = await check(`mini at ${width}`);
    for (const height of mini.heights) expect(height, 'a control').toBeCloseTo(44, 0);
    if (width >= 390) {
      // 14px of padding and border round the iframe; a classic scrollbar narrows the page.
      const box = Math.min(370, (await pageWidth(page)) - 20);
      expect(mini.size.width, 'mini iframe width').toBeCloseTo(box - 14, 0);
      expect(mini.size.height, 'mini iframe height').toBeCloseTo(200, 0);
    }
  });
}

test('at 390 the footer links stay clear of the taller dock, by scroll and by Tab', async ({
  page,
  browserName,
}) => {
  await watchYouTube(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(readPath(READ_EXAMPLE_ID));
  await page.locator('.read-strip').getByRole('button', { name: '참고 영상' }).click();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const player = page.locator('.read-player');
  await expect(player).toHaveClass('read-player is-mini is-dock');
  await settled(player);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const dock = await player.boundingBox();
  if (dock === null) throw new Error('no dock');
  expect(dock.height, 'the dock').toBeCloseTo(262, 0);
  const links = page.getByRole('contentinfo').getByRole('link');
  for (const link of await links.all()) {
    const box = await link.boundingBox();
    if (box === null) throw new Error('no footer link');
    expect(box.y + box.height, await link.innerText()).toBeLessThanOrEqual(dock.y);
  }

  // The focus one stop before a footer link, the link then put under the dock, and Tab.
  const link = links.filter({ hasText: '개인정보처리방침' });
  await link.evaluate(async (element) => {
    const stops = [
      ...document.querySelectorAll<HTMLElement>('a[href], button, [tabindex="0"]'),
    ].filter((each) => each.checkVisibility());
    stops[stops.indexOf(element as HTMLElement) - 1].focus({ preventScroll: true });
    // The page's own check of that focus (a frame later) is over before the link goes under.
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
    const top = element.getBoundingClientRect().bottom - window.innerHeight;
    window.scrollBy({ top, behavior: 'instant' });
  });
  const under = await link.boundingBox();
  expect((under?.y ?? 0) + (under?.height ?? 0), 'under the dock first').toBeGreaterThan(dock.y);
  // Playwright's WebKit does not Tab to links: there the link takes the focus directly, which
  // runs the page's own check as a Tab move does.
  if (browserName === 'webkit') await link.focus();
  else await page.keyboard.press('Tab');
  await expect(link).toBeFocused();
  await expect
    .poll(async () => {
      const box = await link.boundingBox();
      return (box?.y ?? 0) + (box?.height ?? 0);
    })
    .toBeLessThanOrEqual(dock.y + 1);
});

// The side mode needs room past the whole content, cards included (33.2): at 1280 the cards take
// the frame, so the player docks; at 2800 it stands in the margin past the cards.
test('beside a wide page the mini player sits in the margin and covers nothing', async ({
  page,
}) => {
  await watchYouTube(page);
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto(readPath(READ_EXAMPLE_ID));
  await page.locator('.read-strip').getByRole('button', { name: '참고 영상' }).click();
  const player = page.locator('.read-player');
  const cards = page.locator('.party-panel:not([hidden]) .step-list');
  /** The player, which is fixed, never over the cards' column, wherever the page scrolls. */
  const clearOfCards = async () => {
    const box = await player.boundingBox();
    const column = await cards.boundingBox();
    if (box === null || column === null) throw new Error('not on the screen');
    expect(box.width).toBeCloseTo(370, 0);
    expect(box.x).toBeGreaterThanOrEqual(column.x + column.width + 16);
  };
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(player).toHaveClass(/is-mini/);
  if ((await player.getAttribute('class'))?.includes('is-side')) await clearOfCards();
  await expect(player).toHaveClass('read-player is-mini is-dock');
  await expectBarFits(page, 'the dock at 1280');

  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(player).not.toHaveClass(/is-mini/);
  await page.setViewportSize({ width: 2800, height: 600 });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(player).toHaveClass('read-player is-mini is-side');
  await clearOfCards();
  await expectBarFits(page, 'the side player');
  await expect(page.locator('html')).not.toHaveClass(/has-video-dock/);
});

// The dock's clearance is the footer's own bottom padding, so the page ends at the footer and the
// sidebar's ground runs to the page end: no blank band under the footer.
test('at 1280 the docked page ends at the footer and the sidebar reaches the page end', async ({
  page,
}) => {
  await watchYouTube(page);
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto(readPath(READ_EXAMPLE_ID));
  await page.locator('.read-strip').getByRole('button', { name: '참고 영상' }).click();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const player = page.locator('.read-player');
  await expect(player).toHaveClass('read-player is-mini is-dock');
  await settled(player);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const ends = await page.evaluate(() => {
    const footer = document.querySelector('.site-footer')?.getBoundingClientRect();
    const side = document.querySelector('.frame-side')?.getBoundingClientRect();
    const text = document.querySelector('.site-footer p:last-of-type')?.getBoundingClientRect();
    const dock = document.querySelector('.read-player.is-dock')?.getBoundingClientRect();
    return {
      footer: (footer?.bottom ?? 0) + window.scrollY,
      side: (side?.bottom ?? 0) + window.scrollY,
      text: text?.bottom ?? 0,
      dock: dock?.top ?? 0,
      page: document.documentElement.scrollHeight,
    };
  });
  expect(Math.abs(ends.footer - ends.page), 'footer bottom to page end').toBeLessThanOrEqual(1);
  expect(Math.abs(ends.side - ends.page), 'sidebar bottom to page end').toBeLessThanOrEqual(1);
  expect(ends.text, 'the footer text is above the dock').toBeLessThanOrEqual(ends.dock);
});

/** Waits for the element's animations (the mini player's entry) to end. */
async function settled(element: Locator) {
  await element.evaluate((node) =>
    Promise.all(node.getAnimations().map((animation) => animation.finished)),
  );
}

// WCAG 2.4.11: while docked, the scroll padding keeps a focused element above the dock. Safari does
// not honour it for the focus, so the page scrolls such an element clear itself.
test('a Tab move never leaves the focus under the dock', async ({ page }) => {
  await watchYouTube(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(readPath(READ_EXAMPLE_ID));
  await page.locator('.read-strip').getByRole('button', { name: '참고 영상' }).click();
  const tab = page.getByRole('tab').first();
  await tab.evaluate((element) => element.scrollIntoView({ block: 'start' }));
  const player = page.locator('.read-player');
  await expect(player).toHaveClass('read-player is-mini is-dock');
  await settled(player);
  await tab.focus();
  let cards = 0;
  for (let step = 0; step < 14; step++) {
    await page.keyboard.press('Tab');
    const where = await page.evaluate(async () => {
      // Measured as the visitor sees it: after the browser's own scroll and the page's.
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const focused = document.activeElement;
      const dock = document.querySelector('.read-player.is-dock');
      // The body: the focus has left the page for the browser's own controls.
      if (!focused || focused === document.body || !dock || dock.contains(focused)) return null;
      return {
        what: `${focused.tagName}.${focused.className} ${focused.textContent?.slice(0, 30)}`,
        height: focused.getBoundingClientRect().height,
        card: focused.classList.contains('card-toggle'),
        bottom: focused.getBoundingClientRect().bottom,
        top: dock.getBoundingClientRect().top,
      };
    });
    if (where === null) continue;
    if (where.card) cards++;
    expect(
      where.bottom,
      `focus stop ${step}: ${where.what} (${where.height}px)`,
    ).toBeLessThanOrEqual(where.top + 1);
  }
  expect(cards, 'the step cards were passed').toBeGreaterThan(0);
});

// The share window is above the dock (the top layer): a focus in it is never covered, so the page
// behind it is never scrolled for it.
test('a Tab move in the share window leaves the page behind it where it is', async ({
  page,
  context,
}) => {
  await watchYouTube(page);
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, { title: '영상 택틱', videoUrl: VIDEO });
  await page.setViewportSize({ width: 390, height: 600 });
  await openTactic(page, publicId);
  await page.locator('.read-strip').getByRole('button', { name: '참고 영상' }).click();
  await page.evaluate(() => {
    const slot = document.querySelector('.read-player-slot');
    if (slot) window.scrollBy(0, slot.getBoundingClientRect().bottom + 50);
  });
  const player = page.locator('.read-player');
  await expect(player).toHaveClass('read-player is-mini is-dock');
  await settled(player);
  const before = await page.evaluate(() => window.scrollY);
  // Pressed where it is, above the view: a click would scroll to it and bring the player back.
  await page
    .locator('.read-actions-row')
    .getByRole('button', { name: '공유' })
    .evaluate((button: HTMLElement) => button.click());
  const dialog = page.getByRole('dialog', { name: '공유 설정' });
  await expect(dialog).toBeVisible();
  const dock = await player.boundingBox();
  if (dock === null) throw new Error('no dock');
  // Room to scroll down, so a scroll for a stop would show.
  expect(
    await page.evaluate(
      () => document.documentElement.scrollHeight - window.innerHeight - window.scrollY,
    ),
  ).toBeGreaterThan(50);
  let lowStops = 0;
  for (let step = 0; step < 6; step++) {
    await page.keyboard.press('Tab');
    const where = await page.evaluate(async () => {
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const box = document.activeElement?.getBoundingClientRect();
      return { bottom: box?.bottom ?? 0, right: box?.right ?? 0, scrollY: window.scrollY };
    });
    // Across the dock both ways: only the dialog guard keeps the page still.
    if (where.bottom > dock.y && where.right > dock.x) lowStops++;
    expect(where.scrollY, `Tab ${step}`).toBe(before);
  }
  expect(lowStops, 'a stop in the window across the dock').toBeGreaterThan(0);
});

// Closing from the dock removes the player's place above the view. Chromium and Firefox hold the
// content by scroll anchoring; Safari has none, so the page makes up for it, and only for what moved.
for (const width of [1024, 390]) {
  test(`closing the dock at ${width}px leaves the content on the screen where it was`, async ({
    page,
  }) => {
    await watchYouTube(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(readPath(READ_EXAMPLE_ID));
    await page.locator('.read-strip').getByRole('button', { name: '참고 영상' }).click();
    const tab = page.getByRole('tab').first();
    // The player's place 100px above the view.
    await page.evaluate(() => {
      const slot = document.querySelector('.read-player-slot');
      if (slot) window.scrollBy(0, slot.getBoundingClientRect().bottom + 100);
    });
    const player = page.locator('.read-player');
    await expect(player).toHaveClass('read-player is-mini is-dock');
    await settled(player);
    const before = await tab.evaluate((element) => element.getBoundingClientRect().top);

    await player.getByRole('button', { name: '영상 닫기' }).click();
    await expect(page.locator('iframe[title="참고 영상"]')).toHaveCount(0);
    const after = await tab.evaluate(async (element) => {
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      return element.getBoundingClientRect().top;
    });
    expect(Math.abs(after - before), `the tab moved from ${before} to ${after}`).toBeLessThan(2);
  });
}

// A jump to the end with the player still in the body docks it after the scroll: the page then
// scrolls by the dock's room, so the footer's last line is not left under the dock.
for (const width of [390, 320, 1024]) {
  test(`a jump to the end at ${width}px leaves the footer clear of the dock`, async ({ page }) => {
    await watchYouTube(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(readPath(READ_EXAMPLE_ID));
    await page.locator('.read-strip').getByRole('button', { name: '참고 영상' }).click();
    await expect(page.locator('iframe[title="참고 영상"]')).toBeFocused();
    // The keys go to the page, not into the player.
    await page.getByRole('heading', { level: 1 }).focus();
    await page.keyboard.press('End');
    const player = page.locator('.read-player');
    await expect(player).toHaveClass('read-player is-mini is-dock');
    await settled(player);
    const dock = await player.boundingBox();
    if (dock === null) throw new Error('no dock');
    await expect
      .poll(async () => {
        // The footer's padding is the dock's room, so its box runs under the dock; its content
        // box (every line, the wrapped links too) does not.
        return page.getByRole('contentinfo').evaluate((footer) => {
          const box = footer.getBoundingClientRect();
          return box.bottom - Number.parseFloat(getComputedStyle(footer).paddingBottom);
        });
      })
      .toBeLessThanOrEqual(dock.y);
    for (const name of ['서비스 이용 약관', '개인정보처리방침']) {
      const link = await page.getByRole('contentinfo').getByRole('link', { name }).boundingBox();
      if (link === null) throw new Error(`no ${name}`);
      expect(link.y + link.height, name).toBeLessThanOrEqual(dock.y);
    }
  });
}

test('each party tab closes with its own clear time, the score on the last one (38.5)', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const [party] = SMALL_DOCUMENT.parties;
  // A student may stand in one party only: the second party has another striker.
  const second = {
    members: [{ slot: 'striker1', studentId: 10002, assist: false }],
    startSkills: [],
    startHp: { bars: 111, man: 1000 },
    steps: [],
  };
  const publicId = await createTactic(context, page, {
    title: '두 파티',
    score: '4010+',
    document: {
      schemaVersion: 2,
      parties: [
        { ...party, clearTime: '0:52.300' },
        { ...second, clearTime: '0:47.666' },
      ],
    },
  });
  await openTactic(page, publicId);
  // Each panel ends with it, right after its cards (user decision 2026-12-11).
  const line = page.locator('.party-panel:not([hidden]) .read-clear-time');
  const lines = {
    파티1: ['클리어 타임 0:52.300', '0:52.300'],
    파티2: ['점수 4010+ 클리어 타임 0:47.666', '0:47.666'],
  };
  for (const name of ['파티1', '파티2', '파티1'] as const) {
    await page.getByRole('tab', { name }).click();
    await expect(line).toHaveText(lines[name][0]);
    await expect(line).toBeVisible();
    await expect(line.locator('.closing-piece').last().locator('.num')).toHaveText(lines[name][1]);
  }
  // The popup draws it the same.
  await page.goto(`${readPath(publicId)}/popup`);
  await expect(page.locator('.party-panel:not([hidden]) .read-clear-time')).toHaveText(
    '클리어 타임 0:52.300',
  );
});

/** The tactic's like count as the database holds it. */
function likesOf(publicId: string): Promise<number> {
  return withDatabase(async (db) => {
    const result = await db.query<{ count: string }>(
      `select count(*) from ${table('tactic_likes')} l join ${table('tactics')} t
        on t.id = l.tactic_id where t.public_id = $1`,
      [publicId],
    );
    return Number(result.rows[0].count);
  });
}
