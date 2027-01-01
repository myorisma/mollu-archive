import { expect, type Page, test } from '@playwright/test';
import { seriousViolations } from './editor';
import { applyDarkTheme } from './theme-attribute';

// 보물찾기 시뮬레이터 with its presets (docs/design/direction.md 92.2, 92.3, checks 92.5): the page of
// event 861 opens on its first round group (a 9 × 5 board with three item kinds), at
// 1920, 1440, 1280, 390 and 320 in light and dark. With MOLLU_SHOTS_DIR set, each width and theme
// is taken into that folder for the review by eye.

const THEMES = ['light', 'dark'] as const;
const WIDTHS = [1920, 1440, 1280, 390, 320];
const SHOTS = process.env.MOLLU_SHOTS_DIR;
/** Event 861's simulator (web/src/content/treasure/861.json): the asserts below read its groups. */
const EVENT_861 = '/stories/events/861/treasure';

async function mark(page: Page, cell: RegExp, pick: string) {
  await page.getByRole('button', { name: cell }).click();
  await page.getByRole('menuitem', { name: pick, exact: true }).click();
}

async function openMidGame(page: Page) {
  await page.goto(EVENT_861);
  await expect(page.getByRole('heading', { level: 1, name: '보물찾기 시뮬레이터' })).toBeVisible();
  await expect(
    page.getByRole('group', { name: '회차' }).getByRole('button').first(),
  ).toHaveAttribute('aria-pressed', 'true');
  await mark(page, /^1줄 1칸,/, '빈 칸');
  await mark(page, /^3줄 5칸,/, '보물 (모양 모름)');
  await mark(page, /^5줄 9칸,/, '보물 C');
}

/** A made-up answer for event 861, so the name line and the event page read known words. */
const FAKE_NAME = '가짜 바다 이벤트';
async function fakeEvent861(page: Page) {
  await page.route('**/api/v1/events/861', (route) =>
    route.fulfill({
      json: {
        eventId: 861,
        name: FAKE_NAME,
        runs: [
          {
            runType: 'first',
            global: { startsAt: '2026-12-08T02:00:00Z', endsAt: '2026-12-22T01:59:00Z' },
          },
        ],
        currencies: [
          {
            itemId: 1,
            order: 1,
            name: null,
            region: 'jp',
            list: 'first',
            students: [{ studentId: 1, bonusBp: 1000 }],
          },
        ],
        pickups: [],
        olderRuns: [],
        stages: [],
        mainStoryChapters: [],
      },
    }),
  );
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
      // The event's name, one line; under 40rem one size down before the cut (rules 6).
      await expect
        .soft(page.locator('.tr-event'), `${what}: name size`)
        .toHaveCSS('font-size', width <= 390 ? '16px' : '18px');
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
  await expect(legend).toContainText('보물 A 3×2');
  await expect(legend).toContainText('보물 B 1×4');
  await expect(legend).toContainText('보물 C 3×1');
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

test('a round group loads its board; the events page links here', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/stories/events');
  await page.getByRole('link', { name: '보물찾기 시뮬레이터' }).click();
  await expect(page).toHaveURL(/\/stories\/events\/861\/treasure$/);
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1, name: '보물찾기 시뮬레이터' })).toBeVisible();
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await mark(page, /^1줄 1칸,/, '빈 칸');
  const second = page.getByRole('group', { name: '회차' }).getByRole('button').nth(1);
  await second.click();
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  // Another board: the marks are gone and its own treasures are listed.
  await expect(page.getByRole('button', { name: /^1줄 1칸, 빈 칸/ })).toHaveCount(0);
  await expect(page.locator('.tr-board-sec .tr-legend')).toContainText('보물 A 4×2');
});

test('the references page credits the board values', async ({ page }) => {
  await page.goto('/references');
  const link = page.getByRole('link', { name: 'alphaorderly/blueaka_game' });
  await expect(link).toHaveAttribute('href', 'https://github.com/alphaorderly/blueaka_game');
  await expect(page.getByRole('listitem').filter({ has: link })).toContainText(
    '보물찾기 판 구성 (treasure.alphaorderly.com)',
  );
});

test('no request from the page while it is used', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(EVENT_861);
  await expect(page.locator('.tr-cell').first()).toBeVisible();
  // The one request is the event itself, for its name, as the page opens.
  await page.waitForLoadState('networkidle');
  const asked: string[] = [];
  page.on('request', (request) => {
    if (['fetch', 'xhr'].includes(request.resourceType())) asked.push(request.url());
  });
  await mark(page, /^1줄 1칸,/, '빈 칸');
  await page.getByRole('group', { name: '회차' }).getByRole('button').nth(1).click();
  await mark(page, /^2줄 2칸,/, '보물 (모양 모름)');
  expect(asked).toEqual([]);
});

test('the old address goes on to the newest preset event; an event with none is not served', async ({
  page,
}) => {
  await fakeEvent861(page);
  await page.goto('/stories/events/treasure');
  await expect(page).toHaveURL(/\/stories\/events\/861\/treasure$/);
  await expect(page.getByRole('heading', { level: 1, name: '보물찾기 시뮬레이터' })).toBeVisible();
  await expect(page.locator('.tr-event')).toHaveText(FAKE_NAME);
  await page.goto('/stories/events/1/treasure');
  await expect(page.getByText('없는 주소라 홈으로 왔어요')).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test('an event with a preset links its simulator under its head, as a white button', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await fakeEvent861(page);
  await page.goto('/stories/events/861');
  const link = page.getByRole('link', { name: '보물찾기 시뮬레이터' });
  await expect(link).toHaveClass(/\big-sub\b/);
  const box = await link.boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  // After the run lines, before the first currency section (90.2).
  const runs = await page.locator('.ev-runs').boundingBox();
  const section = await page.locator('.ev-currency').first().boundingBox();
  expect((box?.y ?? 0) > (runs?.y ?? 0)).toBe(true);
  expect((box?.y ?? 0) + (box?.height ?? 0) <= (section?.y ?? 0)).toBe(true);
  await link.click();
  await expect(page).toHaveURL(/\/stories\/events\/861\/treasure$/);
  await expect(page.locator('.tr-event')).toHaveText(FAKE_NAME);
});
