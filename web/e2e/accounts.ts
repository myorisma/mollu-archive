import {
  type BrowserContext,
  expect,
  type Locator,
  type Page,
  type Request,
} from '@playwright/test';
import type pg from 'pg';
import { E2E_ADMIN_SUBJECT, fakeOidcUrl } from './fake-oidc';
import { connectTestDatabase, e2eSchema, quoted } from './test-database';

// Accounts for the browser tests: the fake provider's subjects, the database work around them, and
// the login and sign-up steps on the screens. e2e/account.spec.ts tests the account screens with
// these; e2e/screens.spec.ts uses them to reach a member's screens for its screenshots.
//
// The subjects are the fake's (e2e/fake-oidc.ts): the admin's is the JAR's ADMIN_SUBJECT, the
// others are nobody's.

export const CLOSED_SUBJECT = 'e2e-closed-visitor';
export const MEMBER_SUBJECT = 'e2e-member';
/** A member who is not the author of the tactic at hand (e2e/read.spec.ts). */
export const READER_SUBJECT = 'e2e-reader';
export const TEST_SUBJECTS = [E2E_ADMIN_SUBJECT, CLOSED_SUBJECT, MEMBER_SUBJECT, READER_SUBJECT];

/**
 * A display name of the longest kind: 16 letters (DISPLAY_NAME_MAX_LENGTH in src/displayName.ts)
 * and no space to wrap at, for the account menu's worst case (plan 9.4).
 */
export const LONG_NAME = `${'긴이름'.repeat(5)}끝`;

export async function withDatabase<T>(work: (db: pg.Client) => Promise<T>): Promise<T> {
  const db = await connectTestDatabase();
  try {
    return await work(db);
  } finally {
    await db.end();
  }
}

/** A table of this run's schema. */
export function table(name: string): string {
  return `${quoted(e2eSchema())}.${quoted(name)}`;
}

/** What the admin screen of step 14 will do; the SQL of the README until then. */
export function setSignupOpen(open: boolean): Promise<void> {
  return withDatabase(async (db) => {
    const result = await db.query(
      `update ${table('app_settings')} set signup_open = $1, updated_at = now() where id = 1`,
      [open],
    );
    expect(result.rowCount, 'the app_settings row (id 1)').toBe(1);
  });
}

/**
 * No session at all (their attributes go with them) and no account of the test subjects. One
 * worker, one test at a time: no other test's browser uses a session meanwhile.
 */
export function resetAccounts(): Promise<void> {
  return withDatabase(async (db) => {
    await db.query(`delete from ${table('spring_session')}`);
    // Their user_identities rows go with them.
    await db.query(
      `delete from ${table('users')} where id in
        (select user_id from ${table('user_identities')}
          where provider = 'google' and subject = any($1::text[]))`,
      [TEST_SUBJECTS],
    );
  });
}

/**
 * Opens the login popup from the account place (direction.md 31.1, 31.2, 31.3, 5.10a): the sidebar
 * foot's 로그인, the rail's door, or the drawer's 로그인 on a narrow screen.
 */
export async function openLoginPopup(page: Page): Promise<Locator> {
  const inSidebar = page
    .locator('.frame-side')
    .getByRole('button', { name: '로그인', exact: true });
  const menu = page.locator('.frame-bar').getByRole('button', { name: '메뉴' });
  // The foot draws nothing while the account loads: wait for one of the places.
  await expect(inSidebar.or(menu).first()).toBeVisible();
  if (await inSidebar.isVisible()) await inSidebar.click();
  else {
    await menu.click();
    await page
      .getByRole('dialog', { name: '메뉴' })
      .getByRole('button', { name: '로그인', exact: true })
      .click();
  }
  const dialog = page.getByRole('dialog', { name: '로그인' });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** The popup's step 2 of a first login (direction.md 5.10a). */
export function signupDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: '가입' });
}

/**
 * Tells the fake provider who logs in next, then logs in from the login popup on [from], the page
 * the login comes back to. The login start must send the browser to the fake provider: a wrong
 * setting would send it to Google's address (which the browser cannot resolve here,
 * playwright.config.ts).
 */
export async function logInWithGoogle(page: Page, subject: string, from = '/'): Promise<void> {
  const fake = fakeOidcUrl();
  const response = await fetch(`${fake}/control/next-subject`, {
    method: 'POST',
    body: subject,
  });
  expect(response.status, 'the fake provider took the subject').toBe(204);
  await page.goto(from);
  const dialog = await openLoginPopup(page);
  // The request the redirect makes. WebKit gives no answer for the redirected request itself
  // when the redirect goes to another origin, so the next request is looked at.
  const toFake = page.waitForRequest((request) => request.url().startsWith(`${fake}/authorize?`), {
    timeout: 15_000,
  });
  await dialog.getByRole('link', { name: 'Google 계정으로 계속하기' }).click();
  await toFake;
}

/** Fills in the popup's sign-up step: the name and both checks. The button is on throughout. */
export async function fillSignUpForm(page: Page, name: string): Promise<void> {
  const dialog = signupDialog(page);
  await dialog.getByRole('textbox', { name: '닉네임', exact: true }).fill(name);
  await dialog
    .getByRole('checkbox', { name: '이용약관에 동의하고, 개인정보 처리방침을 확인했습니다' })
    .check();
  await dialog.getByRole('checkbox', { name: '만 14세 이상입니다' }).check();
  await expect(dialog.getByRole('button', { name: '가입하기' })).not.toHaveAttribute(
    'aria-disabled',
  );
}

/** Moves the mouse onto [button] and holds it down there. */
export async function pressDown(page: Page, button: Locator): Promise<void> {
  // Mouse coordinates reach the page only inside the viewport.
  await button.scrollIntoViewIfNeeded();
  const box = await button.boundingBox();
  if (box === null) throw new Error('the button is not on the screen');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
}

/**
 * Lets the mouse go 8px above [button] instead, in the form's gap, so the press does nothing: the
 * click goes to an element that holds both, which does not act on it. [pressDown] scrolled the
 * button into view, so this point next to it is on the screen too.
 */
export async function letGoAway(page: Page, button: Locator): Promise<void> {
  const box = await button.boundingBox();
  if (box === null) throw new Error('the button is not on the screen');
  await page.mouse.move(box.x + box.width / 2, box.y - 8);
  await page.mouse.up();
}

/** Fills in the popup's sign-up step and signs up. */
export async function signUpOnScreen(page: Page, name: string, back = '/'): Promise<void> {
  await fillSignUpForm(page, name);
  await signupDialog(page).getByRole('button', { name: '가입하기' }).click();
  // A page load of the page the login started on, with the new login.
  await expect(signupDialog(page)).toHaveCount(0);
  await expect(page).toHaveURL(back);
}

/** The XSRF-TOKEN cookie as it is (the server compares the header with the raw cookie). */
export async function csrfToken(context: BrowserContext, page: Page): Promise<string> {
  const find = async () =>
    (await context.cookies()).find((cookie) => cookie.name === 'XSRF-TOKEN')?.value;
  let token = await find();
  if (token === undefined) {
    // Any answer sets it when the request had none; this GET is open and makes no session.
    await page.request.get('/api/v1/signup');
    token = await find();
  }
  if (token === undefined) throw new Error('no XSRF-TOKEN cookie');
  return token;
}

/** Logs in as [subject] with the fake provider and signs up on the screen (sign-up is open). */
export async function signUp(page: Page, subject: string, name: string): Promise<void> {
  // What the sign-up request did, for the error when the dialog does not come. The login window
  // asks once before the trip to the provider too: the pages loaded tell the two apart.
  const asked: string[] = [];
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) asked.push(`page ${new URL(frame.url()).pathname}`);
  });
  const sent = (request: Request) => request.url().endsWith('/api/v1/signup');
  page.on('request', (request) => sent(request) && asked.push('sent'));
  page.on('response', async (response) => {
    if (!sent(response.request())) return;
    // The answer's body (which login waits, whether sign-up is open) and whether the SESSION cookie
    // went with the request: a 200 with no login waiting is told apart from a cookie that was lost.
    const headers: Record<string, string> = await response
      .request()
      .allHeaders()
      .catch(() => ({}));
    const cookie = headers.cookie ?? '';
    const body = await response.text().catch(() => '?');
    asked.push(
      `${response.status()} (SESSION cookie sent: ${/(^|; )SESSION=/.test(cookie)}) ${body}`,
    );
  });
  page.on(
    'requestfailed',
    (request) => sent(request) && asked.push(`failed: ${request.failure()?.errorText}`),
  );
  await logInWithGoogle(page, subject);
  // Back on the page with ?login=signup, which the popup takes off the address at once.
  try {
    await expect(signupDialog(page)).toBeVisible();
  } catch (error) {
    // The page may be gone (the test's time ran out): the first error is the one to keep.
    const open = await page
      .locator('dialog[open]')
      .allInnerTexts()
      .catch(() => []);
    throw new Error(
      `no sign-up dialog at ${page.url()}; open dialogs: ${JSON.stringify(open)}; GET /api/v1/signup, by page: ${asked.join(', ')}`,
      { cause: error },
    );
  }
  await expect(page).toHaveURL('/');
  await signUpOnScreen(page, name);
}
