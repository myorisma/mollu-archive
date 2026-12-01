import { type BrowserContext, expect, type Locator, type Page } from '@playwright/test';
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
 * Tells the fake provider who logs in next, then logs in from the login screen. The login start
 * must send the browser to the fake provider: a wrong setting would send it to Google's address
 * (which the browser cannot resolve here, playwright.config.ts).
 */
export async function logInWithGoogle(page: Page, subject: string): Promise<void> {
  const fake = fakeOidcUrl();
  const response = await fetch(`${fake}/control/next-subject`, {
    method: 'POST',
    body: subject,
  });
  expect(response.status, 'the fake provider took the subject').toBe(204);
  await page.goto('/login');
  // The request the redirect makes. WebKit gives no answer for the redirected request itself
  // when the redirect goes to another origin, so the next request is looked at.
  const toFake = page.waitForRequest((request) => request.url().startsWith(`${fake}/authorize?`), {
    timeout: 15_000,
  });
  await page.getByRole('link', { name: 'Google로 로그인' }).click();
  await toFake;
}

/** Fills in the sign-up form; the button stays off until the name and both checks are there. */
export async function fillSignUpForm(page: Page, name: string): Promise<void> {
  const button = page.getByRole('button', { name: '가입하기' });
  await expect(button).toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('textbox', { name: '표시 이름', exact: true }).fill(name);
  await page.getByRole('checkbox', { name: '이용약관과 개인정보처리방침에 동의합니다' }).check();
  await expect(button).toHaveAttribute('aria-disabled', 'true');
  await page.getByRole('checkbox', { name: '만 14세 이상입니다' }).check();
  await expect(button).toHaveAttribute('aria-disabled', 'false');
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

/** Fills in the sign-up form and signs up. */
export async function signUpOnScreen(page: Page, name: string): Promise<void> {
  await fillSignUpForm(page, name);
  await page.getByRole('button', { name: '가입하기' }).click();
  // A page load of the home screen, with the new login.
  await expect(page).toHaveURL('/');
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
  await logInWithGoogle(page, subject);
  await expect(page).toHaveURL('/signup');
  await signUpOnScreen(page, name);
}
