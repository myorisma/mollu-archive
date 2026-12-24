import { expect, type Page, test } from '@playwright/test';
import { seriousViolations } from './editor';
import { applyDarkTheme } from './theme-attribute';

// Not served in the 2026-12-24 release (user: "오늘은 빼기"); the stage-preset version brings it back.
test.skip(true, 'the 보물찾기 simulator is not routed in this release');

// 보물찾기 시뮬레이터, the manual board (docs/design/direction.md 92.3, checks 92.5): a 9 × 5 board
// with three made-up item kinds, at 1920, 1440, 1280, 390 and 320 in light and dark. With
// MOLLU_SHOTS_DIR set, each width and theme is taken into that folder for the review by eye.

const THEMES = ['light', 'dark'] as const;
const WIDTHS = [1920, 1440, 1280, 390, 320];
const SHOTS = process.env.MOLLU_SHOTS_DIR;

async function fillBoard(
  page: Page,
  cols: number,
  rows: number,
  items: [number, number, number][],
) {
  await page.locator('#tr-cols').fill(String(cols));
  await page.locator('#tr-rows').fill(String(rows));
  for (const [index, [w, h, n]] of items.entries()) {
    await page.getByRole('button', { name: '+ 보물 추가' }).click();
    const letter = 'ABCD'[index];
    await page.getByRole('textbox', { name: `보물 ${letter} 가로` }).fill(String(w));
    await page.getByRole('textbox', { name: `보물 ${letter} 세로` }).fill(String(h));
    await page.getByRole('textbox', { name: `보물 ${letter} 개수` }).fill(String(n));
  }
}

async function mark(page: Page, cell: RegExp, pick: string) {
  await page.getByRole('button', { name: cell }).click();
  await page.getByRole('menuitem', { name: pick, exact: true }).click();
}

async function openMidGame(page: Page) {
  await page.goto('/stories/events/treasure');
  await expect(page.getByRole('heading', { level: 1, name: '보물찾기 시뮬레이터' })).toBeVisible();
  await fillBoard(page, 9, 5, [
    [2, 3, 1],
    [2, 2, 2],
    [1, 2, 3],
  ]);
  await page.getByText('보물을 돌려 놓을 수 있음').click();
  await mark(page, /^1줄 1칸,/, '빈 칸');
  await mark(page, /^3줄 5칸,/, '보물 (모양 모름)');
  await mark(page, /^5줄 9칸,/, '보물 C');
}

/** Sideways scroll as the page allows it (scrollWidth hides up to 15px in Chromium). */
async function sideways(page: Page) {
  return page.evaluate(() => {
    window.scrollTo(9999, window.scrollY);
    const x = window.scrollX;
    window.scrollTo(0, window.scrollY);
    return x;
  });
}

for (const theme of THEMES) {
  test(`the board fits and reads at each width (${theme})`, async ({ page }) => {
    test.setTimeout(120_000);
    if (theme === 'dark') await applyDarkTheme(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await openMidGame(page);

    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      const what = `${theme} ${width}`;
      expect.soft(await sideways(page), `${what}: no sideways scroll`).toBe(0);
      expect.soft(await seriousViolations(page), `${what}: axe`).toEqual([]);

      // The top cell: Bold % and 추천 in a 2px ink edge, no --sun fill; nothing says 추정.
      const top = page.locator('.tr-cell.is-top');
      await expect(top).toHaveCount(1);
      await expect(top).toContainText('추천');
      const look = await top.evaluate((el) => {
        const s = getComputedStyle(el);
        const probe = document.createElement('span');
        probe.style.color = 'var(--ink)';
        el.append(probe);
        const ink = getComputedStyle(probe).color;
        probe.remove();
        return { width: s.borderTopWidth, edge: s.borderTopColor, ink, fill: s.backgroundColor };
      });
      expect.soft(look.width, `${what}: top edge`).toBe('2px');
      expect.soft(look.edge, `${what}: top edge is ink`).toBe(look.ink);
      expect.soft(look.fill, `${what}: no sun fill`).not.toBe('rgb(255, 216, 61)');
      await expect(page.getByText('추정')).toHaveCount(0);

      // Cells are 32px or more while the board box is 20rem or more (nine cells and 4px gaps), so
      // at 390 too; under it (320) 24px or more, with no sideways scroll (92.5).
      const sizes = await page.locator('.tr-board-wrap').evaluate((wrap) => ({
        board: wrap.getBoundingClientRect().width,
        least: Math.min(
          ...[...wrap.querySelectorAll('.tr-cell')].map((c) => c.getBoundingClientRect().width),
        ),
      }));
      const floor = sizes.board >= 320 || width >= 390 ? 32 : 24;
      expect.soft(sizes.least, `${what}: every cell`).toBeGreaterThanOrEqual(floor - 0.5);
      if (width <= 390) {
        // No zoom: the 9 cells and their gaps fill the board; each cell is square, its text on one
        // line inside it (about 26px at 320, an accepted pick).
        const fit = await page.locator('.tr-board-wrap').evaluate((wrap) => {
          const cells = [...wrap.querySelectorAll<HTMLElement>('.tr-cell')];
          const box = cells[0].getBoundingClientRect();
          const gap = Number.parseFloat(
            getComputedStyle(cells[0].parentElement as Element).columnGap,
          );
          return {
            filled: Math.abs(box.width * 9 + 8 * gap - wrap.getBoundingClientRect().width) < 1.5,
            square: cells.every(
              (c) =>
                Math.abs(c.getBoundingClientRect().height - c.getBoundingClientRect().width) < 1,
            ),
            inside: cells.every(
              (c) => c.scrollWidth <= c.clientWidth && c.scrollHeight <= c.clientHeight,
            ),
          };
        });
        expect.soft(fit, `${what}: cells share the width, square, text inside`).toEqual({
          filled: true,
          square: true,
          inside: true,
        });
      }

      const board = await page.locator('.tr-board-sec').boundingBox();
      const setup = await page.locator('.tr-setup').boundingBox();
      if (width < 900) {
        // Under 52rem one column, the board first.
        expect.soft((board?.y ?? 0) < (setup?.y ?? 0), `${what}: board first`).toBe(true);
      } else {
        expect
          .soft(Math.abs((board?.y ?? 0) - (setup?.y ?? 0)), `${what}: side by side`)
          .toBeLessThan(2);
      }
      const side = page.locator('.tr-side');
      if (width === 1920) {
        await expect(side).toBeVisible();
        await expect(side.getByText('보물별로 가장 높은 칸')).toBeVisible();
        await expect(side.getByText(/남은 보물 \d+개, 남은 칸 \d+개/)).toBeVisible();
      } else {
        await expect(side).toBeHidden();
      }
      if (SHOTS)
        await page.screenshot({ path: `${SHOTS}/treasure-${width}-${theme}.png`, fullPage: true });
    }
  });
}

test('the legend names items with sizes and the fill scales to the top cell', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openMidGame(page);
  const legend = page.locator('.tr-board-sec .tr-legend');
  await expect(legend).toContainText('보물 A 2×3');
  await expect(legend).toContainText('보물 B 2×2');
  await expect(legend).toContainText('보물 C 1×2');
  await expect(page.getByRole('button', { name: '5줄 9칸, 보물 C' })).toHaveText('C');
  await expect(page.locator('.tr-cell.is-top')).toHaveAttribute('style', /--tint: 24%/);
});

test('arrows move between cells and Enter opens the menu', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openMidGame(page);
  await page.getByRole('button', { name: /^2줄 2칸,/ }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('button', { name: /^2줄 3칸,/ })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('button', { name: /^3줄 3칸,/ })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: '빈 칸', exact: true })).toBeFocused();
  await expect(page.getByRole('menuitem', { name: '보물 A', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^3줄 3칸,/ })).toBeFocused();
});

test('too many layouts give the too-many line, never a number', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/stories/events/treasure');
  await fillBoard(page, 9, 9, [[1, 1, 40]]);
  await expect(page.getByText('칸이나 보물이 너무 많아 계산할 수 없습니다.').first()).toBeVisible();
  await expect(page.locator('.tr-pct')).toHaveCount(0);
});

test('a board with no possible layout says so', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/stories/events/treasure');
  await fillBoard(page, 1, 1, [[2, 1, 1]]);
  await expect(
    page.locator('.tr-board-sec .tr-status .hint.error', {
      hasText: '배치할 수 없습니다. 입력을 확인해 주세요.',
    }),
  ).toBeVisible();
});

test('the empty state, and no request from the page while it is used', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/stories/events/treasure');
  await expect(page.getByText('판 크기와 보물을 적으면 여기에 판이 나타납니다.')).toBeVisible();
  if (SHOTS)
    await page.screenshot({ path: `${SHOTS}/treasure-empty-1280-light.png`, fullPage: true });
  await page.waitForLoadState('networkidle');
  const asked: string[] = [];
  page.on('request', (request) => {
    if (['fetch', 'xhr'].includes(request.resourceType())) asked.push(request.url());
  });
  await fillBoard(page, 9, 5, [
    [2, 3, 1],
    [2, 2, 2],
  ]);
  await mark(page, /^1줄 1칸,/, '빈 칸');
  expect(asked).toEqual([]);
});
