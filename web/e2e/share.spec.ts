import { join } from 'node:path';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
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
import { createTactic, expectFits, openEditor, titleBox } from './editor';
import { readPath } from './tactics';
import { applyDarkTheme } from './theme-attribute';

// Step 11's read screen in the browser (plan step 11, section 10, test 7; direction.md 5.10): the
// share window, the button row (fork, like, popup), the original of a fork, the popup
// window and the reference video's player. Each test saves its own tactics as its members, which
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
  const sidebar = page.locator('nav.sidebar');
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

  const share = page.getByRole('button', { name: '공유' });
  await share.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: '공유' });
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
    /^(링크를 복사했습니다\.|주소를 직접 복사해 주세요\.)$/,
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
  await likeButton(page).click();
  await expect(likeButton(page)).toHaveAttribute('aria-pressed', 'true');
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
  await expect(popup.getByRole('link', { name: /^읽기 화면에서 열기/ })).toHaveAttribute(
    'href',
    readPath(original),
  );
  await expect(popup.locator('.read-actions')).toHaveCount(0);
  await expect(popup.locator('.site-header')).toHaveCount(0);
  await expect(popup.getByRole('contentinfo').getByText(/비공식 팬 사이트입니다/)).toBeVisible();
  await expectFits(popup, 480, 'the popup window');
  await shot(popup, 'popup-480');
  await popup.close();

  await page.getByRole('button', { name: '복제해서 쓰기' }).click();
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
  await expect(page.getByText('내가 쓴 택틱')).toBeVisible();
  // The author's 편집: the white secondary button, 44px high, to the editor (direction.md 5.10).
  const edit = page.getByRole('link', { name: '편집', exact: true });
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

  const play = page.getByRole('button', { name: '여기서 재생' });
  await play.click();
  const frame = page.locator('iframe[title="참고 영상"]');
  await expect(frame).toBeVisible();
  await expect(frame).toHaveAttribute('src', PLAYER);
  await expect(frame).toBeFocused();
  await expect(play).toHaveCount(0);
  await expect.poll(() => seen).toEqual([PLAYER]);

  await page.getByRole('button', { name: '재생 창 닫기' }).click();
  await expect(frame).toHaveCount(0);
  await expect(page.getByRole('button', { name: '여기서 재생' })).toBeFocused();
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

  const fork = page.getByRole('button', { name: '복제해서 쓰기' });
  await expect(fork).toHaveAttribute('aria-disabled', 'true');
  await expect(fork).toHaveAccessibleDescription('숨긴 택틱은 복제할 수 없습니다.');
  // Playwright waits for an aria-disabled button to turn on; the press is forced to see it do nothing.
  await fork.click({ force: true });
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

    await page.getByRole('button', { name: '여기서 재생' }).click();
    await expect(page.locator('iframe[title="참고 영상"]')).toBeVisible();
    for (const width of [1280, 1024, 390]) await expectFits(page, width, `player (${theme})`);
    await page.setViewportSize({ width: 1280, height: 800 });
    await shot(page, `read-player-1280-${theme}`);
    await page.getByRole('button', { name: '재생 창 닫기' }).click();

    await page.getByRole('button', { name: '공유' }).click();
    const dialog = page.getByRole('dialog', { name: '공유' });
    await expect(dialog.getByRole('radio', { name: '비공개 지금' })).toBeChecked();
    for (const width of [1280, 1024, 390]) await expectFits(page, width, `share (${theme})`);
    await page.setViewportSize({ width: 390, height: 844 });
    await shot(page, `share-390-${theme}`);
  });
}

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
