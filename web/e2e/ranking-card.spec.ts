import { expect, type Page, test } from '@playwright/test';
import { expectFits } from './editor';
import { serve } from './raids-data';
import { applyDarkTheme } from './theme-attribute';

// 일본 서버 순위 on the boss page and the cut's line on /raids (direction.md 88.13; plan 7), in
// Chromium and WebKit, on made-up seasons and curves served by the test: the card, the drag zoom,
// 「+」 「−」 and 처음으로, the arrows across a wide gap, the value box inside the plot, 표로 보기,
// and no sideways scroll at 320, 390, 1280 and 1920, light and dark.

type Point = [number, number];

/** A made-up 총력전 curve: 1위 to 100위 each, then every 200 ranks, a drop at 21,070, a thin tail. */
function curve(): Point[] {
  const points: Point[] = [];
  for (let rank = 1; rank <= 100; rank++) points.push([rank, 52_000_000 - rank * 50_000]);
  for (let rank = 300; rank <= 21_000; rank += 200)
    points.push([rank, Math.round(46_000_000 - (rank / 21_000) * 8_700_000)]);
  points.push([21_069, 37_210_000], [21_070, 30_000_000]);
  for (let rank = 30_000; rank < 284_374; rank += 30_000)
    points.push([rank, Math.round(30_000_000 * (1 - rank / 284_374))]);
  points.push([284_374, 1_000]);
  return points;
}

const CURVE = curve();
const cutScore = (CURVE.find((point) => point[0] === 20_100) as Point)[1];

const band = (
  difficulty: string,
  rankFrom: number,
  rankTo: number,
  scoreFrom: number,
  scoreTo: number,
) => ({
  armorType: null,
  difficulty,
  runs: rankTo - rankFrom + 1,
  teamClears: 0,
  rankFrom,
  rankTo,
  scoreFrom,
  scoreTo,
});

/** 드럼통 게's 총력전 seasons 121 (일본 시즌 22) and 118 (19) in raids-data.ts. */
const ranking = (seasonId: number, cut: number) => ({
  seasonId,
  content: 'total_assault',
  source: 'plana',
  runs: 284_374,
  teamRuns: 20_000,
  teamsCompleteToRank: 20_000,
  hasOpeningOrder: true,
  platinumRank: 20_100,
  cut,
  difficulties: [
    band('torment', 1, 21_069, 37_210_000, 52_000_000),
    band('insane', 21_070, 284_374, 1_000, 30_000_000),
  ],
  importedAt: '2026-12-10T00:00:00Z',
});

/** A made-up 대결전 curve: 1위 past the cut to 25,870, a drop there, a tail past 10만위. */
function grandCurve(): Point[] {
  const points: Point[] = [];
  for (let rank = 1; rank <= 100; rank++) points.push([rank, 105_300_000 - rank * 1_000]);
  for (let rank = 200; rank <= 25_800; rank += 200)
    points.push([rank, Math.round(105_200_000 - (rank / 25_800) * 1_300_000)]);
  points.push([20_000, 104_192_248]);
  points.sort((a, b) => a[0] - b[0]);
  points.push([25_870, 102_900_000], [25_871, 101_400_000]);
  for (let rank = 28_000; rank < 124_374; rank += 8_000)
    points.push([rank, Math.round(101_000_000 * (1 - (rank - 28_000) / 200_000))]);
  points.push([124_374, 50_000_000]);
  return points.filter((point, at, all) => at === 0 || point[0] !== all[at - 1]?.[0]);
}

const GRAND_CURVE = grandCurve();
const grandCut = (GRAND_CURVE.find((point) => point[0] === 20_000) as Point)[1];

/** 카이텐's 대결전 season 201 (일본 대결전 시즌 40) in raids-data.ts: no bands, one sum of three armours. */
const GRAND = {
  ...ranking(201, grandCut),
  content: 'grand_assault',
  runs: 124_374,
  platinumRank: 20_000,
  difficulties: [],
};

const LIST = [ranking(121, cutScore), ranking(118, 35_000_000), GRAND];

async function serveRanking(page: Page) {
  await serve(page);
  await page.route('**/api/v1/ranking-stats/seasons', (route) =>
    route.fulfill({ json: { seasons: LIST } }),
  );
  await page.route('**/api/v1/ranking-stats/seasons/*', (route) => {
    const id = Number(new URL(route.request().url()).pathname.split('/').at(-1));
    const season = LIST.find((each) => each.seasonId === id);
    return season
      ? route.fulfill({ json: { season, curve: id === 201 ? GRAND_CURVE : CURVE } })
      : route.fulfill({
          status: 404,
          contentType: 'application/problem+json',
          json: { status: 404 },
        });
  });
}

const card = (page: Page) => page.locator('section.rank-card');
const plot = (page: Page) => card(page).locator('.rank-plot');
const note = (page: Page) => card(page).locator('.filter-note');

async function openCard(page: Page, width: number, boss = 'drum') {
  await serveRanking(page);
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/raids/${boss}`);
  await expect(card(page).getByRole('heading', { level: 2 })).toHaveText('일본 서버 순위');
  await expect(plot(page).locator('svg path.rank-line')).toHaveCount(1);
  await plot(page).scrollIntoViewIfNeeded();
}

/** The score at [rank] on a made-up curve, read off the line between stored points. */
function scoreAt(points: Point[], rank: number): number {
  const after = points.findIndex((point) => point[0] >= rank);
  const [b, a] = [points[after - 1], points[after]];
  if (!a) return points.at(-1)?.[1] ?? 0;
  if (!b || a[0] === rank) return a[1];
  return b[1] + ((a[1] - b[1]) * (rank - b[0])) / (a[0] - b[0]);
}

/** The score ticks on the plot, low to high. */
async function scoreTicks(page: Page) {
  return (await plot(page).locator('text.rank-tick').allTextContents())
    .filter((text) => text.endsWith('만'))
    .map((text) => Number(text.replace(/[,만]/g, '')) * 10_000)
    .sort((a, b) => a - b);
}

/** Points of the line inside the plot's columns but off it (88.13: nothing is clipped); the one
 * point past each end sits just outside the columns. */
const clipped = (page: Page) =>
  plot(page).evaluate((element) => {
    const rect = element.querySelector('clipPath rect') as SVGRectElement;
    const [x0, y0] = [rect.x.baseVal.value, rect.y.baseVal.value];
    const [x1, y1] = [x0 + rect.width.baseVal.value, y0 + rect.height.baseVal.value];
    const d = element.querySelector('path.rank-line')?.getAttribute('d') ?? '';
    return d
      .split(/[ML]/)
      .filter(Boolean)
      .map((pair) => pair.split(' ').map(Number))
      .filter(([x]) => (x ?? 0) >= x0 + 0.5 && (x ?? 0) <= x1 - 0.5)
      .filter(([, y]) => (y ?? 0) < y0 - 0.5 || (y ?? 0) > y1 + 0.5).length;
  });

/** Whether the line runs through the cut's labels, in the SVG's own units. */
const lineOnCutLabel = (page: Page) =>
  plot(page).evaluate((element) => {
    const svg = element.querySelector('svg') as SVGSVGElement;
    const origin = svg.getBoundingClientRect();
    const boxes = ['.rank-cut-name', '.rank-cut-value'].map((selector) => {
      const r = (element.querySelector(selector) as Element).getBoundingClientRect();
      return {
        x0: r.left - origin.left,
        x1: r.right - origin.left,
        y0: r.top - origin.top,
        y1: r.bottom - origin.top,
      };
    });
    const points = (element.querySelector('path.rank-line')?.getAttribute('d') ?? '')
      .split(/[ML]/)
      .filter(Boolean)
      .map((pair) => pair.split(' ').map(Number) as [number, number]);
    return points.some(([px, py], at) => {
      const next = points[at + 1];
      if (!next) return false;
      const [qx, qy] = next;
      return boxes.some((b) => {
        const a = Math.max(Math.min(px, qx), b.x0);
        const c = Math.min(Math.max(px, qx), b.x1);
        if (a > c) return false;
        const yAt = (x: number) => (qx === px ? py : py + ((qy - py) * (x - px)) / (qx - px));
        const [ya, yc] = qx === px ? [py, qy] : [yAt(a), yAt(c)];
        return Math.max(ya, yc) >= b.y0 && Math.min(ya, yc) <= b.y1;
      });
    });
  });

/** The plot's box and the value box, in page pixels. */
async function boxes(page: Page) {
  return plot(page).evaluate((element) => {
    const clip = element.querySelector('clipPath rect') as SVGRectElement;
    const svg = element.querySelector('svg') as SVGSVGElement;
    const origin = svg.getBoundingClientRect();
    const box = element.querySelector('.rank-box')?.getBoundingClientRect() ?? null;
    return {
      plot: {
        left: origin.left + clip.x.baseVal.value,
        top: origin.top + clip.y.baseVal.value,
        right: origin.left + clip.x.baseVal.value + clip.width.baseVal.value,
        bottom: origin.top + clip.y.baseVal.value + clip.height.baseVal.value,
      },
      box: box && { left: box.left, top: box.top, right: box.right, bottom: box.bottom },
    };
  });
}

test('the card opens on the newest season with data, 플래티넘 구간 first', async ({ page }) => {
  await openCard(page, 1280);
  await expect(card(page).getByRole('combobox', { name: '시즌' })).toContainText('일본 시즌 22');
  await expect(card(page).getByRole('button', { name: '플래티넘 구간' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(plot(page)).toHaveAttribute('role', 'group');
  await expect(plot(page)).toHaveAttribute(
    'aria-label',
    `일본 시즌 22 순위별 점수, 플래티넘 컷 20,100위 ${cutScore.toLocaleString('en-US')}점`,
  );
  // The band words above the plot (past the cut's band too, 88.13), the cut's line and its two labels.
  await expect(plot(page).locator('.rank-band')).toHaveText(['TORMENT', 'INSANE']);
  await expect(plot(page).locator('.rank-cut')).toHaveCount(1);
  await expect(plot(page).locator('.rank-cut-name')).toHaveText('플래티넘 컷');
  // A sideways drag on the plot leaves its page alone (88.13 "One gesture").
  await expect(plot(page).locator('svg')).toHaveCSS('touch-action', 'pan-y pinch-zoom');
  await expect(card(page).locator('.rank-past li')).toHaveCount(2);
});

for (const width of [320, 1440]) {
  test(`the 총력전 플래티넘 구간 runs to 1.2 × its cut rank at ${width}, its axis down to that score, unclipped`, async ({
    page,
  }) => {
    await openCard(page, width);
    // 88.13 "Ranges": 1위 to 1.2 × the cut rank (20,100 here), past the cut's band (TORMENT ends at
    // 21,069).
    const ranks = plot(page).locator('text.rank-tick').filter({ hasText: '위' });
    await expect(ranks.last()).toHaveText('24,120위');
    const scores = await scoreTicks(page);
    const step = (scores[1] ?? 0) - (scores[0] ?? 0);
    const lowest = scoreAt(CURVE, 24_120);
    expect(scores[0]).toBeLessThanOrEqual(lowest);
    expect(scores[0]).toBeGreaterThan(lowest - step);
    expect(scores.at(-1)).toBeGreaterThanOrEqual(CURVE[0]?.[1] ?? 0);
    expect(await clipped(page)).toBe(0);
    // The fall after 21,069 stays clear of the cut's labels, and both bands are named.
    expect(await lineOnCutLabel(page)).toBe(false);
    await expect(plot(page).locator('.rank-band')).toContainText(['TORMENT']);
    // Rank labels never crowd the end's: 8px at least between them.
    const gaps = await ranks.evaluateAll((texts) =>
      texts
        .map((text) => text.getBoundingClientRect())
        .map((r, at, all) => (all[at + 1]?.left ?? Infinity) - r.right),
    );
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(8);
  });
}

test("the cut's labels go left of the line when the curve runs past the cut near the top", async ({
  page,
}) => {
  // Made-up: nearly flat near 1위's score past the cut, then a late fall, so the line crosses the
  // labels' spot right of the cut line.
  const high: Point[] = [
    // 1위 on a round tick, so the flat part runs along the plot's top edge.
    [1, 60_000_000],
    [20_100, 59_900_000],
    [23_000, 59_800_000],
    [23_001, 30_000_000],
    [284_374, 1_000],
  ];
  await serveRanking(page);
  await page.route('**/api/v1/ranking-stats/seasons/121', (route) =>
    route.fulfill({ json: { season: LIST[0], curve: high } }),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/raids/drum');
  await expect(plot(page).locator('svg path.rank-line')).toHaveCount(1);
  const [label, cut] = await Promise.all([
    plot(page).locator('.rank-cut-name').boundingBox(),
    plot(page).locator('line.rank-cut').boundingBox(),
  ]);
  expect((label?.x ?? 0) + (label?.width ?? 0)).toBeLessThanOrEqual(cut?.x ?? 0);
  expect(await lineOnCutLabel(page)).toBe(false);
});

test('rank labels keep 8px from the end label, whatever the width', async ({ page }) => {
  // 전체 of a 총력전 ends at 284,374위; at some widths the round tick before it (25만위) would crowd it.
  await openCard(page, 1440);
  await card(page).getByRole('button', { name: '전체' }).click();
  for (let width = 700; width <= 1440; width += 20) {
    await page.setViewportSize({ width, height: 900 });
    // Polled: the plot redraws a moment after the window changes.
    await expect
      .poll(
        () =>
          plot(page)
            .locator('text.rank-tick')
            .filter({ hasText: '위' })
            .evaluateAll((texts) => {
              const rects = texts.map((text) => text.getBoundingClientRect());
              rects.sort((a, b) => a.left - b.left);
              return Math.min(...rects.map((r, at) => (rects[at + 1]?.left ?? Infinity) - r.right));
            }),
        { message: `at ${width}` },
      )
      .toBeGreaterThanOrEqual(8);
  }
});

test('a sideways drag zooms in, fits the score axis, and 처음으로 comes back', async ({ page }) => {
  await openCard(page, 1280);
  const { plot: area } = await boxes(page);
  const y = (area.top + area.bottom) / 2;
  await page.mouse.move(area.left + (area.right - area.left) * 0.1, y);
  await page.mouse.down();
  await page.mouse.move(area.left + (area.right - area.left) * 0.3, y, { steps: 8 });
  await expect(plot(page).locator('.rank-pick')).toHaveCount(1);
  await expect(plot(page).locator('.rank-box')).toHaveCount(0);
  await page.mouse.up();

  await expect(note(page)).toHaveText(
    /^[\d,]+~[\d,]+위를 크게 보는 중이에요\. 점수 축도 이 구간에 맞췄어요\.$/,
  );
  await expect(plot(page).locator('.rank-fit')).toHaveText('축 맞춤');
  await expect(card(page).getByRole('button', { name: '축소' })).not.toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await card(page).getByRole('button', { name: '처음으로' }).click();
  await expect(note(page)).toHaveText('그래프를 옆으로 끌면 그 구간을 크게 볼 수 있어요.');
  await expect(plot(page).locator('.rank-fit')).toHaveCount(0);
  await expect(card(page).getByRole('button', { name: '처음으로' })).toHaveCount(0);
});

test('a quick flick with no move in between still zooms', async ({ page }) => {
  await openCard(page, 1280);
  const { plot: area } = await boxes(page);
  const y = (area.top + area.bottom) / 2;
  const svg = plot(page).locator('svg');
  const at = (share: number) => ({
    clientX: area.left + (area.right - area.left) * share,
    clientY: y,
    pointerType: 'mouse',
    pointerId: 1,
    button: 0,
    isPrimary: true,
  });
  // Down and up with no pointermove rendered between: the release point alone makes the drag.
  await svg.dispatchEvent('pointerdown', at(0.1));
  await svg.dispatchEvent('pointerup', at(0.4));
  await expect(note(page)).toHaveText(/^[\d,]+~[\d,]+위를 크게 보는 중이에요\./);
  await expect(plot(page).locator('.rank-box')).toHaveCount(0);
});

test('「+」 and 「−」 zoom without a drag, and a pick under 100 ranks is widened', async ({
  page,
}) => {
  await openCard(page, 1280);
  const minus = card(page).getByRole('button', { name: '축소' });
  const plus = card(page).getByRole('button', { name: '확대' });
  await expect(minus).toHaveAttribute('aria-disabled', 'true');
  // Off stays drawn (88.13), not hidden as the editor's off buttons are.
  await expect(minus).toHaveCSS('opacity', '1');
  for (let press = 0; press < 12; press++)
    if ((await plus.getAttribute('aria-disabled')) !== 'true') await plus.click();
  await expect(plus).toHaveAttribute('aria-disabled', 'true');
  const [from, to] =
    ((await note(page).textContent()) ?? '').replace(/,/g, '').match(/\d+/g)?.map(Number) ?? [];
  expect((to ?? 0) - (from ?? 0)).toBe(100);
  await minus.click();
  await expect(plus).not.toHaveAttribute('aria-disabled', 'true');
  // 전체 leaves the zoom and shows its whole range.
  await card(page).getByRole('button', { name: '전체' }).click();
  await expect(minus).toHaveAttribute('aria-disabled', 'true');
  await expect(plot(page).locator('.rank-band')).toHaveText(['TORMENT', 'INSANE']);
});

test('the arrows move the point and never stick across a wide gap', async ({ page }) => {
  await openCard(page, 1280);
  await card(page).getByRole('button', { name: '전체' }).click();
  await plot(page).focus();
  const live = card(page).locator('.rank-live .visually-hidden');
  await page.keyboard.press('Home');
  await expect(live).toHaveText(/^1위, 51,950,000점, TORMENT|^1위, 51,950,000점, 토먼트/);
  const seen = [] as string[];
  for (let press = 0; press < 8; press++) {
    await page.keyboard.press('ArrowRight');
    seen.push((await live.textContent()) ?? '');
  }
  // Each press lands somewhere new, across the 30,000-rank gaps of the tail too.
  expect(new Set(seen).size).toBe(seen.length);
  await page.keyboard.press('End');
  await expect(live).toHaveText(/^284,374위, 1,000점/);
  // At both ends the value box stays inside the plot.
  for (const key of ['Home', 'End']) {
    await page.keyboard.press(key);
    const { plot: area, box } = await boxes(page);
    expect(box).not.toBeNull();
    if (!box) continue;
    expect(box.left).toBeGreaterThanOrEqual(area.left - 0.5);
    expect(box.right).toBeLessThanOrEqual(area.right + 0.5);
    expect(box.top).toBeGreaterThanOrEqual(area.top - 0.5);
    expect(box.bottom).toBeLessThanOrEqual(area.bottom + 0.5);
  }
});

test('at 390 on 전체 the value box never covers the cut line', async ({ page }) => {
  await openCard(page, 390);
  await card(page).getByRole('button', { name: '전체' }).click();
  await plot(page).focus();
  await page.keyboard.press('Home');
  for (let press = 0; press < 12; press++) {
    const overlap = await plot(page).evaluate((element) => {
      const box = element.querySelector('.rank-box')?.getBoundingClientRect();
      const cut = element.querySelector('line.rank-cut')?.getBoundingClientRect();
      if (!box || !cut) return false;
      return box.left < cut.right && cut.left < box.right;
    });
    expect(overlap).toBe(false);
    await page.keyboard.press('ArrowRight');
  }
});

/** Whether the plot's value box covers the cut line or its labels. */
const onCut = (page: Page) =>
  plot(page).evaluate((element) => {
    const box = element.querySelector('.rank-box')?.getBoundingClientRect();
    if (!box) return false;
    return ['line.rank-cut', '.rank-cut-name', '.rank-cut-value'].some((selector) => {
      const cut = element.querySelector(selector)?.getBoundingClientRect();
      return (
        !!cut &&
        box.left < cut.right &&
        cut.left < box.right &&
        box.top < cut.bottom &&
        cut.top < box.bottom
      );
    });
  });

// Unzoomed, the 24,000위 range leaves this curve a clear spot on the plot; the zoomed test below
// has none, so its box goes to the row.
test('at 320 on a 대결전 플래티넘 구간 the value box never covers the cut and the row never moves', async ({
  page,
}) => {
  await openCard(page, 320, 'kaiten');
  const controls = card(page).locator('.rank-controls');
  const height = (await controls.boundingBox())?.height;
  const outside = card(page).locator('.rank-zoom-value');
  const live = card(page).locator('.rank-live .visually-hidden');
  await plot(page).focus();
  await page.keyboard.press('Home');
  for (let press = 0; press < 20; press++) {
    expect(await onCut(page), `press ${press}`).toBe(false);
    expect((await controls.boundingBox())?.height, `press ${press}`).toBe(height);
    if ((await outside.count()) > 0) {
      // The same rank and score as the live text, which reads as before.
      const [rank, score] = ((await live.textContent()) ?? '').split(', ');
      await expect(outside).toHaveText(`${rank} · ${score}`);
      await expect(outside.locator('b')).toHaveText(rank ?? '');
      // The row never grows under the pointer, so the plot never jumps.
      expect((await controls.boundingBox())?.height, `press ${press}`).toBe(height);
      // The dot stays on the plot.
      await expect(plot(page).locator('.rank-pointer circle')).toHaveCount(1);
    }
    await page.keyboard.press('ArrowRight');
  }
  await page.keyboard.press('End');
  await expect(live).toHaveText(/^24,000위, /);
  // The longest ranks, from the end back, and the pointer over the plot.
  for (let press = 0; press < 20; press++) {
    expect(await onCut(page), `end press ${press}`).toBe(false);
    expect((await controls.boundingBox())?.height, `end press ${press}`).toBe(height);
    await page.keyboard.press('ArrowLeft');
  }
  const area = (await boxes(page)).plot;
  for (let step = 0; step <= 20; step++) {
    await page.mouse.move(
      area.left + ((area.right - area.left) * step) / 20,
      (area.top + area.bottom) / 2,
    );
    expect(await onCut(page), `hover ${step}`).toBe(false);
    expect((await controls.boundingBox())?.height, `hover ${step}`).toBe(height);
  }
  await page.evaluate(() => window.scrollTo(9999, 0));
  expect(await page.evaluate(() => window.scrollX)).toBe(0);
});

test('zoomed at 320 with the cut in range, the value box gets its own line and nothing moves', async ({
  page,
  browserName,
}) => {
  test.skip(browserName === 'webkit', 'a clear spot in WebKit');
  await openCard(page, 320, 'kaiten');
  const controls = card(page).locator('.rank-controls');
  const outside = card(page).locator('.rank-zoom-value:not(.is-empty)');
  await plot(page).focus();
  await page.keyboard.press('End');
  for (let press = 0; press < 11; press++) await page.keyboard.press('ArrowLeft');
  await card(page).getByRole('button', { name: '확대' }).click();
  await expect(card(page).getByRole('button', { name: '처음으로' })).toBeVisible();
  const height = (await controls.boundingBox())?.height;
  const check = async (label: string) => {
    expect((await controls.boundingBox())?.height, label).toBe(height);
    for (const name of ['축소', '확대'])
      expect((await card(page).getByRole('button', { name }).boundingBox())?.width, label).toBe(32);
    if ((await outside.count()) > 0)
      // Nothing spills past the box's border.
      expect(
        await outside.evaluate((element) => element.scrollWidth <= element.clientWidth),
        label,
      ).toBe(true);
  };
  await plot(page).focus();
  await page.keyboard.press('Home');
  let shown = 0;
  for (let press = 0; press < 20; press++) {
    if ((await outside.count()) > 0) shown++;
    await check(`press ${press}`);
    await page.keyboard.press('ArrowRight');
  }
  expect(shown).toBeGreaterThan(0);
  const area = (await boxes(page)).plot;
  for (let step = 0; step <= 10; step++) {
    await page.mouse.move(
      area.left + ((area.right - area.left) * step) / 10,
      (area.top + area.bottom) / 2,
    );
    await check(`hover ${step}`);
  }
  // The box goes with the pointer; the row keeps its height.
  await page.mouse.move(1, 1);
  await expect(outside).toHaveCount(0);
  await check('no box');
  await page.evaluate(() => window.scrollTo(9999, 0));
  expect(await page.evaluate(() => window.scrollX)).toBe(0);
});

for (const width of [360, 390]) {
  test(`at ${width} on a 대결전 플래티넘 구간 the value box stays on the plot, off the cut`, async ({
    page,
  }) => {
    await openCard(page, width, 'kaiten');
    await plot(page).focus();
    await page.keyboard.press('Home');
    for (let press = 0; press < 20; press++) {
      await expect(plot(page).locator('.rank-box')).toHaveCount(1);
      expect(await onCut(page), `press ${press}`).toBe(false);
      await expect(card(page).locator('.rank-zoom-value')).toHaveCount(0);
      await page.keyboard.press('ArrowRight');
    }
    // Zoomed, the row here is under 21rem too: the same height over the presses, the squares 32px.
    await card(page).getByRole('button', { name: '확대' }).click();
    const controls = card(page).locator('.rank-controls');
    const height = (await controls.boundingBox())?.height;
    await plot(page).focus();
    for (let press = 0; press < 10; press++) {
      await page.keyboard.press('ArrowRight');
      expect((await controls.boundingBox())?.height, `zoomed press ${press}`).toBe(height);
      expect((await card(page).getByRole('button', { name: '확대' }).boundingBox())?.width).toBe(
        32,
      );
    }
  });
}

test('표로 보기 reads every band, with the cut by its line', async ({ page }) => {
  await openCard(page, 390);
  await card(page).getByRole('button', { name: '표로 보기' }).click();
  const rows = card(page).locator('.rank-table tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.first().locator('.rank-cut-line')).toBeVisible();
  await expect(rows.first().locator('.rank-cut-line')).toHaveText('플래티넘 컷 20,100위');
  // At 390 the 순위 column goes and its range goes under the word.
  await expect(rows.first().locator('td.rank-col')).toBeHidden();
  await expect(rows.first().locator('.stat-level-line')).toBeVisible();
  await card(page).getByRole('button', { name: '그래프로 보기' }).click();
  await expect(plot(page)).toBeVisible();
});

test('6 「−」 after 6 「+」 show the whole view again, in both views of a 대결전', async ({
  page,
}) => {
  await openCard(page, 390, 'kaiten');
  const minus = card(page).getByRole('button', { name: '축소' });
  const plus = card(page).getByRole('button', { name: '확대' });
  for (const view of ['플래티넘 구간', '전체']) {
    await card(page).getByRole('button', { name: view }).click();
    for (let press = 0; press < 6; press++) await plus.click();
    for (let press = 0; press < 6; press++) {
      await expect(minus).not.toHaveAttribute('aria-disabled', 'true');
      await minus.click();
    }
    await expect(minus).toHaveAttribute('aria-disabled', 'true');
    await expect(card(page).getByRole('button', { name: '처음으로' })).toHaveCount(0);
    await expect(note(page)).toHaveText('그래프를 옆으로 끌면 그 구간을 크게 볼 수 있어요.');
  }
});

test('a 대결전: the sum of three armours, 1위와 차이, the table marks and the axes', async ({
  page,
}) => {
  await openCard(page, 1280, 'kaiten');
  await expect(card(page).locator('.rank-base')).toHaveText('일본 서버 기준, 세 장갑 점수 합계');
  const top = GRAND_CURVE[0]?.[1] ?? 0;
  await expect(card(page).locator('.rank-numbers > div')).toHaveText([
    `플래티넘 컷 (20,000위)${grandCut.toLocaleString('en-US')}점`,
    `1위와 차이${(top - grandCut).toLocaleString('en-US')}점`,
    '기록124,374개',
    `1위${top.toLocaleString('en-US')}점`,
  ]);
  // 플래티넘 구간 runs to 24,000위, 1.2 × the cut rank (88.13); this curve's drop at 25,870 lies past it. Its axis
  // fits 1위 to that rank, so no score runs off the plot.
  const ticks = plot(page).locator('.rank-tick');
  await expect(ticks.last()).toHaveText('24,000위');
  const scores = await scoreTicks(page);
  const step = (scores[1] ?? 0) - (scores[0] ?? 0);
  const bottom = scoreAt(GRAND_CURVE, 24_000);
  expect(scores[0]).toBeLessThanOrEqual(bottom);
  expect(scores[0]).toBeGreaterThan(bottom - step);
  expect(scores.at(-1)).toBeGreaterThanOrEqual(top);
  expect(scores.at(-1)).toBeLessThan(top + step);
  expect(await clipped(page)).toBe(0);
  // End reaches the range's end; the dot is on the line with its line down (none is pinned).
  await plot(page).focus();
  await page.keyboard.press('End');
  await expect(plot(page).locator('.rank-box-rank')).toHaveText('24,000위');
  await expect(plot(page).locator('.rank-pointer line')).toHaveCount(1);
  // 전체 shows the drop and ends at the last rank, read in full past 10만위.
  await card(page).getByRole('button', { name: '전체' }).click();
  await expect(ticks.last()).toHaveText('124,374위');
  // 표로 보기: 1위, 5,000위, 10,000위, the cut, the last.
  await card(page).getByRole('button', { name: '표로 보기' }).click();
  await expect(card(page).locator('.rank-table tbody th')).toHaveText([
    '1위',
    '5,000위',
    '10,000위',
    '20,000위 (컷)',
    '124,374위',
  ]);
  await expect(card(page).locator('.rank-table tr.is-cut')).toHaveCount(1);
});

for (const width of [320, 390]) {
  test(`the 대결전 season name fits its box at ${width}`, async ({ page }) => {
    await openCard(page, width, 'kaiten');
    const box = card(page).getByRole('combobox', { name: '시즌' });
    await expect(box).toContainText('일본 대결전 시즌 40');
    // The shown words end before the chevron's room (the box's end padding).
    const over = await box.evaluate((element) => {
      const shown = [...element.querySelectorAll('.dropdown-line')].find(
        (each) => getComputedStyle(each).display !== 'none',
      ) as HTMLElement;
      const words = document.createRange();
      words.selectNodeContents(shown);
      const end =
        element.getBoundingClientRect().right -
        Number.parseFloat(getComputedStyle(element).paddingRight);
      return words.getBoundingClientRect().right - end;
    });
    expect(over).toBeLessThanOrEqual(0.5);
  });
}

test('the season cards of /raids end with their own Japanese cut', async ({ page }) => {
  await serveRanking(page);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/raids?boss=drum');
  const lines = page.locator('.raid-jpcut');
  await expect(lines.first()).toBeVisible();
  await expect(lines).toHaveText([
    `일본 플래티넘 컷${cutScore.toLocaleString('en-US')}점`,
    '일본 플래티넘 컷35,000,000점',
  ]);
});

for (const theme of ['light', 'dark'] as const) {
  test(`no sideways scroll at 320, 390, 1280 and 1920 (${theme})`, async ({ page }) => {
    if (theme === 'dark') await applyDarkTheme(page);
    await openCard(page, 1280);
    for (const width of [320, 390, 1280, 1920]) {
      await expectFits(page, width, `일본 서버 순위 ${width} ${theme}`);
      // Every axis label is at least 12px.
      const sizes = await plot(page)
        .locator('text')
        .evaluateAll((texts) =>
          texts.map((text) => Number.parseFloat(getComputedStyle(text).fontSize)),
        );
      expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12);
    }
  });
}
