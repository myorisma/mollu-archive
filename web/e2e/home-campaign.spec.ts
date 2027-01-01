import { expect, type Page, test } from '@playwright/test';
import type { ForecastItem, Home } from '../src/api';
import { item, sampleForecast } from '../src/testing/forecastFixtures';
import { applyDarkTheme } from './theme-attribute';

// The home 캠페인 panel beside 전술 대회 (direction.md 81, Chromium): side by side from 1280,
// stacked at 390 and 320; area names on one line, no sideways scroll, and 전술 대회 does not move
// with the number of campaign rows. Made-up campaigns only.

const THEMES = ['light', 'dark'] as const;

/** Made-up rows: the longest joined area first, two running and the next one. */
const CAMPAIGNS: Home['campaigns'] = [
  {
    areas: ['bounty', 'scrimmage'],
    multiplier: 3,
    startsAt: '2026-12-01T19:00:00Z',
    endsAt: '2026-12-08T18:59:00Z',
  },
  {
    areas: ['schedule', 'scrimmage'],
    multiplier: 2,
    startsAt: '2026-11-30T19:00:00Z',
    endsAt: '2026-12-10T18:59:00Z',
  },
  {
    areas: ['mission_normal'],
    multiplier: 2,
    startsAt: '2026-12-08T19:00:00Z',
    endsAt: '2026-12-15T18:59:00Z',
  },
];

const SEASON: ForecastItem = item({
  group: 'ongoing',
  kind: 'tactical_challenge',
  startsAt: '2026-11-25T02:00:00Z',
  endsAt: null,
  tacticalChallenge: {
    season: 12,
    terrain: 'street',
    mapKey: null,
    mapUrl: null,
    endForecast: false,
  },
});

function home(campaigns: Home['campaigns']): Home {
  return {
    birthdays: [],
    updateNews: { kr: [], jp: [] },
    mainStory: { kr: null, jp: null },
    officialMarks: { xBlackUrl: null, xWhiteUrl: null, youtubeUrl: null },
    campaigns,
    openOffers: [],
    openOffersTotal: 0,
  };
}

async function open(page: Page, campaigns: Home['campaigns']): Promise<void> {
  await page.clock.setFixedTime(new Date('2026-12-04T03:00:00Z'));
  const forecast = sampleForecast();
  forecast.items.push(SEASON);
  await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
  await page.route('**/api/v1/home', (route) => route.fulfill({ json: home(campaigns) }));
  await page.goto('/');
  await expect(page.getByRole('region', { name: '캠페인' })).toBeVisible({ timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready);
}

/** The two panels' boxes, the area names that wrap or are cut, and the sideways scroll. */
function measure(page: Page) {
  return page.evaluate(() => {
    const box = (name: string) => {
      const panel = document.querySelector(`[aria-labelledby="${name}"]`) as HTMLElement;
      const rect = panel.getBoundingClientRect();
      return {
        x: Math.round(rect.x),
        // From the top of the left column, so a line that settles late above it does not count.
        y: Math.round(
          rect.y - (document.querySelector('.home-left') as HTMLElement).getBoundingClientRect().y,
        ),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      };
    };
    const areas = [...document.querySelectorAll<HTMLElement>('.home-camp-area')];
    window.scrollTo(9999, window.scrollY);
    const sideways = window.scrollX;
    window.scrollTo(0, window.scrollY);
    return {
      tactical: box('home-tactical'),
      campaigns: box('home-campaigns'),
      wrapped: areas
        .filter((each) => each.getClientRects().length > 1 || each.offsetHeight > 24)
        .map((each) => each.textContent),
      cut: areas
        .filter((each) => each.scrollWidth > each.clientWidth)
        .map((each) => each.textContent),
      sideways,
      // Per row: does the time left overlap the run, and on how many lines is the run.
      rows: [...document.querySelectorAll<HTMLElement>('.home-camp')].map((row) => {
        const left = (row.querySelector('.home-camp-left') as HTMLElement).getBoundingClientRect();
        const run = (row.querySelector('.home-camp-run') as HTMLElement).getBoundingClientRect();
        const tops = new Set(
          [...row.querySelectorAll('.home-camp-day')].map((day) =>
            Math.round(day.getBoundingClientRect().top),
          ),
        );
        return { overlap: run.right > left.left && left.right > run.left, lines: tops.size };
      }),
    };
  });
}

/** The boxes of the panels around 캠페인, page coordinates, whole pixels. */
function layout(page: Page) {
  return page.evaluate(() => {
    const box = (selector: string) => {
      const rect = (document.querySelector(selector) as HTMLElement).getBoundingClientRect();
      return [rect.x, rect.y + window.scrollY, rect.width, rect.height].map(Math.round);
    };
    return {
      left: box('.home-left'),
      row: box('.home-tac-row'),
      tactical: box('[aria-labelledby="home-tactical"]'),
      tacticalCard: box('[aria-labelledby="home-tactical"] .home-slot'),
      campaigns: box('[aria-labelledby="home-campaigns"]'),
      links: box('[aria-labelledby="home-links"]'),
    };
  });
}

// 1024: one column, but the pair already side by side (from 35.5rem of content).
for (const width of [1024, 1280, 1920]) {
  test(`81 at ${width}: nothing moves or grows when 캠페인's rows replace 불러오는 중`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.clock.setFixedTime(new Date('2026-12-04T03:00:00Z'));
    const forecast = sampleForecast();
    forecast.items.push(SEASON);
    let answer = () => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
    // A month with a birthday, as every month has: 이번 달 생일 then takes the bottom row's left.
    const birthday = {
      id: 10001,
      name: '하나코',
      month: 12,
      day: 20,
      collectionUrl: '/images/students/collection/10001.webp',
      imageUrl: '/images/students/icon/10001.webp',
    };
    await page.route('**/api/v1/home', async (route) => {
      await held;
      await route.fulfill({ json: { ...home(CAMPAIGNS), birthdays: [birthday] } });
    });
    await page.goto('/');
    const panel = page.getByRole('region', { name: '캠페인' });
    await expect(panel.locator('.home-slot-none')).toHaveText('불러오는 중', { timeout: 15_000 });
    await page.evaluate(() => document.fonts.ready);
    const loading = await layout(page);
    answer();
    await expect(panel.getByRole('listitem')).toHaveCount(3);
    const loaded = await layout(page);
    console.log(`LAYOUT ${width}: ${JSON.stringify({ loading, loaded })}`);
    // 공식 링크 is already in its loaded column (x and width) while 이번 달 생일 loads.
    const across = ([x, , w]: number[]) => [x, w];
    expect(across(loading.links)).toEqual(across(loaded.links));
    // 캠페인's rows grow nothing: 전술 대회 and its card, the row and the left column keep their boxes.
    const { links: _, ...above } = loading;
    const { links: __, ...settled } = loaded;
    expect(above).toEqual(settled);
  });
}

for (const theme of THEMES) {
  for (const width of [320, 390, 1280, 1920]) {
    test(`81 at ${width} in ${theme}: 캠페인 beside 전술 대회, one line, no sideways scroll`, async ({
      page,
    }) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await page.setViewportSize({ width, height: 1000 });

      await open(page, []);
      const panel = page.getByRole('region', { name: '캠페인' });
      await expect(panel.locator('.home-slot-none')).toHaveText('일정 없음');
      const empty = await measure(page);
      expect(empty.sideways).toBe(0);
      await page.unrouteAll({ behavior: 'wait' });

      await open(page, CAMPAIGNS);
      await expect(panel.getByRole('listitem')).toHaveCount(3);
      const full = await measure(page);
      console.log(`MEASURE ${width} ${theme}: ${JSON.stringify(full)}`);
      expect(full.wrapped).toEqual([]);
      // Whole from 390; at 320 the longest joined area may end in "…" with the words in title (81.3).
      if (width >= 390) expect(full.cut).toEqual([]);
      await expect(panel.locator('.home-camp-area').first()).toHaveAttribute(
        'title',
        '현상수배 · 학원교류회',
      );
      expect(full.sideways).toBe(0);
      // The time left never sits on the run; the run breaks after "~" only where it must (320).
      expect(full.rows.map((row) => row.overlap)).toEqual([false, false, false]);
      if (width >= 390) expect(full.rows.map((row) => row.lines)).toEqual([1, 1, 1]);
      // 전술 대회 stays where it was, whatever the number of rows.
      expect({ ...full.tactical, height: 0 }).toEqual({ ...empty.tactical, height: 0 });

      if (width >= 1280) {
        // Side by side, one height (81.1).
        expect(full.campaigns.y).toBe(full.tactical.y);
        expect(full.campaigns.x).toBeGreaterThan(full.tactical.x + full.tactical.width);
        expect(full.campaigns.height).toBe(full.tactical.height);
        expect(empty.campaigns.height).toBe(empty.tactical.height);
      } else {
        // Stacked: 전술 대회, then 캠페인, both full width.
        expect(full.campaigns.x).toBe(full.tactical.x);
        expect(full.campaigns.width).toBe(full.tactical.width);
        expect(full.campaigns.y).toBeGreaterThan(full.tactical.y + full.tactical.height);
      }
    });
  }
}
