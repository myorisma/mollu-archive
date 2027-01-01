import { expect, type Page, test } from '@playwright/test';
import { expectFits } from './editor';
import { STUDENTS, serve } from './ranking-data';
import { applyDarkTheme } from './theme-attribute';

// 통계 검색 (/stats, direction.md 88.14), in Chromium and WebKit: made-up Japan ranking data with
// names as long as the real ones. The party steps by width, 펼치기 and 접기, the fewest card, a
// 대결전's 방어 타입, 학생 사용률 side by side and alone, and the states.

/** The left edges of the first card's party boards, rounded: how many share a row. */
async function boardRows(page: Page) {
  return page
    .locator('.rank-item:not(.is-fewest)')
    .first()
    .locator('.rank-party')
    .evaluateAll((parties) =>
      parties.map((party) => {
        const label = party.querySelector('.rank-party-label')?.getBoundingClientRect();
        const board = party.querySelector('.rank-board')?.getBoundingClientRect();
        return {
          top: Math.round(party.getBoundingClientRect().top),
          labelLeft: label && board ? label.right <= board.left + 1 : false,
        };
      }),
    );
}

const perRow = (rows: { top: number }[]) => rows.filter((row) => row.top === rows[0]?.top).length;

test.describe('통계 검색', () => {
  for (const theme of ['light', 'dark'] as const) {
    test(`fits every width, ${theme}`, async ({ page }) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await serve(page);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('/stats');
      await expect(page.getByRole('heading', { level: 1, name: '통계 검색' })).toBeVisible();
      await expect(page.locator('.rank-item').first()).toContainText(
        '전용무기를 가장 적게 쓴 클리어',
      );
      for (const width of [320, 390, 640, 768, 1024, 1280, 1440, 1920]) {
        await expectFits(page, width, `compositions ${theme}`);
      }
    });
  }

  test('shows the parties per row by the card’s width', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/stats');
    await expect(page.locator('.rank-item').nth(1)).toBeVisible();
    // 1440: three a row with labels at the left; the fourth party starts a new row.
    let rows = await boardRows(page);
    expect(perRow(rows)).toBe(3);
    expect(rows[3]?.top).toBeGreaterThan(rows[0]?.top ?? 0);
    expect(rows.every((row) => row.labelLeft)).toBe(true);
    // 1280: three a row, labels above.
    await page.setViewportSize({ width: 1280, height: 900 });
    rows = await boardRows(page);
    expect(perRow(rows)).toBe(3);
    expect(rows.some((row) => row.labelLeft)).toBe(false);
    // 390: one a line, label at the left.
    await page.setViewportSize({ width: 390, height: 800 });
    rows = await boardRows(page);
    expect(perRow(rows)).toBe(1);
    expect(rows.every((row) => row.labelLeft)).toBe(true);
    // 320: the small cards stay at 36px at least.
    await page.setViewportSize({ width: 320, height: 800 });
    const card = await page.locator('.rank-item:not(.is-fewest) .fcard').first().boundingBox();
    expect(card?.width ?? 0).toBeGreaterThanOrEqual(36);
  });

  test('opens and folds a composition, names every small card', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/stats');
    const first = page.locator('.rank-item:not(.is-fewest)').first();
    await expect(first).toContainText('클리어 4,385개');
    await expect(first).toContainText('21.7%');
    await expect(first).toContainText('4파티');
    await expect(page.locator('.rank-base')).toHaveText(
      /일본 서버, TORMENT\s*토먼트\s*823~21,069위 클리어 기준/,
    );
    // The folded head is one text line.
    const head = await first.locator('.rank-item-head').boundingBox();
    expect(head?.height ?? 0).toBeLessThan(30);
    const open = first.getByRole('button', { name: '1번 편성 펼치기' });
    await expect(open).toHaveAttribute('aria-expanded', 'false');
    await open.click();
    const fold = first.getByRole('button', { name: '1번 편성 접기' });
    await expect(fold).toHaveAttribute('aria-expanded', 'true');
    // Each party's opened line stays under its own party.
    const parties = first.locator('.rank-party');
    for (let at = 0; at < 4; at++) {
      await expect(parties.nth(at).locator('.rank-opening-head')).toHaveText(
        '시작 스킬 순서 · 클리어의 86.7%',
      );
    }
    await expect(first.locator('.rank-assist-note')).toHaveText(
      '클리어의 68.4%가 하루카(드레스)를 조력자로 썼어요.',
    );
    await expect(first.locator('li[title="하루카(드레스), 조력자"]')).toHaveCount(1);
    await fold.click();
    await expect(first.locator('.rank-opening')).toHaveCount(0);
    // The fewest card's names carry the build.
    const fewest = page.locator('.rank-item.is-fewest');
    await expect(fewest).toContainText('6,738위, 39,937,440점');
    await expect(fewest.locator('li[title="쇼쿠호 미사키, 전용무기 2"]')).toHaveCount(1);
    await expect(fewest.locator('li[title="미사카 미코토, 조력자, 5성"]')).toHaveCount(1);
    await expect(fewest.locator('.fcard-stars')).toHaveCount(9);
  });

  test('keeps one 방어 타입 pressed in a 대결전', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/stats?boss=kaiten');
    const types = page.getByRole('radiogroup', { name: '방어 타입' });
    await expect(types.getByRole('radio', { name: '경장' })).toBeChecked();
    await expect(page.locator('.rank-base')).toHaveText(
      /일본 서버, 경장 TORMENT\s*토먼트\s*클리어 기준 \(편성 자료 226,636위까지\)/,
    );
    // The plate's label takes the press, as a pointer would.
    await types.locator('label', { hasText: '경장' }).click();
    await expect(types.getByRole('radio', { name: '경장' })).toBeChecked();
    await types.locator('label', { hasText: '중장' }).click();
    await expect(types.getByRole('radio', { name: '중장' })).toBeChecked();
    await expect(page.getByRole('combobox', { name: '난이도' })).toContainText('INSANE');
    await expect(page.locator('.rank-item.is-fewest')).toContainText(
      '6,738위 (합계), 중장 39,937,440점',
    );
  });

  test('opens one student beside the list from 64rem, alone under it', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/stats?view=students');
    const rows = page.locator('.rank-usage-row');
    await expect(rows).toHaveCount(20);
    await expect(rows.first()).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('.rank-season-row')).toHaveCount(2);
    await expect(page.locator('.rank-season-row').first()).toContainText('경장');
    await expect(page.locator('.rank-season-row').nth(1)).toContainText('97.3%');
    await page.getByRole('button', { name: '더 보기' }).click();
    await expect(rows).toHaveCount(STUDENTS.length);
    await rows.nth(2).click();
    await expect(rows.nth(2)).toHaveAttribute('aria-current', 'true');
    await expect(page.getByRole('button', { name: '‹ 학생 사용률' })).toHaveCount(0);

    for (const width of [390, 320]) await expectFits(page, width, 'one student');
    await page.setViewportSize({ width: 390, height: 800 });
    await page.reload();
    await expect(page.getByRole('button', { name: '‹ 학생 사용률' })).toHaveCount(0);
    await rows.nth(5).scrollIntoViewIfNeeded();
    const place = await page.evaluate(() => window.scrollY);
    await rows.nth(5).click();
    await expect(rows).toHaveCount(0);
    await expectFits(page, 390, 'one student alone');
    await page.getByRole('button', { name: '‹ 학생 사용률' }).click();
    await expect(rows.nth(5)).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(place);
  });

  test('shows the states', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/stats?boss=hod');
    await expect(page.locator('.list-empty')).toContainText('아직 집계된 시즌이 없어요');
    await expect(page.locator('.list-count')).toHaveCount(0);

    await page.goto('/stats?include=19');
    await expect(page.locator('.list-empty')).toContainText('조건에 맞는 클리어가 없어요');
    await page.getByRole('button', { name: '조건 초기화' }).last().click();
    await expect(page).toHaveURL(/\/stats$/);
    await expect(page.locator('.rank-item').first()).toBeVisible();
  });

  test('says when the statistics fail', async ({ page }) => {
    await serve(page, { failStats: true });
    await page.goto('/stats');
    await expect(page.getByRole('alert')).toHaveText('통계를 불러오지 못했어요.');
    await expect(page.getByRole('button', { name: '다시 불러오기' })).toBeVisible();
  });
});
