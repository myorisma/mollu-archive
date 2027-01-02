import { expect, type Page, test } from '@playwright/test';
import {
  MEMBER_SUBJECT,
  resetAccounts,
  setSignupOpen,
  signUp,
  table,
  withDatabase,
} from './accounts';
import { seriousViolations } from './editor';
import { E2E_ADMIN_SUBJECT } from './fake-oidc';
import { READ_BOSS, READ_STUDENTS } from './tactics';

/** A line on the page, not its copy in the page's live region. */
const shown = (page: Page, text: string) =>
  page.getByText(text).and(page.locator(':not([aria-live], [aria-live] *)'));

// The confirmed schedule admin screen in the browser, against the built JAR (plan
// 2026-11-29-future-schedule, section 5): the admin pastes a draft, previews it with the names,
// saves it, finds it among the saved notices and deletes it; a member is sent home. The draft
// points at the seeded student and boss (global-setup.ts).

const SOURCE_URL = 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=e2e';
const STUDENT = READ_STUDENTS[0];

function draftText(sourceUrl: string, studentId: number): string {
  return JSON.stringify(
    {
      sourceUrl,
      noticeDate: '2026-01-01',
      entries: [
        {
          kind: 'pickup',
          startsAt: '2026-01-02T15:00+09:00',
          endsAt: '2026-01-16T10:59+09:00',
          afterMaintenance: true,
          studentIds: [studentId],
          runType: 'first',
        },
        {
          kind: 'total_assault',
          startsAt: '2026-01-09T11:00+09:00',
          endsAt: '2026-01-16T03:59+09:00',
          bossKey: READ_BOSS.key,
          terrain: READ_BOSS.terrain,
        },
      ],
    },
    null,
    2,
  );
}

const DRAFT = draftText(SOURCE_URL, STUDENT.id);

const COUPON_URL = 'https://forum.nexon.com/bluearchive/board_view?board=1039&thread=e2e';
const COUPON_DRAFT = JSON.stringify({
  sourceUrl: COUPON_URL,
  noticeDate: '2026-01-01',
  coupons: [
    {
      code: 'E2EADMINCOUPON',
      startsAt: '2026-01-02T11:00+09:00',
      endsAt: '2026-01-31T23:59+09:00',
      rewards: [{ item: 'pyroxene', amount: 300 }],
    },
  ],
});

async function clearSchedule(): Promise<void> {
  await withDatabase(async (db) => {
    await db.query(`delete from ${table('schedule_entries')}`);
    await db.query(`delete from ${table('forecast_baselines')}`);
    await db.query(`delete from ${table('update_notices')}`);
    await db.query(`delete from ${table('coupons')} where source_url like $1`, [`${COUPON_URL}%`]);
  });
}

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
  await clearSchedule();
});

test.afterEach(async () => {
  await setSignupOpen(false);
  await clearSchedule();
});

test('the admin previews a draft, saves it and deletes the notice', async ({ page }) => {
  await signUp(page, E2E_ADMIN_SUBJECT, '시험운영');
  await page.goto('/admin/schedule');
  await expect(page.getByRole('heading', { level: 1, name: '확정 일정' })).toBeVisible();
  await expect(page.getByText('저장한 일정이 없습니다.')).toBeVisible();

  await page.getByRole('textbox', { name: '초안(JSON)', exact: true }).fill(DRAFT);
  const save = page.getByRole('button', { name: '저장', exact: true });
  const previewButton = page.getByRole('button', { name: '미리보기', exact: true });
  // On before the preview (51.4): a press moves the focus to 미리보기, which says why.
  await save.click();
  await expect(previewButton).toBeFocused();
  await expect(previewButton).toHaveAccessibleDescription(
    /미리보기로 확인한 초안만 저장할 수 있습니다/,
  );
  await previewButton.click();

  const preview = page.getByRole('table', { name: /미리보기/ });
  await expect(preview).toBeVisible();
  await expect(preview.getByRole('row')).toHaveCount(3);
  await expect(preview).toContainText(STUDENT.name);
  await expect(preview).toContainText('시험 보스 · 시가지');
  await expect(preview).toContainText('점검 후 2026년 1월 2일 (금) 15:00');
  expect(await seriousViolations(page)).toEqual([]);

  await save.click();
  await expect(shown(page, '저장했습니다. 새 공지의 항목 2개입니다.')).toBeVisible();
  const saved = page.getByRole('table', { name: /저장한 공지/ });
  await expect(saved).toContainText(STUDENT.name);
  await expect(saved).toContainText('시험 보스 · 시가지');

  // It is in the database as the server read it.
  const rows = await withDatabase((db) =>
    db.query<{ kind: string }>(
      `select kind from ${table('schedule_entries')} where source_url = $1 order by kind`,
      [SOURCE_URL],
    ),
  );
  expect(rows.rows.map((row) => row.kind)).toEqual(['pickup', 'total_assault']);

  await page.getByRole('button', { name: '이 공지 삭제' }).click();
  const dialog = page.getByRole('dialog', { name: '이 공지의 일정을 삭제할까요?' });
  await dialog.getByRole('button', { name: '삭제' }).click();
  await expect(shown(page, '공지 2026-01-01의 항목 2개를 삭제했습니다.')).toBeVisible();
  await expect(page.getByText('저장한 일정이 없습니다.')).toBeVisible();
});

test('the admin previews a coupon draft, saves it and finds it in the saved list', async ({
  page,
}) => {
  await signUp(page, E2E_ADMIN_SUBJECT, '시험운영');
  await page.goto('/admin/schedule');
  await expect(page.getByRole('heading', { level: 2, name: '쿠폰' })).toBeVisible();

  await page.getByRole('textbox', { name: '쿠폰 초안(JSON)' }).fill(COUPON_DRAFT);
  await page.getByRole('button', { name: '쿠폰 미리보기', exact: true }).click();
  const preview = page.getByRole('table', { name: /쿠폰 미리보기/ });
  await expect(preview).toBeVisible();
  await expect(preview).toContainText('E2EADMINCOUPON');
  await expect(preview).toContainText('청휘석 ×300');
  await expect(preview).toContainText('2026년 1월 2일 (금) 11:00 ~ 2026년 1월 31일 (토) 23:59');
  expect(await seriousViolations(page)).toEqual([]);

  await page.getByRole('button', { name: '쿠폰 저장', exact: true }).click();
  await expect(shown(page, '저장했습니다. 새 공지의 쿠폰 1개입니다.')).toBeVisible();
  const saved = page.getByRole('table', { name: /저장한 쿠폰/ }).filter({ hasText: COUPON_URL });
  await expect(saved).toContainText('E2EADMINCOUPON');

  // A second preview of the same address says it would replace the saved coupon.
  await page.getByRole('textbox', { name: '쿠폰 초안(JSON)' }).fill(COUPON_DRAFT);
  await page.getByRole('button', { name: '쿠폰 미리보기', exact: true }).click();
  await expect(
    page.getByText(
      '이 공지 주소로 저장한 쿠폰 1개가 있습니다. 저장하면 모두 이 초안으로 바뀝니다.',
    ),
  ).toBeVisible();
});

/** How far the page scrolls sideways (0: none); scrollWidth would hide up to 15px in Chromium. */
const sideways = (page: Page) =>
  page.evaluate(() => {
    window.scrollTo(9999, window.scrollY);
    const x = window.scrollX;
    window.scrollTo(0, window.scrollY);
    return x;
  });

// Long made-up data: a 32-character code, three rewards, a long picture key, a row with none.
const LONG_COUPON_DRAFT = JSON.stringify({
  sourceUrl: COUPON_URL,
  noticeDate: '2026-01-01',
  coupons: [
    {
      code: 'E2ELONGCOUPONCODE0123456789ABCDE',
      startsAt: '2026-01-02T11:00+09:00',
      endsAt: '2026-01-31T23:59+09:00',
      rewards: [
        { item: 'pyroxene', amount: 1200 },
        { item: 'credit', amount: 1000000 },
        { item: 'other', label: '가짜 보상 상자 이십자 이름입니다', amount: 10 },
      ],
      pictureKey: 'coupons/picture/e2e-a-very-long-made-up-coupon-picture-name-2026.webp',
      pictureSourceUrl: 'https://example.com/e2e-a-very-long-made-up-coupon-picture-name.png',
    },
    {
      code: 'E2ESHORT',
      startsAt: '2026-01-02T11:00+09:00',
      endsAt: '2026-01-31T23:59+09:00',
      rewards: [{ item: 'pyroxene', amount: 300 }],
    },
  ],
});

test('a coupon period keeps each time on one line at 1280', async ({ page }) => {
  await signUp(page, E2E_ADMIN_SUBJECT, '시험운영');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/admin/schedule');
  await page.getByRole('textbox', { name: '쿠폰 초안(JSON)' }).fill(LONG_COUPON_DRAFT);
  await page.getByRole('button', { name: '쿠폰 미리보기', exact: true }).click();
  const preview = page.getByRole('table', { name: /쿠폰 미리보기/ });
  await expect(preview).toBeVisible();
  // At most two lines (start, then ~ end): never a word per line.
  const lines = await preview.locator('tbody td:nth-child(3)').evaluateAll((cells) =>
    cells.map((cell) => {
      // A td is as tall as its row: count the lines of the text itself.
      const range = document.createRange();
      range.selectNodeContents(cell);
      const tops = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
      return tops.size;
    }),
  );
  expect(lines).toEqual([expect.any(Number), expect.any(Number)]);
  for (const count of lines) expect(count).toBeLessThanOrEqual(2);
});

test('the coupon section does not scroll the page sideways at 390', async ({ page }) => {
  await signUp(page, E2E_ADMIN_SUBJECT, '시험운영');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/admin/schedule');
  const field = page.getByRole('textbox', { name: '쿠폰 초안(JSON)' });
  const previewButton = page.getByRole('button', { name: '쿠폰 미리보기', exact: true });

  await field.fill(LONG_COUPON_DRAFT);
  await previewButton.click();
  await expect(page.getByRole('table', { name: /쿠폰 미리보기/ })).toBeVisible();
  expect(await sideways(page)).toBe(0);

  // A code saved under another notice: the refusal names that notice's address.
  await page.getByRole('button', { name: '쿠폰 저장', exact: true }).click();
  await expect(shown(page, '저장했습니다. 새 공지의 쿠폰 2개입니다.')).toBeVisible();
  await field.fill(
    COUPON_DRAFT.replace(COUPON_URL, `${COUPON_URL}-other`).replace('E2EADMINCOUPON', 'E2ESHORT'),
  );
  await previewButton.click();
  await expect(page.getByRole('alert')).toContainText('다른 공지에 이미 있는 쿠폰 코드입니다.');
  expect(await sideways(page)).toBe(0);
});

test('the update notice list passes axe with its item counts', async ({ page }) => {
  await signUp(page, E2E_ADMIN_SUBJECT, '시험운영');
  await page.goto('/admin/schedule');
  // One Korean notice with saved items, one with none, and a Japanese one (design 71.6).
  await page.getByRole('textbox', { name: '초안(JSON)', exact: true }).fill(DRAFT);
  await page.getByRole('button', { name: '미리보기', exact: true }).click();
  await expect(page.getByRole('table', { name: /미리보기/ })).toBeVisible();
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(shown(page, '저장했습니다. 새 공지의 항목 2개입니다.')).toBeVisible();
  await withDatabase((db) =>
    db.query(
      `insert into ${table('update_notices')} (source_url, region, notice_date, title, created_at, updated_at)
       values ($1, 'kr', '2026-01-01', '가짜 업데이트 안내', now(), now()),
              ($2, 'kr', '2026-01-08', '가짜 점검 안내', now(), now()),
              ($3, 'jp', '2026-01-01', 'テストのお知らせ', now(), now())`,
      [SOURCE_URL, `${SOURCE_URL}-none`, 'https://bluearchive.jp/news/newsJump/e2e'],
    ),
  );
  await page.reload();
  await expect(page.getByText('일정 2개')).toBeVisible();
  await expect(page.getByText('연결된 일정 없음')).toBeVisible();
  expect(await seriousViolations(page)).toEqual([]);
});

test('a refused draft lists where and why', async ({ page }) => {
  await signUp(page, E2E_ADMIN_SUBJECT, '시험운영');
  await page.goto('/admin/schedule');
  const draft = draftText('https://example.com/notice', 99999999);
  await page.getByRole('textbox', { name: '초안(JSON)', exact: true }).fill(draft);
  await page.getByRole('button', { name: '미리보기', exact: true }).click();

  const alert = page.getByRole('alert');
  await expect(alert).toContainText('미리보기를 불러오지 못했습니다.');
  await expect(alert.getByRole('listitem')).toHaveText([
    'sourceUrl: 공지 주소가 그 지역의 공식 공지 주소로 시작하지 않습니다.',
    '항목 1 · studentIds[0]: 없는 학생입니다.',
  ]);
  // Nothing saved from a refused draft: 저장 goes to 미리보기 (51.4).
  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect(page.getByRole('button', { name: '미리보기', exact: true })).toBeFocused();
});

test('a member is sent home from the admin screen', async ({ page }) => {
  await signUp(page, MEMBER_SUBJECT, '회원');
  await page.goto('/admin/schedule');
  await expect(page.getByText('없는 주소라 홈으로 왔어요')).toBeVisible();
  await expect(page).toHaveURL('/');
});

test('a picked other-region chapter picture keeps its long key on one line at 390', async ({
  page,
}) => {
  const KR_KEY = 'kr-p2-vol2-odysseia-extra-long-made-up-volume-slug-with-many-words-c1-first';
  const JP_KEY = 'jp-p2-vol2-odysseia-extra-long-made-up-volume-slug-with-many-words-c1-first';
  // A 320px picture: the widest the made-up art gets.
  const art = `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="72"><rect width="320" height="72" fill="#888"/></svg>',
  )}`;
  await withDatabase((db) =>
    db.query(
      `insert into ${table('story_pictures')} (name, kind, storage_key, source_url, taken_down, created_at, updated_at)
       values ($1, 'main_chapter', $3, 'https://example.com/n', false, now(), now()),
              ($2, 'main_chapter', $4, 'https://example.com/n', false, now(), now())`,
      [
        KR_KEY,
        JP_KEY,
        `stories/main-chapter/${KR_KEY}-0123456789ab.webp`,
        `stories/main-chapter/${JP_KEY}-0123456789ab.webp`,
      ],
    ),
  );
  try {
    await page.route('**/api/v1/admin/schedule/main-story-pictures', (route) =>
      route.fulfill({
        json: [KR_KEY, JP_KEY].map((name) => ({ key: `stories/main-chapter/${name}`, url: art })),
      }),
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await signUp(page, E2E_ADMIN_SUBJECT, '시험운영');
    await page.goto('/admin/schedule');
    const draft = JSON.stringify({
      sourceUrl: SOURCE_URL,
      noticeDate: '2026-01-01',
      entries: [
        {
          kind: 'main_story',
          startsAt: '2026-01-03T11:00+09:00',
          part: 2,
          volume: 'Vol.2 가짜 편',
          chapter: 1,
          half: 'first',
        },
      ],
    });
    await page.getByRole('textbox', { name: '초안(JSON)', exact: true }).fill(draft);
    const previewButton = page.getByRole('button', { name: '미리보기', exact: true });
    await previewButton.click();
    const group = page.getByRole('group', { name: /그림$/ });
    await group.getByRole('checkbox', { name: '다른 지역 그림도 보기' }).check();
    await group.getByRole('radio', { name: new RegExp(JP_KEY) }).check();
    await expect(previewButton).not.toHaveAttribute('aria-disabled', 'true');
    await expect(group.getByRole('radio', { name: new RegExp(JP_KEY) })).toBeChecked();

    const option = group.locator('label', { hasText: JP_KEY });
    const key = option.locator('.schedule-picture-key');
    await expect(key).toHaveAttribute('title', JP_KEY);
    const lineCount = await key.evaluate((el) => {
      const lineHeight = Number.parseFloat(getComputedStyle(el).lineHeight);
      return Math.round(el.getBoundingClientRect().height / lineHeight);
    });
    expect(lineCount).toBe(1);
    // The key is longer than its row, so it really is cut.
    expect(await key.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    const [optionBox, groupBox] = await Promise.all([option.boundingBox(), group.boundingBox()]);
    expect(optionBox!.x + optionBox!.width).toBeLessThanOrEqual(
      groupBox!.x + groupBox!.width + 0.5,
    );
    const scroll = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(scroll.scroll).toBeLessThanOrEqual(scroll.client);
  } finally {
    await withDatabase((db) =>
      db.query(`delete from ${table('story_pictures')} where name in ($1, $2)`, [KR_KEY, JP_KEY]),
    );
  }
});

// The 업데이트 소식 form's 서버 choice (rules §9, 51.2c): the plate radio row, each part a 44px
// press on one row, at a phone and a desktop width.
for (const width of [390, 1440]) {
  test(`the 업데이트 소식 서버 is a plate radio row at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await signUp(page, E2E_ADMIN_SUBJECT, '시험운영');
    await page.goto('/admin/schedule');
    const servers = page.getByRole('group', { name: '서버', exact: true });
    await expect(servers.getByRole('radio')).toHaveCount(2);
    const parts = servers.locator('.segments.is-plate > .segment');
    await expect(parts).toHaveCount(2);
    const boxes = await parts.evaluateAll((each) =>
      each.map((part) => part.getBoundingClientRect()).map(({ top, height }) => ({ top, height })),
    );
    for (const box of boxes) expect(box.height).toBeGreaterThanOrEqual(44);
    expect(boxes[0].top).toBe(boxes[1].top);
  });
}

// A form's quiet first action starts its words on the labels' edge (its side padding is taken back).
for (const width of [390, 1280]) {
  test(`the 업데이트 소식 수정 취소 starts on the form's edge at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await signUp(page, E2E_ADMIN_SUBJECT, '시험운영');
    await page.goto('/admin/schedule');
    await page.getByRole('textbox', { name: '제목' }).fill('e2e 소식');
    await page.getByRole('textbox', { name: '공지 날짜' }).fill('2026-01-01');
    await page.getByRole('textbox', { name: '공지 주소' }).fill(SOURCE_URL);
    await page.getByRole('button', { name: '추가' }).click();
    await expect(shown(page, '추가했습니다.')).toBeVisible();
    await page.getByRole('button', { name: '수정', exact: true }).click();
    const cancel = page.getByRole('button', { name: '수정 취소' });
    const form = page.locator('form').filter({ has: cancel });
    const words = await cancel.evaluate((button) => {
      const range = document.createRange();
      range.selectNodeContents(button);
      return range.getBoundingClientRect().left;
    });
    const label = await form
      .getByText('제목', { exact: true })
      .evaluate((node) => node.getBoundingClientRect().left);
    expect(Math.abs(words - label)).toBeLessThanOrEqual(1);
  });
}
