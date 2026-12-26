import { expect, type Page, test } from '@playwright/test';
import { expectFits } from './editor';
import { SEASONS, serve } from './raids-data';
import { applyDarkTheme } from './theme-attribute';

// 순위 보상 and 점수 보상 on the boss page (spec 4.1; direction.md 88.8 to 88.10), in Chromium and
// WebKit: made-up rewards with names as long as the real ones, at 320, 390, 1280 and 1920, light
// and dark, and in forced colours. No sideways scroll, axe, every name, band and score on one line,
// and nothing moves when the pictures arrive late. KAITEN FX Mk.0 has only 대결전 seasons here, the
// next one ahead, so 대결전 is open and 총력전 folded.

/** A made-up 1 × 1 PNG standing in for every reward and grade picture. */
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

const GRADES = ['platinum', 'gold', 'silver', 'bronze'] as const;
const picture = (name: string) => `/e2e-reward/${name}.png`;
const item = (
  id: number,
  name: string,
  amount: number,
  imageUrl: string | null = picture(`i${id}`),
) => ({
  kind: 'item',
  id,
  amount,
  name,
  imageUrl,
  expires: false,
});

const table = (content: string, server: string, bands: ([number, number | null] | null)[]) => ({
  content,
  server,
  grades: GRADES.map((grade, at) => ({
    grade,
    fromRank: bands[at]?.[0] ?? null,
    toRank: bands[at]?.[1] ?? null,
    imageUrl: picture(`grade-${grade}`),
    rewards: [
      { ...item(3, '청휘석 같은 가짜 재화', 1200 - at * 200), kind: 'currency' },
      item(9, '상급 가짜 코인', 300 - at * 50),
      item(7, '가짜 코인', 575 - at * 75),
      ...(content === 'grand_assault'
        ? [{ ...item(8, '10회 가짜 모집 티켓', 1), expires: true }]
        : []),
    ],
    trophies: GRADES.slice(at),
  })),
});

const KR: [number, number | null][] = [
  [1, 12000],
  [12001, 55000],
  [55001, 100000],
  [100001, null],
];
const JP: [number, number | null][] = [
  [1, 20000],
  [20001, 120000],
  [120001, 240000],
  [240001, null],
];

/** 58 tiers, as a real season: the longest names and amounts among them, one without a picture. */
const TIERS = Array.from({ length: 58 }, (_, at) => ({
  score: at < 4 ? 250_000 * (at + 1) : 1_000_000 * at * 10,
  rewards:
    at % 3 === 0
      ? [item(100 + at, '파손된 머리가 자라는 인형', 3_000_000)]
      : [
          item(200 + at, '수리된 머리가 자라는 인형', 12),
          item(
            300 + at,
            at === 5 ? '그림 없는 가짜 재료' : '가짜 활동 보고서',
            6,
            at === 5 ? null : picture(`s${at}`),
          ),
        ],
}));

const REWARDS = {
  rankRewards: [
    table('total_assault', 'kr', KR),
    table('total_assault', 'jp', JP),
    table('grand_assault', 'kr', KR),
    table('grand_assault', 'jp', [null, null, null, null]),
  ],
  trophies: GRADES.map((grade) => ({ terrain: 'street', grade, imageUrl: picture(`t-${grade}`) })),
  scoreRewards: [{ seasonId: 201, region: 'global', tiers: TIERS }],
};

/** The made-up rewards for KAITEN, the pictures after [delay] ms. */
async function serveRewards(page: Page, delay = 0) {
  await serve(page);
  await page.route('**/api/v1/bosses/kaiten/rewards', (route) => route.fulfill({ json: REWARDS }));
  await page.route('**/e2e-reward/*.png', async (route) => {
    if (delay) await new Promise((done) => setTimeout(done, delay));
    await route.fulfill({ contentType: 'image/png', body: PIXEL });
  });
}

const section = (page: Page) => page.getByRole('main').locator('section.raid-rewards');

/** Opens the folded 총력전 and every tier, then waits for the font. */
async function openAll(page: Page) {
  await page.goto('/raids/kaiten');
  await expect(section(page).getByRole('heading', { level: 2, name: '순위 보상' })).toBeVisible();
  await section(page).getByRole('button', { name: '총력전 순위 보상 보기' }).click();
  await section(page).getByRole('button', { name: '모든 구간 보기' }).click();
  await expect(
    section(page).getByRole('list', { name: '대결전 시즌 37 점수 보상' }).getByRole('listitem'),
  ).toHaveCount(58);
  await page.evaluate(() => document.fonts.ready);
}

/**
 * The texts that wrap (rules §6) or spill out of the section, and with [cut] false the reward names
 * cut with "…" (allowed only in the 320 box, after the smaller size): none expected.
 */
async function brokenLines(page: Page, cut = false) {
  return section(page).evaluate((box, cut) => {
    const right = box.getBoundingClientRect().right;
    const selector =
      '.raid-reward, .raid-rank-grade, .raid-rank-band, .raid-score, .kind-word, h2, .raid-muted';
    return [...box.querySelectorAll<HTMLElement>(selector)]
      .filter((each) => each.offsetParent !== null)
      .filter((each) => {
        const rect = each.getBoundingClientRect();
        const name = each.querySelector<HTMLElement>('.raid-reward-name');
        const clipped = !cut && name !== null && name.scrollWidth > name.clientWidth + 1;
        return (
          each.getClientRects().length !== 1 ||
          rect.height > 32 ||
          rect.right > right + 0.5 ||
          clipped
        );
      })
      .map((each) => each.textContent);
  }, cut);
}

for (const theme of ['light', 'dark'] as const) {
  for (const width of [320, 390, 1280, 1920]) {
    test(`${theme} at ${width}: both blocks fit, names on one line, axe`, async ({
      page,
    }, testInfo) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await serveRewards(page);
      await page.setViewportSize({ width, height: 800 });
      await openAll(page);

      expect(await brokenLines(page, width === 320), 'nothing wraps or spills').toEqual([]);
      // Rows of picture, name and amount; the missing picture is the square, the same 24px box.
      const missing = section(page).locator('.raid-reward', { hasText: '그림 없는 가짜 재료' });
      await expect(missing.locator('.raid-reward-picture')).not.toHaveClass(/has-picture/);
      expect(await missing.locator('.raid-reward-picture').boundingBox()).toMatchObject({
        width: 24,
        height: 24,
      });
      if (width === 1920) {
        // Two score columns and the three-column rank rows (88.8, 88.10).
        const lefts = await section(page)
          .locator('.raid-scores > li')
          .evaluateAll(
            (list) => new Set(list.map((li) => Math.round(li.getBoundingClientRect().left))).size,
          );
        expect(lefts, 'two score columns').toBe(2);
      }
      await expectFits(page, width, `boss rewards ${theme}`);
      if (process.env.MOLLU_SCREENSHOTS)
        await section(page).screenshot({
          path: testInfo.outputPath(`${testInfo.project.name}-rewards-${theme}-${width}.png`),
        });
    });
  }
}

test('in forced colours the blocks fit and the missing square keeps its edge', async ({ page }) => {
  await serveRewards(page);
  await page.emulateMedia({ forcedColors: 'active' });
  await page.setViewportSize({ width: 390, height: 800 });
  await openAll(page);
  expect(await brokenLines(page)).toEqual([]);
  const edge = await section(page)
    .locator('.raid-reward-picture:not(.has-picture)')
    .first()
    .evaluate((square) => getComputedStyle(square).borderTopStyle);
  expect(edge).toBe('solid');
  await expectFits(page, 390, 'boss rewards in forced colours');
});

test('nothing moves when the pictures arrive late', async ({ page }) => {
  await serveRewards(page, 4000);
  await page.setViewportSize({ width: 1280, height: 800 });
  const pending = new Set<string>();
  page.on('request', (request) => {
    if (request.url().includes('/e2e-reward/')) pending.add(request.url());
  });
  page.on('requestfinished', (request) => pending.delete(request.url()));
  await openAll(page);
  const boxes = () =>
    section(page)
      .locator('li, .raid-reward')
      .evaluateAll((list) =>
        list.map((each) => {
          const rect = each.getBoundingClientRect();
          return [rect.x, rect.y, rect.width, rect.height].map(Math.round).join(',');
        }),
      );
  const before = await boxes();
  expect(pending.size, 'pictures still on their way').toBeGreaterThan(0);
  await expect.poll(() => pending.size, { timeout: 20_000 }).toBe(0);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => done(null))));
  expect(await boxes()).toEqual(before);
});

// The widest picker value: a three-digit season whose run crosses a year (made up, past, 대결전).
const WIDE_SEASON = {
  id: 203,
  bossKey: 'kaiten',
  content: 'grand_assault',
  terrain: 'street',
  armorTypes: [],
  jp: null,
  global: { display: '100', startsAt: '2025-12-30T02:00:00Z', endsAt: '2026-01-05T19:00:00Z' },
};

for (const width of [320, 390]) {
  test(`at ${width} the season picker's box and open list hold every value`, async ({ page }) => {
    // Known: at 320 the widest value runs past its room (about 251px in 191px); design picks the
    // short form. Remove this line with that fix.
    test.fail(width === 320, 'the widest picker value spills at 320');
    await serveRewards(page);
    await page.route('**/api/v1/seasons', (route) =>
      route.fulfill({ json: { seasons: [...SEASONS, WIDE_SEASON] } }),
    );
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/raids/kaiten');
    const box = section(page).getByRole('combobox', { name: '시즌' });
    await box.click();
    await expect(page.getByRole('option').first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const measured = await box.evaluate((element) => {
      const picker = element.closest('.raid-score-picker') as HTMLElement;
      const style = getComputedStyle(element);
      // The text room of the widest box: the picker's width less the box's side padding.
      const room =
        picker.clientWidth -
        Number.parseFloat(style.paddingInlineStart) -
        Number.parseFloat(style.paddingInlineEnd);
      const range = document.createRange();
      const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')].map(
        (option) => {
          range.selectNodeContents(option);
          const rect = option.getBoundingClientRect();
          return {
            text: option.textContent,
            words: Math.ceil(range.getBoundingClientRect().width),
            cut: option.scrollWidth > option.clientWidth + 1,
            outside: rect.right > document.documentElement.clientWidth + 0.5,
          };
        },
      );
      return {
        room: Math.floor(room),
        // The box's own words against the room (its scrollWidth counts the leaned plate drawn past it).
        boxCut: (() => {
          range.selectNodeContents(element);
          return range.getBoundingClientRect().width > room + 0.5;
        })(),
        widest: Math.max(...options.map((each) => each.words)),
        options: options.filter((each) => each.cut || each.outside || each.words > room),
      };
    });
    expect(
      measured,
      `picker at ${width}: text room ${measured.room}px, widest value ${measured.widest}px`,
    ).toMatchObject({ boxCut: false, options: [] });
  });
}
