import { expect, type Page, test } from '@playwright/test';
import { expectFits } from './editor';
import { serve } from './raids-data';
import { applyDarkTheme } from './theme-attribute';

// 일본 서버 순위 on the boss page and the cut's line on /raids (direction.md 88.13; plan 7), in
// Chromium and WebKit, on made-up seasons, curves and score bars served by the test: 플래티넘 구간
// (the score curve) and its zoom, 전체 (the rank curve) and its value line, a season with no score
// bars, one with neither a cut nor bars, 표로 보기, and no sideways scroll at 320 to 1920.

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

/** A made-up 대결전 curve: 1위 to the cut, the last score before the drop under the 플래티넘 axis, a drop at 25,870, a tail past 100,000위. */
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

/** Score bars that match [points]: the runs in each 1만 from the lowest score up (only bars with runs). */
function barsOf(points: Point[]) {
  const rankAt = (score: number) => {
    const first = points[0] as Point;
    if (score > first[1]) return 0;
    for (let at = 1; at < points.length; at++) {
      const [r1, s1] = points[at - 1] as Point;
      const [r2, s2] = points[at] as Point;
      if (score >= s2) return s1 === s2 ? r2 : r1 + ((s1 - score) / (s1 - s2)) * (r2 - r1);
    }
    return (points.at(-1) as Point)[0];
  };
  const bars: [number, number][] = [];
  const low = Math.floor((points.at(-1) as Point)[1] / 10_000) * 10_000;
  for (let from = low; from <= (points[0] as Point)[1]; from += 10_000) {
    const count = Math.round(rankAt(from)) - Math.round(rankAt(from + 10_000));
    if (count > 0) bars.push([from, count]);
  }
  return { width: 10_000, bars };
}

/** 카이텐's 대결전 season 201 (일본 대결전 시즌 40) in raids-data.ts: no bands, one sum of three armours. */
const GRAND = {
  ...ranking(201, grandCut),
  content: 'grand_assault',
  runs: 124_374,
  platinumRank: 20_000,
  difficulties: [],
};

const LIST = [ranking(121, cutScore), ranking(118, 35_000_000), GRAND];

/** The seasons with [change] on each, and score bars unless [bars] is false. */
async function serveRanking(
  page: Page,
  { bars = true, change = {} }: { bars?: boolean; change?: Record<string, unknown> } = {},
) {
  const list = LIST.map((season) => ({ ...season, ...change }));
  await serve(page);
  await page.route('**/api/v1/ranking-stats/seasons', (route) =>
    route.fulfill({ json: { seasons: list } }),
  );
  await page.route('**/api/v1/ranking-stats/seasons/*', (route) => {
    const id = Number(new URL(route.request().url()).pathname.split('/').at(-1));
    const season = list.find((each) => each.seasonId === id);
    const points = id === 201 ? GRAND_CURVE : CURVE;
    return season
      ? route.fulfill({
          json: { season, curve: points, scoreBars: bars ? barsOf(points) : null },
        })
      : route.fulfill({
          status: 404,
          contentType: 'application/problem+json',
          json: { status: 404 },
        });
  });
}

const card = (page: Page) => page.locator('section.rank-card');
const plot = (page: Page) => card(page).locator('.rank-plot');
const read = (page: Page) => card(page).locator('.rank-read');
const live = (page: Page) => card(page).locator('p.visually-hidden[aria-live]');
const range = (page: Page) => card(page).locator('.rank-zoom-range');
const button = (page: Page, name: string) => card(page).getByRole('button', { name, exact: true });

async function openCard(
  page: Page,
  width: number,
  boss = 'drum',
  served?: Parameters<typeof serveRanking>[1],
) {
  await serveRanking(page, served);
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`/raids/${boss}`);
  await expect(card(page).getByRole('heading', { level: 2 })).toHaveText('일본 서버 순위');
  await expect(plot(page).locator('svg path.rank-area').first()).toBeVisible();
  await plot(page).scrollIntoViewIfNeeded();
}

/** The drawing, in page pixels. */
async function area(page: Page) {
  const box = await plot(page).locator('svg').boundingBox();
  if (!box) throw new Error('no drawing');
  return { left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height };
}

/** A sideways mouse drag over the plot from [from] to [to], as shares of its width. */
async function drag(page: Page, from: number, to: number) {
  const box = await area(page);
  const y = (box.top + box.bottom) / 2;
  await page.mouse.move(box.left + (box.right - box.left) * from, y);
  await page.mouse.down();
  await page.mouse.move(box.left + (box.right - box.left) * to, y, { steps: 8 });
  await expect(plot(page).locator('.rank-pick-band')).toHaveCount(1);
  await page.mouse.up();
}

test('the card opens on the newest season with data, 플래티넘 구간 first', async ({ page }) => {
  await openCard(page, 1280);
  await expect(card(page).getByRole('combobox', { name: '시즌' })).toContainText('일본 시즌 22');
  await expect(button(page, '플래티넘 구간')).toHaveAttribute('aria-pressed', 'true');
  await expect(plot(page)).toHaveAttribute('role', 'group');
  await expect(plot(page)).toHaveAttribute(
    'aria-label',
    /^일본 시즌 22 점수 분포, 플래티넘 컷 20,100위/,
  );
  await expect(card(page).getByRole('button', { name: /일본 서버 순위/ })).toBeVisible();
  await expect(plot(page).locator('.rank-cut-dash')).toHaveCount(1);
  await expect(read(page)).toHaveText('누르거나 올려 두면 그 점수의 순위가 나와요.');
  // A sideways drag on the plot leaves its page alone (88.13 "One gesture").
  await expect(plot(page).locator('svg')).toHaveCSS('touch-action', 'pan-y pinch-zoom');
  await expect(card(page).locator('.rank-past li')).toHaveCount(2);
});

test('플래티넘 구간: the keys read a score, Esc clears it, 「+」 and 「−」 zoom one step', async ({
  page,
}) => {
  await openCard(page, 1280);
  await plot(page).focus();
  await page.keyboard.press('Home');
  await expect(read(page).locator('b')).toHaveText(/^[\d,]+위$/);
  await expect(live(page)).toHaveText(/^[\d,]+만 점은 [\d,]+위예요\.$/);
  const first = await live(page).textContent();
  await page.keyboard.press('ArrowRight');
  await expect(live(page)).not.toHaveText(first ?? '');
  // The top bar, exactly: 1위 at 5,195만, TORMENT.
  await page.keyboard.press('End');
  await expect(read(page).locator('b')).toHaveText('1위');
  await expect(read(page)).toHaveText('1위5,195만 점 · TORMENT');
  await expect(live(page)).toHaveText('5,195만 점은 1위예요.');
  await page.keyboard.press('Escape');
  await expect(read(page)).toHaveText('누르거나 올려 두면 그 점수의 순위가 나와요.');

  const minus = button(page, '축소');
  const plus = button(page, '확대');
  await expect(minus).toHaveAttribute('aria-disabled', 'true');
  await plus.click();
  await expect(range(page)).toHaveText(/^[\d,]+만 ~ [\d,]+만 점$/);
  const once = await range(page).textContent();
  await plus.click();
  await expect(range(page)).not.toHaveText(once ?? '');
  // 「−」 goes back one step, then to the start.
  await minus.click();
  await expect(range(page)).toHaveText(once ?? '');
  await minus.click();
  await expect(range(page)).toHaveCount(0);
  await expect(minus).toHaveAttribute('aria-disabled', 'true');
});

test('플래티넘 구간: a sideways drag zooms in, and 「−」 takes it back', async ({ page }) => {
  await openCard(page, 1280);
  await drag(page, 0.2, 0.5);
  await expect(range(page)).toHaveText(/^[\d,]+만 ~ [\d,]+만 점$/);
  await button(page, '축소').click();
  await expect(range(page)).toHaveCount(0);
});

test('플래티넘 구간: a finger dragged sideways zooms in', async ({ page }) => {
  await openCard(page, 390);
  const box = await area(page);
  const svg = plot(page).locator('svg');
  const at = (share: number) => ({
    clientX: box.left + (box.right - box.left) * share,
    clientY: (box.top + box.bottom) / 2,
    pointerType: 'touch',
    pointerId: 7,
    isPrimary: true,
  });
  await svg.dispatchEvent('pointerdown', at(0.3));
  await svg.dispatchEvent('pointermove', at(0.45));
  await svg.dispatchEvent('pointermove', at(0.6));
  await svg.dispatchEvent('pointerup', at(0.6));
  await expect(range(page)).toHaveText(/^[\d,]+만 ~ [\d,]+만 점$/);
});

for (const width of [320, 390]) {
  test(`every word of a 대결전 over 1억 stays inside the drawing at ${width}, in both views`, async ({
    page,
  }) => {
    await openCard(page, width, 'kaiten');
    for (const view of ['플래티넘 구간', '전체']) {
      await button(page, view).click();
      const out = await plot(page).evaluate((element) => {
        const svg = (element.querySelector('svg') as SVGSVGElement).getBoundingClientRect();
        return [...element.querySelectorAll('svg text')]
          .map((text) => ({ text: text.textContent, box: text.getBoundingClientRect() }))
          .filter(({ box }) => box.left < svg.left - 0.5 || box.right > svg.right + 0.5)
          .map(({ text }) => text);
      });
      expect(out, view).toEqual([]);
    }
    // 전체's score labels here reach 1억: 「10,000만」 is drawn whole.
    await expect(plot(page).getByText('10,000만', { exact: true })).toBeVisible();
  });
}

test('전체: the value line reads a stored point, with its band, and a drag zooms by rank', async ({
  page,
}) => {
  await openCard(page, 1280);
  await button(page, '전체').click();
  await expect(button(page, '전체')).toHaveAttribute('aria-pressed', 'true');
  await expect(plot(page)).toHaveAttribute(
    'aria-label',
    `일본 시즌 22 순위별 점수, 플래티넘 컷 20,100위 ${cutScore.toLocaleString('en-US')}점`,
  );
  await expect(plot(page).getByText('플래티넘 컷 20,100위', { exact: true })).toBeVisible();
  await expect(plot(page).getByText('284,374위', { exact: true })).toBeVisible();
  // One number form on the scale: every rank in full with commas (88.13).
  await expect(plot(page).getByText('100,000위', { exact: true })).toBeVisible();
  await expect(plot(page).getByText(/만위$/)).toHaveCount(0);
  await expect(plot(page).getByText('순위 →', { exact: true })).toBeVisible();
  await plot(page).focus();
  await page.keyboard.press('Home');
  await expect(read(page).locator('b')).toHaveText('1위');
  await expect(read(page)).toContainText('5,195만 점 · TORMENT');
  await expect(live(page)).toHaveText('5,195만 점은 1위예요.');
  const seen = [] as string[];
  for (let press = 0; press < 6; press++) {
    await page.keyboard.press('ArrowRight');
    seen.push((await live(page).textContent()) ?? '');
  }
  // Each press lands somewhere new, across the 30,000-rank gaps of the tail too.
  expect(new Set(seen).size).toBe(seen.length);
  await page.keyboard.press('End');
  await expect(read(page).locator('b')).toHaveText('284,374위');

  await drag(page, 0.1, 0.3);
  await expect(range(page)).toHaveText(/^[\d,]+ ~ [\d,]+위$/);
  await button(page, '축소').click();
  await expect(range(page)).toHaveCount(0);
});

test('전체: 「+」 stops at 100 ranks and 「−」 steps back to the whole', async ({ page }) => {
  await openCard(page, 1280, 'kaiten');
  await button(page, '전체').click();
  const minus = button(page, '축소');
  const plus = button(page, '확대');
  let presses = 0;
  while ((await plus.getAttribute('aria-disabled')) !== 'true' && presses < 20) {
    await plus.click();
    presses++;
  }
  const [from, to] =
    ((await range(page).textContent()) ?? '').replace(/,/g, '').match(/\d+/g)?.map(Number) ?? [];
  expect((to ?? 0) - (from ?? 0)).toBe(100);
  for (let press = 0; press < presses; press++) await minus.click();
  await expect(minus).toHaveAttribute('aria-disabled', 'true');
  await expect(range(page)).toHaveCount(0);
});

test('a season with no score bars opens on 전체, and 플래티넘 구간 says so', async ({ page }) => {
  await openCard(page, 390, 'drum', { bars: false });
  await expect(button(page, '전체')).toHaveAttribute('aria-pressed', 'true');
  await button(page, '플래티넘 구간').click();
  const empty = card(page).locator('.list-empty');
  await expect(empty.locator('.list-empty-title')).toHaveText('이 시즌은 점수 분포가 아직 없어요.');
  await expect(empty.locator('.list-empty-hint')).toHaveText(
    '「전체」를 누르면 이 시즌의 순위 곡선을 볼 수 있어요.',
  );
  await button(page, '전체').click();
  await expect(plot(page).locator('svg path.rank-area').first()).toBeVisible();
});

test('a season with neither a cut nor score bars shows the rank curve with no switch', async ({
  page,
}) => {
  await openCard(page, 390, 'drum', { bars: false, change: { cut: null } });
  await expect(button(page, '플래티넘 구간')).toHaveCount(0);
  await expect(button(page, '전체')).toHaveCount(0);
  await expect(plot(page)).toHaveAttribute('aria-label', /^일본 시즌 22 순위별 점수/);
  await expect(plot(page).locator('.rank-cut-dash')).toHaveCount(0);
  await expect(plot(page).locator('.rank-ground')).toHaveCount(0);
});

test('at 320 the value line keeps its 40px in both views, picked or not', async ({ page }) => {
  await openCard(page, 320);
  for (const view of ['플래티넘 구간', '전체']) {
    await button(page, view).click();
    await expect(read(page)).toHaveText('누르면 그 점수의 순위가 나와요.');
    expect((await read(page).boundingBox())?.height, view).toBe(40);
    await plot(page).focus();
    for (const key of ['Home', 'ArrowRight', 'End']) {
      await page.keyboard.press(key);
      expect((await read(page).boundingBox())?.height, `${view} ${key}`).toBe(40);
    }
    await page.keyboard.press('Escape');
    // Zoomed too, the scale writes ranks in full (88.13).
    await button(page, '확대').click();
    await expect(plot(page).getByText(/만위$/)).toHaveCount(0);
    await button(page, '축소').click();
  }
  await page.evaluate(() => window.scrollTo(9999, 0));
  expect(await page.evaluate(() => window.scrollX)).toBe(0);
});

test('표로 보기 reads every band, with the cut by its line', async ({ page }) => {
  await openCard(page, 390);
  await button(page, '표로 보기').click();
  const rows = card(page).locator('.rank-table tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.first().locator('.rank-cut-line')).toBeVisible();
  await expect(rows.first().locator('.rank-cut-line')).toHaveText('플래티넘 컷 20,100위');
  // At 390 the 순위 column goes and its range goes under the word.
  await expect(rows.first().locator('td.rank-col')).toBeHidden();
  await expect(rows.first().locator('.stat-level-line')).toBeVisible();
  await button(page, '그래프로 보기').click();
  await expect(plot(page)).toBeVisible();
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
  // 전체 shows the drop and ends at the last rank, read in full past 100,000위.
  await button(page, '전체').click();
  await expect(plot(page).getByText('124,374위', { exact: true })).toBeVisible();
  // 표로 보기: 1위, 5,000위, 10,000위, the cut, the last.
  await button(page, '표로 보기').click();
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
      // Every label is at least 12px, the 11px counts on the score axis aside (88.13), in both views.
      for (const view of ['전체', '플래티넘 구간']) {
        await button(page, view).click();
        const sizes = await plot(page)
          .locator('text:not(.is-count)')
          .evaluateAll((texts) =>
            texts.map((text) => Number.parseFloat(getComputedStyle(text).fontSize)),
          );
        expect(Math.min(...sizes), `${width} ${view}`).toBeGreaterThanOrEqual(12);
        await expect(plot(page).getByText(/만위$/)).toHaveCount(0);
      }
    }
  });
}
