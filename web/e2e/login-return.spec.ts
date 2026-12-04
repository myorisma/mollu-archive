import { expect, type Page, test } from '@playwright/test';
import {
  MEMBER_SUBJECT,
  resetAccounts,
  setSignupOpen,
  signUp,
  table,
  withDatabase,
} from './accounts';
import { fakeOidcUrl } from './fake-oidc';

// Signing in from the home notice "로그인하면 볼 수 있는 페이지예요" returns to the member page
// the person tried to open (spec 7, 2026-12-04), with e2e/fake-oidc.ts in Google's place: for a
// guest, and for a member whose session ended.

const NAME = '돌아올선생';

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

/** Ends every session on the server: the browser keeps a cookie that no longer logs in. */
function endSessions(): Promise<void> {
  return withDatabase(async (db) => {
    await db.query(`delete from ${table('spring_session')}`);
  });
}

/**
 * Opens [path], which sends the visitor home with the notice, signs in from the notice's 로그인
 * as [subject] and expects to land on [path] as a member.
 */
async function signInFromNotice(page: Page, path: string, subject: string): Promise<void> {
  const response = await fetch(`${fakeOidcUrl()}/control/next-subject`, {
    method: 'POST',
    body: subject,
  });
  expect(response.status, 'the fake provider took the subject').toBe(204);

  await page.goto(path);
  await expect(page).toHaveURL('/');
  const notice = page.locator('.home-alert');
  await expect(notice).toContainText('로그인하면 볼 수 있는 페이지예요');
  await notice.getByRole('button', { name: '로그인' }).click();
  const dialog = page.getByRole('dialog', { name: '로그인' });
  await expect(dialog.getByRole('link', { name: 'Google 계정으로 계속하기' })).toHaveAttribute(
    'href',
    `/oauth2/authorization/google?return=${encodeURIComponent(path)}`,
  );
  await dialog.getByRole('link', { name: 'Google 계정으로 계속하기' }).click();

  await expect(page).toHaveURL(path);
  await expect(page.locator('nav.sidebar').getByRole('button', { name: '로그아웃' })).toBeVisible();
  await expect(page.getByText('로그인하면 볼 수 있는 페이지예요')).toHaveCount(0);
}

test('a guest sent home from a member page signs in from the notice and is back on it', async ({
  page,
  context,
}) => {
  // An account to sign in to, then a guest again.
  await signUp(page, MEMBER_SUBJECT, NAME);
  await context.clearCookies();

  await signInFromNotice(page, '/me/tactics', MEMBER_SUBJECT);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('내 택틱');
});

test('a member whose session ended signs in from the notice and is back on the member page', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, NAME);
  await page.goto('/me');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('내 정보');
  await endSessions();

  await signInFromNotice(page, '/me', MEMBER_SUBJECT);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('내 정보');
});

test('after a refresh the notice is gone, and the sidebar login returns home', async ({ page }) => {
  await page.goto('/me/tactics');
  await expect(page.locator('.home-alert')).toBeVisible();
  await page.reload();

  await expect(page.locator('.home-alert')).toHaveCount(0);
  await page.locator('nav.sidebar').getByRole('button', { name: '로그인' }).click();
  await expect(
    page.getByRole('dialog', { name: '로그인' }).getByRole('link', { name: /Google/ }),
  ).toHaveAttribute('href', '/oauth2/authorization/google?return=%2F');
});
