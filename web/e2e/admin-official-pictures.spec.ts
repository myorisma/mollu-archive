import { expect, test } from '@playwright/test';
import { resetAccounts, setSignupOpen, signUp, table, withDatabase } from './accounts';
import { seriousViolations } from './editor';
import { E2E_ADMIN_SUBJECT } from './fake-oidc';

// 공식 그림 받기 on the schedule admin screen, against the built JAR (official picture fetch plan,
// F2): the admin asks for a chapter picture, the request waits in the list, a host the fetch
// stopped on a 403 is said in the approved words and can be cleared. The fetch itself is a separate
// process that the e2e server never starts, so no outside address is opened; the stop is written
// straight into the table as the fetch would.

const HOST = 'dszw1qtcnsa5e.cloudfront.net';
const PICTURE = `https://${HOST}/made-up/e2e.png`;
const PAGE = 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=1';
const CHAPTER = 'kr-p1-e2e-c1';
const REFUSED =
  '이미지 서버가 요청을 거절했어요. 주소가 틀려도 이렇게 나올 수 있으니 주소를 먼저 확인해 주세요.';

async function clearRequests(): Promise<void> {
  await withDatabase(async (db) => {
    await db.query(`delete from ${table('official_picture_requests')}`);
    await db.query(`delete from ${table('official_picture_host_stops')}`);
  });
}

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
  await clearRequests();
});

test.afterEach(async () => {
  await setSignupOpen(false);
  await clearRequests();
});

test('the admin asks for a chapter picture and clears a refused host', async ({ page }) => {
  await signUp(page, E2E_ADMIN_SUBJECT, '시험운영');
  await page.goto('/admin/schedule');
  const box = page.getByRole('region', { name: '일정 공식 그림' });
  await expect(box.getByRole('heading', { name: '공식 그림 받기' })).toBeVisible();

  // The radio itself is hidden under its label, which is what a press lands on.
  await box.locator('label').filter({ hasText: '챕터 그림' }).click();
  await expect(box.getByRole('radio', { name: '챕터 그림' })).toBeChecked();
  await box.getByRole('textbox', { name: '챕터 그림 이름' }).fill(CHAPTER);
  await box.getByRole('textbox', { name: '그림 주소' }).fill(PICTURE);
  await box.getByRole('textbox', { name: '그림이 있는 공식 페이지 주소' }).fill(PAGE);
  await box.getByRole('button', { name: '그림 받기' }).click();

  const row = box.getByRole('listitem').filter({ hasText: `챕터 그림 ${CHAPTER}` });
  await expect(row).toContainText('기다리는 중');
  const saved = await withDatabase((db) =>
    db.query<{ kind: string; target: string; state: string }>(
      `select kind, target, state from ${table('official_picture_requests')}`,
    ),
  );
  expect(saved.rows).toEqual([{ kind: 'main_chapter', target: CHAPTER, state: 'waiting' }]);

  // The fetch stopped on this host with a 403.
  await withDatabase((db) =>
    db.query(
      `insert into ${table('official_picture_host_stops')} (host, status, stopped_at) values ($1, 403, now())`,
      [HOST],
    ),
  );
  await page.reload();
  await expect(box.getByText(`${HOST}: ${REFUSED}`)).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);

  await box.getByRole('button', { name: '다시 받기 허용' }).click();
  await expect(box.getByText(REFUSED)).toHaveCount(0);
  await expect(box.getByRole('button', { name: '다시 받기 허용' })).toHaveCount(0);
  const stops = await withDatabase((db) =>
    db.query(`select host from ${table('official_picture_host_stops')}`),
  );
  expect(stops.rows).toEqual([]);
});

test('neither box scrolls sideways on a phone, with a long key wrapped', async ({ page }) => {
  // A done row in each box: its key wraps, and the copy button beside it must stay inside the box.
  const target = 'kr-p1-e2e-a-chapter-name-long-enough-to-wrap-on-a-phone';
  await withDatabase((db) =>
    db.query(
      `insert into ${table('official_picture_requests')}
         (kind, target, picture_url, picture_host, page_url, state, sha256, storage_key, created_at, finished_at)
       values ('main_chapter', $1, $2, $3, $4, 'done', $5, $6, now(), now()),
              ('coupon', null, $2, $3, $4, 'done', $5, $7, now(), now())`,
      [
        target,
        PICTURE,
        HOST,
        PAGE,
        'a'.repeat(64),
        `stories/main-chapter/${target}-0123456789ab.webp`,
        'coupons/picture/0123456789ab0123456789ab.webp',
      ],
    ),
  );
  await signUp(page, E2E_ADMIN_SUBJECT, '시험운영');
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/admin/schedule');
    const schedule = page.getByRole('region', { name: '일정 공식 그림' });
    const coupon = page.locator('section').filter({
      has: page.getByRole('heading', { level: 2, name: '쿠폰' }),
    });
    for (const section of [schedule, coupon]) {
      const box = section.locator('.official-picture-box');
      await expect(box.getByRole('button', { name: '그림 키 복사' })).toBeVisible();
      const { scroll, client } = await box.evaluate((el) => ({
        scroll: el.scrollWidth,
        client: el.clientWidth,
      }));
      expect(scroll, `at ${width}`).toBeLessThanOrEqual(client);
    }
  }
});
