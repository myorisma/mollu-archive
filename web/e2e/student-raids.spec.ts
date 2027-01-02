import { expect, type Locator, type Page, test } from '@playwright/test';
import { detailStudent } from '../src/testing/studentDetail';
import { seriousViolations } from './editor';

// 학생 상세's tab 「총력전·대결전」 (direction.md 106.6) in the browser: the four cells, the season
// rows from 320 to 1920 with no wrapped name and no sideways scroll, 육성 opened at 390, the tab
// scrolled into view, the empty box, and 「자료 준비 중」 before the rank groups are read. Every
// answer is made up and served by the test; the clock is fixed so the last year holds the seasons.

const NOW = new Date('2027-01-02T03:00:00Z');
const STUDENT = detailStudent(97_001, '가나다(크리스마스)', { familyName: '가나다라마바' });
const NEW_ONE = detailStudent(97_002, '가나(수영복)');

// A long made-up boss name, about as long as the longest real one.
const BOSSES = [
  { key: 'b-long', name: '가나다라마 FX Mk.0' },
  { key: 'b-short', name: '가나' },
  { key: 'b-mid', name: '가나다라마바' },
];

const run = (startsAt: string, endsAt: string, display: string) => ({ display, startsAt, endsAt });
const SEASONS = [
  {
    id: 1,
    content: 'grand_assault',
    bossKey: 'b-long',
    terrain: 'street',
    armorTypes: [],
    jp: run('2026-12-16T02:00:00Z', '2026-12-23T10:00:00Z', '40'),
  },
  {
    id: 2,
    content: 'total_assault',
    bossKey: 'b-mid',
    terrain: 'outdoor',
    armorTypes: [],
    jp: run('2026-12-02T02:00:00Z', '2026-12-09T10:00:00Z', '95'),
  },
  {
    id: 3,
    content: 'total_assault',
    bossKey: 'b-short',
    terrain: 'indoor',
    armorTypes: [],
    jp: run('2026-11-04T02:00:00Z', '2026-11-11T10:00:00Z', '94'),
  },
  {
    id: 4,
    content: 'total_assault',
    bossKey: 'b-long',
    terrain: 'street',
    armorTypes: [],
    jp: run('2026-10-07T02:00:00Z', '2026-10-14T10:00:00Z', '93'),
  },
];

const difficulty = (armorType: string | null, name: string, teamClears: number) => ({
  armorType,
  difficulty: name,
  teamClears,
  runs: teamClears,
});
const ranking = (seasonId: number, content: string, extra: object) => ({
  seasonId,
  content,
  armorCuts: [],
  difficulties: [],
  importedAt: '2027-01-01T00:00:00Z',
  platinumRank: 20_000,
  platinumTeamClears: [],
  top1000TeamClears: [],
  runs: 30_000,
  source: 'test',
  teamRuns: 30_000,
  teamsCompleteToRank: 20_000,
  ...extra,
});
// Season 3 has no file; season 4 has no row of the student.
const RANKINGS = [
  ranking(1, 'grand_assault', {
    difficulties: [difficulty('light', 'torment', 9000), difficulty('elastic', 'torment', 7000)],
    platinumTeamClears: [
      { armorType: 'light', clears: 20_000 },
      { armorType: 'elastic', clears: 20_000 },
    ],
    top1000TeamClears: [
      { armorType: 'light', clears: 1000 },
      { armorType: 'elastic', clears: 1000 },
    ],
  }),
  ranking(2, 'total_assault', {
    difficulties: [difficulty(null, 'lunatic', 300), difficulty(null, 'torment', 9700)],
    platinumTeamClears: [{ armorType: null, clears: 20_000 }],
    top1000TeamClears: [{ armorType: null, clears: 1000 }],
  }),
  // Nobody used the student here: 0% and no 육성.
  ranking(4, 'total_assault', {
    difficulties: [difficulty(null, 'torment', 500)],
    platinumTeamClears: [{ armorType: null, clears: 20_000 }],
    top1000TeamClears: [{ armorType: null, clears: 1000 }],
  }),
];

const usage = (
  seasonId: number,
  content: string,
  armorType: string | null,
  name: string,
  clears: number,
  ownClears: number,
  assistClears: number,
) => ({
  seasonId,
  content,
  armorType,
  difficulty: name,
  clears,
  ownClears,
  assistClears,
  teamClears: 0,
  ownBuilds: { star3: 5, star4: 9, weapon1: 6, weapon3: 1, weapon4: 4 },
  assistBuilds: {},
});
const group = (
  seasonId: number,
  content: string,
  armorType: string | null,
  within: string,
  clears: number,
) => ({
  seasonId,
  content,
  armorType,
  within,
  clears,
  ownClears: clears,
  assistClears: 3,
  teamClears: 0,
  ownBuilds: {},
  assistBuilds: {},
});

const ANSWER = {
  studentId: STUDENT.id,
  jpReleasedOn: '2024-03-01',
  seasons: [
    usage(1, 'grand_assault', 'light', 'torment', 2, 2, 1),
    usage(1, 'grand_assault', 'elastic', 'torment', 7000, 6500, 900),
    usage(2, 'total_assault', null, 'lunatic', 299, 290, 40),
    usage(2, 'total_assault', null, 'torment', 4000, 3900, 300),
  ],
  rankGroups: [
    group(1, 'grand_assault', 'light', 'top1000', 0),
    group(1, 'grand_assault', 'elastic', 'top1000', 998),
    group(1, 'grand_assault', 'elastic', 'platinum', 19_000),
    group(2, 'total_assault', null, 'top1000', 1000),
    group(2, 'total_assault', null, 'platinum', 12_345),
  ],
};

async function serve(page: Page, answer: object = ANSWER, id = STUDENT.id): Promise<void> {
  await page.clock.setFixedTime(NOW);
  for (const each of [STUDENT, NEW_ONE]) {
    await page.route(`**/api/v1/students/${each.id}`, (route) => route.fulfill({ json: each }));
  }
  await page.route(`**/api/v1/ranking-stats/students/${id}`, (route) =>
    route.fulfill({ json: answer }),
  );
  await page.route('**/api/v1/ranking-stats/seasons', (route) =>
    route.fulfill({ json: { seasons: RANKINGS } }),
  );
  await page.route('**/api/v1/seasons', (route) => route.fulfill({ json: { seasons: SEASONS } }));
  await page.route('**/api/v1/bosses', (route) => route.fulfill({ json: { bosses: BOSSES } }));
}

const main = (page: Page) => page.getByRole('main');

/** The texts among [lines] that wrap or are wider than their box (hidden words left out). */
const cutLines = (lines: Locator) =>
  lines.evaluateAll((all) =>
    all
      .filter((e) => {
        const rects: DOMRect[] = [];
        const walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (node.parentElement?.closest('.visually-hidden') || !node.textContent?.trim())
            continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          rects.push(...Array.from(range.getClientRects()));
        }
        const wraps =
          rects.length > 1 &&
          Math.max(...rects.map((rect) => rect.top)) >=
            Math.min(...rects.map((rect) => rect.bottom)) - 1;
        return wraps || e.scrollWidth > e.clientWidth + 1;
      })
      .map((e) => e.textContent),
  );

/**
 * The pairs of a row's drawn parts (season, date, boss, type, values, note) whose boxes cross; the
 * 육성 button is left out, as its 44px press area reaches into the next line on purpose.
 */
const overlaps = (rows: Locator) =>
  rows.evaluateAll((all) =>
    all.flatMap((row) => {
      const parts = [
        ...row.querySelectorAll<HTMLElement>(
          '.sr-name, .sr-date, .sr-boss-name, .sr-type, .sr-share, .sr-value-label, .sr-none',
        ),
      ]
        .map((e) => ({ text: e.textContent ?? '', box: e.getBoundingClientRect() }))
        .filter(({ box }) => box.width > 0 && box.height > 0);
      const found: string[] = [];
      parts.forEach((a, i) => {
        for (const b of parts.slice(i + 1)) {
          const x = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
          const y = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
          if (x > 1 && y > 1) found.push(`${a.text} × ${b.text}`);
        }
      });
      return found;
    }),
  );

const sideways = (page: Page) =>
  page.evaluate(() => {
    window.scrollTo(9999, window.scrollY);
    const x = window.scrollX;
    window.scrollTo(0, window.scrollY);
    return x;
  });

for (const width of [320, 390, 1280, 1440, 1920]) {
  test(`the tab at ${width}: four cells, the season rows, no wrapped name, no sideways scroll`, async ({
    page,
  }) => {
    await serve(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/students/${STUDENT.id}?tab=raids`);
    const tab = main(page).getByRole('tab', { name: '총력전·대결전' });
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    // The chosen tab is fully inside its row, also where the row scrolls sideways.
    const inRow = await tab.evaluate((node) => {
      const shown = node.getBoundingClientRect();
      const room = (node.parentElement as HTMLElement).getBoundingClientRect();
      return shown.left >= room.left - 1 && shown.right <= room.right + 1;
    });
    expect(inRow).toBe(true);

    const panel = main(page).getByRole('tabpanel');
    await expect(panel.getByRole('heading', { name: '최근 1년' })).toBeVisible();
    await expect(panel.getByText('일본 서버 2026.01.02 ~ 2027.01.01, 시즌 3개')).toBeVisible();
    const cards = panel.locator('.sr-card');
    await expect(cards).toHaveCount(4);
    // LUNATIC: 290/300 own and 40/300 borrowed, together past the share (never parts of it).
    await expect(cards.nth(2)).toContainText('99.7%');
    await expect(cards.nth(2)).toContainText('본인 96.7%, 조력자 13.3%');
    await expect(cards.nth(2)).toContainText('총력전 1개');

    await expect(panel.getByText('자료 없음: 이 시즌의 파일이 없습니다.')).toBeVisible();
    // A 대결전 has a row per type; its LUNATIC is 「—」.
    await expect(panel.locator('tbody').first().locator('.sr-row')).toHaveCount(2);
    // 2 of 9,000 is under 0.05%.
    await expect(panel.locator('.sr-row').first()).toContainText('<0.1%');

    const names = panel.locator(
      '.sr-card-label, .sr-part, .sr-name, .sr-date, .sr-boss-name, .sr-type, .sr-value-label, .sr-share, .sr-grow-button',
    );
    expect(await cutLines(names)).toEqual([]);
    // No part of a row drawn over another: rows with and without 육성, and the 자료 없음 row.
    expect(await overlaps(panel.locator('.sr-row'))).toEqual([]);
    expect(await sideways(page)).toBe(0);
  });
}

test('육성 opens below its row at 390 and folds again', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(`/students/${STUDENT.id}?tab=raids`);
  const panel = main(page).getByRole('tabpanel');
  const button = panel.getByRole('button', { name: '육성 ⌄' }).first();
  await button.click();
  const open = panel.getByRole('button', { name: '접기 ⌃' });
  await expect(open).toHaveAttribute('aria-expanded', 'true');
  const note = panel.locator('.sr-builds-note');
  await expect(note).toBeVisible();
  // TORMENT is the game's word with 토먼트 hidden after it (direction.md 100).
  await expect(note).toHaveText(
    '본인 편성 25개의 육성 (TORMENT토먼트 이상). 조력자는 빌려 온 학생이라 따로 셉니다.',
  );
  await expect(panel.getByRole('heading', { name: '5성의 고유 무기' })).toBeVisible();
  expect(await sideways(page)).toBe(0);
  expect(await seriousViolations(page)).toEqual([]);
  await open.click();
  await expect(note).toHaveCount(0);
});

// The narrow form: a later 대결전 type has its own line with 육성, and its four values stand in
// the first type's four columns.
for (const width of [320, 390, 1920]) {
  test(`at ${width} a later type's values line up with the first type's`, async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/students/${STUDENT.id}?tab=raids`);
    const grand = main(page).getByRole('tabpanel').locator('tbody').first();
    await expect(grand.locator('.sr-row')).toHaveCount(2);
    const boxes = await grand.locator('.sr-row').evaluateAll((rows) =>
      rows.map((row) =>
        [...row.querySelectorAll('.sr-value')].map((cell) => {
          const box = cell.getBoundingClientRect();
          return { left: Math.round(box.left), top: Math.round(box.top) };
        }),
      ),
    );
    const [first, later] = boxes as [
      { left: number; top: number }[],
      { left: number; top: number }[],
    ];
    expect(later).toHaveLength(4);
    // Four values on one line (two lines of two under a 20rem panel, as the first type).
    const lines = (cells: { top: number }[]) => new Set(cells.map((cell) => cell.top)).size;
    expect(lines(later)).toBe(lines(first));
    expect(later.map((cell) => cell.left)).toEqual(first.map((cell) => cell.left));
  });
}

test('the pressed 육성 stays in place when a panel above it folds', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto(`/students/${STUDENT.id}?tab=raids`);
  const panel = main(page).getByRole('tabpanel');
  await panel.getByRole('button', { name: '육성 ⌄' }).first().click();
  await expect(panel.locator('.sr-builds-note')).toHaveCount(1);
  // 총력전 시즌 95's 육성, below the open panel, near the top of the window.
  const lower = panel.locator('tbody').nth(1).getByRole('button', { name: '육성 ⌄' });
  await lower.evaluate((button) => window.scrollBy(0, button.getBoundingClientRect().top - 200));
  const before = await lower.evaluate((button) => button.getBoundingClientRect().top);
  await lower.click();
  await expect(panel.getByRole('button', { name: '접기 ⌃' })).toHaveCount(1);
  const after = await panel
    .getByRole('button', { name: '접기 ⌃' })
    .evaluate((button) => button.getBoundingClientRect().top);
  expect(Math.abs(after - before)).toBeLessThanOrEqual(1);
});

test('before the rank groups are read, 1,000위 안 and 플래티넘 안 say 자료 준비 중', async ({
  page,
}) => {
  await serve(page, { ...ANSWER, rankGroups: [] });
  await page.route('**/api/v1/ranking-stats/seasons', (route) =>
    route.fulfill({
      json: {
        seasons: RANKINGS.map((each) => ({
          ...each,
          platinumTeamClears: [],
          top1000TeamClears: [],
        })),
      },
    }),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/students/${STUDENT.id}?tab=raids`);
  const cards = main(page).getByRole('tabpanel').locator('.sr-card');
  await expect(cards.nth(0)).toContainText('자료 준비 중');
  await expect(cards.nth(1)).toContainText('자료 준비 중');
  await expect(cards.nth(3)).toContainText('시즌 3개');
});

test('a student with no season yet shows the empty box with its day', async ({ page }) => {
  const answer = { studentId: NEW_ONE.id, jpReleasedOn: '2026-12-24', seasons: [], rankGroups: [] };
  await serve(page, answer, NEW_ONE.id);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(`/students/${NEW_ONE.id}?tab=raids`);
  const panel = main(page).getByRole('tabpanel');
  await expect(panel.getByText('아직 일본 총력전·대결전 자료가 없습니다.')).toBeVisible();
  await expect(
    panel.getByText(
      '2026.12.24부터 편성 자료가 있는 시즌이 없습니다. 시즌이 저장되면 여기에 나옵니다.',
    ),
  ).toBeVisible();
  expect(await sideways(page)).toBe(0);
});
