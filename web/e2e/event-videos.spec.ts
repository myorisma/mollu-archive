import { expect, type Locator, type Page, test } from '@playwright/test';
import { eventVideoHalves, GUIDE_VIDEOS, OFFICIAL_VIDEOS } from '../src/eventVideos';
import { seriousViolations } from './editor';

// 영상 on the event page (direction.md 90.8, 90.9; rework plan 7.4) at 390 and 1280: nothing of
// YouTube before the press, the player in the plate's place after it, and the small player docked
// at the bottom right once its place scrolls out of view, with the quiet panel holding the place.
// The list lives in the web code, so the test takes an event of it, one with two videos in its
// 한국 half where there is one, so that plates after the open one reflow; the event around the
// videos is made up and served by the test, and YouTube's player is a blank page served by it.

const EVENT =
  OFFICIAL_VIDEOS.flatMap((video) => video.eventIds).find(
    (eventId) => (eventVideoHalves(eventId)?.kr.length ?? 0) >= 2,
  ) ?? OFFICIAL_VIDEOS[0]?.eventIds[0];
const WIDTHS = [390, 1280] as const;

/** A host of YouTube's: the player, its pictures and its streams. */
const YOUTUBE = /(^|\.)(youtube\.com|youtube-nocookie\.com|youtu\.be|ytimg\.com|googlevideo\.com)$/;

const stage = (number: number) => ({
  stageId: 100 + number,
  kind: 'quest',
  mark: null,
  number,
  name: `가짜 퀘스트 ${number}`,
  level: 20 + number,
  terrain: 'street',
  armorTypes: ['light'],
  seconds: 75,
  turns: null,
  starSeconds: null,
  runs: ['first'],
});

async function serve(page: Page, eventId: number, youTube: string[], more: object[] = []) {
  await page.clock.setFixedTime(new Date('2026-12-10T03:00:00Z'));
  await page.route('**/api/v1/events/*', (route) =>
    route.fulfill({
      json: {
        eventId,
        name: '가짜 축제',
        runs: [{ runType: 'first', global: { startsAt: '2024-03-05T02:00:00Z', endsAt: null } }],
        currencies: [],
        pickups: [],
        olderRuns: [],
        // Enough rows to scroll the 영상 block out of view.
        stages: [...Array.from({ length: 30 }, (_, index) => stage(index + 1)), ...more],
        rerunDiffers: false,
        mainStoryChapters: [],
      },
    }),
  );
  await page.route('**/api/v1/students', (route) =>
    route.fulfill({ json: { anyReleasedOn: false, students: [] } }),
  );
  // Every request to YouTube is caught here and none leaves the machine.
  await page.route(
    (url) => YOUTUBE.test(url.hostname),
    (route) => {
      youTube.push(route.request().url());
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><title>player</title>',
      });
    },
  );
}

for (const width of WIDTHS) {
  test(`a video plays only on a press and follows the scroll small (${width})`, async ({
    page,
  }) => {
    test.skip(!EVENT, 'no official video entered yet');
    const eventId = EVENT as number;
    // The first plate drawn: 한국 before 일본.
    const halves = eventVideoHalves(eventId);
    const first = halves?.kr[0] ?? halves?.jp[0];
    if (!first) throw new Error('no video for the event');
    const youTube: string[] = [];
    await serve(page, eventId, youTube);
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/stories/events/${eventId}`);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 2 }).first()).toHaveText('영상');
    const plate = main.locator('.ev-video-plate').first();
    await expect(plate).toBeVisible();
    // The ▶ alone on the plate (90.10): a 36px square, no words; the plate is named 「영상 재생: …」.
    await expect(plate).toHaveAccessibleName(/^영상 재생: /);
    const mark = plate.locator('.read-play');
    await expect(mark).toHaveText('');
    const markBox = await mark.boundingBox();
    expect.soft(markBox?.width, 'mark width').toBeCloseTo(36, 0);
    expect.soft(markBox?.height, 'mark height').toBeCloseTo(36, 0);
    await expect(page.locator('iframe')).toHaveCount(0);
    expect(youTube, 'nothing goes to YouTube before the press').toEqual([]);
    expect.soft(await seriousViolations(page), 'axe before the press').toEqual([]);

    await plate.click();
    const frame = page.locator('iframe.video-player');
    await expect.poll(() => youTube.length, 'the press reaches the player').toBeGreaterThan(0);
    await expect(frame).toHaveAttribute(
      'src',
      `https://www.youtube-nocookie.com/embed/${first.videoId}?autoplay=1`,
    );
    await expect(frame).toBeFocused();
    const player = page.locator('.read-player');
    await expect(player).not.toHaveClass(/is-mini/);

    // Past the place: the small player docks 12px from the bottom right; the place keeps a panel.
    await page.mouse.wheel(0, 2400);
    await expect(player).toHaveClass(/is-mini is-dock/);
    await expect(page.locator('.video-mini-note')).toHaveText('▶ 작은 플레이어에서 재생 중');
    // Measured once its entry animation (a short slide) is over.
    await player.evaluate((node) => Promise.all(node.getAnimations().map((each) => each.finished)));
    const box = await player.boundingBox();
    if (!box) throw new Error('no small player');
    // The page's box: the window less the scrollbar's room (scrollbar-gutter: stable).
    const view = await page.evaluate(() => ({
      width: document.documentElement.getBoundingClientRect().width,
      height: window.innerHeight,
    }));
    expect(box.x + box.width).toBeCloseTo(view.width - 12, 0);
    expect(box.y + box.height).toBeCloseTo(view.height - 12, 0);
    expect(box.width).toBeCloseTo(Math.min(370, view.width - 20), 0);
    expect.soft(await seriousViolations(page), 'axe with the small player').toEqual([]);

    // Back up: the player returns to its place, and the close gives the focus to the plate.
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(player).not.toHaveClass(/is-mini/);
    await expect(page.locator('.video-mini-note')).toHaveCount(0);
    await page.getByRole('button', { name: '영상 닫기' }).click();
    await expect(page.locator('iframe')).toHaveCount(0);
    await expect(main.locator('.ev-video-plate').first()).toBeFocused();
    const sideways = await page.evaluate(() => {
      window.scrollTo(9999, window.scrollY);
      return window.scrollX;
    });
    expect(sideways, 'no sideways scroll').toBe(0);

    // Closed from the small player, the stage row on the screen stays where it was, also where
    // the plates after the open one reflow (two or more in its half).
    await plate.click();
    await page.mouse.wheel(0, 2400);
    await expect(player).toHaveClass(/is-mini is-dock/);
    const row = main.locator('.ev-stage').nth(15);
    await row.scrollIntoViewIfNeeded();
    const before = (await row.boundingBox())?.y ?? Number.NaN;
    await page.getByRole('button', { name: '영상 닫기' }).click();
    await expect(page.locator('iframe')).toHaveCount(0);
    // Within 1px: the layout's sub-pixel rounding moves the row by up to about 0.8px (QA, 2026-12-28).
    const after = (await row.boundingBox())?.y ?? Number.NaN;
    expect(Math.abs(after - before)).toBeLessThanOrEqual(1);
  });
}

/** The labels that are not whole on one line (design rules 6). */
const cutOrWrapped = (labels: Locator) =>
  labels.evaluateAll((nodes) =>
    nodes
      .filter((node) => {
        const text = document.createRange();
        text.selectNodeContents(node);
        return text.getClientRects().length !== 1 || node.scrollWidth > node.clientWidth;
      })
      .map((node) => node.textContent),
  );

// The narrowest phone holds every label entered, not only the fullest half's.
test('every video label is on one line at 320', async ({ page }) => {
  test.skip(!EVENT, 'no official video entered yet');
  await page.setViewportSize({ width: 320, height: 900 });
  for (const eventId of new Set(OFFICIAL_VIDEOS.flatMap((video) => video.eventIds))) {
    await serve(page, eventId, []);
    await page.goto(`/stories/events/${eventId}`);
    const labels = page.locator('.ev-video-label');
    await expect(labels.first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect(await cutOrWrapped(labels), `event ${eventId}`).toEqual([]);
  }
});

// The fullest half entered (three or more videos in one region): every plate and label holds.
const FULL = OFFICIAL_VIDEOS.flatMap((video) => video.eventIds).find((eventId) => {
  const halves = eventVideoHalves(eventId);
  return !!halves && Math.max(halves.kr.length, halves.jp.length) >= 3;
});

for (const width of [320, 390, 1440, 1920] as const) {
  test(`a full half of videos holds (${width})`, async ({ page }) => {
    test.skip(!FULL, 'no event with three videos in one region entered yet');
    const halves = FULL ? eventVideoHalves(FULL) : null;
    if (!FULL || !halves) return;
    const youTube: string[] = [];
    await serve(page, FULL, youTube);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/stories/events/${FULL}`);
    const labels = page.locator('.ev-video-label');
    await expect(labels).toHaveText([...halves.kr, ...halves.jp].map((video) => video.label));
    await page.evaluate(() => document.fonts.ready);
    expect(await cutOrWrapped(labels), 'every label on one line, whole').toEqual([]);
    const sideways = await page.evaluate(() => {
      window.scrollTo(9999, window.scrollY);
      return window.scrollX;
    });
    expect(sideways, 'no sideways scroll').toBe(0);
    expect(youTube, 'nothing goes to YouTube before the press').toEqual([]);
  });
}

const GUIDE = GUIDE_VIDEOS[0];

// An open guide spans its 챌린지 card and no more: no sideways scroll, its close on the screen.
for (const width of [320, 390] as const) {
  test(`an open guide fits its card (${width})`, async ({ page }) => {
    test.skip(!GUIDE, 'no guide video entered yet');
    const challenge = {
      ...stage(1),
      stageId: 900,
      kind: 'challenge',
      mark: GUIDE.number === 'ex' ? 'ex' : null,
      number: GUIDE.number === 'ex' ? 1 : GUIDE.number,
      name: '가짜 챌린지',
    };
    await serve(page, GUIDE.eventId, [], [challenge]);
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/stories/events/${GUIDE.eventId}`);
    await page.locator('.ev-guide-plate').first().click();
    await expect(page.locator('iframe.video-player')).toHaveCount(1);
    const sideways = await page.evaluate(() => {
      window.scrollTo(9999, window.scrollY);
      return window.scrollX;
    });
    expect(sideways, 'no sideways scroll').toBe(0);
    const close = page.getByRole('button', { name: '영상 닫기' });
    await close.scrollIntoViewIfNeeded();
    const box = await close.boundingBox();
    const right = await page.evaluate(() => document.documentElement.getBoundingClientRect().width);
    const onScreen = !!box && box.x >= 0 && box.x + box.width <= right;
    expect(onScreen, 'the close is on the screen').toBe(true);
  });
}

// Switching between two open guides keeps the pressed plate where it was on the screen: the hold
// owns the scroll, and the new player takes the focus without scrolling (FIX r1).
const PAIR = GUIDE_VIDEOS.filter((guide) => guide.eventId === GUIDE?.eventId)
  .filter((guide, index, all) => all.findIndex((other) => other.number === guide.number) === index)
  .slice(0, 2);
test('a switch between guides keeps the pressed plate in place (1920)', async ({ page }) => {
  test.skip(PAIR.length < 2, 'fewer than two guide videos entered for one event');
  const challenges = PAIR.map((guide, index) => ({
    ...stage(1),
    stageId: 900 + index,
    kind: 'challenge',
    mark: guide.number === 'ex' ? 'ex' : null,
    number: guide.number === 'ex' ? 1 : guide.number,
    name: `가짜 챌린지 ${index + 1}`,
  }));
  await serve(page, PAIR[0].eventId, [], challenges);
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto(`/stories/events/${PAIR[0].eventId}`);
  const rows = page.locator('li.ev-guide');
  await expect(rows).toHaveCount(2);
  for (const [press, index] of [0, 1, 0, 1].entries()) {
    const row = rows.nth(index);
    await row.evaluate((element) => element.scrollIntoView({ block: 'center' }));
    const before = await row.evaluate((element) => element.getBoundingClientRect().top);
    await row.locator('.ev-guide-plate').click();
    await expect(row.locator('iframe.video-player')).toHaveCount(1);
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    const after = await row.evaluate((element) => element.getBoundingClientRect().top);
    // Sub-pixel rounding of the layout can move the row by under a pixel.
    expect(Math.abs(after - before), `press ${press + 1} keeps its row`).toBeLessThanOrEqual(1);
  }
});
