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
  table,
  withDatabase,
} from './accounts';
import {
  E2E_ADMIN_SUBJECT,
  FAKE_ACCESS_TOKEN,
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

function accountMenu(page: Page) {
  return page.getByRole('navigation', { name: '계정' });
}

/** The value next to a term of the my-info list (the `dl.details` of MePage.tsx). */
function detail(page: Page, term: string) {
  return page
    .locator('dl.details dt', { hasText: new RegExp(`^${term}$`) })
    .locator('xpath=following-sibling::dd[1]');
}

/** The status of a GET made by the screen itself, with its cookies. */
function statusOf(page: Page, path: string): Promise<number> {
  return page.evaluate(async (url) => (await fetch(url)).status, path);
}

// The look of the account screens, as the JAR serves it (docs/design/direction.md). The browser
// opens them in light here; e2e/theme.spec.ts looks at both themes on the screens of a visitor.

/** --sky, --sky-press and the light --on-sky (direction.md 2.1), as getComputedStyle gives them. */
const SKY = 'rgb(91, 187, 255)';
const SKY_PRESS = 'rgb(61, 169, 245)';
const ON_SKY = 'rgb(21, 55, 87)';
/** How the computed style writes `transparent`. */
const TRANSPARENT = 'rgba(0, 0, 0, 0)';

/** What a person presses is this high or more, in CSS pixels (direction.md 4.6). */
const TARGET_HEIGHT = 44;

function heightOf(target: Locator): Promise<number> {
  return target.evaluate((element) => element.getBoundingClientRect().height);
}

/** The ::before of a primary button: the sky start band, cut at its right end (direction.md 4.4). */
function startBandOf(button: Locator) {
  return button.evaluate((element) => {
    const style = getComputedStyle(element, '::before');
    return { content: style.content, background: style.backgroundColor, clipPath: style.clipPath };
  });
}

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
}) => {
  const membersBefore = await memberCount();

  await test.step('the first login waits for sign-up, not logged in yet', async () => {
    await logInWithGoogle(page, E2E_ADMIN_SUBJECT);
    await expect(page).toHaveURL('/signup');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('가입');
    await expect(accountMenu(page).getByRole('link', { name: '로그인' })).toBeVisible();
    expect(await statusOf(page, '/api/v1/me')).toBe(401);
    // The session now holds the waiting login: only the provider, the subject, the reason and
    // the time limit (A4).
    expect(await newTableLeaks(), 'found in a table').toEqual([]);
  });

  await test.step('sign-up logs in, and the menu shows the name', async () => {
    const signUp = page.getByRole('button', { name: '가입하기' });
    // Off before the name: a straight dashed box with no start band (V10).
    await expect(signUp).toHaveAttribute('aria-disabled', 'true');
    await expect(signUp).toHaveCSS('border-top-style', 'dashed');
    expect((await startBandOf(signUp)).content, 'the off button has no ::before').toBe('none');
    // What is pressed here is 44px high or more (V14). The two links in the agreement's sentence
    // are the one exception, so the rows are measured, not the links.
    const checkRows = page.locator('label.check');
    await expect(checkRows).toHaveCount(2);
    const targets = [
      ['the display name', page.getByRole('textbox', { name: '표시 이름', exact: true })],
      ['the agreement row', checkRows.nth(0)],
      ['the age row', checkRows.nth(1)],
      ['가입하기', signUp],
    ] as const;
    for (const [what, target] of targets) {
      expect(await heightOf(target), what).toBeGreaterThanOrEqual(TARGET_HEIGHT);
    }

    await fillSignUpForm(page, ADMIN_NAME);
    // On: navy text on the sky start band, cut at its right end (V10).
    await expect(signUp).toHaveCSS('color', ON_SKY);
    await expect(signUp).toHaveCSS('border-top-style', 'solid');
    const band = await startBandOf(signUp);
    expect(band.background, 'the start band').toBe(SKY);
    expect(band.clipPath, 'the cut of the start band').not.toBe('none');

    // In forced colors the system draws: the start band goes and a ButtonText border stays, and
    // the check boxes are the browser's own again (V12; direction.md 4.4, 5.3, 7.3).
    await page.emulateMedia({ forcedColors: 'active' });
    expect((await startBandOf(signUp)).content, 'the start band in forced colors').toBe('none');
    expect(
      await signUp.evaluate((element) =>
        Number.parseFloat(getComputedStyle(element).borderTopWidth),
      ),
      'the border of the primary button in forced colors',
    ).toBeGreaterThan(0);
    // The border is there in every mode but transparent outside forced colors. In forced colors it
    // takes a system color, so the edge is seen. Chromium gives it one even without the site's
    // ButtonText rule (tried by taking the rule out), so this does not guard that rule; it fails
    // if the button opts out (forced-color-adjust: none) or loses its border.
    expect(
      await signUp.evaluate((element) => getComputedStyle(element).borderTopColor),
      'the border color of the primary button in forced colors',
    ).not.toBe(TRANSPARENT);
    await expect(
      page.getByRole('checkbox', { name: '이용약관과 개인정보처리방침에 동의합니다' }),
    ).toHaveCSS('appearance', 'auto');
    await expect(page.getByRole('checkbox', { name: '만 14세 이상입니다' })).toHaveCSS(
      'appearance',
      'auto',
    );
    await page.emulateMedia({ forcedColors: 'none' });
    expect((await startBandOf(signUp)).content, 'the start band again').not.toBe('none');
    expect(
      await signUp.evaluate((element) => getComputedStyle(element).borderTopColor),
      'the border color of the primary button again',
    ).toBe(TRANSPARENT);

    await signUp.click();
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
    await expect(detail(page, '표시 이름')).toHaveText(`${ADMIN_NAME} 선생님`);
    await expect(detail(page, '역할')).toHaveText('관리자');
    await expect(detail(page, '연결된 로그인')).toHaveText('Google');
    expect(await statusOf(page, '/api/v1/admin/settings')).toBe(200);

    // What is pressed here is 44px high or more (V14).
    const targets = [
      ['the new display name', page.getByRole('textbox', { name: '새 표시 이름' })],
      ['바꾸기', page.getByRole('button', { name: '바꾸기' })],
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
    await page.getByRole('textbox', { name: '새 표시 이름' }).fill(NEW_ADMIN_NAME);
    const rename = page.getByRole('button', { name: '바꾸기' });
    await expect(rename).toHaveAttribute('aria-disabled', 'false');

    // Motion only for those who have not asked for less (V15): looked at before the real press, on
    // the button once it is on, as an off button never moves. The computed values follow the
    // emulation at once, so the name is changed only once.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await pressDown(page, rename);
    // Pressed, as the darker sky shows, and still in its place.
    await expect.poll(async () => (await startBandOf(rename)).background).toBe(SKY_PRESS);
    expect(await motionOf(rename)).toEqual({ transitionDuration: '0s', transform: 'none' });
    await letGoAway(page, rename);

    await page.emulateMedia({ reducedMotion: 'no-preference' });
    expect((await motionOf(rename)).transitionDuration).not.toBe('0s');
    await pressDown(page, rename);
    // 1px down while pressed, once the 80ms are over.
    await expect
      .poll(async () => (await motionOf(rename)).transform)
      .toBe('matrix(1, 0, 0, 1, 0, 1)');
    await letGoAway(page, rename);
    // Let go away from it, neither press sent the form: the button is still on.
    await expect(rename).toHaveAttribute('aria-disabled', 'false');
    await expect(page.getByText('표시 이름을 바꿨습니다.')).toHaveCount(0);

    await rename.click();
    const done = page.getByText('표시 이름을 바꿨습니다.');
    await expect(done).toBeVisible();
    // It pops once as it comes, but not for those who asked for less motion (V15).
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(done).toHaveCSS('animation-name', 'none');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(done).not.toHaveCSS('animation-name', 'none');
    await page.emulateMedia({ reducedMotion: null });
    // Its check mark keeps its own color in forced colors, or it would take the system background
    // and vanish (V12; direction.md 5.4).
    const doneMarkAdjust = () =>
      done.evaluate((element) => getComputedStyle(element, '::before').forcedColorAdjust);
    await page.emulateMedia({ forcedColors: 'active' });
    expect(await doneMarkAdjust(), 'the check mark in forced colors').toBe('none');
    await page.emulateMedia({ forcedColors: 'none' });
    expect(await doneMarkAdjust(), 'the check mark again').not.toBe('none');

    const token = (await context.cookies()).find((c) => c.name === 'XSRF-TOKEN')?.value;
    expect(token).toBeTruthy();
    expect(await (await patch).headerValue('x-xsrf-token')).toBe(token);
    await expect(detail(page, '표시 이름')).toHaveText(`${NEW_ADMIN_NAME} 선생님`);
    await expect(
      accountMenu(page).getByText(`${NEW_ADMIN_NAME} 선생님`, { exact: true }),
    ).toBeVisible();

    await page.reload();
    await expect(detail(page, '표시 이름')).toHaveText(`${NEW_ADMIN_NAME} 선생님`);
    await expect(
      accountMenu(page).getByText(`${NEW_ADMIN_NAME} 선생님`, { exact: true }),
    ).toBeVisible();
  });

  await test.step('logging out shows the login link again and ends the session', async () => {
    const sessionId = await sessionIdOf(context);
    if (sessionId === null) throw new Error('no SESSION cookie while logged in');
    expect(await sessionRowExists(sessionId), 'the session row while logged in').toBe(true);

    await accountMenu(page).getByRole('button', { name: '로그아웃' }).click();
    await expect(accountMenu(page).getByRole('link', { name: '로그인' })).toBeVisible();
    // The my-info screen turned into the login guide.
    await expect(page.getByText('로그인하지 않았습니다.')).toBeVisible();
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
  await expect(page).toHaveURL('/signup');
  await expect(
    page.getByText('지금은 가입을 받지 않습니다. 이미 가입한 분은 로그인하면 됩니다.'),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: '로그인 화면으로 가기' })).toHaveAttribute(
    'href',
    '/login',
  );
  await expect(accountMenu(page).getByRole('link', { name: '로그인' })).toBeVisible();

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

  // Open, and no login waits yet.
  await page.goto('/signup');
  await expect(page.getByText('먼저 Google로 로그인해 주세요.')).toBeVisible();

  await logInWithGoogle(page, MEMBER_SUBJECT);
  await expect(page).toHaveURL('/signup');
  await signUpOnScreen(page, MEMBER_NAME);
  await expect(accountMenu(page).getByText(`${MEMBER_NAME} 선생님`, { exact: true })).toBeVisible();

  await page.goto('/me');
  await expect(detail(page, '역할')).toHaveText('회원');
  await expect(detail(page, '연결된 로그인')).toHaveText('Google');
  expect(await statusOf(page, '/api/v1/admin/settings')).toBe(403);
  expect(await identityCount(MEMBER_SUBJECT), 'logins of the member subject').toBe(1);
});

/** The page's width and the window's: the page scrolls sideways when the first is larger. */
function widthsOf(page: Page) {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
}

// A phone at 320 CSS px (WCAG 1.4.10 reflow) with the longest name in the menu, where Korean
// without a space does not break (word-break: keep-all) unless the menu lets it (V11;
// direction.md 4.6, 5.1). e2e/theme.spec.ts looks at a visitor's screens at more widths.
test('a member with a 16-letter name fits a 320px wide screen', async ({ page }) => {
  expect([...LONG_NAME].length).toBe(16);
  await setSignupOpen(true);
  await logInWithGoogle(page, MEMBER_SUBJECT);
  await expect(page).toHaveURL('/signup');
  await signUpOnScreen(page, LONG_NAME);

  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/');
  // The menu is folded behind the menu button there (direction.md 5.1 "폰 헤더").
  await page.getByRole('banner').getByRole('button', { name: '메뉴' }).click();
  await expect(accountMenu(page).getByText(`${LONG_NAME} 선생님`, { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: '최근 공개 택틱' })).toBeVisible();
  let widths = await widthsOf(page);
  expect(widths.scrollWidth, 'home').toBeLessThanOrEqual(widths.innerWidth);

  await page.goto('/me');
  await expect(detail(page, '표시 이름')).toHaveText(`${LONG_NAME} 선생님`);
  // The rename form, with another name of the same length in it.
  const newName = page.getByRole('textbox', { name: '새 표시 이름' });
  const otherLongName = '다른'.repeat(8);
  expect([...otherLongName].length).toBe(16);
  await newName.fill(otherLongName);
  await expect(page.getByRole('button', { name: '바꾸기' })).toHaveAttribute(
    'aria-disabled',
    'false',
  );
  widths = await widthsOf(page);
  expect(widths.scrollWidth, 'my info with the rename form').toBeLessThanOrEqual(widths.innerWidth);
});
