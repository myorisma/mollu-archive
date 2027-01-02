import { expect, type Page, type TestInfo, test } from '@playwright/test';
import type { Home } from '../src/api';
import { item, sampleForecast } from '../src/testing/forecastFixtures';
import { expectDatesOneLine } from './dates';
import { expectFits } from './editor';
import { serve as serveRaids } from './raids-data';

// A year on every date (direction.md 102, user 2026-12-24 "A 2026.12.08 (추천)"): the home, /raids
// and the 미래시 write `2026.12.22 ~ 12.29` (the end's year only when it differs), and every date
// stays on one line at 320, 390 and 1280. Made-up schedule rows only. 내 모집 기록 is checked in
// recruitment.spec.ts, which serves its records.

const WIDTHS = [320, 390, 1280];

/** With MOLLU_SCREENSHOTS=1, each screen is kept for the review. */
async function shoot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  if (!process.env.MOLLU_SCREENSHOTS) return;
  await page.screenshot({ path: testInfo.outputPath(`year-dates-${name}.png`), fullPage: true });
}

const notice = (noticeDate: string, title: string) => ({
  title,
  entries: [],
  names: { students: [], bosses: [], events: [], multiFloorRaids: [] },
  faces: [],
  noticeDate,
  sourceUrl: 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=1',
});

const HOME: Home = {
  birthdays: [],
  updateNews: { kr: [notice('2026-12-27', '가짜 업데이트 안내')], jp: [] },
  mainStory: { kr: null, jp: null },
  officialMarks: { xBlackUrl: null, xWhiteUrl: null, youtubeUrl: null },
  campaigns: [
    {
      areas: ['bounty'],
      multiplier: 2,
      startsAt: '2026-12-21T19:00:00Z',
      endsAt: '2026-12-29T14:59:00Z',
    },
    {
      areas: ['mission_hard'],
      multiplier: 3,
      startsAt: '2026-12-29T19:00:00Z',
      endsAt: '2027-01-05T14:59:00Z',
    },
  ],
  openOffers: [],
  openOffersTotal: 0,
};

async function openHome(page: Page): Promise<void> {
  await page.clock.setFixedTime(new Date('2026-12-28T03:00:00Z'));
  const forecast = sampleForecast({
    items: [
      item({
        group: 'ongoing',
        kind: 'total_assault',
        startsAt: '2026-12-22T02:00:00Z',
        endsAt: '2026-12-28T18:59:00Z',
      }),
      item({ kind: 'time_attack', startsAt: '2027-01-12T02:00:00Z' }),
    ],
  });
  await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
  await page.route('**/api/v1/home', (route) => route.fulfill({ json: HOME }));
  await page.goto('/');
  await expect(page.getByRole('region', { name: '캠페인' }).locator('.home-camp')).toHaveCount(2, {
    timeout: 15_000,
  });
  await page.evaluate(() => document.fonts.ready);
}

for (const width of WIDTHS) {
  test(`102 at ${width}: the home writes the year on every date, each on one line`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await openHome(page);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 2, name: /지금 진행 중/ })).toContainText(
      '2026.12.28 기준',
    );
    const slots = await expectDatesOneLine(main.locator('.home-slot-date b'), `home ${width}`);
    expect(slots).toEqual(expect.arrayContaining(['2026.12.29 03:59까지', '2027.01.12부터']));
    // The end's year only when it differs; a narrow row may break after "~" only (102).
    expect(await expectDatesOneLine(main.locator('.home-camp-day'), `home camp ${width}`)).toEqual([
      '2026.12.22 ~',
      '12.29',
      '2026.12.30 ~',
      '2027.01.05',
    ]);
    expect(
      await expectDatesOneLine(main.locator('.home-updates-lines time'), `home updates ${width}`),
    ).toEqual(['2026.12.27']);
    for (const date of await expectDatesOneLine(
      main.locator('.home-news-lines time'),
      `home news ${width}`,
    ))
      expect(date).toMatch(/^\d{4}\.\d{2}\.\d{2}$/);
    await expectFits(page, width, `home dates ${width}`, { axe: false });
    await shoot(page, testInfo, `home-${width}`);
  });

  test(`102 at ${width}: /raids writes the start's year, each date on one line`, async ({
    page,
  }, testInfo) => {
    await serveRaids(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/raids');
    const main = page.getByRole('main');
    await expect(main.locator('.raid-row').first()).toBeVisible();
    // Each part on one line: on a narrow card the 예상 tag goes whole under the date (PR 689).
    await expectDatesOneLine(main.locator('.raid-date > *'), `raids ${width}`);
    // 「한국」 and its date share the line; only the tag may go under.
    const lines = await main.locator('.raid-date').evaluateAll((all) =>
      all.map((date) => {
        const [word, day] = [...date.children].map((each) => each.getBoundingClientRect());
        return !!word && !!day && day.top < word.bottom && word.top < day.bottom;
      }),
    );
    expect(lines.every(Boolean), 'one line with 한국').toBe(true);
    for (const date of await main.locator('.raid-date').allTextContents())
      expect(date).toMatch(/^한국\d{4}\.\d{2}\.\d{2} ~ (\d{4}\.)?\d{2}\.\d{2}/);
    for (const date of await expectDatesOneLine(main.locator('.raid-jp'), `raids jp ${width}`))
      expect(date).toMatch(/^일본 \d{4}\.\d{2}\.\d{2} ~/);
    await expectFits(page, width, `raids dates ${width}`, { axe: false });
    await shoot(page, testInfo, `raids-${width}`);
  });

  test(`102 at ${width}: the 미래시 drops the year under a month head, each date on one line`, async ({
    page,
  }, testInfo) => {
    await page.clock.setFixedTime(new Date('2026-12-04T03:00:00Z'));
    const forecast = sampleForecast();
    forecast.items.push(
      item({
        group: 'ongoing',
        kind: 'other',
        label: '가짜 진행 일정',
        startsAt: '2026-12-01T02:00:00Z',
        endsAt: '2026-12-15T02:00:00Z',
      }),
      item({
        kind: 'other',
        label: '가짜 연말 일정',
        startsAt: '2026-12-29T02:00:00Z',
        endsAt: '2027-01-05T02:00:00Z',
      }),
    );
    await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/future');
    const ongoing = page.locator('.future-group.is-ongoing .future-date b');
    await expect(ongoing.first()).toBeVisible({ timeout: 15_000 });
    await page.evaluate(() => document.fonts.ready);
    for (const date of await expectDatesOneLine(ongoing, `future ongoing ${width}`))
      expect(date).toMatch(/^\d{4}\.\d{2}\.\d{2}/);
    const months = page.locator('.future-group:not(.is-ongoing) .future-date b');
    const dates = await expectDatesOneLine(months, `future months ${width}`);
    for (const date of dates) expect(date).toMatch(/^\d{2}\.\d{2}( ~ (\d{4}\.)?\d{2}\.\d{2})?/);
    expect(dates).toContain('12.29 ~ 2027.01.05');
    // The 8주 axis (102): the span with its years, week heads in dots.
    await expectDatesOneLine(page.locator('.future-tl-span'), `future span ${width}`);
    await expect(page.locator('.future-tl-span')).toHaveText('2026.11.30 ~ 2027.01.24');
    const heads = page.locator('.future-week-heads > span');
    await expect(heads.first()).toHaveText('11월11.30');
    await expect(heads.filter({ hasText: '2027년' })).toHaveText(['2027년01.04']);
    await expectFits(page, width, `future dates ${width}`, { axe: false });
    await shoot(page, testInfo, `future-${width}`);
  });
}
