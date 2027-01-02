import { expect, type Page, test } from '@playwright/test';
import type { ForecastItem, Home } from '../src/api';
import { item, sampleForecast } from '../src/testing/forecastFixtures';
import { applyDarkTheme } from './theme-attribute';

// The home 전술 대회 card (direction.md 81.2): a running season says its start in one phrase on
// one line, and the framed box hugs its card instead of stretching to the row. Made-up data.

const THEMES = ['light', 'dark'] as const;
const MAP = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#789"/></svg>')}`;

const season = (mapUrl: string | null): ForecastItem =>
  item({
    group: 'ongoing',
    kind: 'tactical_challenge',
    startsAt: '2026-11-25T15:00:00Z',
    endsAt: null,
    tacticalChallenge: {
      season: 12,
      terrain: 'street',
      mapKey: mapUrl ? 'm1' : null,
      mapUrl,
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

async function open(page: Page, running: ForecastItem | null): Promise<void> {
  await page.clock.setFixedTime(new Date('2026-12-04T03:00:00Z'));
  const forecast = sampleForecast();
  if (running) forecast.items.push(running);
  await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
  await page.route('**/api/v1/home', (route) => route.fulfill({ json: HOME }));
  await page.goto('/');
  await expect(page.getByRole('region', { name: '전술 대회' })).toBeVisible({ timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready);
}

const CASES = [
  { name: 'no map and no end', running: season(null), date: '2026.11.26부터 다음 시즌까지' },
  { name: 'a map and no end', running: season(MAP), date: '2026.11.26부터 다음 시즌까지' },
] as const;

for (const width of [320, 390, 1280, 1920]) {
  for (const theme of THEMES) {
    for (const { name, running, date } of CASES) {
      test(`81.2 at ${width} ${theme}: ${name} says its start on one line, the box hugs its card`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: 1000 });
        if (theme === 'dark') await applyDarkTheme(page);
        await open(page, running);
        const panel = page.getByRole('region', { name: '전술 대회' });
        await expect(panel.locator('.home-slot-date b')).toHaveText(date);
        const measured = await panel.evaluate((node) => {
          const dateLine = node.querySelector('.home-slot-date') as HTMLElement;
          const text = node.querySelector('.home-slot-date b') as HTMLElement;
          const slot = node.querySelector('.home-slot') as HTMLElement;
          const last = slot.lastElementChild as HTMLElement;
          return {
            lines: text.getClientRects().length,
            cut: dateLine.scrollWidth > dateLine.clientWidth,
            below: Math.round(
              slot.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom,
            ),
          };
        });
        expect(measured.lines).toBe(1);
        expect(measured.cut).toBe(false);
        // Only the slot's own padding and border under the card: not stretched.
        expect(measured.below).toBeLessThanOrEqual(12);
      });
    }

    test(`81.2 at ${width} ${theme}: no running season keeps the dashed 일정 없음`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 });
      if (theme === 'dark') await applyDarkTheme(page);
      await open(page, null);
      const panel = page.getByRole('region', { name: '전술 대회' });
      await expect(panel.locator('.home-slot-none')).toHaveText('일정 없음');
      await expect(panel.locator('.home-slot-date b')).toHaveCount(0);
    });
  }
}
