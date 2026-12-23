import { type BrowserContext, expect, type Locator, type Page, test } from '@playwright/test';
import {
  CLOSED_SUBJECT,
  fillSignUpForm,
  LONG_NAME,
  letGoAway,
  logInWithGoogle,
  MEMBER_SUBJECT,
  pressDown,
  resetAccounts,
  setSignupOpen,
  signUpOnScreen,
  signupDialog,
  table,
  withDatabase,
} from './accounts';
import {
  E2E_ADMIN_SUBJECT,
  FAKE_ACCESS_TOKEN,
  fakeOidcUrl,
  LEAK_EMAIL,
  LEAK_EMAIL_DOMAIN,
  LEAK_NAME,
} from './fake-oidc';
import { e2eSchema, quoted } from './test-database';

// The account screens against the real JAR, with e2e/fake-oidc.ts in Google's place (plan step 5,
// section 9 "브라우저 테스트"). The subjects are the fake's (e2e/accounts.ts): the admin's is the
// JAR's ADMIN_SUBJECT, the others are nobody's. Before each test the session table is emptied, the
// test subjects' accounts are removed and sign-up is closed (as V4 leaves it), so every test starts
// from the same place, a second run against the same schema included. Every test leaves sign-up
// closed again.

const ADMIN_NAME = '첫이름';
const NEW_ADMIN_NAME = '바뀐이름';
const MEMBER_NAME = '시험회원';

/**
 * What the fake provider sends on purpose, and the framework's types that would carry it (A4).
 * Keep in step with GoogleLoginTest.TABLE_NEEDLES on the server.
 */
const LEAK_NEEDLES = [
  LEAK_EMAIL,
  LEAK_EMAIL_DOMAIN,
  LEAK_NAME,
  FAKE_ACCESS_TOKEN,
  'OidcIdToken',
  'OAuth2AuthenticationToken',
  // The start of every JWT (`{"`).
  'eyJ',
  // The browser's address, which the framework's login keeps in its details.
  '127.0.0.1',
  '0:0:0:0:0:0:0:1',
];

function memberCount(): Promise<number> {
  return withDatabase(async (db) => {
    const result = await db.query<{ count: number }>(
      `select count(*)::int as count from ${table('users')}`,
    );
    return result.rows[0].count;
  });
}

function identityCount(subject: string): Promise<number> {
  return withDatabase(async (db) => {
    const result = await db.query<{ count: number }>(
      `select count(*)::int as count from ${table('user_identities')} where subject = $1`,
      [subject],
    );
    return result.rows[0].count;
  });
}

/**
 * The rows of the session table. A count could also drop by the session clean-up of an expired
 * row, so a test compares which rows are new (as the server tests do).
 */
function sessionRows(): Promise<Set<string>> {
  return withDatabase(async (db) => {
    const result = await db.query<{ primary_id: string }>(
      `select primary_id from ${table('spring_session')}`,
    );
    return new Set(result.rows.map((row) => row.primary_id));
  });
}

/** The session id in the browser's `SESSION` cookie (Base64 of the id), or null without one. */
async function sessionIdOf(context: BrowserContext): Promise<string | null> {
  const cookie = (await context.cookies()).find((c) => c.name === 'SESSION');
  return cookie ? Buffer.from(cookie.value, 'base64').toString('utf8') : null;
}

/** Whether the session table has a row with that session id. */
function sessionRowExists(sessionId: string): Promise<boolean> {
  return withDatabase(async (db) => {
    const result = await db.query<{ count: number }>(
      `select count(*)::int as count from ${table('spring_session')} where session_id = $1`,
      [sessionId],
    );
    return result.rows[0].count > 0;
  });
}

/**
 * "table.column: needle" for every needle in any text, JSON, array or bytea column of the run's
 * schema (A4). Text by `strpos`, bytea as UTF-8 bytes: the session attributes are serialized Java.
 */
function tableLeaks(): Promise<string[]> {
  return withDatabase(async (db) => {
    const columns = await db.query<{ table_name: string; column_name: string; data_type: string }>(
      `select table_name, column_name, data_type from information_schema.columns
        where table_schema = $1 and data_type in
          ('character varying', 'character', 'text', 'json', 'jsonb', 'ARRAY', 'bytea')
        order by table_name, column_name`,
      [e2eSchema()],
    );
    const found: string[] = [];
    for (const { table_name, column_name, data_type } of columns.rows) {
      const column = quoted(column_name);
      const contains =
        data_type === 'bytea'
          ? `position(convert_to(n, 'UTF8') in ${column}) > 0`
          : `strpos(cast(${column} as text), n) > 0`;
      const result = await db.query<{ n: string }>(
        `select n from unnest($1::text[]) as n
          where exists (select 1 from ${table(table_name)} where ${contains})`,
        [LEAK_NEEDLES],
      );
      for (const { n } of result.rows) found.push(`${table_name}.${column_name}: ${n}`);
    }
    return found;
  });
}

let leaksAtStart = new Set<string>();

/**
 * What tableLeaks finds that it did not find when the test started (as the server tests count).
 * A test that failed half-way may leave a needle behind; only the test that left it reports it.
 */
async function newTableLeaks(): Promise<string[]> {
  return (await tableLeaks()).filter((leak) => !leaksAtStart.has(leak));
}

/** The sidebar, whose foot holds the account place (direction.md 31.1). */
function accountMenu(page: Page) {
  return page.locator('.frame-side');
}

/** The name line of 내 정보's 명함 (direction.md 5.10b). */
function cardName(page: Page) {
  return page.locator('.namecard .namecard-name');
}

/** A social row of 내 정보's "연결된 계정" (direction.md 5.10b, 65.2). */
function linkedRow(page: Page, name: string) {
  return page.locator('.account-row', { has: page.locator('.account-name', { hasText: name }) });
}

/** The status of a GET made by the screen itself, with its cookies. */
function statusOf(page: Page, path: string): Promise<number> {
  return page.evaluate(async (url) => (await fetch(url)).status, path);
}

// The look of the account screens, as the JAR serves it (docs/design/direction.md). The browser
// opens them in light here; e2e/theme.spec.ts looks at both themes on the screens of a visitor.

/** What a person presses is this high or more, in CSS pixels (direction.md 4.6). */
const TARGET_HEIGHT = 44;

function heightOf(target: Locator): Promise<number> {
  return target.evaluate((element) => element.getBoundingClientRect().height);
}

/** The ::before of an in-game button: its plate (direction.md 5.2). */
function plateOf(button: Locator) {
  return button.evaluate((element) => {
    const style = getComputedStyle(element, '::before');
    return {
      background: style.backgroundColor,
      outline: style.outlineStyle,
      border: style.borderTopStyle,
    };
  });
}

/** The yellow plate of ig-final (direction.md 5.2). */
const FINAL_PLATE = 'rgb(253, 234, 75)';

/** What moves on a press (direction.md 4.7). */
function motionOf(button: Locator) {
  return button.evaluate((element) => {
    const style = getComputedStyle(element);
    return { transitionDuration: style.transitionDuration, transform: style.transform };
  });
}

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(false);
  leaksAtStart = new Set(await tableLeaks());
});

test.afterEach(async () => {
  await setSignupOpen(false);
  expect(await newTableLeaks(), 'found in a table').toEqual([]);
});

test('the admin signs up while sign-up is closed, renames, logs out and logs in again', async ({
  page,
  context,
  browserName,
}) => {
  const membersBefore = await memberCount();

  await test.step('the first login waits for sign-up, not logged in yet', async () => {
    await logInWithGoogle(page, E2E_ADMIN_SUBJECT);
    // Back where it started, with the popup's sign-up step; the flag is gone from the address.
    await expect(signupDialog(page)).toBeVisible();
    await expect(page).toHaveURL('/');
    await expect(accountMenu(page).getByRole('button', { name: '로그인' })).toBeVisible();
    expect(await statusOf(page, '/api/v1/me')).toBe(401);
    // The session now holds the waiting login: only the provider, the subject, the reason and
    // the time limit (A4).
    expect(await newTableLeaks(), 'found in a table').toEqual([]);
  });

  await test.step('sign-up logs in, and the menu shows the name', async () => {
    const dialog = signupDialog(page);
    const signUp = dialog.getByRole('button', { name: '가입하기' });
    // On before the name (direction.md 51.4): the final plate, and a press moves the focus to the
    // name, marked.
    await expect(signUp).not.toHaveAttribute('aria-disabled', 'true');
    expect((await plateOf(signUp)).background, 'the final plate').toBe(FINAL_PLATE);
    await signUp.click();
    const nameBox = dialog.getByRole('textbox', { name: '닉네임', exact: true });
    await expect(nameBox).toBeFocused();
    await expect(nameBox).toHaveAttribute('aria-invalid', 'true');
    // What is pressed here is 44px high or more (V14). The two links in the agreement's sentence
    // are the one exception, so the rows are measured, not the links.
    const checkRows = dialog.locator('label.check');
    await expect(checkRows).toHaveCount(2);
    const targets = [
      ['the display name', dialog.getByRole('textbox', { name: '닉네임', exact: true })],
      ['the agreement row', checkRows.nth(0)],
      ['the age row', checkRows.nth(1)],
      ['가입하기', signUp],
    ] as const;
    for (const [what, target] of targets) {
      expect(await heightOf(target), what).toBeGreaterThanOrEqual(TARGET_HEIGHT);
    }

    await fillSignUpForm(page, ADMIN_NAME);
    // On: the yellow final plate (direction.md 5.2 ig-final).
    const on = await plateOf(signUp);
    expect(on.background, 'the final plate').toBe(FINAL_PLATE);
    // Pressed, a game button steps 1px down at once, with no transition, so there is no motion to
    // ask less of (V15). Let go away from it, the press sends nothing.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await pressDown(page, signUp);
    await expect
      .poll(async () => (await motionOf(signUp)).transform)
      .toBe('matrix(1, 0, 0, 1, 0, 1)');
    expect((await motionOf(signUp)).transitionDuration).toBe('0s');
    await letGoAway(page, signUp);
    await page.emulateMedia({ reducedMotion: null });
    await expect(signupDialog(page)).toBeVisible();
    expect(on.outline, 'the final plate').toBe('none');

    // In forced colors the system draws: the plate gets a ButtonText edge, and the check boxes are
    // the browser's own again (V12; direction.md 5.2, 5.3, 7.3).
    await page.emulateMedia({ forcedColors: 'active' });
    expect((await plateOf(signUp)).border, 'the plate edge in forced colors').toBe('solid');
    await expect(
      dialog.getByRole('checkbox', {
        name: '이용약관에 동의하고, 개인정보 처리방침을 확인했습니다',
      }),
    ).toHaveCSS('appearance', 'auto');
    await expect(dialog.getByRole('checkbox', { name: '만 14세 이상입니다' })).toHaveCSS(
      'appearance',
      'auto',
    );
    await page.emulateMedia({ forcedColors: 'none' });
    expect((await plateOf(signUp)).border, 'no plate edge again').toBe('none');

    await signUp.click();
    await expect(signupDialog(page)).toHaveCount(0);
    await expect(page).toHaveURL('/');
    await expect(
      accountMenu(page).getByText(`${ADMIN_NAME} 선생님`, { exact: true }),
    ).toBeVisible();
    expect(await memberCount(), 'members after the sign-up').toBe(membersBefore + 1);
    expect(await identityCount(E2E_ADMIN_SUBJECT), 'logins of the admin subject').toBe(1);
  });

  await test.step('my info shows the Google login and the admin role', async () => {
    // My info is in the sidebar (direction.md 5.1a).
    await page
      .getByRole('navigation', { name: '사이트' })
      .getByRole('link', { name: '내 정보' })
      .click();
    await expect(page).toHaveURL('/me');
    await expect(cardName(page)).toHaveText(`${ADMIN_NAME} 선생님`);
    // No role on the 명함; the admin has the reason in place of 회원 탈퇴 (direction.md 5.10b).
    await expect(page.getByText('관리자 계정은 탈퇴할 수 없습니다.')).toBeVisible();
    await expect(linkedRow(page, 'Google')).toContainText('연결됨');
    expect(await statusOf(page, '/api/v1/admin/settings')).toBe(200);

    // What is pressed here is 44px high or more (V14).
    const targets = [
      ["the name's ✎", page.getByRole('button', { name: '닉네임 수정' })],
      ["the page's logout", page.getByRole('main').getByRole('button', { name: '로그아웃' })],
    ] as const;
    for (const [what, target] of targets) {
      expect(await heightOf(target), what).toBeGreaterThanOrEqual(TARGET_HEIGHT);
    }
  });

  await test.step('a new display name is sent with the CSRF header and stays (A3)', async () => {
    const patch = page.waitForRequest(
      (request) => request.method() === 'PATCH' && new URL(request.url()).pathname === '/api/v1/me',
    );
    // The ✎ swaps the name for the field, its text selected (direction.md 5.10b "Inline edit").
    await page.getByRole('button', { name: '닉네임 수정' }).click();
    const field = page.getByRole('textbox', { name: '닉네임' });
    await expect(field).toBeFocused();
    await field.fill(NEW_ADMIN_NAME);
    // A text action on the field's line, never off (direction.md 51.3, 51.4).
    const rename = page.getByRole('button', { name: '저장' });
    await expect(rename).toHaveClass('text-action');
    await expect(rename).not.toHaveAttribute('aria-disabled');
    expect(await heightOf(rename), '저장').toBeGreaterThanOrEqual(TARGET_HEIGHT);
    await expect(page.getByText('닉네임을 수정했습니다.')).toHaveCount(0);

    await rename.click();
    // The result is a toast at the top (direction.md 65.4); the pointer over it holds it.
    const done = page.locator('.toast', { hasText: '닉네임을 수정했습니다.' });
    await expect(page.getByRole('button', { name: '닉네임 수정' })).toBeFocused();
    await expect(done).toBeVisible();
    await done.hover();
    // It slides in from the top; for those who asked for less motion it only fades (V15).
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(done).toHaveCSS('animation-name', 'toast-fade');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(done).toHaveCSS('animation-name', 'toast-in');
    await page.emulateMedia({ reducedMotion: null });
    // Its check mark is a mask in the text's colour in forced colors, or it would take the system
    // background and vanish (V12; direction.md 65.4). WebKit has no forced-color-adjust to read.
    if (browserName !== 'webkit') {
      const doneMarkAdjust = () =>
        done
          .locator('.toast-mark')
          .evaluate((element) => getComputedStyle(element, '::before').forcedColorAdjust);
      await page.emulateMedia({ forcedColors: 'active' });
      expect(await doneMarkAdjust(), 'the check mark in forced colors').toBe('none');
      await page.emulateMedia({ forcedColors: 'none' });
      expect(await doneMarkAdjust(), 'the check mark again').not.toBe('none');
    }

    const token = (await context.cookies()).find((c) => c.name === 'XSRF-TOKEN')?.value;
    expect(token).toBeTruthy();
    expect(await (await patch).headerValue('x-xsrf-token')).toBe(token);
    await expect(cardName(page)).toHaveText(`${NEW_ADMIN_NAME} 선생님`);
    await expect(
      accountMenu(page).getByText(`${NEW_ADMIN_NAME} 선생님`, { exact: true }),
    ).toBeVisible();

    await page.reload();
    await expect(cardName(page)).toHaveText(`${NEW_ADMIN_NAME} 선생님`);
    await expect(
      accountMenu(page).getByText(`${NEW_ADMIN_NAME} 선생님`, { exact: true }),
    ).toBeVisible();
  });

  await test.step('logging out shows the login link again and ends the session', async () => {
    const sessionId = await sessionIdOf(context);
    if (sessionId === null) throw new Error('no SESSION cookie while logged in');
    expect(await sessionRowExists(sessionId), 'the session row while logged in').toBe(true);

    await accountMenu(page).getByRole('button', { name: '로그아웃' }).click();
    await expect(accountMenu(page).getByRole('button', { name: '로그인' })).toBeVisible();
    // A member's page goes home at logout, with no notice (spec 7).
    await expect(page).toHaveURL('/');
    await expect(page.getByText('로그인하면 볼 수 있는 페이지예요')).toHaveCount(0);
    expect(await statusOf(page, '/api/v1/me')).toBe(401);
    // The cookie is gone, and so is the row: looked up by the id, not by the cookie.
    expect(await sessionIdOf(context), 'the SESSION cookie after logging out').toBeNull();
    expect(await sessionRowExists(sessionId), 'the session row after logging out').toBe(false);
  });

  await test.step('a member logs in while sign-up is closed, straight to home', async () => {
    await logInWithGoogle(page, E2E_ADMIN_SUBJECT);
    await expect(page).toHaveURL('/');
    await expect(
      accountMenu(page).getByText(`${NEW_ADMIN_NAME} 선생님`, { exact: true }),
    ).toBeVisible();
    expect(await memberCount(), 'members after logging in again').toBe(membersBefore + 1);
  });
});

test('a first login while sign-up is closed only shows the notice and keeps nothing (A5)', async ({
  page,
}) => {
  const membersBefore = await memberCount();
  const rowsBefore = await sessionRows();

  await logInWithGoogle(page, CLOSED_SUBJECT);
  // The popup's step 2 shows the closed notice (spec 7), and the guest stays one.
  const closed = signupDialog(page);
  await expect(closed.getByText('지금은 가입을 받지 않아요.')).toBeVisible();
  await expect(page).toHaveURL('/');
  await closed.locator('.dialog-actions').getByRole('button', { name: '닫기' }).click();
  await expect(accountMenu(page).getByRole('button', { name: '로그인' })).toBeVisible();

  expect(await memberCount(), 'members after a closed login').toBe(membersBefore);
  expect(await identityCount(CLOSED_SUBJECT), 'logins of the closed subject').toBe(0);
  // No session is left, the one the login start made included.
  expect(
    [...(await sessionRows())].filter((id) => !rowsBefore.has(id)),
    'new spring_session rows after a closed login',
  ).toEqual([]);
});

test('with sign-up open someone else signs up as a member, without the admin api (A2)', async ({
  page,
}) => {
  await setSignupOpen(true);

  // The old sign-up page is gone: home, with the notice (spec 7).
  await page.goto('/signup');
  await expect(page).toHaveURL('/');
  await expect(page.getByText('없는 주소라 홈으로 왔어요')).toBeVisible();

  // The login comes back to the page it started on.
  await logInWithGoogle(page, MEMBER_SUBJECT, '/terms');
  await expect(signupDialog(page)).toBeVisible();
  await expect(page).toHaveURL('/terms');
  await expect(
    signupDialog(page).getByText('Google 계정으로 처음 오셨어요.', { exact: false }),
  ).toBeVisible();
  await signUpOnScreen(page, MEMBER_NAME, '/terms');
  await expect(accountMenu(page).getByText(`${MEMBER_NAME} 선생님`, { exact: true })).toBeVisible();

  await page.goto('/me');
  await expect(page.getByRole('main').getByRole('button', { name: '회원 탈퇴' })).toBeVisible();
  await expect(linkedRow(page, 'Google')).toContainText('연결됨');
  expect(await statusOf(page, '/api/v1/admin/settings')).toBe(403);
  expect(await identityCount(MEMBER_SUBJECT), 'logins of the member subject').toBe(1);
});

// Back from the provider the page asks the server once what to show (direction.md 5.10a).
for (const failure of ['a 500', 'a cut connection'] as const) {
  test(`a first login whose question ends in ${failure} is told so, and a retry reaches 가입`, async ({
    page,
  }) => {
    await setSignupOpen(true);
    let broken = true;
    await page.route('**/api/v1/signup', (route) => {
      if (!broken) return route.continue();
      if (failure === 'a cut connection') return route.abort('connectionreset');
      return route.fulfill({
        status: 500,
        contentType: 'application/problem+json',
        body: '{}',
      });
    });
    await logInWithGoogle(page, MEMBER_SUBJECT, '/terms');

    const login = page.getByRole('dialog', { name: '로그인' });
    await expect(login.getByRole('alert')).toHaveText('로그인하지 못했어요. 다시 시도해 주세요.');
    await expect(page).toHaveURL('/terms');
    await expect(signupDialog(page)).toHaveCount(0);

    broken = false;
    const taken = await fetch(`${fakeOidcUrl()}/control/next-subject`, {
      method: 'POST',
      body: MEMBER_SUBJECT,
    });
    expect(taken.status, 'the fake provider took the subject').toBe(204);
    await login.getByRole('link', { name: 'Google 계정으로 계속하기' }).click();
    await expect(signupDialog(page)).toBeVisible();
    await expect(page).toHaveURL('/terms');
  });
}

/** The page's width and the room it has: the page scrolls sideways when the first is larger. */
function widthsOf(page: Page) {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    pageWidth: document.documentElement.getBoundingClientRect().width,
  }));
}

// A phone at 320 CSS px (WCAG 1.4.10 reflow) with the longest name in the menu, where Korean
// without a space does not break (word-break: keep-all) unless the menu lets it (V11;
// direction.md 4.6, 5.1). e2e/theme.spec.ts looks at a visitor's screens at more widths.
test('a member with a 16-letter name fits a 320px wide screen', async ({ page }) => {
  expect([...LONG_NAME].length).toBe(16);
  await setSignupOpen(true);
  await logInWithGoogle(page, MEMBER_SUBJECT);
  await expect(signupDialog(page)).toBeVisible();
  await signUpOnScreen(page, LONG_NAME);

  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/');
  // The menu is in the drawer behind the menu button there (direction.md 31.3).
  await page.getByRole('banner').getByRole('button', { name: '메뉴' }).click();
  const drawer = page.getByRole('dialog', { name: '메뉴' });
  await expect(drawer.getByText(`${LONG_NAME} 선생님`, { exact: true })).toBeVisible();
  let widths = await widthsOf(page);
  expect(widths.scrollWidth, 'drawer').toBeLessThanOrEqual(widths.pageWidth);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('main').locator('.home-ongoing-head')).toBeVisible();
  widths = await widthsOf(page);
  expect(widths.scrollWidth, 'home').toBeLessThanOrEqual(widths.pageWidth);

  await page.goto('/me');
  await expect(cardName(page)).toHaveText(`${LONG_NAME} 선생님`);
  // The name fits its card at 320 too (direction.md 5.10b "Name fit"): e2e/account-name.spec.ts
  // measures every long name; here the field opened in its place, with another name as long.
  await page.getByRole('button', { name: '닉네임 수정' }).click();
  const otherLongName = '다른'.repeat(8);
  expect([...otherLongName].length).toBe(16);
  await page.getByRole('textbox', { name: '닉네임' }).fill(otherLongName);
  // 저장 and 취소 stay on the field's line, never off (direction.md 5.10b, 51.4).
  const send = page.getByRole('button', { name: '저장' });
  await expect(send).not.toHaveAttribute('aria-disabled');
  const fieldBox = await page.getByRole('textbox', { name: '닉네임' }).boundingBox();
  const cancelBox = await page.getByRole('button', { name: '취소' }).boundingBox();
  expect(Math.abs((cancelBox?.y ?? 0) - (fieldBox?.y ?? 0)), '취소 on the line').toBeLessThan(8);
  widths = await widthsOf(page);
  expect(widths.scrollWidth, 'my info with the name field').toBeLessThanOrEqual(widths.pageWidth);
  await page.keyboard.press('Escape');

  // The name and "선생님" are one line at 320 and 390 (names never wrap).
  const name = cardName(page);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 800 });
    // One line is under two font sizes high; two lines are over.
    const { height, size } = await name.evaluate((element) => ({
      height: element.getBoundingClientRect().height,
      size: Number.parseFloat(getComputedStyle(element).fontSize),
    }));
    expect(height, `the display name at ${width}`).toBeLessThan(size * 2);
  }
});
