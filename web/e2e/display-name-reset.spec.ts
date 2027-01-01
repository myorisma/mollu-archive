import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import {
  csrfToken,
  logInWithGoogle,
  MEMBER_SUBJECT,
  resetAccounts,
  setSignupOpen,
  signUp,
  table,
  withDatabase,
} from './accounts';
import { E2E_ADMIN_SUBJECT } from './fake-oidc';
import { EXAMPLE_DOCUMENT, READ_BOSS, readPath } from './tactics';

// 닉네임 초기화 (spec 11.4; direction.md 75): the admin resets a member's display name from the read
// screen's admin row, and the member gets a one-time notice at the next visit. Made-up names only.

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
});

test.afterAll(async () => {
  await setSignupOpen(false);
  await resetAccounts();
});

/** A public tactic of the logged-in member, saved through the API. Returns its public id. */
async function savePublicTactic(context: BrowserContext, page: Page): Promise<string> {
  const headers = { 'X-XSRF-TOKEN': await csrfToken(context, page) };
  const conditions = {
    bossKey: READ_BOSS.key,
    content: 'total_assault',
    terrain: READ_BOSS.terrain,
    armorType: READ_BOSS.armorType,
    difficulty: 'insane',
  };
  const made = await page.request.post('/api/v1/tactics', { headers, data: conditions });
  expect(made.status(), await made.text()).toBe(201);
  const { publicId, revision } = (await made.json()) as { publicId: string; revision: number };
  const saved = await page.request.put(`/api/v1/tactics/${publicId}`, {
    headers,
    data: {
      revision,
      tactic: {
        ...conditions,
        title: '닉네임 초기화 시험',
        description: '',
        seasonId: null,
        videoUrl: null,
        score: null,
        clearTime: null,
        document: JSON.parse(EXAMPLE_DOCUMENT),
      },
    },
  });
  expect(saved.status(), await saved.text()).toBe(200);
  const shared = await page.request.patch(`/api/v1/tactics/${publicId}/visibility`, {
    headers,
    data: { visibility: 'public' },
  });
  expect(shared.status(), await shared.text()).toBe(200);
  return publicId;
}

async function logOut(page: Page): Promise<void> {
  const sidebar = page.locator('.frame-side');
  await sidebar.getByRole('button', { name: '로그아웃' }).click();
  await expect(sidebar.getByRole('button', { name: '로그인' })).toBeVisible();
}

async function noSidewaysScroll(page: Page, where: string): Promise<void> {
  const scrolled = await page.evaluate(() => {
    window.scrollTo(9999, window.scrollY);
    const x = window.scrollX;
    window.scrollTo(0, window.scrollY);
    return x;
  });
  expect(scrolled, `${where}: no sideways scroll`).toBe(0);
}

test('the admin resets a name and the member sees the notice once, then renames', async ({
  page,
  context,
}) => {
  const errors: string[] = [];
  // A visitor's 401 from /me is the browser's own network line, not the page's error.
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) {
      errors.push(message.text());
    }
  });

  await signUp(page, MEMBER_SUBJECT, '나쁜이름회원');
  const publicId = await savePublicTactic(context, page);
  await logOut(page);

  await signUp(page, E2E_ADMIN_SUBJECT, '시험운영');
  await page.goto(readPath(publicId));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('닉네임 초기화 시험');
  const opener = page.getByRole('button', { name: '작성자 닉네임 초기화' });
  await expect(opener).toHaveClass(/ig-sub/);
  await opener.click();
  const ask = page.getByRole('dialog', { name: '이 회원의 닉네임을 초기화할까요?' });
  const reason = ask.getByRole('textbox', { name: '초기화 이유 (회원에게 그대로 보입니다)' });
  await expect(reason).toBeFocused();
  await expect(reason).toHaveValue('부적절한 닉네임');
  await reason.fill('욕설이 들어간 닉네임');
  await ask.getByRole('button', { name: '초기화' }).click();
  await expect(ask).toHaveCount(0);
  await expect(
    page
      .locator('.toast-text')
      .getByText(/^나쁜이름회원 선생님의 닉네임을 블평\d{4}(으)?로 바꿨습니다\.$/),
  ).toBeVisible();
  const newName = await withDatabase(async (db) => {
    const rows = await db.query<{ display_name: string }>(
      `select display_name from ${table('users')} where display_name like '블평%'`,
    );
    return rows.rows[0].display_name;
  });
  expect(newName).toMatch(/^블평\d{4}$/);
  await logOut(page);

  // The member's next visit: the notice over the home, at 390 with the buttons stacked.
  await page.setViewportSize({ width: 390, height: 844 });
  await logInWithGoogle(page, MEMBER_SUBJECT);
  const notice = page.getByRole('dialog', { name: '닉네임이 바뀌었습니다' });
  await expect(notice).toBeVisible();
  await expect(notice).toContainText(`관리자가 닉네임을 ${newName}`);
  await expect(notice).toContainText('욕설이 들어간 닉네임');
  const go = notice.getByRole('link', { name: '닉네임 바꾸러 가기' });
  await expect(go).toBeFocused();
  const close = notice.getByRole('button', { name: '닫기' });
  const goBox = await go.boundingBox();
  const closeBox = await close.boundingBox();
  // 닫기 above, the yes below (direction.md 5.2a).
  expect(goBox && closeBox && goBox.y >= closeBox.y + closeBox.height).toBe(true);
  expect(goBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  await noSidewaysScroll(page, '390 notice');

  // The backdrop does not close it.
  await page.mouse.click(5, 5);
  await expect(notice).toBeVisible();

  await page.setViewportSize({ width: 1440, height: 900 });
  await go.click();
  await expect(page).toHaveURL('/me');
  await expect(notice).toHaveCount(0);
  const field = page.getByRole('textbox', { name: '닉네임' });
  await expect(field).toBeFocused();
  await expect(field).toHaveValue(newName);

  // Closed for good: a reload shows no notice.
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: '내 정보' })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  expect(errors).toEqual([]);
});
