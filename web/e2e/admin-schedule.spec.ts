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
  page.getByText(text).and(page.locator(':not([aria-live])'));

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

async function clearSchedule(): Promise<void> {
  await withDatabase(async (db) => {
    await db.query(`delete from ${table('schedule_entries')}`);
    await db.query(`delete from ${table('forecast_baselines')}`);
    await db.query(`delete from ${table('update_notices')}`);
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

  await page.getByRole('textbox', { name: '초안(JSON)' }).fill(DRAFT);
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

test('the update notice list passes axe with its item counts', async ({ page }) => {
  await signUp(page, E2E_ADMIN_SUBJECT, '시험운영');
  await page.goto('/admin/schedule');
  // One Korean notice with saved items, one with none, and a Japanese one (design 71.6).
  await page.getByRole('textbox', { name: '초안(JSON)' }).fill(DRAFT);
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
  await page.getByRole('textbox', { name: '초안(JSON)' }).fill(draft);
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
    await page.getByRole('textbox', { name: '초안(JSON)' }).fill(draft);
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
    if (!optionBox || !groupBox) throw new Error('no option or group box');
    expect(optionBox.x + optionBox.width).toBeLessThanOrEqual(groupBox.x + groupBox.width + 0.5);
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

// The 업데이트 소식 form's 서버 choice (design 51.2): native radios beside their names, not the
// text-field box of the input family, at a phone and a desktop width.
for (const width of [390, 1440]) {
  test(`the 업데이트 소식 서버 radios keep their native size at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await signUp(page, E2E_ADMIN_SUBJECT, '시험운영');
    await page.goto('/admin/schedule');
    const servers = page.getByRole('group', { name: '서버', exact: true });
    await expect(servers.getByRole('radio')).toHaveCount(2);
    for (const name of ['한국', '일본']) {
      const radio = servers.getByRole('radio', { name });
      const box = await radio.boundingBox();
      expect(box?.width).toBeLessThan(40);
      expect(box?.height).toBeLessThan(40);
      // The name sits right beside its radio, not across the form.
      const gap = await radio.evaluate((input) => {
        const range = document.createRange();
        range.selectNode(input.nextSibling as Node);
        return range.getBoundingClientRect().left - input.getBoundingClientRect().right;
      });
      expect(gap).toBeLessThan(24);
    }
  });
}
