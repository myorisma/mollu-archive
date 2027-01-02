import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import {
  csrfToken,
  MEMBER_SUBJECT,
  resetAccounts,
  setSignupOpen,
  signUp,
  table,
  withDatabase,
} from './accounts';
import { createTactic, expectFits, SMALL_DOCUMENT } from './editor';
import { E2E_ADMIN_SUBJECT } from './fake-oidc';
import { applyDarkTheme } from './theme-attribute';

/** A line on the page, not its copy in the page's live region. */
const shown = (page: Page, text: string) =>
  page.getByText(text).and(page.locator(':not([aria-live], [aria-live] *)'));

// 그림 지우기 in the browser (design standard 54; spec 7 `/admin/card-pictures`, 8; card pictures
// plan 8, PR 7): a member's private tactic has a picture; the admin finds it by its address, sees
// only the thumbnail and the tactic's ID, removes it, and a second find says it is gone. The
// picture is drawn in the test; no picture file is in the repository.

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
});

test.afterEach(async () => {
  await setSignupOpen(false);
  await withDatabase((db) => db.query(`delete from ${table('moderation_actions')}`));
});

test.afterAll(async () => {
  await resetAccounts();
});

/** A 640 × 360 PNG drawn in the page: two coloured boxes. */
async function drawnPicture(page: Page): Promise<Buffer> {
  const url = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no 2d canvas');
    context.fillStyle = '#2d6fd2';
    context.fillRect(0, 0, 640, 360);
    context.fillStyle = '#ffd34d';
    context.fillRect(80, 60, 240, 120);
    return canvas.toDataURL('image/png');
  });
  return Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
}

/**
 * The member's private tactic with an uploaded picture on its one card, saved through the API.
 * Gives the tactic's public ID and the picture's absolute address.
 */
async function privatePicture(context: BrowserContext, page: Page) {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page);
  const headers = { 'X-XSRF-TOKEN': await csrfToken(context, page) };
  const uploaded = await page.request.post(`/api/v1/tactics/${publicId}/pictures`, {
    headers,
    multipart: {
      file: { name: 'card.png', mimeType: 'image/png', buffer: await drawnPicture(page) },
    },
  });
  expect(uploaded.status(), await uploaded.text()).toBe(201);
  const picture = (await uploaded.json()) as { id: string; url: string };
  const edit = await page.request.get(`/api/v1/tactics/${publicId}/edit`);
  const { revision, tactic } = (await edit.json()) as { revision: number; tactic: object };
  const party = SMALL_DOCUMENT.parties[0];
  const saved = await page.request.put(`/api/v1/tactics/${publicId}`, {
    headers,
    data: {
      revision,
      tactic: {
        ...tactic,
        document: {
          schemaVersion: 2,
          parties: [
            {
              ...party,
              steps: [
                {
                  kind: 'card',
                  id: 's1',
                  timing: { type: 'cost', value: 4 },
                  blocks: [{ type: 'custom', id: 'b1', label: '그림 카드 블록' }],
                  picture: { id: picture.id },
                },
              ],
            },
          ],
        },
      },
    },
  });
  expect(saved.status(), await saved.text()).toBe(200);
  return { publicId, address: new URL(picture.url, page.url()).href };
}

const field = (page: Page) => page.getByRole('textbox', { name: '그림 주소' });

async function find(page: Page, address: string): Promise<void> {
  await field(page).fill(address);
  await page.getByRole('button', { name: '찾기', exact: true }).click();
}

test('the admin finds a private tactic’s picture by its address and removes it', async ({
  page,
  context,
  browser,
}) => {
  const { publicId, address } = await privatePicture(context, page);

  const adminContext = await browser.newContext();
  const admin = await adminContext.newPage();
  await signUp(admin, E2E_ADMIN_SUBJECT, '시험운영');
  await admin.goto('/admin/card-pictures');
  await expect(admin.getByRole('heading', { level: 1, name: '그림 지우기' })).toBeVisible();

  await find(admin, address);
  const thumbnail = admin.getByRole('img', { name: '찾은 그림' });
  await expect
    .poll(() => thumbnail.evaluate((image) => (image as HTMLImageElement).naturalWidth))
    .toBeGreaterThan(0);
  // Only the thumbnail and the tactic's public ID: no title, no author.
  await expect(shown(admin, `택틱 ${publicId}`)).toBeVisible();
  await expect(admin.getByText('편집할 택틱')).toHaveCount(0);
  await expect(shown(admin, '이 그림 1장을 지웁니다.')).toBeVisible();
  for (const width of [1280, 390]) await expectFits(admin, width, 'found, light');

  await applyDarkTheme(admin);
  await admin.reload();
  await expect(admin.locator('html')).toHaveAttribute('data-theme', 'dark');
  await find(admin, address);
  await expect(thumbnail).toBeVisible();
  for (const width of [1280, 390]) await expectFits(admin, width, 'found, dark');

  await admin.getByRole('button', { name: '지우기', exact: true }).click();
  const dialog = admin.getByRole('dialog', { name: '이 그림을 지울까요?' });
  await expect(dialog).toContainText('같은 그림 1장이 지워지고 되돌릴 수 없습니다.');
  await expectFits(admin, 390, 'confirm, dark');
  await dialog.getByRole('button', { name: '지우기', exact: true }).click();
  await expect(
    shown(admin, '1장을 지웠습니다. CDN에서 사라지기까지 몇 분 걸릴 수 있습니다.'),
  ).toBeVisible();
  await expect(field(admin)).toHaveValue('');

  // Gone: a second find says so, and the author's read answer has no picture.
  await find(admin, address);
  await expect(shown(admin, '이 주소의 그림이 없습니다. 이미 지워졌을 수 있습니다.')).toBeVisible();
  const read = await page.request.get(`/api/v1/tactics/${publicId}`);
  expect(((await read.json()) as { pictures: object }).pictures).toEqual({});
  await adminContext.close();
});

test('a member is sent home from 그림 지우기', async ({ page }) => {
  await signUp(page, MEMBER_SUBJECT, '회원');
  await page.goto('/admin/card-pictures');
  await expect(page.getByText('없는 주소라 홈으로 왔어요')).toBeVisible();
  await expect(page).toHaveURL('/');
});
