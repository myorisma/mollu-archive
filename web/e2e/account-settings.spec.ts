import { expect, type Page, type TestInfo, test } from '@playwright/test';
import { resetAccounts, setSignupOpen, signUp, table, withDatabase } from './accounts';
import { fakeOidcUrl } from './fake-oidc';

// 내 정보's account settings against the real JAR (step 13; spec 3.2, 6.6, 8; direction.md
// 5.10b), with e2e/fake-oidc.ts in Google's place. Discord is off in this run, so its row shows
// that it cannot be linked now, and a second social login is written in SQL where a test needs one.
// The link round trip goes through the fake Google: start, provider, and back to /me?link=...

const SUBJECT = 'e2e-settings';
const OTHER_SUBJECT = 'e2e-settings-other';
const DISCORD_SUBJECT = 'e2e-settings-discord';
const SUBJECTS = [SUBJECT, OTHER_SUBJECT, DISCORD_SUBJECT];
const NAME = '설정회원';

/** The members of this file's subjects, whichever provider they hold, and their sessions. */
async function removeMembers(): Promise<void> {
  await resetAccounts();
  await withDatabase(async (db) => {
    await db.query(
      `delete from ${table('users')} where id in
        (select user_id from ${table('user_identities')} where subject = any($1::text[]))`,
      [SUBJECTS],
    );
  });
}

test.beforeEach(async () => {
  await removeMembers();
  await setSignupOpen(true);
});

test.afterEach(async () => {
  await setSignupOpen(false);
  await removeMembers();
});

function memberIdOf(subject: string): Promise<number | null> {
  return withDatabase(async (db) => {
    const result = await db.query<{ user_id: string }>(
      `select user_id from ${table('user_identities')} where subject = $1`,
      [subject],
    );
    return result.rows.length === 0 ? null : Number(result.rows[0].user_id);
  });
}

function providersOf(memberId: number): Promise<string[]> {
  return withDatabase(async (db) => {
    const result = await db.query<{ provider: string }>(
      `select provider from ${table('user_identities')} where user_id = $1 order by id`,
      [memberId],
    );
    return result.rows.map((row) => row.provider);
  });
}

/** A social login written in SQL: Discord is off in this run. */
function addIdentity(memberId: number, provider: string, subject: string): Promise<void> {
  return withDatabase(async (db) => {
    await db.query(
      `insert into ${table('user_identities')} (user_id, provider, subject, created_at)
        values ($1, $2, $3, now())`,
      [memberId, provider, subject],
    );
  });
}

/** A member with a Google login only, written in SQL. */
function insertMember(subject: string, name: string): Promise<number> {
  return withDatabase(async (db) => {
    const user = await db.query<{ id: string }>(
      `insert into ${table('users')} (display_name, role, created_at, terms_version, terms_agreed_at)
        values ($1, 'member', now(), 1, now()) returning id`,
      [name],
    );
    const id = Number(user.rows[0].id);
    await db.query(
      `insert into ${table('user_identities')} (user_id, provider, subject, created_at)
        values ($1, 'google', $2, now())`,
      [id, subject],
    );
    return id;
  });
}

/** Tells the fake provider who the next Google login is. */
async function nextSubject(subject: string): Promise<void> {
  const response = await fetch(`${fakeOidcUrl()}/control/next-subject`, {
    method: 'POST',
    body: subject,
  });
  expect(response.status, 'the fake provider took the subject').toBe(204);
}

function row(page: Page, name: string) {
  return page.locator('.account-row', { has: page.locator('.account-name', { hasText: name }) });
}

/** Signs up as [SUBJECT] and opens 내 정보. Returns the member's number. */
async function signUpAndOpen(page: Page): Promise<number> {
  await signUp(page, SUBJECT, NAME);
  await page.goto('/me');
  await expect(page.getByRole('heading', { level: 2, name: '인증 및 보안' })).toBeVisible();
  const id = await memberIdOf(SUBJECT);
  if (id === null) throw new Error('no member after the sign-up');
  return id;
}

/** Whether the 당번 face (or its empty "+" tile) is painted above the band at its top centre. */
function faceOnTop(page: Page): Promise<boolean> {
  return page.locator('.namecard-face').evaluate((face) => {
    const box = face.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + 4);
    return hit !== null && face.contains(hit);
  });
}

async function shot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  if (!process.env.MOLLU_SCREENSHOTS) return;
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({ path: testInfo.outputPath(`${name}-${width}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 1280, height: 720 });
}

test('a new member sees the rows, the kept last account and the withdrawal section', async ({
  page,
}, testInfo) => {
  await signUpAndOpen(page);

  const google = row(page, 'Google');
  await expect(google).toContainText('연결됨');
  const unlink = google.getByRole('button', { name: '연결 끊기' });
  await expect(unlink).toHaveAttribute('aria-disabled', 'true');
  // Discord is off here: no "연결하기", so the hint keeps its first sentence.
  await expect(unlink).toHaveAccessibleDescription(
    'Google이나 Discord 가운데 하나는 남아 있어야 해서 끊을 수 없습니다.',
  );
  await expect(row(page, 'Discord')).toContainText('지금은 연결할 수 없습니다.');
  await expect(row(page, 'Discord').getByRole('button')).toHaveCount(0);
  await expect(page.getByText(/둘 다 연결해 두면/)).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 3, name: '패스키' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('button', { name: '회원 탈퇴' })).toBeVisible();

  // Every row is 56px or more, its button 44px.
  const rowBox = await google.boundingBox();
  expect(rowBox?.height ?? 0).toBeGreaterThanOrEqual(56);
  const buttonBox = await unlink.boundingBox();
  expect(buttonBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  await shot(page, testInfo, 'me-settings');
});

test('unlinking Google and linking it again goes through the provider and back to 내 정보', async ({
  page,
}, testInfo) => {
  const memberId = await signUpAndOpen(page);
  await addIdentity(memberId, 'discord', DISCORD_SUBJECT);
  await page.reload();

  // Unlink: the confirm, then the row and the line.
  await row(page, 'Google').getByRole('button', { name: '연결 끊기' }).click();
  const dialog = page.getByRole('dialog', { name: 'Google 연결 끊기' });
  await expect(dialog).toContainText(
    '끊으면 Google로는 이 계정에 로그인할 수 없습니다. 나중에 다시 연결할 수 있습니다.',
  );
  await expect(dialog.getByRole('button', { name: '취소' })).toBeFocused();
  await shot(page, testInfo, 'me-unlink-dialog');
  await dialog.getByRole('button', { name: '연결 끊기' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.toast', { hasText: 'Google 연결을 끊었습니다.' })).toBeVisible();
  await expect(row(page, 'Google')).toContainText('연결 안 됨');
  const link = row(page, 'Google').getByRole('button', { name: '연결하기' });
  await expect(link).toBeFocused();
  expect(await providersOf(memberId)).toEqual(['discord']);
  // Unlinking the login of this session does not end it.
  await expect(page.locator('.frame-side').getByText(`${NAME} 선생님`)).toBeVisible();

  // Link it again: POST, the fake provider, and back with ?link=done, which leaves the address.
  await nextSubject(SUBJECT);
  const toFake = page.waitForRequest((request) =>
    request.url().startsWith(`${fakeOidcUrl()}/authorize?`),
  );
  await link.click();
  await toFake;
  await expect(page.locator('.toast', { hasText: 'Google 계정을 연결했습니다.' })).toBeVisible();
  await expect(row(page, 'Google').getByRole('button', { name: '연결 끊기' })).toBeFocused();
  await expect(page).toHaveURL('/me');
  await expect(row(page, 'Google')).toContainText('연결됨');
  await expect(page.locator('.frame-side').getByText(`${NAME} 선생님`)).toBeVisible();
  expect(await providersOf(memberId)).toEqual(['discord', 'google']);
});

test('a Google account of another member is refused, and the member stays who they were', async ({
  page,
}) => {
  const memberId = await signUpAndOpen(page);
  await insertMember(OTHER_SUBJECT, '다른회원');
  await addIdentity(memberId, 'discord', DISCORD_SUBJECT);
  await page.reload();
  await row(page, 'Google').getByRole('button', { name: '연결 끊기' }).click();
  await page.getByRole('dialog').getByRole('button', { name: '연결 끊기' }).click();
  await expect(row(page, 'Google')).toContainText('연결 안 됨');

  await nextSubject(OTHER_SUBJECT);
  await row(page, 'Google').getByRole('button', { name: '연결하기' }).click();
  const refusal = page.getByRole('alert').filter({ hasText: '이미 다른 회원과 연결되어 있어' });
  await expect(refusal).toHaveText(
    '이 Google 계정은 이미 다른 회원과 연결되어 있어 연결할 수 없습니다. 계정은 합칠 수 없습니다.',
  );
  await expect(page).toHaveURL('/me');
  await expect(page.locator('.frame-side').getByText(`${NAME} 선생님`)).toBeVisible();
  expect(await providersOf(memberId)).toEqual(['discord']);
});

test('leaving deletes the account and lands home with "탈퇴했습니다." once', async ({
  page,
}, testInfo) => {
  const memberId = await signUpAndOpen(page);

  await page.getByRole('main').getByRole('button', { name: '회원 탈퇴' }).click();
  const dialog = page.getByRole('dialog', { name: '탈퇴할까요?' });
  await expect(dialog.getByRole('button', { name: '취소' })).toBeFocused();
  const leave = dialog.getByRole('button', { name: '탈퇴하기' });
  // On without the check (direction.md 51.4): a press moves the focus to the check.
  const check = dialog.getByRole('checkbox', { name: '되돌릴 수 없다는 것을 확인했습니다' });
  await expect(leave).not.toHaveAttribute('aria-disabled', 'true');
  await leave.click();
  await expect(check).toBeFocused();
  await expect(check).toHaveAccessibleDescription('확인에 체크하면 탈퇴할 수 있습니다.');
  await check.check();
  await shot(page, testInfo, 'me-withdraw-dialog');
  await leave.click();

  await expect(page).toHaveURL('/');
  await expect(page.getByRole('main').getByRole('status')).toHaveText('탈퇴했습니다.');
  await expect(page.getByText('로그인하면 볼 수 있는 페이지예요')).toHaveCount(0);
  await expect(page.locator('.frame-side').getByRole('button', { name: '로그인' })).toBeVisible();
  await shot(page, testInfo, 'home-withdrawn');
  expect(await providersOf(memberId)).toEqual([]);
  expect(
    await withDatabase(
      async (db) =>
        (await db.query(`select 1 from ${table('users')} where id = $1`, [memberId])).rowCount,
    ),
  ).toBe(0);

  // Shown once: a refresh shows nothing, and the API sees a guest.
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: '몰루 아카이브' })).toBeVisible();
  await expect(page.getByText('탈퇴했습니다.')).toHaveCount(0);
  expect(await page.evaluate(async () => (await fetch('/api/v1/me')).status)).toBe(401);
});

// 명함 꾸미기 (direction.md 5.10b): the dialog saves a background and an own 대표 대사, the band
// and the quote follow, and a 40-character own line stays whole down to 320.
test('decorating the 명함 saves the background and an own line, whole at 320', async ({ page }) => {
  await signUpAndOpen(page);
  const band = page.locator('.namecard-band');
  const quote = page.locator('.namecard-quote');
  await expect(band).toHaveClass(/is-sky/);
  expect(await faceOnTop(page), 'the empty 당번 tile is above the band').toBe(true);

  const line = '가나다라마바사아자차 카타파하가나다라 마바사아자차카타파하 가나다라마바사아자';
  expect([...line].length).toBe(40);
  await page.getByRole('button', { name: '명함 꾸미기' }).click();
  const dialog = page.getByRole('dialog', { name: '명함 꾸미기' });
  await expect(dialog.getByRole('radio', { name: '당번 학생' })).toHaveCount(0);
  await dialog.getByText('노을', { exact: true }).click();
  await dialog.getByText('직접 쓰기', { exact: true }).click();
  await dialog.getByRole('textbox').fill(line);
  await expect(dialog.getByText('명함에 따옴표로 보입니다. (40/40자)')).toBeVisible();
  await dialog.getByRole('button', { name: '저장' }).click();

  await expect(dialog).toHaveCount(0);
  await expect(band).toHaveClass(/is-sunset/);
  await expect(quote).toHaveText(`“${line}”`);
  await expect(page.locator('.toast', { hasText: '명함을 꾸몄습니다.' })).toBeVisible();
  await expect(page.getByRole('button', { name: '명함 꾸미기' })).toBeFocused();

  // A reload keeps it, and the line shows whole with no sideways scroll at 390 and 320.
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/me');
    await expect(band).toHaveClass(/is-sunset/);
    const measured = await quote.evaluate((element) => {
      const card = (element.closest('.namecard') as HTMLElement).getBoundingClientRect();
      const box = element.getBoundingClientRect();
      const text = element.querySelector('p') as HTMLElement;
      return {
        cut: text.scrollWidth - text.clientWidth,
        inside: card.right - box.right,
        page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    expect(measured.cut, `the line is not cut at ${width}`).toBeLessThanOrEqual(0);
    expect(measured.inside, `the quote is inside the card at ${width}`).toBeGreaterThanOrEqual(0);
    expect(measured.page, `no sideways scroll at ${width}`).toBeLessThanOrEqual(0);
  }
});

// An empty code is an inline field (direction.md 65.1, 97.2): its 저장 stays inside it at 320, and
// the result is a toast under the 56px top bar at 390 (65.4, 65.7), the focus kept in the field.
test('an empty code saves from its own field, and the result is a toast under the top bar', async ({
  page,
}) => {
  await signUpAndOpen(page);
  await page.setViewportSize({ width: 320, height: 800 });
  const code = page.getByRole('textbox', { name: '친구 코드' });
  await expect(code).toHaveAttribute('placeholder', '영문 8자');
  await code.fill('abcdefgh');
  await expect(code).toHaveValue('ABCDEFGH');
  const save = page.locator('.me-field-plate.is-code').getByRole('button', { name: '저장' });
  const field = await page.locator('.me-field-plate', { has: code }).boundingBox();
  const button = await save.boundingBox();
  if (!field || !button) throw new Error('no field or 저장');
  expect(button.x, '저장 inside the field').toBeGreaterThanOrEqual(field.x);
  expect(button.x + button.width, '저장 inside the field').toBeLessThanOrEqual(
    field.x + field.width + 1,
  );
  expect(
    Math.abs(button.y + button.height / 2 - (field.y + field.height / 2)),
    'on its line',
  ).toBeLessThanOrEqual(1);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
    'no sideways scroll at 320',
  ).toBeLessThanOrEqual(0);

  await page.setViewportSize({ width: 390, height: 800 });
  await save.click();
  const toast = page.locator('.toast', { hasText: '친구 코드를 수정했습니다.' });
  await expect(toast).toBeVisible();
  await expect(code).toBeFocused();
  await expect(code).toHaveValue('ABCDEFGH');
  const top = (await toast.boundingBox())?.y ?? 0;
  expect(top, 'the toast is under the top bar').toBeGreaterThanOrEqual(60);
  // The copy icon (66.8): a 32px square in a 44px hit area.
  const copy = page.getByRole('button', { name: '친구 코드 복사' });
  const hit = await copy.boundingBox();
  const face = await copy.locator('.copy-face').boundingBox();
  expect([hit?.width, hit?.height, face?.width, face?.height]).toEqual([44, 44, 32, 32]);
  // "저장하는 중" stays inside the field, also beside a 13-character code at 320.
  await page.setViewportSize({ width: 320, height: 800 });
  const member = page.getByRole('textbox', { name: '회원 코드' });
  await member.fill('a1b2c3d4e5f6g');
  let release: () => void = () => {};
  await page.route('**/api/v1/me', async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    await route.fallback();
  });
  const sending = page
    .locator('.me-field-plate.is-code')
    .getByRole('button', { name: '저장하는 중' });
  await page.locator('.me-field-plate.is-code').getByRole('button', { name: '저장' }).click();
  await expect(sending).toBeVisible();
  const plate = await page.locator('.me-field-plate.is-code', { has: member }).boundingBox();
  const busy = await sending.boundingBox();
  if (!plate || !busy) throw new Error('no plate or 저장하는 중');
  expect(busy.x + busy.width, '저장하는 중 inside the field').toBeLessThanOrEqual(
    plate.x + plate.width + 1,
  );
  release();
  await expect(page.locator('.toast', { hasText: '회원 코드를 수정했습니다.' })).toBeVisible();
  await page.unroute('**/api/v1/me');
  // From 64rem the stack is centred over the content area, right of the 15rem sidebar.
  await page.setViewportSize({ width: 1280, height: 800 });
  const stack = await page.locator('.toasts').boundingBox();
  const content = await page.locator('main').boundingBox();
  expect(stack && [stack.x, stack.width], 'over the content area at 1280').toEqual([
    content?.x,
    content?.width,
  ]);
});

/** A made-up student, outside the game's IDs, with a long recruit line of its own breaks. */
const LINE_STUDENT = 98101;
const LONG_OFFICIAL = [
  '가나다라마바사아자차카타파하 가나다라마바사',
  '아자차카타파하가나다라 마바사아자차카타파하',
  '가나다라마바사아자차 카타파하',
].join('\n');

// The longest official line (about 58 characters with its own breaks, direction.md 5.10b) shows
// whole under the 당번's name at 1280, 390 and 320, the 당번 face is painted above the band, and
// the 명함 꾸미기 pill is at the band's top left.
test('the 당번 face sits above the band and a long official line shows whole', async ({ page }) => {
  expect([...LONG_OFFICIAL.replace(/\n/g, '')].length).toBeGreaterThanOrEqual(58);
  const id = await signUpAndOpen(page);
  await withDatabase(async (db) => {
    await db.query(`delete from ${table('students')} where id = $1`, [LINE_STUDENT]);
    await db.query(
      `insert into ${table('students')} (id, origin, name, role, attack_type, defense_type,
        released_jp, released_global, official_line, created_at, updated_at)
        values ($1, 'manual', '대사학생', 'striker', 'explosion', 'light', true, true, $2, now(), now())`,
      [LINE_STUDENT, LONG_OFFICIAL],
    );
    await db.query(`update ${table('users')} set duty_student_id = $1 where id = $2`, [
      LINE_STUDENT,
      id,
    ]);
  });
  try {
    const quote = page.locator('.namecard-quote');
    for (const width of [1280, 390, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/me');
      await expect(quote.locator('figcaption')).toHaveText('대사학생');
      expect(await quote.locator('p').evaluate((p) => p.textContent)).toBe(`“${LONG_OFFICIAL}”`);
      const measured = await quote.evaluate((element) => {
        const card = (element.closest('.namecard') as HTMLElement).getBoundingClientRect();
        const box = element.getBoundingClientRect();
        const text = element.querySelector('p') as HTMLElement;
        return {
          cut: text.scrollWidth - text.clientWidth,
          clamped: text.scrollHeight - text.clientHeight,
          inside: card.right - box.right,
          page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        };
      });
      expect(measured.cut, `the line is not cut at ${width}`).toBeLessThanOrEqual(0);
      expect(measured.clamped, `the line is not clamped at ${width}`).toBeLessThanOrEqual(0);
      expect(measured.inside, `the quote is inside the card at ${width}`).toBeGreaterThanOrEqual(0);
      expect(measured.page, `no sideways scroll at ${width}`).toBeLessThanOrEqual(0);
      expect(await faceOnTop(page), `the 당번 face is above the band at ${width}`).toBe(true);
      // The pill sits top left, clear of the picture's head on the right (5.10b).
      const pill = await page.getByRole('button', { name: '명함 꾸미기' }).boundingBox();
      const band = await page.locator('.namecard-band').boundingBox();
      expect(
        pill && band && pill.x - band.x,
        `the pill is at the band's start at ${width}`,
      ).toBeLessThanOrEqual(8);
    }
    // At 320 the dialog: the three 대표 대사 modes on one row, each on one line, and no 당번 학생
    // swatch even with a 당번 (5.10b, 65.6).
    await page.getByRole('button', { name: '명함 꾸미기' }).click();
    const dialog = page.getByRole('dialog', { name: '명함 꾸미기' });
    const modes = await dialog.locator('.namecard-line-modes .segment').evaluateAll((labels) =>
      labels.map((label) => {
        const box = label.getBoundingClientRect();
        const lineHeight = Number.parseFloat(getComputedStyle(label).fontSize) * 2;
        // The words are the label's own text: one line is one client rect.
        const words = document.createRange();
        words.selectNodeContents(label);
        words.setStartAfter(label.querySelector('input') as HTMLInputElement);
        return { top: box.top, oneLine: words.getBoundingClientRect().height < lineHeight };
      }),
    );
    expect(modes).toHaveLength(3);
    expect(new Set(modes.map((mode) => Math.round(mode.top))).size, 'one row at 320').toBe(1);
    expect(
      modes.every((mode) => mode.oneLine),
      'each mode on one line at 320',
    ).toBe(true);
    await expect(dialog.getByRole('radio', { name: '당번 학생' })).toHaveCount(0);
  } finally {
    await withDatabase(async (db) => {
      await db.query(`update ${table('users')} set duty_student_id = null where id = $1`, [id]);
      await db.query(`delete from ${table('students')} where id = $1`, [LINE_STUDENT]);
    });
  }
});
