import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import {
  MEMBER_SUBJECT,
  resetAccounts,
  setSignupOpen,
  signUp,
  table,
  withDatabase,
} from './accounts';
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
  });
}

async function seriousViolations(page: Page): Promise<string[]> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  return results.violations
    .filter((rule) => rule.impact === 'serious' || rule.impact === 'critical')
    .flatMap((rule) => rule.nodes.map((node) => `${rule.id}: ${node.target.join(' ')}`));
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
