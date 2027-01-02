import { expect, type Page, test } from '@playwright/test';
import { expectFits } from './editor';
import { BOSSES, serve } from './raids-data';
import { applyDarkTheme } from './theme-attribute';

// The boss page by content width (direction.md 88.16), in Chromium and WebKit, on the made-up bosses
// of raids-data.ts: with and without the tall picture, at 320, 390, 1024 and 1280 (side menu open
// and folded), 1440 and 1920. Phone under 40rem of content, band from 40rem (the two cards beside
// the tall card from 60rem), wide from 88rem; no sideways scroll; the cards' lines on one line.

/** A made-up 720 × 580 picture standing in for the tall boss picture: an SVG, drawn at any size. */
const TALL = `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="580"><rect width="720" height="580" fill="#8aa"/></svg>`;
/** A made-up 2:1 picture standing in for today's banner. */
const BANNER = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"><rect width="800" height="400" fill="#a88"/></svg>`;

/** 드럼통 게 (drum): the made-up 일본 시즌 22 of raids-data.ts (season 121) has a cut. */
const RANKING = {
  seasonId: 121,
  content: 'total_assault',
  source: 'plana',
  runs: 100_000,
  teamRuns: 20_000,
  teamsCompleteToRank: 20_000,
  hasOpeningOrder: true,
  platinumRank: 20_000,
  cut: 123_456_789,
  difficulties: [],
  importedAt: '2026-12-10T00:00:00Z',
};

async function open(
  page: Page,
  width: number,
  { tall, folded = false }: { tall: boolean; folded?: boolean },
) {
  await serve(page);
  await page.route('**/api/v1/bosses', (route) =>
    route.fulfill({
      json: {
        bosses: BOSSES.map((boss) =>
          boss.key === 'drum'
            ? {
                ...boss,
                bannerUrl: '/e2e-boss-layout/banner.svg',
                portraitUrl: tall ? '/e2e-boss-layout/tall.svg' : null,
              }
            : boss,
        ),
      },
    }),
  );
  await page.route('**/api/v1/ranking-stats/seasons', (route) =>
    route.fulfill({ json: { seasons: [RANKING] } }),
  );
  await page.route('**/api/v1/ranking-stats/seasons/*', (route) =>
    route.fulfill({ json: { season: RANKING, curve: [], scoreBars: null } }),
  );
  await page.route('**/e2e-boss-layout/*.svg', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: route.request().url().endsWith('/tall.svg') ? TALL : BANNER,
    }),
  );
  if (folded)
    await page.addInitScript(() =>
      localStorage.setItem('mollu-archive.nav-collapsed', 'collapsed'),
    );
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/raids/drum');
  await expect(page.getByRole('heading', { level: 1, name: '드럼통 게' })).toBeVisible();
  await expect(page.locator('.raid-glance-card')).toHaveCount(2);
  await expect(page.locator(tall ? '.raid-picture.is-tall' : '.raid-picture img')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

type Box = { x: number; y: number; width: number; height: number };

async function boxes(page: Page) {
  const box = async (selector: string) =>
    (await page.locator(selector).first().boundingBox()) as Box;
  return {
    head: await box('.raid-head'),
    about: await box('.raid-about'),
    recent: await box('.raid-glance-card:nth-child(1)'),
    cut: await box('.raid-glance-card:nth-child(2)'),
    tabs: await box('.raid-main [role="tablist"]'),
  };
}

const right = (box: Box) => box.x + box.width;
const bottom = (box: Box) => box.y + box.height;

/** Every line of the two cards on one line: no line is taller than one, none is cut. */
async function expectOneLineCards(page: Page, what: string) {
  const lines = await page.locator('.raid-glance-card > p').evaluateAll((list) =>
    list.map((p) => {
      const height = Number.parseFloat(getComputedStyle(p).lineHeight) || 24;
      return {
        text: p.textContent,
        one: p.scrollWidth <= p.clientWidth + 1 && p.getBoundingClientRect().height < height * 1.9,
      };
    }),
  );
  expect(
    lines.filter((line) => !line.one),
    `${what}: card lines on one line`,
  ).toEqual([]);
}

for (const width of [320, 390]) {
  test(`at ${width} one column: the tall card 17rem centred, facts, links, the cards stacked, then the tabs`, async ({
    page,
  }) => {
    await open(page, width, { tall: true });
    const at = await boxes(page);
    expect(Math.round(at.head.width), 'the tall card 17rem, or the width').toBe(
      Math.min(272, width - 32),
    );
    const page0 = await page.locator('.raid-boss').boundingBox();
    const middle = (page0?.x ?? 0) + (page0?.width ?? 0) / 2;
    expect(Math.abs(at.head.x + at.head.width / 2 - middle), 'centred').toBeLessThanOrEqual(1);
    expect(at.about.y, 'the facts under the card').toBeGreaterThanOrEqual(bottom(at.head));
    expect(at.recent.y).toBeGreaterThanOrEqual(bottom(at.about));
    expect(at.cut.y, 'the cards stacked').toBeGreaterThanOrEqual(bottom(at.recent));
    expect(at.tabs.y, 'then the tabs').toBeGreaterThanOrEqual(bottom(at.cut));
    // The tall card has no text and no ground.
    await expect(page.locator('.raid-head')).toHaveText('');
    await expect(page.locator('.raid-head img')).toHaveCount(0);
    await expectOneLineCards(page, `${width}`);
    await expectFits(page, width, `boss page ${width}`, { axe: width === 390 });
  });
}

// [card] is the tall card's width: 18rem under 60rem of content, 26rem from there; [beside] whether
// the two cards sit beside the card, under the facts.
const BAND = [
  { width: 1024, folded: false, card: 288, beside: false },
  { width: 1024, folded: true, card: 288, beside: false },
  { width: 1280, folded: false, card: 416, beside: true },
  { width: 1280, folded: true, card: 416, beside: true },
  { width: 1440, folded: false, card: 416, beside: true },
];

for (const { width, folded, card, beside } of BAND) {
  test(`at ${width}${folded ? ' folded' : ''} the band: the card ${card}px, the facts beside, then the tabs across`, async ({
    page,
  }) => {
    await open(page, width, { tall: true, folded });
    const at = await boxes(page);
    expect(Math.round(at.head.width)).toBe(card);
    expect(at.about.x, 'the facts beside the card').toBeGreaterThan(right(at.head));
    if (beside) {
      expect(at.recent.x, 'the cards beside the card').toBeGreaterThan(right(at.head));
      expect(at.recent.y, 'under the facts').toBeGreaterThanOrEqual(bottom(at.about));
    } else {
      expect(at.recent.y, 'the cards under the card').toBeGreaterThanOrEqual(bottom(at.head));
    }
    expect(Math.round(at.cut.y), 'the two in one row').toBe(Math.round(at.recent.y));
    expect(at.tabs.y, 'the tabs under both').toBeGreaterThanOrEqual(
      Math.max(bottom(at.head), bottom(at.cut)),
    );
    expect(Math.round(at.tabs.x), 'across from the left').toBe(Math.round(at.head.x));
    if (width === 1440) expect(at.tabs.y, 'the tabs in the first screen').toBeLessThan(900);
    await expectOneLineCards(page, `${width}`);
    await expectFits(page, width, `boss page ${width}`, { axe: false });
  });
}

for (const folded of [false, true]) {
  test(`at 1920${folded ? ' folded' : ''} the wide form: a 24rem column beside the tabs`, async ({
    page,
  }) => {
    await open(page, 1920, { tall: true, folded });
    const at = await boxes(page);
    expect(Math.round(at.head.width)).toBe(384);
    expect(at.about.y, 'the facts under the card').toBeGreaterThanOrEqual(bottom(at.head));
    expect(at.recent.y, 'the cards under the facts').toBeGreaterThanOrEqual(bottom(at.about));
    expect(Math.round(at.cut.y), 'side by side').toBe(Math.round(at.recent.y));
    // About 188px each, 14px in; each at least its content, so they share the column unevenly.
    expect(Math.round(right(at.cut) - at.recent.x), 'the two in the column').toBe(384);
    await expect(page.locator('.raid-glance-card').first()).toHaveCSS('padding-left', '14px');
    expect(at.tabs.x, 'the tabs at the right').toBeGreaterThan(right(at.head));
    expect(at.tabs.y, 'from the top').toBeLessThan(bottom(at.head));
    await expectOneLineCards(page, '1920');
    await expectFits(page, 1920, 'boss page 1920', { axe: !folded });
  });
}

test('without the tall picture: today’s picture whole at its own ratio, 30rem wide at 1920, the cards across in the band', async ({
  page,
}) => {
  await open(page, 1920, { tall: false });
  let at = await boxes(page);
  expect(Math.round(at.head.width)).toBe(480);
  // The 2:1 banner at its own ratio.
  expect(Math.round(at.head.height)).toBe(240);
  await expect(page.locator('.raid-head')).toHaveText('');

  await page.setViewportSize({ width: 1280, height: 900 });
  at = await boxes(page);
  expect(at.about.x).toBeGreaterThan(right(at.head));
  expect(at.recent.y, 'the cards across, under the card').toBeGreaterThanOrEqual(bottom(at.head));
  expect(Math.round(at.recent.x)).toBe(Math.round(at.head.x));
  await expectFits(page, 1280, 'boss page without the tall picture', { axe: false });

  await page.setViewportSize({ width: 390, height: 900 });
  await expectOneLineCards(page, '390 without the tall picture');
  await expectFits(page, 390, 'boss page without the tall picture 390', { axe: false });
});

test('the tabs: 스킬·능력치 first, 시즌 in the address, and 공격 타입 in the facts', async ({
  page,
}) => {
  await open(page, 1280, { tall: true });
  const tabs = page.getByRole('tablist', { name: '보스 정보 탭' }).getByRole('tab');
  // No rewards are served: no 보상 tab.
  await expect(tabs).toHaveText(['스킬·능력치', '시즌']);
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { level: 2, name: '능력치' })).toBeVisible();
  await expect(page.locator('.raid-facts')).toContainText('공격 타입관통(인세인 이상)');
  await expect(page.getByRole('link', { name: '보스 통계 ›' })).toHaveAttribute(
    'href',
    '/stats?boss=drum',
  );
  await tabs.nth(1).click();
  await expect(page).toHaveURL(/\/raids\/drum\?tab=seasons$/);
  await expect(page.getByRole('heading', { level: 2, name: '시즌' })).toBeVisible();
  // Kept under the tabs until 보스 통계 takes it (88.13).
  await expect(page.getByRole('heading', { level: 2, name: '일본 서버 순위' })).toBeVisible();
});

for (const width of [390, 1440]) {
  test(`at ${width} in dark the form holds and fits`, async ({ page }) => {
    await applyDarkTheme(page);
    await open(page, width, { tall: true });
    await expectOneLineCards(page, `${width} dark`);
    await expectFits(page, width, `boss page ${width} dark`);
  });
}

test('a tall picture that fails falls back to today’s picture whole, no text', async ({ page }) => {
  await open(page, 1280, { tall: false });
  await page.route('**/api/v1/bosses', (route) =>
    route.fulfill({
      json: {
        bosses: BOSSES.map((boss) =>
          boss.key === 'drum'
            ? {
                ...boss,
                bannerUrl: '/e2e-boss-layout/banner.svg',
                portraitUrl: '/e2e-boss-layout/gone.webp',
              }
            : boss,
        ),
      },
    }),
  );
  await page.route('**/e2e-boss-layout/gone.webp', (route) => route.fulfill({ status: 404 }));
  await page.goto('/raids/drum');
  await expect(page.locator('.raid-picture:not(.is-tall) img')).toBeVisible();
  await expect(page.locator('.raid-picture.is-tall')).toHaveCount(0);
  await expect(page.locator('.raid-boss')).not.toHaveClass(/has-tall/);
  await expect(page.locator('.raid-head')).toHaveText('');
});

// The two cards run the full width of their row in the band (88.16), past the 50rem cap: with
// today's picture at 1440 (about 70rem of content), with the tall picture under 60rem (1024).
for (const [width, tall] of [
  [1440, false],
  [1024, true],
] as const)
  test(`at ${width} ${tall ? 'with' : 'without'} the tall picture the cards reach the tabs' right edge`, async ({
    page,
  }) => {
    await open(page, width, { tall });
    const at = await boxes(page);
    expect(at.cut.y, 'under the head card').toBeGreaterThanOrEqual(bottom(at.head));
    expect(Math.round(right(at.cut))).toBe(Math.round(right(at.tabs)));
  });

/** A made-up 20 × 20 picture standing in for the terrain and type icons. */
const ICON = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="#888"/></svg>`;

// With neither picture the head card is the card of 52.1. In the narrow form (a column under
// 34rem) its banner band grows with the card's width, so the card grows too: at the 30rem card of
// the wide layout (from about 1750) no terrain, armour or attack word or icon goes below its
// bottom (qa of PR 704), with the words alone and with the icons. 10rem is its floor: a phone's
// card stays 160px (design, 2027-01-02).
for (const width of [320, 390, 1280, 1750, 1920, 2560])
  for (const icons of [false, true])
    test(`at ${width} the head card of 52.1 holds its last line whole${icons ? ', with icons' : ''}`, async ({
      page,
    }) => {
      await serve(page);
      if (icons) {
        await page.route('**/api/v1/icons', async (route) => {
          const response = await route.fetch();
          const body = await response.json();
          body.terrain = {
            street: '/e2e-head-icon.svg',
            outdoor: '/e2e-head-icon.svg',
            indoor: '/e2e-head-icon.svg',
          };
          body.type = { ...body.type, defense: '/e2e-head-icon.svg', attack: '/e2e-head-icon.svg' };
          await route.fulfill({ response, json: body });
        });
        await page.route('**/e2e-head-icon.svg', (route) =>
          route.fulfill({ contentType: 'image/svg+xml', body: ICON }),
        );
      }
      await page.setViewportSize({ width, height: 1080 });
      const iconServed = icons ? page.waitForResponse(/e2e-head-icon\.svg/) : null;
      await page.goto('/raids/drum');
      const card = page.locator('.raid-head .future-card');
      await expect(card).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      // The icons are CSS masks: wait until the picture they use has come.
      if (icons) await iconServed;
      const at = await card.evaluate((element) => {
        const bottom = element.getBoundingClientRect().bottom;
        return {
          over: [...element.querySelectorAll('*')]
            .filter((each) => each.getBoundingClientRect().bottom > bottom + 0.5)
            .map((each) => each.className),
          below: [...element.querySelectorAll('.ig-where > .icon-name')]
            .filter((each) => each.getBoundingClientRect().bottom > bottom + 0.5)
            .map((each) => each.textContent),
        };
      });
      expect(at.below, 'words below the card').toEqual([]);
      // Not scrollHeight: the words' navy fade (a ::before) runs 2rem past the card, which clips it.
      expect(at.over, 'nothing inside the card past its bottom').toEqual([]);
      // A phone card keeps the 10rem floor: 160px in Chromium; WebKit's lines need 163.5 at 390,
      // which 10rem alone would cut.
      if (width <= 390)
        expect(
          (await card.boundingBox())?.height ?? 0,
          'a phone card 160px at least',
        ).toBeGreaterThanOrEqual(159);
      if (width === 1920) {
        // The left column still fits the window, so it stays sticky.
        const side = page.locator('.raid-side');
        await expect(side).toHaveClass(/\bis-sticky\b/);
        expect((await side.boundingBox())?.height ?? 0).toBeLessThanOrEqual(1080);
      }
    });
