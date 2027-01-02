import { expect, type Page, test } from '@playwright/test';
import { seriousViolations } from './editor';
import { applyDarkTheme } from './theme-attribute';

// 보물찾기 시뮬레이터 (docs/design/direction.md 92.6, checks 92.5 and 92.6): the event and round
// dropdowns, treasures placed by their shape with their pictures, and 추천 R1 (the yellow cells with
// a ★), at 1920, 1440, 1280, 390 and 320 in light and dark. The event answers and the pictures are
// made up (routes). With MOLLU_SHOTS_DIR set, each width and theme is taken into that folder.

const THEMES = ['light', 'dark'] as const;
const WIDTHS = [1920, 1440, 1280, 390, 320];
const SHOTS = process.env.MOLLU_SHOTS_DIR;
/** Event 847's simulator: its preset names the treasures (web/src/content/treasure/847.json). */
const EVENT_847 = '/stories/events/847/treasure';
const EVENT_861 = '/stories/events/861/treasure';
/** Made up, as long as the longest real preset event name. */
const REAL_LENGTH = '가짜 바다에서 피어난 송이 ~정정당당, 물놀이 승부~';
const LONG_NAME = '가짜 아주 긴 이름의 이벤트 ~끝까지 다 보여야 하는 부제~';
/** A made-up 1 × 1 PNG. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);
const SIZES = ['3x2', '3x1', '2x1', '4x2', '1x4', '3x3', '2x2', '1x2'];

/** Made-up answers: every preset event by a made-up name, each with a picture per size. */
async function fakeEvents(
  page: Page,
  {
    pictures = true,
    names: more = {},
  }: { pictures?: boolean; names?: Record<number, string> } = {},
) {
  const names: Record<number, string> = {
    861: '가짜 바다 이벤트',
    847: '가짜 수영 이벤트',
    842: LONG_NAME,
    840: '가짜 월병 이벤트',
    ...more,
  };
  await page.route('**/api/v1/events', (route) =>
    route.fulfill({
      json: {
        events: Object.entries(names).map(([id, name]) => ({
          eventId: Number(id),
          name,
          runs: [],
        })),
      },
    }),
  );
  await page.route('**/api/v1/events/*', (route) => {
    const id = Number(new URL(route.request().url()).pathname.split('/').at(-1));
    return route.fulfill({
      json: {
        eventId: id,
        name: names[id] ?? null,
        runs: [],
        currencies: [],
        pickups: [],
        olderRuns: [],
        stages: [],
        mainStoryChapters: [],
        rerunDiffers: false,
        treasures: pictures
          ? SIZES.map((s) => {
              const [width, height] = s.split('x').map(Number);
              return {
                width,
                height,
                boardUrl: `/fake-treasure/${id}-${s}-board.png`,
                iconUrl: `/fake-treasure/${id}-${s}-icon.png`,
              };
            })
          : [],
      },
    });
  });
  await page.route('**/fake-treasure/**', (route) =>
    route.fulfill({ body: PNG, contentType: 'image/png' }),
  );
}

async function open(page: Page, path = EVENT_847) {
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1, name: '보물찾기 시뮬레이터' })).toBeVisible();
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

const cell = (page: Page, name: RegExp) => page.getByRole('button', { name });
const tile = (page: Page, name: RegExp) => page.locator('.tr-tile-main').filter({ hasText: name });

for (const theme of THEMES) {
  test(`the board, the controls and the panel fit and read at each width (${theme})`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    if (theme === 'dark') await applyDarkTheme(page);
    await fakeEvents(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page);
    // A few marks and a placed treasure, as in a game.
    await cell(page, /^1줄 1칸,/).click();
    await cell(page, /^5줄 9칸,/).click();
    await tile(page, /라이플 물총/).click();
    await cell(page, /^2줄 2칸,/).click();
    await tile(page, /라이플 물총/).click();
    await expect(page.locator('.tr-placed')).toHaveCount(1);

    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      const what = `${theme} ${width}`;
      expect.soft(await sideways(page), `${what}: no sideways scroll`).toBe(0);
      expect.soft(await seriousViolations(page), `${what}: axe`).toEqual([]);

      // The status stays one line, at 320 too.
      const lineBox = await page.locator('.tr-status-line').evaluate((el) => ({
        height: el.getBoundingClientRect().height,
        lh: Number.parseFloat(getComputedStyle(el).fontSize) * 1.8,
      }));
      expect.soft(lineBox.height, `${what}: status on one line`).toBeLessThan(lineBox.lh);

      // R1: each best cell yellow with a 2px edge; the ★ only in cells of 3rem or more.
      const best = page.locator('.tr-cell.is-best');
      expect.soft(await best.count(), `${what}: a best cell`).toBeGreaterThan(0);
      const look = await best.first().evaluate((el) => {
        const star = el.querySelector('.tr-star');
        return {
          edge: getComputedStyle(el).borderTopWidth,
          width: el.getBoundingClientRect().width,
          star: star ? getComputedStyle(star).display !== 'none' : false,
          name: el.getAttribute('aria-label') ?? '',
        };
      });
      expect.soft(look.edge, `${what}: best edge`).toBe('2px');
      expect.soft(look.star, `${what}: ★ only from 3rem`).toBe(look.width >= 48);
      expect.soft(look.name, `${what}: best named`).toMatch(/, 가장 높은 칸$/);

      // Columns: board then panel side by side from 56rem of content; one column, board first, under.
      const board = await page.locator('.tr-board-sec').boundingBox();
      const side = await page.locator('.tr-side').boundingBox();
      if (width >= 1280)
        expect
          .soft(Math.abs((board?.y ?? 0) - (side?.y ?? 0)), `${what}: side by side`)
          .toBeLessThan(2);
      else expect.soft((board?.y ?? 0) < (side?.y ?? 0), `${what}: board first`).toBe(true);

      // 「방수 핸드폰 케이스」 on one line, not cut.
      const fit = await page
        .locator('.tr-tile-name', { hasText: '방수 핸드폰 케이스' })
        .evaluate((el) => ({
          whole: el.scrollWidth <= el.clientWidth,
          oneLine: el.getBoundingClientRect().height < 24,
        }));
      expect
        .soft(fit, `${what}: long name whole on one line`)
        .toEqual({ whole: true, oneLine: true });

      // Cells stay square, their text inside.
      const cells = await page
        .locator('.tr-board')
        .evaluate((b) =>
          [...b.querySelectorAll('.tr-cell')].every(
            (c) =>
              Math.abs(c.getBoundingClientRect().height - c.getBoundingClientRect().width) < 1 &&
              c.scrollWidth <= c.clientWidth,
          ),
        );
      expect.soft(cells, `${what}: cells square, text inside`).toBe(true);
      // The smallest cell (92.5): 32px at 390, 24px at 320.
      const side1 = (await page.locator('.tr-cell').first().boundingBox())?.width ?? 0;
      if (width === 390) expect.soft(side1, `${what}: cell size`).toBeGreaterThanOrEqual(32);
      if (width === 320) expect.soft(side1, `${what}: cell size`).toBeGreaterThanOrEqual(24);
      if (SHOTS)
        await page.screenshot({ path: `${SHOTS}/treasure-${width}-${theme}.png`, fullPage: true });
    }
  });
}

test('the event list shows every name whole, and a pick opens that event on round 1', async ({
  page,
}) => {
  await fakeEvents(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  const event = page.getByRole('combobox', { name: '이벤트' });
  await expect(event).toContainText('가짜 수영 이벤트');
  await event.click();
  await expect(page.getByRole('option')).toHaveText([
    '가짜 바다 이벤트',
    '가짜 수영 이벤트',
    LONG_NAME,
    '가짜 월병 이벤트',
  ]);
  const long = page.getByRole('option', { name: LONG_NAME });
  expect(await long.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await long.click();
  await expect(page).toHaveURL(/\/stories\/events\/842\/treasure$/);
  await expect(page.getByRole('combobox', { name: '회차' })).toContainText('1회차');
});

test('at 320 with 999 tickets the status parts wrap whole, and nothing scrolls sideways', async ({
  page,
}) => {
  await fakeEvents(page);
  await page.setViewportSize({ width: 320, height: 800 });
  await open(page);
  await page.getByLabel('티켓').fill('999');
  await expect(page.locator('.tr-status-line')).toContainText('남은 티켓 999장');
  expect(await sideways(page)).toBe(0);
  const parts = await page.locator('.tr-status-part').evaluateAll((all) =>
    all.map((el) => {
      const lh = Number.parseFloat(getComputedStyle(el).fontSize) * 1.8;
      return el.getBoundingClientRect().height < lh;
    }),
  );
  expect(parts).toEqual([true, true, true]);
  // The board and its right column stay inside the screen.
  const right = await page
    .locator('.tr-board-sec')
    .evaluate((el) => el.getBoundingClientRect().right);
  expect(right).toBeLessThanOrEqual(320);
  const cells = await page
    .locator('.tr-cell')
    .evaluateAll((all) => Math.max(...all.map((c) => c.getBoundingClientRect().right)));
  expect(cells).toBeLessThanOrEqual(right);
});

test('a name that fitted measures again at a new width: opened at 390, then 320', async ({
  page,
}) => {
  await fakeEvents(page, { names: { 847: REAL_LENGTH } });
  await page.setViewportSize({ width: 390, height: 800 });
  await open(page);
  const name = page.getByRole('combobox', { name: '이벤트' }).locator('.tr-fit');
  await expect(name).toHaveText(REAL_LENGTH);
  await expect(name).not.toHaveClass(/\bis-small\b/);
  await page.setViewportSize({ width: 320, height: 800 });
  // Stepped down, or cut with its title; never clipped as it was.
  await expect(name).toHaveClass(/\bis-small\b/);
  const shown = await name.evaluate(
    (el) =>
      el.scrollWidth <= el.clientWidth ||
      (el.classList.contains('is-cut') && (el as HTMLElement).title === el.textContent),
  );
  expect(shown).toBe(true);
});

for (const width of [320, 360]) {
  test(`at ${width}, a long event name stays one line in its room, in the box and the list`, async ({
    page,
  }) => {
    await fakeEvents(page, { names: { 847: REAL_LENGTH } });
    await page.setViewportSize({ width, height: 800 });
    /** The name inside its row: whole, or stepped down and cut with its title; never under the chevron. */
    const fits = (el: Element) => {
      const name = el.querySelector('.tr-fit') as HTMLElement;
      const row = el.getBoundingClientRect();
      const pad = Number.parseFloat(getComputedStyle(el).paddingRight);
      const box = name.getBoundingClientRect();
      const list = el.closest('[role="listbox"]')?.getBoundingClientRect();
      const whole = name.scrollWidth <= name.clientWidth;
      return {
        inRoom: box.right <= row.right - pad + 0.5 && (!list || row.right <= list.right + 0.5),
        oneLine: box.height < 24,
        shown: whole || (name.classList.contains('is-cut') && name.title === name.textContent),
        stepFirst: whole || name.classList.contains('is-small'),
      };
    };
    const good = { inRoom: true, oneLine: true, shown: true, stepFirst: true };
    for (const path of [EVENT_847, '/stories/events/842/treasure']) {
      await open(page, path);
      const event = page.getByRole('combobox', { name: '이벤트' });
      await expect(event).toContainText(path === EVENT_847 ? REAL_LENGTH : LONG_NAME);
      expect.soft(await event.evaluate(fits), `${path}: the box`).toEqual(good);
      await event.click();
      const list = page.getByRole('listbox');
      await expect(list).toBeVisible();
      for (const option of await page.getByRole('option').all())
        expect
          .soft(await option.evaluate(fits), `${path}: ${await option.textContent()}`)
          .toEqual(good);
      // The full name stays the option's name.
      await expect(page.getByRole('option', { name: LONG_NAME })).toHaveCount(1);
      // The longest real length at 12px: 「…」 in the list at 320 (216px of room), whole at 360.
      const real = page.getByRole('option', { name: REAL_LENGTH }).locator('.tr-fit');
      await expect(real).toHaveClass(/\bis-small\b/);
      if (width === 320) await expect(real).toHaveClass(/\bis-cut\b/);
      else await expect(real).not.toHaveClass(/\bis-cut\b/);
      const sides = await list.evaluate((el) => ({
        inside: el.scrollWidth <= el.clientWidth,
        onScreen: el.getBoundingClientRect().right <= window.innerWidth,
      }));
      expect.soft(sides, `${path}: the list`).toEqual({ inside: true, onScreen: true });
      expect.soft(await sideways(page), `${path}: no sideways scroll`).toBe(0);
      await page.keyboard.press('Escape');
    }
  });
}

test('the round list has one item per round; 다음 회차 on the last group starts it again', async ({
  page,
}) => {
  await fakeEvents(page);
  await open(page, EVENT_861);
  const round = page.getByRole('combobox', { name: '회차' });
  await round.click();
  const options = page.getByRole('option');
  await expect(options).toHaveCount(13);
  await expect(options.last()).toHaveText('13회차 이후');
  await options.last().click();
  await cell(page, /^1줄 1칸,/).click();
  await expect(cell(page, /^1줄 1칸, 빈 칸$/)).toBeVisible();
  await page.getByRole('button', { name: '다음 회차 ›' }).click();
  await expect(round).toContainText('13회차 이후');
  await expect(cell(page, /^1줄 1칸, 빈 칸$/)).toHaveCount(0);
});

test('with the mouse, the preview follows, turns by R, goes red where it does not fit and places by a click', async ({
  page,
}) => {
  await fakeEvents(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  await tile(page, /방수 핸드폰 케이스/).click();
  await expect(page.locator('.tr-hint')).toContainText('방수 핸드폰 케이스를 놓을 곳을 누르세요.');
  await expect(page.locator('.tr-hint kbd')).toBeVisible();
  // From 1줄 8칸 the 3×1 runs off the board: red, and a click places nothing.
  await cell(page, /^1줄 8칸,/).hover();
  await expect(page.locator('.tr-ghost')).toHaveClass(/\bis-bad\b/);
  await cell(page, /^1줄 8칸,/).click();
  await expect(page.locator('.tr-placed')).toHaveCount(0);
  // Turned by R it stands 3 tall and fits.
  await page.keyboard.press('r');
  await expect(page.locator('.tr-ghost')).not.toHaveClass(/\bis-bad\b/);
  await cell(page, /^1줄 8칸,/).click();
  await expect(page.locator('.tr-placed')).toHaveCount(1);
  await expect(cell(page, /^3줄 8칸, 방수 핸드폰 케이스, 3칸, 1줄 8칸부터 세로$/)).toBeVisible();
  // Its picture turns with it.
  await expect(page.locator('.tr-placed')).toHaveClass(/\bis-turned\b/);
  await expect(page.locator('.tr-placed .tr-pic')).toHaveCSS('transform', /matrix\(/);
  // A press on it takes it off.
  await cell(page, /^2줄 8칸, 방수/).click();
  await expect(page.locator('.tr-placed')).toHaveCount(0);
});

test('keyboard placing works without a pointer', async ({ page }) => {
  await fakeEvents(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  await tile(page, /선크림/).focus();
  await page.keyboard.press('Enter');
  await cell(page, /^1줄 1칸,/).focus();
  await page.keyboard.press('ArrowDown');
  await expect(cell(page, /^2줄 1칸,/)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(cell(page, /^3줄 1칸, 선크림, 2칸, 2줄 1칸부터 세로$/)).toBeVisible();
  // The focused cell under the treasure shows its ring over the picture.
  const under = cell(page, /^2줄 1칸, 선크림/);
  await expect(under).toBeFocused();
  await expect(under).toHaveCSS('z-index', '1');
  await page.keyboard.press('Escape');
  await expect(tile(page, /선크림/)).toHaveAttribute('aria-pressed', 'false');
});

test('861 has no names: 「3×2 보물」 over 「남은 1/1개」, the picture, and the word in the hint and ↻', async ({
  page,
}) => {
  await fakeEvents(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, EVENT_861);
  const first = page.getByRole('button', { name: '3×2 보물 남은 1/1개' });
  await expect(first.locator('.tr-pic')).toBeVisible();
  await expect(first.locator('.tr-tile-name')).toHaveText('3×2 보물');
  await expect(first.locator('.tr-tile-meta')).toHaveText('남은 1/1개');
  await expect(first.locator('.tr-tile-face')).toHaveText('');
  // Nothing runs under ↻, at 1440 and at 320.
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const clear = await page.locator('.tr-tile').evaluateAll((tiles) =>
      tiles.every((t) => {
        const turn = t.querySelector('.tr-turn');
        if (!turn) return true;
        const left = turn.getBoundingClientRect().left;
        return [...t.querySelectorAll('.tr-tile-name, .tr-tile-meta')].every(
          (n) => n.getBoundingClientRect().right <= left && n.scrollWidth <= n.clientWidth,
        );
      }),
    );
    expect.soft(clear, `${width}: clear of ↻`).toBe(true);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await first.click();
  await expect(page.locator('.tr-hint')).toContainText('3×2 보물을 놓을 곳을 누르세요.');
  await expect(page.getByRole('button', { name: '3×2 보물 돌리기' })).toBeVisible();
});

test('with the pictures missing, the letter stands in the picture places', async ({ page }) => {
  await fakeEvents(page, { pictures: false });
  await open(page);
  await expect(page.locator('.tr-tile-face').first()).toHaveText('A');
  await tile(page, /라이플 물총/).click();
  await cell(page, /^1줄 1칸,/).click();
  await expect(page.locator('.tr-placed .tr-letter')).toHaveText('A');
});

test.describe('on touch', () => {
  test.use({ hasTouch: true });

  test('the first tap shows the preview, a tap inside it places it', async ({ page }) => {
    await fakeEvents(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page);
    await tile(page, /선크림/).tap();
    await cell(page, /^1줄 1칸,/).tap();
    await expect(page.locator('.tr-ghost')).toBeVisible();
    await expect(page.locator('.tr-placed')).toHaveCount(0);
    await cell(page, /^2줄 1칸,/).tap();
    await expect(page.locator('.tr-placed')).toHaveCount(1);
    await expect(cell(page, /^2줄 1칸, 선크림, 2칸, 1줄 1칸부터 세로$/)).toBeVisible();
    // A preview that does not fit is moved by a tap inside it, never placed.
    await cell(page, /^5줄 9칸,/).tap();
    await expect(page.locator('.tr-ghost')).toHaveClass(/\bis-bad\b/);
    await cell(page, /^5줄 9칸,/).tap();
    await expect(page.locator('.tr-placed')).toHaveCount(1);
    await cell(page, /^4줄 9칸,/).tap();
    await expect(page.locator('.tr-ghost')).not.toHaveClass(/\bis-bad\b/);
    await cell(page, /^5줄 9칸,/).tap();
    await expect(page.locator('.tr-placed')).toHaveCount(2);
    // Let go and chosen again, it starts without the old preview.
    await tile(page, /라이플 물총/).tap();
    await cell(page, /^3줄 5칸,/).tap();
    await expect(page.locator('.tr-ghost')).toBeVisible();
    await tile(page, /라이플 물총/).tap();
    await tile(page, /라이플 물총/).tap();
    await expect(page.locator('.tr-ghost')).toHaveCount(0);
    // A tap on a placed one takes it off.
    await cell(page, /^1줄 1칸, 선크림/).tap();
    await expect(page.locator('.tr-placed')).toHaveCount(1);
  });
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
  await fakeEvents(page, { pictures: false });
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page);
  await page.waitForLoadState('networkidle');
  const asked: string[] = [];
  page.on('request', (request) => {
    if (['fetch', 'xhr'].includes(request.resourceType())) asked.push(request.url());
  });
  await cell(page, /^1줄 1칸,/).click();
  await tile(page, /선크림/).click();
  await cell(page, /^3줄 3칸,/).click();
  await page.getByRole('button', { name: '다음 회차 ›' }).click();
  expect(asked).toEqual([]);
});

test('the old address goes on to the newest preset event; an event with none is not served', async ({
  page,
}) => {
  await fakeEvents(page);
  await page.goto('/stories/events/treasure');
  await expect(page).toHaveURL(/\/stories\/events\/861\/treasure$/);
  await expect(page.getByRole('combobox', { name: '이벤트' })).toContainText('가짜 바다 이벤트');
  await page.goto('/stories/events/1/treasure');
  await expect(page.getByText('없는 주소라 홈으로 왔어요')).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test('an event with a preset links its simulator under its head, as a white button', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.route('**/api/v1/events/861', (route) =>
    route.fulfill({
      json: {
        eventId: 861,
        name: '가짜 바다 이벤트',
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
        treasures: [],
      },
    }),
  );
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
});
