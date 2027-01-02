import { expect, type Page, test } from '@playwright/test';
import type { ForecastItem, Home } from '../src/api';
import { item, sampleForecast } from '../src/testing/forecastFixtures';
import { applyDarkTheme } from './theme-attribute';

// The home 전술 대회 card when the map is not known (direction.md 81.2 "Map not known: the terrain
// only", sheet 1 A): the terrain's icon and word on line 2, on the terrain's fallback ground, with
// no map picture. On one line, with no sideways scroll. Made-up data.

const THEMES = ['light', 'dark'] as const;
const OBSCURED = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#345"/></svg>')}`;

const RUNNING: ForecastItem = item({
  group: 'ongoing',
  kind: 'tactical_challenge',
  startsAt: '2026-11-25T15:00:00Z',
  endsAt: null,
  tacticalChallenge: {
    season: 12,
    terrain: 'outdoor',
    mapKey: null,
    mapUrl: OBSCURED,
    endForecast: false,
  },
});

const HOME: Home = {
  birthdays: [],
  updateNews: { kr: [], jp: [] },
  mainStory: { kr: null, jp: null },
  officialMarks: { xBlackUrl: null, xWhiteUrl: null, youtubeUrl: null },
  campaigns: [],
  openOffers: [],
  openOffersTotal: 0,
};

async function open(page: Page): Promise<void> {
  await page.clock.setFixedTime(new Date('2026-12-04T03:00:00Z'));
  const forecast = sampleForecast();
  forecast.items.push(RUNNING);
  await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
  await page.route('**/api/v1/home', (route) => route.fulfill({ json: HOME }));
  await page.goto('/');
  await expect(page.getByRole('region', { name: '전술 대회' })).toBeVisible({ timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready);
}

for (const width of [390, 1280, 1920]) {
  for (const theme of THEMES) {
    test(`81.2 at ${width} ${theme}: a terrain and no map draws the terrain alone on its ground`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 });
      if (theme === 'dark') await applyDarkTheme(page);
      await open(page);
      const panel = page.getByRole('region', { name: '전술 대회' });
      await expect(panel.locator('.ig-meta')).toHaveText('야외');
      const measured = await panel.evaluate((node) => {
        const ground = node.querySelector('.ig-bg') as HTMLElement;
        const terrain = node.querySelector('.ig-terrain') as HTMLElement;
        const icon = terrain.querySelector('.terrain-icon') as Element;
        const name = node.querySelector('.ig-boss-name') as HTMLElement;
        const lineOf = (element: Element) => {
          const box = element.getBoundingClientRect();
          return { top: Math.round(box.top), bottom: Math.round(box.bottom) };
        };
        return {
          ground: ground.className,
          picture: getComputedStyle(ground).backgroundImage,
          terrainLines: new Set([...terrain.getClientRects()].map((rect) => Math.round(rect.top)))
            .size,
          nameLines: new Set([...name.getClientRects()].map((rect) => Math.round(rect.top))).size,
          iconOnLine: (() => {
            const a = lineOf(icon);
            const b = lineOf(terrain);
            return a.top >= b.top - 1 && a.bottom <= b.bottom + 1;
          })(),
          cut: terrain.scrollWidth > terrain.clientWidth,
        };
      });
      expect(measured.ground).toBe('ig-bg is-fallback is-outdoor');
      expect(measured.picture).not.toContain('svg');
      expect(measured.terrainLines).toBe(1);
      expect(measured.nameLines).toBe(1);
      expect(measured.iconOnLine).toBe(true);
      expect(measured.cut).toBe(false);
      const scrolled = await page.evaluate(() => {
        window.scrollTo(9999, window.scrollY);
        const x = window.scrollX;
        window.scrollTo(0, window.scrollY);
        return x;
      });
      expect(scrolled).toBe(0);
    });
  }
}
