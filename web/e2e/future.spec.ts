import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, type TestInfo, test } from '@playwright/test';
import type { ForecastItem } from '../src/api';
import { item, pickup, sampleForecast, student } from '../src/testing/forecastFixtures';
import { whiteBossArt, wordsUnder45 } from './contrast';
import { expectFits } from './editor';
import { applyDarkTheme } from './theme-attribute';

// The 미래시 (docs/design/direction.md 5.14, 5.15): the answer of GET /forecast is the made-up one
// of the unit tests, given by a route, and so are its pictures: drawn shapes of the pictures'
// sizes, no game pictures. Checked at 1280, 390, 360 and 320px in light and dark, with no
// horizontal overflow and axe (plan section 8). With MOLLU_SCREENSHOTS=1 each width and theme is
// also taken for the review by eye, into this test's folder under test-results/.

const THEMES = ['light', 'dark'] as const;
const SHOTS = Boolean(process.env.MOLLU_SCREENSHOTS);

/** A drawn picture of [width] by [height], standing in for an asset. */
function svg(width: number, height: number, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
}

const PICTURES: Record<string, string> = {
  // An event banner (612 by 288): a card lower in the picture, room above it.
  banner: svg(
    612,
    288,
    '<rect x="30" y="60" width="560" height="220" rx="16" fill="#7fa8d8"/><circle cx="120" cy="70" r="60" fill="#e9b0c4"/>',
  ),
  // A round event picture (273 by 299): a circle on a clear ground.
  enter: svg(
    273,
    299,
    '<circle cx="136" cy="150" r="130" fill="#f2c94c" stroke="#fff" stroke-width="8"/>',
  ),
  // An upper-body picture (200 by 226) and a face icon (128 by 128).
  collection: svg(
    200,
    226,
    '<rect width="200" height="226" fill="#9cc3e6"/><circle cx="100" cy="80" r="45" fill="#f6d9c2"/><rect x="40" y="140" width="120" height="86" rx="40" fill="#4a6fa5"/>',
  ),
  icon: svg(
    128,
    128,
    '<rect width="128" height="128" fill="#c6e2f7"/><circle cx="64" cy="58" r="34" fill="#f6d9c2"/>',
  ),
  // A boss's lobby picture and its background, both 923 by 284.
  boss: svg(
    923,
    284,
    '<rect width="923" height="284" fill="none"/><circle cx="700" cy="140" r="110" fill="#5a3d7a"/>',
  ),
  lobby: svg(923, 284, '<rect width="923" height="284" fill="#8fb3d9"/>'),
};

async function serveForecast(page: Page): Promise<void> {
  // The rows are dated around this day (the unit tests' too): the real clock would move them past.
  await page.clock.setFixedTime(new Date('2026-12-04T03:00:00Z'));
  await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: sampleForecast() }));
  const picture = (kind: string) => (route: Parameters<Parameters<Page['route']>[1]>[0]) =>
    route.fulfill({ contentType: 'image/svg+xml', body: PICTURES[kind] });
  await page.route('**/images/events/banner/**', picture('banner'));
  await page.route('**/images/bosses/banner/**', picture('boss'));
  await page.route('**/images/bosses/lobby-bg/**', picture('lobby'));
  await page.route('**/images/events/enter/**', picture('enter'));
  await page.route('**/images/students/collection/**', picture('collection'));
  await page.route('**/images/students/icon/**', picture('icon'));
}

/** Waits for the rows and for every picture to have loaded or failed. */
async function waitForRows(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 2, name: '진행 중' })).toBeVisible();
  await page.evaluate(() =>
    Promise.all(
      [...document.images].map(
        (image) =>
          image.complete ||
          new Promise((resolve) => {
            image.addEventListener('load', resolve, { once: true });
            image.addEventListener('error', resolve, { once: true });
          }),
      ),
    ),
  );
}

async function shoot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  if (!SHOTS) return;
  await page.screenshot({ path: testInfo.outputPath(`future-${name}.png`), fullPage: true });
}

// The home's 총력전 slot (62.5, 62.7): the date on one line, the card one link, and the boss face
// at 75% of the strip unless the clamp bites, with no empty edge at the picture's right.
for (const width of [1920, 1280, 390]) {
  test(`at ${width} the home's 총력전 slot keeps its date on one line and the boss face right of centre`, async ({
    page,
  }) => {
    await serveForecast(page);
    const forecast = sampleForecast();
    forecast.items.push(
      item({
        group: 'ongoing',
        state: 'confirmed',
        kind: 'total_assault',
        startsAt: '2026-12-01T02:00:00Z',
        endsAt: '2026-12-08T02:00:00Z',
        assault: {
          bossKey: 'test',
          bossName: '시험보스나',
          terrain: 'street',
          armorTypes: ['light'],
          portraitUrl: '/images/bosses/banner/test.png',
          lobbyBgUrl: '/images/bosses/lobby-bg/test/street.png',
          portraitFace: { x: 40, y: 30, scale: 1 },
        },
      }),
    );
    await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const slot = page.locator('.home-slot', { has: page.locator('a.home-slot-link') }).first();
    await expect(slot).toBeVisible();
    const boss = slot.locator('.ig-boss');
    await expect(boss).toBeVisible();
    await expect.poll(() => boss.evaluate((image: HTMLImageElement) => image.complete)).toBe(true);
    const face = await boss.evaluate((image) => {
      const art = (image.parentElement as HTMLElement).getBoundingClientRect();
      const box = image.getBoundingClientRect();
      const fx = Number.parseFloat(getComputedStyle(image).getPropertyValue('--fx'));
      // 62.5: left = max(stripW − W, 0.75 × stripW − fx% × W) in the art box (the strip).
      const free = 0.75 * art.width - (fx / 100) * box.width;
      const want = Math.max(art.width - box.width, free);
      return {
        at: (box.left + (fx / 100) * box.width - art.left) / art.width,
        left: box.left - art.left,
        right: art.right - box.right,
        want,
        clamped: Math.abs(want - free) > 0.5,
      };
    });
    // No empty right edge; placed by the 62.5 rule; the face at 75% where the clamp does not bite.
    expect(face.right).toBeLessThanOrEqual(0.5);
    expect(Math.abs(face.left - face.want)).toBeLessThan(1);
    if (!face.clamped) expect(Math.abs(face.at - 0.75)).toBeLessThan(0.01);
    {
      // The bold date and time ("2026.12.08 11:00까지") on one line; the time left beside it.
      const date = slot.locator('.home-slot-date b');
      const lines = await date.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
      });
      expect(lines).toBe(1);
    }
  });
}

// The home's slot dates at 320: one line inside the slot, an end and a start in the next year
// included, and the longest one, whose time left is in hours.
test("at 320 the home's slot dates are one line inside their slots", async ({
  page,
  browserName,
}) => {
  await serveForecast(page);
  const forecast = sampleForecast();
  const running = { group: 'ongoing' as const, state: 'confirmed' as const };
  forecast.items = [
    item({
      ...running,
      kind: 'total_assault',
      startsAt: '2026-12-01T02:00:00Z',
      endsAt: '2027-01-04T19:00:00Z',
    }),
    item({
      ...running,
      kind: 'grand_assault',
      startsAt: '2026-12-01T02:00:00Z',
      endsAt: '2026-12-22T19:00:00Z',
    }),
    item({ kind: 'time_attack', state: 'confirmed', startsAt: '2027-01-12T02:00:00Z' }),
  ];
  await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto('/');
  const dates = page.locator('.home-slot-date:not([aria-hidden])');
  await expect(dates).toHaveCount(3);
  await expect(dates.nth(0)).toContainText('2027.01.05 04:00까지');
  await expect(dates.nth(2)).toContainText('2027.01.12부터');
  const measure = () =>
    dates.evaluateAll((lines) =>
      lines.map((line) => {
        const range = document.createRange();
        range.selectNodeContents(line);
        const text = range.getBoundingClientRect();
        const slot = (line.closest('.home-slot') as HTMLElement).getBoundingClientRect();
        return { height: text.height, over: text.right - slot.right };
      }),
    );
  for (const date of await measure()) {
    expect(date.height).toBeLessThanOrEqual(24);
    expect(date.over).toBeLessThanOrEqual(0);
  }
  // The longest words a real date line can have.
  await dates.nth(1).evaluate((line) => {
    (line.querySelector('b') as HTMLElement).textContent = '2026.12.22 04:00까지';
    (line.querySelector('small') as HTMLElement).textContent = '23시간 남음';
  });
  const [, longest] = await measure();
  expect(longest.height).toBeLessThanOrEqual(24);
  expect(longest.over).toBeLessThanOrEqual(0);
  // Whole, not cut by the "…" (direction.md 102: the slot's sides narrow at 20rem for it), as on a
  // phone, whose scrollbar is an overlay. Desktop Chromium's classic 15px scrollbar takes 7px too
  // many: there the "…" guards it (design, 2026-12-27).
  const cut = () => dates.nth(1).evaluate((line) => line.scrollWidth > line.clientWidth);
  if (browserName !== 'chromium') expect(await cut()).toBe(false);
  // A longer line than any real one ends in "…" inside its slot instead of widening it.
  await dates.nth(1).evaluate((line) => {
    (line.querySelector('small') as HTMLElement).textContent = '23시간 남음 23시간 남음';
  });
  expect(await cut()).toBe(true);
  await expect(dates.nth(1)).toHaveCSS('text-overflow', 'ellipsis');
  const box = await dates.nth(1).evaluate((line) => {
    const slot = line.closest('.home-slot') as HTMLElement;
    return line.getBoundingClientRect().right - slot.getBoundingClientRect().right;
  });
  expect(box).toBeLessThanOrEqual(0);
});

// The home's square art (62.5, 2026-12-27): 1.6 × the 8rem strip × its scale, its face point at
// 80% across. At 320 it keeps the old look: 1.05 × the 4.25rem foot at 82%, 세트의 분노 at its old
// face point and scale 1, at the strip's foot and clear of the words (「일반」).
for (const [width, side, size, across] of [
  [1920, 128, 1.6, 0.8],
  [390, 128, 1.6, 0.8],
  [320, 68, 1.05, 0.82],
] as const) {
  test(`at ${width} the home's drill and 세트의 분노 art is sized by its strip`, async ({
    page,
  }) => {
    await serveForecast(page);
    await serveRaidPictures(page);
    const forecast = raidForecast();
    const floor = forecast.items.find((each) => each.kind === 'multi_floor_raid')?.multiFloorRaid;
    if (!floor) throw new Error('no 제약해제결전');
    Object.assign(floor, { attackType: 'normal', portraitFace: { x: 50, y: 22, scale: 1.4 } });
    await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const arts = page.locator('.home-slot .is-square-art img.ig-boss');
    await expect(arts).toHaveCount(2);
    for (const art of await arts.all()) {
      const drawn = await art.evaluate((image) => {
        const card = image.closest('.future-card') as HTMLElement;
        const strip = (image.closest('.ig-art') as HTMLElement).getBoundingClientRect();
        const box = image.getBoundingClientRect();
        const style = getComputedStyle(image);
        const fx = Number.parseFloat(style.getPropertyValue('--sq-fx'));
        const words = [...card.querySelectorAll('.ig-meta > *')]
          .map((each) => each.getBoundingClientRect())
          .filter((each) => each.bottom > box.top && each.top < box.bottom);
        return {
          k: Number.parseFloat(style.getPropertyValue('--sq-k')),
          width: box.width,
          height: box.height,
          at: (box.left + (fx / 100) * box.width - strip.left) / strip.width,
          foot: strip.bottom - box.bottom,
          top: box.top - strip.top,
          clear: box.left - Math.max(strip.left, ...words.map((each) => each.right)),
        };
      });
      const k = width === 320 ? 1 : drawn.k;
      expect(drawn.width).toBeCloseTo(size * k * side, 0);
      expect(drawn.height).toBeCloseTo(size * k * side, 0);
      expect(drawn.at).toBeCloseTo(across, 2);
      if (width === 320) {
        expect(drawn.k).toBe(1);
        expect(Math.abs(drawn.foot)).toBeLessThan(1);
        expect(drawn.top).toBeGreaterThanOrEqual(-0.5);
        expect(drawn.clear).toBeGreaterThanOrEqual(0);
      }
    }
  });
}

// The 전술 대회 card is the home's alone (plan 5, 2026-12-22): its map behind the whole card, the
// season and terrain inside it, and none on the 미래시 from the same forecast.
for (const width of [1280, 390]) {
  test(`at ${width} the home's 전술 대회 slot draws the season card on its map`, async ({
    page,
  }) => {
    await serveForecast(page);
    await serveRaidPictures(page);
    await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: raidForecast() }));
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');

    const card = page.getByRole('region', { name: '전술 대회' }).locator('.future-card.is-arena');
    await expect(card).toHaveCount(1);
    await expect(card.locator('.ig-top')).toHaveText('전술 대회시즌 12');
    await expect(card.locator('.ig-meta')).toHaveText('실내');
    const fit = await card.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const ground = (element.querySelector('.ig-bg') as HTMLElement).getBoundingClientRect();
      const text = (element.querySelector('.ig-text') as HTMLElement).getBoundingClientRect();
      return {
        mapBehind: ground.top <= box.top + 1.5 && ground.bottom >= box.bottom - 1.5,
        fullWidth: ground.width >= box.width - 3,
        textInside: text.right <= box.right + 0.5 && text.bottom <= box.bottom + 0.5,
        map: getComputedStyle(element.querySelector('.ig-bg') as HTMLElement).backgroundImage,
      };
    });
    expect(fit).toMatchObject({ mapBehind: true, fullWidth: true, textInside: true });
    expect(fit.map).toContain('arena-map');

    await page.goto('/future');
    await waitForRows(page);
    await expect(page.locator('.future-card.is-arena')).toHaveCount(0);
  });
}

// Direction.md 64.3: with the 공격 타입 chip, line 2 of a home slot wraps between its chips and
// cuts none, a long boss name included; the card keeps its height.
for (const width of [1920, 390]) {
  test(`at ${width} the home's battle slots wrap their type chips and cut none`, async ({
    page,
  }) => {
    await serveForecast(page);
    const assault = {
      bossKey: 'shirokuro',
      bossName: '시로&쿠로',
      terrain: 'outdoor' as const,
      portraitUrl: null,
      lobbyBgUrl: null,
      portraitFace: { x: 50, y: 50, scale: 1 },
      attackType: 'pierce' as const,
    };
    const forecast = sampleForecast({
      items: [
        item({
          group: 'ongoing',
          state: 'confirmed',
          kind: 'total_assault',
          startsAt: '2026-12-01T02:00:00Z',
          endsAt: '2026-12-08T02:00:00Z',
          assault: { ...assault, armorTypes: ['special', 'light'] },
        }),
        item({
          group: 'ongoing',
          state: 'confirmed',
          kind: 'grand_assault',
          startsAt: '2026-12-01T02:00:00Z',
          endsAt: '2026-12-08T02:00:00Z',
          assault: { ...assault, armorTypes: ['light', 'heavy', 'special'] },
        }),
      ],
    });
    await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const cards = page.locator('.home-slot .future-card');
    await expect(cards).toHaveCount(2);
    for (const card of await cards.all()) {
      const box = await card.evaluate((element) => {
        const outer = element.getBoundingClientRect();
        const chips = [...element.querySelectorAll('.ig-where > .icon-name')].map((chip) => {
          const rect = chip.getBoundingClientRect();
          return {
            right: rect.right,
            bottom: rect.bottom,
            whole: chip.scrollWidth <= chip.clientWidth + 0.5,
          };
        });
        const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
        return { right: outer.right, bottom: outer.bottom, height: outer.height, rem, chips };
      });
      // The 8rem card of 62.7: the wrapped chips do not make it taller.
      expect(Math.abs(box.height - 8 * box.rem)).toBeLessThan(0.5);
      // Two or three armors, the attack chip and the terrain.
      expect(box.chips.length).toBeGreaterThanOrEqual(4);
      for (const chip of box.chips) {
        expect(chip.right).toBeLessThanOrEqual(box.right + 0.5);
        expect(chip.bottom).toBeLessThanOrEqual(box.bottom + 0.5);
        expect(chip.whole).toBe(true);
      }
    }
  });
}

// The home's layout checks (62.10): no horizontal scroll; from 60rem the pickups 300px, the right
// stack level with the left column, and 전투 콘텐츠 as tall with every kind empty as with data.
for (const width of [1920, 1280, 390]) {
  test(`at ${width} the home keeps its fixed heights and no horizontal scroll`, async ({
    page,
  }) => {
    await serveForecast(page);
    await page.setViewportSize({ width, height: 900 });
    const measure = async () => {
      await page.goto('/');
      const battle = page.locator('.home-panel', {
        has: page.getByRole('heading', { name: '전투 콘텐츠' }),
      });
      await expect(battle).toBeVisible();
      return page.evaluate(() => {
        const rect = (selector: string) =>
          document.querySelector(selector)?.getBoundingClientRect();
        const battle = document.querySelector('.home-left > .home-panel')?.getBoundingClientRect();
        return {
          scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          pickups: rect('.home-pickups')?.height ?? null,
          left: rect('.home-left')?.bottom ?? null,
          stack: rect('.home-stack')?.bottom ?? null,
          stackShown: (rect('.home-stack')?.height ?? 0) > 0,
          battle: battle?.height ?? 0,
        };
      });
    };
    const full = await measure();
    expect(full.scroll).toBeLessThanOrEqual(0);
    if (width >= 1280) {
      expect(full.pickups).toBe(300);
      if (full.stackShown) expect(Math.abs((full.stack ?? 0) - (full.left ?? 0))).toBeLessThan(1);
      await page.route('**/api/v1/forecast', (route) =>
        route.fulfill({ json: sampleForecast({ items: [] }) }),
      );
      const empty = await measure();
      expect(Math.abs(empty.battle - full.battle)).toBeLessThan(1);
    }
  });
}

// 62.8 and 71.4: made-up names as long as the longest real ones ("2부 Vol.2 … 편 1장 전반" with
// its title, "2부 Ex. … 편 3장" with its original, "1부 Vol.4 … 편 3장"). At the panel widths, light
// and dark, the name, the quoted title and the original each keep one line uncut.
const STORY_PICTURE = svg(983, 345, '<path d="M60 0H983L923 345H0Z" fill="#456"/>');
const LONG_STORIES = {
  half: {
    part: 2,
    volume: 'Vol.2 가짜바다섬 편',
    chapter: 1,
    half: 'first',
    chapterTitle: '눈속임에 비친 가짜선',
    startsAt: '2026-12-11T02:00:00Z',
    pictureUrl: '/images/stories/main-volume/fake-2.webp',
  },
  original: {
    part: 2,
    volume: 'Ex. 가짜추적 편',
    chapter: 3,
    chapterTitle: '꿈속의 가짜 열차',
    volumeOriginal: 'Ex.「ニセ追跡」編',
    chapterTitleOriginal: '夢の中の偽列車',
    startsAt: '2026-12-04T02:00:00Z',
    pictureUrl: null,
  },
  volume: {
    part: 1,
    volume: 'Vol.4 가짜바노그의 토끼 편',
    chapter: 3,
    chapterTitle: '눈속임에 비친 가짜선',
    startsAt: '2026-12-11T02:00:00Z',
    pictureUrl: '/images/stories/main-volume/fake-2.webp',
  },
};
for (const theme of THEMES) {
  for (const width of [1920, 1440, 1280, 390]) {
    test(`at ${width} in ${theme} the home's main story names keep one line`, async ({ page }) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await serveForecast(page);
      await page.route('**/images/stories/main-volume/**', (route) =>
        route.fulfill({ contentType: 'image/svg+xml', body: STORY_PICTURE }),
      );
      await page.setViewportSize({ width, height: 900 });
      for (const kr of [LONG_STORIES.half, LONG_STORIES.volume]) {
        await page.route('**/api/v1/home', (route) =>
          route.fulfill({
            json: {
              birthdays: [],
              updateNews: { kr: [], jp: [] },
              mainStory: { kr, jp: LONG_STORIES.original },
              campaigns: [],
              openOffers: [],
              openOffersTotal: 0,
            },
          }),
        );
        await page.goto('/');
        const panel = page.locator('.home-story');
        // The other row's empty original is an aria-hidden spacer that keeps the rows level.
        await expect(panel.locator('.home-story-original:not([aria-hidden])')).toHaveText(
          'Ex.「ニセ追跡」編 第3章「夢の中の偽列車」',
        );
        // No chapter key art in these rows: the 16:9 plates, never the volume banner (71.4).
        await expect(panel.locator('.home-story-plate')).toHaveCount(2);
        await expect(panel.locator('img')).toHaveCount(0);
        await page.evaluate(() => document.fonts.ready);
        const measured = await page.evaluate(() => {
          const rect = (element: Element | null) => element?.getBoundingClientRect();
          const cut = [
            ...document.querySelectorAll(
              '.home-story-text :is(b, .home-story-title, .home-story-original)',
            ),
          ]
            .filter((each) => each.scrollWidth > each.clientWidth)
            .map((each) => each.textContent);
          // A cut name still keeps one line and carries the whole name in its title (71.4).
          // A line that is not drawn has no box: the aria-hidden spacer is display:none while
          // the rows stack (79.2), so it is left out here, and `hidden` below checks that every
          // real (not aria-hidden) line is drawn and so still measured.
          const lines = [
            ...document.querySelectorAll(
              '.home-story-text :is(b, .home-story-title, .home-story-original)',
            ),
          ];
          const hidden = lines
            .filter((each) => !each.closest('[aria-hidden]') && each.getClientRects().length === 0)
            .map((each) => each.textContent);
          const wrapped = lines
            .filter((each) => each.getClientRects().length > 0)
            .filter(
              (each) =>
                each.getClientRects().length !== 1 ||
                (each.scrollWidth > each.clientWidth && each.getAttribute('title') === null),
            )
            .map((each) => each.textContent);
          return {
            cut,
            hidden,
            wrapped,
            panel: rect(document.querySelector('.home-story'))?.height ?? 0,
            panelWidth: rect(document.querySelector('.home-story'))?.width ?? 0,
            region: [...document.querySelectorAll('.home-story .home-story-tags .plate-tag')].map(
              (each) => each.textContent,
            ),
          };
        });
        console.log(
          `MEASURE ${width} ${theme} ${kr.part}부: panel ${measured.panel}px (width ${measured.panelWidth})`,
        );
        expect(measured.region).toEqual(['한국', '일본']);
        expect(measured.hidden).toEqual([]);
        expect(measured.wrapped).toEqual([]);
        expect(measured.cut).toEqual([]);
        await page.unroute('**/api/v1/home');
      }
    });
  }
}

// 62.2: the event name reads in every hero form and theme: white on the scene's dark scrim (base.css
// makes every h3 --ink, so the scene must override it), --ink as every panel heading on the paper panel.
for (const theme of ['light', 'dark'] as const) {
  for (const form of ['main', 'keyArt', 'text'] as const) {
    test(`the home's ${form} hero writes the event name readably in ${theme}`, async ({ page }) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await serveForecast(page);
      const forecast = sampleForecast();
      const event = forecast.items.find(
        (each) => each.kind === 'event' && each.group === 'ongoing',
      );
      if (!event?.event) throw new Error('no running event');
      event.event.bannerUrl = null;
      if (form === 'main') {
        event.event.mainUrl = '/images/events/main/9001.webp';
        event.event.logoUrl = '/images/events/logo/9001.webp';
      }
      if (form === 'keyArt') event.event.keyArtUrl = '/images/events/key-art/9001.webp';
      await page.route('**/images/events/{main,logo,key-art}/**', (route) =>
        route.fulfill({ contentType: 'image/svg+xml', body: PICTURES.banner }),
      );
      await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto('/');
      const name = page
        .locator(`.home-hero.is-${form === 'main' ? 'scene' : form} .home-hero-name`)
        .first();
      await expect(name).toBeVisible();
      const [color, heading] = await name.evaluate((element) => [
        getComputedStyle(element).color,
        getComputedStyle(document.querySelector('.home-panel h3') as Element).color,
      ]);
      expect(color).toBe(form === 'main' ? 'rgb(255, 255, 255)' : heading);
      // direction.md 77: the rerun is a small tag after 이벤트, on the same row, not in the name.
      const hero = page.locator(`.home-hero.is-${form === 'main' ? 'scene' : form}`).first();
      const tags = hero.locator('.home-hero-tag .plate-tag');
      await expect(tags).toHaveText(['이벤트', '복각']);
      await expect(name).toHaveText('시험 이벤트 하나');
      const [kind, tag] = await Promise.all([tags.nth(0).boundingBox(), tags.nth(1).boundingBox()]);
      if (!kind || !tag) throw new Error('the tag row is not drawn');
      expect(Math.abs(kind.y + kind.height / 2 - (tag.y + tag.height / 2))).toBeLessThan(2);
      expect(tag.x).toBeGreaterThan(kind.x + kind.width);
    });
  }
}

test('the menu item opens the 미래시 and takes the focus to its heading', async ({ page }) => {
  await serveForecast(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await page
    .getByRole('navigation', { name: '사이트' })
    .getByRole('link', { name: '미래시' })
    .click();

  await expect(page).toHaveURL(/\/future$/);
  const heading = page.getByRole('heading', { level: 1 });
  await expect(heading).toHaveText('미래시');
  await expect(heading).toBeFocused();
  await expect(page).toHaveTitle('미래시 · 몰루 아카이브');
  await expect(
    page.getByRole('navigation', { name: '사이트' }).getByRole('link', { name: '미래시' }),
  ).toHaveAttribute('aria-current', 'page');
  await waitForRows(page);
  await expect(page.getByRole('heading', { level: 2 })).toHaveText([
    '8주 일정',
    '진행 중',
    '2026년 12월',
    '2027년 1월',
  ]);
  await expect(page.getByText('종합전술시험: 일정 확인 중')).toBeVisible();
});

// The intro behind the "?" (52.8): one paragraph per sentence, "1~3주 어긋날" on one line, the
// bubble inside the window and nothing wider than the page (user decision 2026-12-15).
for (const width of [320, 390, 1280]) {
  test(`at ${width} the intro opens inside the window, each sentence on its own line, "1~3주 어긋날" unbroken`, async ({
    page,
  }) => {
    await serveForecast(page);
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/future');
    await page.getByRole('button', { name: '미래시 도움말' }).click();
    const bubble = page.getByRole('note');
    await expect(bubble).toBeVisible();
    const box = await bubble.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, right: rect.right };
    });
    expect(box.left, 'the bubble starts inside the window').toBeGreaterThanOrEqual(0);
    expect(box.right, 'the bubble ends inside the window').toBeLessThanOrEqual(width);
    const lines = bubble.locator('p');
    await expect(lines).toHaveCount(3);
    const tops = await lines.evaluateAll((each) =>
      each.map((line) => line.getBoundingClientRect().top),
    );
    expect(tops[1], 'the second sentence starts a line').toBeGreaterThan(tops[0]);
    expect(tops[2], 'the third sentence starts a line').toBeGreaterThan(tops[1]);
    const keep = page.locator('.future-intro-keep');
    await expect(keep).toHaveText('1~3주 어긋날');
    const phrase = await keep.evaluate((element) => {
      const rects = element.getClientRects();
      const intro = (element.closest('.future-help') as HTMLElement).getBoundingClientRect();
      return { pieces: rects.length, right: rects[rects.length - 1].right, room: intro.right };
    });
    expect(phrase.pieces, 'the phrase on one line').toBe(1);
    expect(phrase.right, 'the phrase inside the intro').toBeLessThanOrEqual(phrase.room + 0.5);
    await expectFits(page, width, `the intro at ${width}`, { axe: false });
  });
}

// 52.8: the "?" sits beside the h1 without moving the layout: the title row is the h1's height,
// at every width (pre-release QA: at 390 the 44px button made the row 3px taller).
for (const width of [390, 1280]) {
  test(`at ${width} the "?" does not make the title row taller than the h1`, async ({ page }) => {
    await serveForecast(page);
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/future');
    const help = page.getByRole('button', { name: '미래시 도움말' });
    await expect(help).toBeVisible();
    const [row, title] = await Promise.all([
      page.locator('.future-title').boundingBox(),
      page.locator('main h1').boundingBox(),
    ]);
    expect(row?.height, 'the row is the h1').toBeCloseTo(title?.height ?? 0, 0);
    expect(row?.y).toBeCloseTo(title?.y ?? 0, 0);
    // The button is still a 44px target.
    const button = await help.boundingBox();
    expect([button?.width, button?.height]).toEqual([44, 44]);
  });
}

// The toggletip (52.8, QA of PR 255): a click opens it and it stays; focus alone opens nothing;
// Enter toggles it; Esc closes it and keeps the focus on the "?".
test('the intro opens on a click and stays, and on Enter, not on focus', async ({ page }) => {
  await serveForecast(page);
  await page.goto('/future');
  const help = page.getByRole('button', { name: '미래시 도움말' });
  const note = page.getByRole('note');
  await help.click();
  await expect(note).toBeVisible();
  await page.waitForTimeout(300);
  await expect(note, 'still open after the click').toBeVisible();
  await page.keyboard.press('Escape');
  await expect(note).toHaveCount(0);
  await expect(help).toBeFocused();
  await page.mouse.move(0, 0);
  await help.blur();
  await help.focus();
  await expect(note, 'focus alone opens nothing').toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(note).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(note).toHaveCount(0);
});

// The user on 2026-12-23: "상단 ? 아이콘: 호버가 아니라 클릭해야 열리도록 / 닫는 범위가 이상함". Hover
// opens nothing; a press anywhere but the "?" and the bubble closes it, the h1 and the empty end of
// the title row included (they kept it open: the old "outside" was the whole full-width row).
test('the intro opens on a press of the "?" only, and closes on a press outside, the "?" or Esc', async ({
  page,
}) => {
  await serveForecast(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/future');
  const help = page.getByRole('button', { name: '미래시 도움말' });
  const note = page.getByRole('note');
  await help.hover();
  await page.waitForTimeout(400);
  await expect(note, 'hover opens nothing').toHaveCount(0);
  await expect(help).toHaveAttribute('aria-expanded', 'false');

  await help.click();
  await expect(note).toBeVisible();
  await page.mouse.move(0, 400);
  await page.waitForTimeout(300);
  await expect(note, 'leaving keeps it').toBeVisible();
  await note.click();
  await expect(note, 'a press in the bubble keeps it').toBeVisible();

  const row = await page.locator('.future-title').boundingBox();
  const button = await help.boundingBox();
  if (!row || !button) throw new Error('no title row');
  expect(row.x + row.width - 20, 'the row runs on past the "?"').toBeGreaterThan(
    button.x + button.width,
  );
  await page.mouse.click(row.x + row.width - 20, row.y + row.height / 2);
  await expect(note, 'a press on the empty end of the title row closes it').toHaveCount(0);

  await help.click();
  await page.locator('main h1').click();
  await expect(note, 'a press on the h1 closes it').toHaveCount(0);

  await help.click();
  await page.locator('main').click({ position: { x: 5, y: 300 } });
  await expect(note, 'a press below closes it').toHaveCount(0);

  await help.click();
  await help.click();
  await expect(note, 'the "?" again closes it').toHaveCount(0);

  await help.click();
  await page.keyboard.press('Escape');
  await expect(note).toHaveCount(0);
  await expect(help).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(note).toBeVisible();
  await page.keyboard.press('Space');
  await expect(note, 'Space closes it').toHaveCount(0);
  await page.keyboard.press('Space');
  await expect(note, 'Space opens it').toBeVisible();
});

// axe can leave a pair it cannot settle out of its violations, so the kind word's colour is also
// asserted: the kind colour pulled toward --ink, neither the raw kind colour nor --ink-muted.
// A base name with no space wider than the 72px cell (53; no real one is): one line ending in "…",
// in a pickup and in a free (배포) student tile, the full name in the block's title and still read.
const NINE = '가나다라마바사아자';
for (const width of [320, 390, 1280]) {
  test(`at ${width} a 9-letter base name ends in "…" inside its 72px cell`, async ({ page }) => {
    const forecast = sampleForecast();
    const event = forecast.items.find((item) => item.kind === 'event' && item.pickups.length > 0);
    if (!event) throw new Error('the fixture has no event with pickups');
    event.welfareStudents = [student(91031, NINE, { kind: 'welfare' })];
    event.pickups[0].students = [student(91032, `${NINE}(수영복)`, { kind: 'limited' })];
    await serveForecast(page);
    await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/future');
    await waitForRows(page);

    for (const name of [NINE, `${NINE}(수영복)`]) {
      const card = page.locator('.portrait', {
        has: page.locator(`.portrait-name[title="${name}"]`),
      });
      await expect(card).toHaveCount(1);
      await expect(card).toContainText(name);
      const base = card.locator('.portrait-base');
      const [scroll, client, overflow, ellipsis, height] = await base.evaluate((element) => [
        element.scrollWidth,
        element.clientWidth,
        getComputedStyle(element).overflow,
        getComputedStyle(element).textOverflow,
        element.getBoundingClientRect().height,
      ]);
      expect(scroll).toBeGreaterThan(client);
      expect(client).toBeLessThanOrEqual(72);
      expect([overflow, ellipsis]).toEqual(['hidden', 'ellipsis']);
      expect(Math.round(Number(height))).toBe(15);
    }
    await expectFits(page, width, `the 미래시 at ${width} with a 9-letter name`);
  });
}

// The timeline bars take their kind colour from the .k-* class: a default that sets --kc after (or
// heavier than) the class paints them all the --ink-muted grey.
for (const theme of THEMES) {
  test(`the timeline's bars carry their kind colour, not the grey default, in ${theme}`, async ({
    page,
  }) => {
    if (theme === 'dark') await applyDarkTheme(page);
    await serveForecast(page);
    await page.setViewportSize({ width: 1920, height: 900 });
    await page.goto('/future');
    await waitForRows(page);
    const found = await page.evaluate(() => {
      const probe = document.createElement('span');
      document.body.append(probe);
      const colour = (css: string) => {
        probe.style.color = css;
        return getComputedStyle(probe).color;
      };
      const root = getComputedStyle(document.documentElement);
      const token = (name: string) => colour(root.getPropertyValue(name));
      const kinds: Record<string, string> = {
        'k-event': token('--sky'),
        'k-total': token('--kind-total'),
        'k-grand': token('--kind-grand'),
      };
      const elements = document.querySelectorAll<HTMLElement>('.future-htl .future-bar');
      const out = [...elements].map((element) => {
        const kind = Object.keys(kinds).find((name) => element.classList.contains(name));
        return {
          kind: kind ?? 'k-other',
          kc: colour(getComputedStyle(element).getPropertyValue('--kc')),
          expected: kind ? kinds[kind] : null,
          muted: token('--ink-muted'),
        };
      });
      probe.remove();
      return out;
    });
    for (const kind of ['k-event', 'k-total', 'k-grand'])
      expect(
        found.some((each) => each.kind === kind),
        kind,
      ).toBe(true);
    // A pickup has no bar (2026-12-22): it stays in the list.
    expect(await page.locator('.future-htl .future-bar.k-pickup').count()).toBe(0);
    for (const each of found.filter((one) => one.kind !== 'k-other')) {
      expect(each.kc, each.kind).toBe(each.expected);
      expect(each.kc).not.toBe(each.muted);
    }
  });
}

// Bars of one lane that overlap in time must not overlap on the screen: one drawn over another
// hides its words (the 12/18 event over the 12/8 one in the sample).
for (const width of [390, 1920]) {
  test(`at ${width} the timeline's bars of one lane do not cover each other`, async ({ page }) => {
    await serveForecast(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/future');
    await waitForRows(page);
    const lanes = await page.evaluate(() => {
      const groups = new Map<
        string,
        { name: string; x: number; y: number; w: number; h: number }[]
      >();
      for (const bar of document.querySelectorAll<HTMLElement>(
        '.future-htl .future-bar, .future-htl .future-mark',
      )) {
        const lane = bar.closest('.future-lane') as HTMLElement;
        const box = bar.getBoundingClientRect();
        const key = String([...(lane.parentElement?.children ?? [])].indexOf(lane));
        const list = groups.get(key) ?? [];
        list.push({
          name: bar.className,
          x: box.x,
          y: box.y,
          w: box.width,
          h: box.height,
        });
        groups.set(key, list);
      }
      return [...groups.values()];
    });
    expect(Math.max(...lanes.map((lane) => lane.length))).toBeGreaterThan(1);
    for (const lane of lanes)
      for (const [index, a] of lane.entries())
        for (const b of lane.slice(index + 1)) {
          const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
          const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
          expect(
            overlapX > 0.5 && overlapY > 0.5,
            `${a.name} and ${b.name} share ${overlapX}x${overlapY}px`,
          ).toBe(false);
        }
  });
}

for (const theme of THEMES) {
  test(`the 미래시 fits and passes axe in ${theme}`, async ({ page }, testInfo) => {
    // Six widths, each with axe: 28–32s on WebKit alone, past the 30s default (QA of PR 229).
    test.slow();
    if (theme === 'dark') await applyDarkTheme(page);
    await serveForecast(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/future');
    await waitForRows(page);

    for (const width of [1920, 1280, 1024, 390, 360, 320]) {
      await expectFits(page, width, `the 미래시 in ${theme}`);
      if ([1920, 1280, 390, 320].includes(width)) await shoot(page, testInfo, `${width}-${theme}`);
    }
  });
}

test('at 1280 a row is a card: the kind strip, the 9.5rem date cell, then the kind, the banner and the name stacked', async ({
  page,
}) => {
  await serveForecast(page);
  // An upcoming event with a banner: 진행 중 is the right half at 1280 (80.5).
  const sample = sampleForecast();
  const later = sample.items.find((each) => each.kind === 'event' && each.group === 'upcoming');
  if (later?.event) later.event.bannerUrl = '/images/events/banner/9002.webp';
  await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: sample }));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/future');
  await waitForRows(page);

  // A row of the left half: 진행 중 is the right half at 1280 (80.5).
  const first = page
    .locator('.future-group:not(.is-ongoing) .future-row:has(.future-banner)')
    .first();
  const strip = await first.evaluate((element) => {
    const style = getComputedStyle(element, '::before');
    return { width: style.width, opacity: style.opacity };
  });
  expect(strip).toEqual({ width: '4px', opacity: '1' });
  const date = await first.locator('.future-date').boundingBox();
  const kind = await first.locator('.future-kind').boundingBox();
  const banner = await first.locator('.future-banner').boundingBox();
  const name = await first.locator('.future-name').boundingBox();
  const main = await first.locator('.future-main').boundingBox();
  if (!date || !kind || !banner || !name || !main) throw new Error('the row is not drawn');
  expect(Math.round(date.width)).toBe(152);
  expect(main.x).toBeGreaterThan(date.x + date.width);
  // The banner: the content's width up to 22rem, whole at 612:288, between the kind and the name.
  expect(banner.x).toBeCloseTo(main.x, 0);
  expect(Math.round(banner.width)).toBe(Math.min(Math.round(main.width), 352));
  expect(banner.height).toBeCloseTo((banner.width * 288) / 612, 0);
  expect(banner.y).toBeGreaterThanOrEqual(kind.y + kind.height);
  expect(name.y).toBeGreaterThanOrEqual(banner.y + banner.height);
  // An event's name is 18px.
  expect(await first.locator('.future-name').evaluate((el) => getComputedStyle(el).fontSize)).toBe(
    '18px',
  );

  // A forecast: a dashed border and the strip at 55%; no 확정 badge.
  const forecast = page.locator('.future-row.is-forecast').first();
  expect(await forecast.evaluate((element) => getComputedStyle(element).borderTopStyle)).toBe(
    'dashed',
  );
  expect(await forecast.evaluate((element) => getComputedStyle(element, '::before').opacity)).toBe(
    '0.55',
  );
  await expect(forecast.locator('.plate-tag.is-good')).toHaveCount(0);
});

// The pickups (43.5 item 6) with the longest names measured: the collaboration students and a
// costume line, and the longest band words.
const LONG_NAMES = [
  student(91021, '미사카 미코토', { runType: 'rerun', kind: 'limited' }),
  student(91022, '쇼쿠호 미사키', { kind: 'welfare' }),
  student(91023, '하나에(크리스마스)', { runType: 'rerun', kind: 'archive' }),
  student(91024, '시험학생가', { kind: 'fes' }),
  student(91025, '시험학생나'),
];

// At 1280 진행 중 is the right half (80.5). In the pickup panel (80.4) a row holds as many 72px
// tiles, 8px apart, as the panel's room inside its 10px side padding: 3 at 390.
for (const width of [1280, 390, 320]) {
  test(`at ${width} the pickups are 72px slanted tiles, as many to a row as fit, band and names on one line`, async ({
    page,
  }) => {
    const forecast = sampleForecast();
    forecast.items[0].pickups[0].students = LONG_NAMES;
    await serveForecast(page);
    await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/future');
    await waitForRows(page);

    const row = page.locator('.future-row').first();
    const cards = row.locator('.portrait');
    await expect(cards).toHaveCount(5);
    // 신규 first (55.4), the others after them in their order.
    await expect(cards.locator('.portrait-badge')).toHaveText([
      '신규 배포',
      '신규 페스',
      '신규',
      '복각 한정',
      '아카이브',
    ]);
    const boxes: { x: number; y: number }[] = [];
    for (let index = 0; index < 5; index++) {
      const card = cards.nth(index);
      const box = await card.boundingBox();
      const pic = await card.locator('.portrait-pic').boundingBox();
      const band = await card.locator('.portrait-badge').boundingBox();
      if (!box || !pic || !band) throw new Error('the card is not drawn');
      expect(Math.round(box.width)).toBe(72);
      expect(Math.round(pic.width)).toBe(72);
      expect(Math.round(pic.height)).toBe(97);
      // The band: one line across the panel's foot, off the face (the lowest fifth).
      expect(Math.round(band.height)).toBe(19);
      expect(band.y).toBeGreaterThan(pic.y + pic.height * 0.75);
      // On a kind rim (101 B: 페스, 한정, 아카이브) the band sits 3px inside it.
      const inset = [1, 3, 4].includes(index) ? 3 : 0;
      expect(Math.round(band.y + band.height)).toBe(Math.round(pic.y + pic.height) - inset);
      // The name and costume lines: one 12px line each, never cut, 5px under the panel.
      for (const line of await card.locator('.portrait-base, .portrait-costume').all()) {
        const size = await line.evaluate((element) => [element.scrollWidth, element.clientWidth]);
        expect(size[0]).toBeLessThanOrEqual(72);
        expect(Math.round((await line.boundingBox())?.height ?? 0)).toBe(15);
      }
      const base = await card.locator('.portrait-base').boundingBox();
      expect(Math.round((base?.y ?? 0) - (pic.y + pic.height))).toBe(5);
      boxes.push(box);
    }
    // Wrapping rows, 8px apart; the cards of a row line up.
    const room = await row
      .locator('.future-main')
      .evaluate((element) => element.getBoundingClientRect().width - 20);
    const perRow = Math.min(5, Math.floor((room + 8) / 80));
    const firstRow = boxes.filter((box) => Math.abs(box.y - boxes[0].y) < 1);
    expect(firstRow).toHaveLength(perRow);
    expect(Math.round(boxes[1].x - boxes[0].x)).toBe(80);
    await expect(cards.nth(4).locator('.portrait-costume')).toHaveText('크리스마스');
    await expectFits(page, width, `the 미래시 at ${width}`);
  });
}

/**
 * The sample with one card of each raid kind at its longest (direction.md 52.7): 대결전 with its
 * terrain and three types, "세트의 분노" with "시즌 32", a drill with its enemy art and rules, and a
 * 전술 대회 on its map, which only the home draws (plan 5, 2026-12-22). The names are made up but as
 * long as the real ones.
 */
function raidForecast() {
  const forecast = sampleForecast();
  const grand = forecast.items.find((each) => each.kind === 'grand_assault')?.assault;
  const floor = forecast.items.find((each) => each.kind === 'multi_floor_raid')?.multiFloorRaid;
  if (!grand || !floor) throw new Error('the sample has no 대결전 or 제약해제결전');
  grand.armorTypes = ['light', 'heavy', 'special'];
  grand.season = 12;
  Object.assign(floor, {
    bossName: '세트의 분노',
    season: 32,
    portraitUrl: '/images/raids/multi-floor-raid/set.png',
    lobbyBgUrl: '/images/raids/multi-floor-raid/lobby-bg.webp',
    bossKey: 'set',
    portraitFace: { x: 52, y: 22, scale: 1 },
  });
  const base = forecast.items.find((each) => each.kind === 'multi_floor_raid');
  if (!base) throw new Error('no row');
  forecast.items.splice(
    2,
    0,
    {
      ...base,
      kind: 'time_attack',
      multiFloorRaid: null,
      timeAttack: {
        timeAttackId: 55,
        dungeonType: 'shooting',
        terrain: 'outdoor',
        armorTypes: ['elastic'],
        season: 55,
        artUrl: '/images/raids/drill-enemy/shooting.png',
        groundUrl: '/images/raids/drill-enemy/ground.jpg',
        rules: ['가짜 규칙가', '가짜 규칙나', '가짜 규칙다'].map((name, index) => ({
          name,
          iconUrl: `/images/raids/timeattack-rule/rule-${index}.png`,
        })),
      },
    },
    {
      ...base,
      kind: 'tactical_challenge',
      multiFloorRaid: null,
      tacticalChallenge: {
        season: 12,
        mapKey: 'Indoor_02',
        terrain: 'indoor',
        mapUrl: '/images/raids/arena-map/indoor_02.png',
        endForecast: false,
      },
    },
  );
  return forecast;
}

/** The raid pictures, drawn in their own shapes (52.3, 52.6). */
async function serveRaidPictures(page: Page): Promise<void> {
  const draw = (body: string) => (route: Parameters<Parameters<Page['route']>[1]>[0]) =>
    route.fulfill({ contentType: 'image/svg+xml', body });
  await page.route(
    '**/images/raids/multi-floor-raid/set.png',
    draw(svg(454, 452, '<circle cx="236" cy="100" r="70" fill="#c04848"/>')),
  );
  await page.route(
    '**/images/raids/multi-floor-raid/lobby-bg.webp',
    draw(svg(1846, 568, '<rect width="1846" height="568" fill="#6b5a8e"/>')),
  );
  await page.route(
    '**/images/raids/drill-enemy/**',
    draw(svg(454, 452, '<circle cx="227" cy="226" r="150" fill="#d8d8e8"/>')),
  );
  await page.route(
    '**/images/raids/drill-enemy/ground.jpg',
    draw(svg(400, 300, '<rect width="400" height="300" fill="#4a7a5a"/>')),
  );
  await page.route(
    '**/images/raids/timeattack-rule/**',
    draw(svg(64, 64, '<rect x="8" y="8" width="48" height="48" rx="8" fill="#3a6fd8"/>')),
  );
  await page.route(
    '**/images/raids/arena-map/**',
    draw(svg(618, 347, '<rect width="618" height="347" fill="#8fbf7a"/>')),
  );
}

// 52.7: no card overflows and no line wraps, light and dark; each face inside its art box.
for (const theme of THEMES) {
  for (const width of [1280, 390, 320]) {
    test(`at ${width} (${theme}) the raid cards keep each line on one line, faces in their box`, async ({
      page,
    }, testInfo) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await serveForecast(page);
      await serveRaidPictures(page);
      await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: raidForecast() }));
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/future');
      await waitForRows(page);

      const cards = page.locator('.future-card');
      // The 전술 대회 season in the forecast is not drawn on the 미래시 (plan 5, 2026-12-22).
      await expect(cards).toHaveCount(4);
      await expect(page.locator('.future-card.is-arena')).toHaveCount(0);
      await expect(page.locator('.future-card.is-boss .ig-top')).toHaveText([
        '세트의 분노시즌 32',
        '시험보스나',
        '시험보스다시즌 12',
      ]);
      await expect(page.locator('.future-card.is-boss .ig-meta').last()).toHaveText(
        '시가지 방어 타입 경장방어 타입 중장방어 타입 특수',
      );
      for (const card of await cards.all()) {
        // Every drawn word and tile ends inside the words' box (.ig-meta's band behind it reaches
        // 3rem past on purpose, so scrollWidth would count it).
        const fit = await card.evaluate((element) => {
          const room = (element.querySelector('.ig-text') as HTMLElement).getBoundingClientRect();
          return [...element.querySelectorAll('.ig-top, .ig-meta, .future-rules')].map((part) => ({
            what: part.className,
            over:
              Math.max(
                ...[...part.querySelectorAll('*')].map(
                  (each) => each.getBoundingClientRect().right,
                ),
              ) - room.right,
            lines: part.getBoundingClientRect().height,
          }));
        });
        for (const part of fit)
          expect(part.over, `${part.what} at ${width}`).toBeLessThanOrEqual(0.5);
        // Line 1 one line, no taller than its 20px chip or 23px name; line 2 one 18px row, or at
        // 320 two, wrapped between its chips (52.1).
        expect(fit[0].lines, `line 1 at ${width}`).toBeLessThan(30);
        if (fit[1]?.what === 'ig-meta')
          expect(fit[1].lines, `line 2 at ${width}`).toBeLessThan(width === 320 ? 60 : 30);
      }
      // The face point of each picture is inside the art box (52.7).
      for (const boss of await page.locator('.future-card img.ig-boss').all()) {
        const inside = await boss.evaluate((image) => {
          const box = (image.closest('.ig-art') as HTMLElement).getBoundingClientRect();
          const drawn = image.getBoundingClientRect();
          const style = getComputedStyle(image);
          const x = drawn.left + (Number(style.getPropertyValue('--fx')) / 100) * drawn.width;
          const y = drawn.top + (Number(style.getPropertyValue('--fy')) / 100) * drawn.height;
          return x > box.left && x < box.right && y > box.top && y < box.bottom;
        });
        expect(inside, `${await boss.getAttribute('src')} at ${width}`).toBe(true);
      }
      // The rule tiles are read by their names; the art is silent.
      await expect(page.locator('.future-card.is-drill').getByRole('img')).toHaveCount(3);
      await expect(
        page.locator('.future-card.is-drill').getByRole('img', { name: '가짜 규칙가' }),
      ).toBeVisible();
      await expectFits(page, width, `the raid cards at ${width}`);
      await shoot(page, testInfo, `cards-${width}-${theme}`);
    });
  }
}

// The scrim under a boss card's words is drawn in every engine: Chromium drops a whole background
// whose gradient size adds a length to a percentage. A small 미래시 card has its band instead (52.1).
test('every boss card has its scrim, or its band, under the words', async ({ page }) => {
  await serveForecast(page);
  await serveRaidPictures(page);
  await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: raidForecast() }));
  const grounds = (selector: string, pseudo?: string) =>
    page
      .locator(`.future-card.is-boss:not(.is-square-art) ${selector}`)
      .evaluateAll(
        (parts, of) => parts.map((part) => getComputedStyle(part, of).backgroundImage),
        pseudo,
      );

  // The side-by-side cards: the home at 1280, the 미래시 at 1920, where its halves are 34rem or
  // wider (80.5).
  for (const [path, width] of [
    ['/', 1280],
    ['/future', 1920],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(path);
    await expect(page.locator('.future-card.is-boss').first()).toBeVisible();
    const drawn = await grounds('.ig-scrim');
    expect(drawn.length, path).toBeGreaterThan(0);
    for (const each of drawn) expect(each, path).toContain('gradient');
  }

  await page.setViewportSize({ width: 390, height: 900 });
  const bands = await grounds('.ig-text', '::before');
  expect(bands.length).toBeGreaterThan(0);
  for (const each of bands) expect(each).toContain('gradient');
});

// 52.3 (2026-12-15): on a phone a drill card and 세트의 분노 are one 8.5rem block with no strip;
// the square art, 1.6 × the block high × its scale, has its face point at 84% across and 42% down,
// and a drill lies on the shared drill ground.
for (const which of ['drill', 'set'] as const) {
  test(`at 390 the ${which} card is one block with its square art placed by its face point`, async ({
    page,
  }) => {
    await serveForecast(page);
    await serveRaidPictures(page);
    await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: raidForecast() }));
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto('/future');
    await waitForRows(page);

    const card = page.locator(which === 'drill' ? '.future-card.is-drill' : '.future-card', {
      hasText: which === 'drill' ? '사격 시험' : '세트의 분노',
    });
    const boss = card.locator('img.ig-boss');
    await expect(boss).toBeVisible();
    await expect
      .poll(() => boss.evaluate((image) => (image as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
    const placed = await card.evaluate((element) => {
      const box = (part: Element) => {
        const r = part.getBoundingClientRect();
        return { left: r.left, top: r.top, width: r.width, height: r.height };
      };
      const at = (selector: string) => element.querySelector(selector) as HTMLElement;
      const outer = box(element);
      return {
        card: outer,
        // The padding box, where the absolute art sits.
        inner: {
          left: outer.left + element.clientLeft,
          top: outer.top + element.clientTop,
          width: element.clientWidth,
          height: element.clientHeight,
        },
        art: box(at('.ig-art')),
        boss: box(at('img.ig-boss')),
        ground: getComputedStyle(element.querySelector('.ig-bg') as HTMLElement).backgroundImage,
      };
    });
    const { card: block, inner, art, boss: drawn } = placed;
    expect(Math.round(block.height), 'one 8.5rem block').toBe(136);
    expect(art, 'the art fills the block').toEqual(inner);
    // 사격: face 59, 30 at scale 1; 세트의 분노: 52, 22 at scale 1.
    const [fx, fy] = which === 'drill' ? [59, 30] : [52, 22];
    expect(Math.abs(drawn.width - 1.6 * 136)).toBeLessThan(0.5);
    expect(Math.abs(drawn.height - 1.6 * 136)).toBeLessThan(0.5);
    const faceX = drawn.left + (fx / 100) * drawn.width - art.left;
    const faceY = drawn.top + (fy / 100) * drawn.height - art.top;
    expect(Math.abs(faceX - 0.84 * art.width), 'face at 84% across').toBeLessThan(1.5);
    expect(Math.abs(faceY - 0.42 * 136), 'face at 42% down').toBeLessThan(1.5);
    if (which === 'drill') expect(placed.ground).toContain('/images/raids/drill-enemy/ground.jpg');
  });
}

for (const theme of THEMES) {
  test(`a picture that fails: the banner goes, the portrait draws its shape, the boss its gradient (${theme})`, async ({
    page,
  }, testInfo) => {
    if (theme === 'dark') await applyDarkTheme(page);
    await serveForecast(page);
    await page.route('**/images/events/banner/**', (route) => route.fulfill({ status: 404 }));
    await page.route('**/images/bosses/**', (route) => route.fulfill({ status: 404 }));
    await page.route('**/images/raids/**', (route) => route.fulfill({ status: 404 }));
    await page.route('**/images/students/collection/**', (route) => route.fulfill({ status: 404 }));
    const forecast = raidForecast();
    const drill = forecast.items.find((each) => each.kind === 'time_attack')?.timeAttack;
    if (drill) drill.rules = [];
    await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/future');
    await waitForRows(page);

    await expect(page.locator('.future-banner')).toHaveCount(0);
    const portrait = page.locator('.portrait').first();
    await expect(portrait.locator('.portrait-shape')).toBeAttached();
    await expect(portrait.locator('.portrait-base')).toHaveText('시험학생가');
    // The bosses on their terrain gradients with the name faint, the drill on its ground, no rule
    // tiles (52.7).
    const cards = page.locator('.future-card');
    await expect(cards.locator('img')).toHaveCount(0);
    await expect(page.locator('.future-card.is-boss .ig-bg.is-fallback')).toHaveCount(3);
    await expect(page.locator('.future-card.is-drill .future-rules')).toHaveCount(0);
    expect(
      await page
        .locator('.future-card.is-drill .ig-bg')
        .evaluate((element) => getComputedStyle(element).backgroundImage),
      // The ground failed to load: the gradient under it shows (52.3).
    ).toMatch(/linear-gradient\(120deg/);
    for (const width of [1920, 1280, 390, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await expectFits(page, width, `the fallbacks at ${width}`, { axe: width === 1280 });
      await shoot(page, testInfo, `fallback-${width}-${theme}`);
    }
  });
}

// 52.1 (2026-12-21): under 34rem each boss is drawn at its own scale, its face at 75% of the card:
// one with a scale of 2 in a picture of another shape (호크마), and one whose face is far left.
for (const width of [1280, 390, 320]) {
  test(`at ${width} a small card draws each boss at its scale with the face at 75%`, async ({
    page,
  }) => {
    await serveForecast(page);
    await page.route('**/images/raids/multi-floor-raid/chokmah.png', (route) =>
      route.fulfill({
        contentType: 'image/svg+xml',
        body: svg(902, 536, '<circle cx="270" cy="268" r="60" fill="#5a3d7a"/>'),
      }),
    );
    const forecast = sampleForecast();
    const floor = forecast.items.find((each) => each.kind === 'multi_floor_raid');
    if (!floor?.multiFloorRaid) throw new Error('the sample has no 제약해제결전');
    Object.assign(floor.multiFloorRaid, {
      bossName: '호크마',
      portraitUrl: '/images/raids/multi-floor-raid/chokmah.png',
      portraitFace: { x: 30, y: 50, scale: 2 },
    });
    forecast.items = [
      floor,
      item({
        group: 'ongoing',
        state: 'confirmed',
        kind: 'total_assault',
        startsAt: '2026-12-01T02:00:00Z',
        endsAt: '2026-12-08T02:00:00Z',
        assault: {
          bossKey: 'test',
          bossName: '시험보스나',
          terrain: 'street',
          armorTypes: ['light'],
          portraitUrl: '/images/bosses/banner/test.png',
          lobbyBgUrl: '/images/bosses/lobby-bg/test/street.png',
          portraitFace: { x: 34, y: 40, scale: 1 },
        },
      }),
    ];
    await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/future');
    await waitForRows(page);

    for (const [name, fx, scale] of [
      ['호크마', 0.3, 2],
      ['시험보스나', 0.34, 1],
    ] as const) {
      const card = page.locator('.is-ongoing .future-card', { hasText: name });
      const drawn = await card.evaluate((element) => {
        const art = (element.querySelector('.ig-art') as HTMLElement).getBoundingClientRect();
        const boss = (element.querySelector('img.ig-boss') as HTMLElement).getBoundingClientRect();
        return { art, boss, inner: element.clientHeight };
      });
      expect(drawn.art.height, `${name}: the art fills the card`).toBeCloseTo(drawn.inner, 0);
      expect(drawn.boss.height / drawn.art.height, `${name}: its scale`).toBeCloseTo(scale, 1);
      const face = drawn.boss.left + fx * drawn.boss.width - drawn.art.left;
      expect(face / drawn.art.width, `${name}: the face across`).toBeCloseTo(0.75, 2);
      expect(drawn.boss.right, `${name}: no empty right edge`).toBeGreaterThanOrEqual(
        drawn.art.right - 0.5,
      );
    }
  });
}

// 52.1, 5.8 (2026-12-21): over a near-white picture the colored type words and the season chip of
// a boss card pass 4.5:1, on the home, the wide and the small 미래시 cards. The long name pushes the
// chip right, past the line 1 band. The text shadow is left out of the measure.
for (const [path, width] of [
  ['/', 1280],
  ['/future', 1280],
  ['/future', 390],
  ['/future', 320],
] as const) {
  test(`at ${width} the boss cards of ${path} keep the type and season words at 4.5:1 over a white picture`, async ({
    page,
  }) => {
    await serveForecast(page);
    await whiteBossArt(page);
    const raid = (
      group: 'ongoing' | 'upcoming',
      kind: 'total_assault' | 'grand_assault',
      assault: Pick<NonNullable<ForecastItem['assault']>, 'armorTypes' | 'attackType'>,
    ) =>
      item({
        group,
        state: 'confirmed',
        kind,
        startsAt: group === 'ongoing' ? '2026-12-01T02:00:00Z' : '2026-12-10T02:00:00Z',
        endsAt: group === 'ongoing' ? '2026-12-08T02:00:00Z' : '2026-12-17T02:00:00Z',
        assault: {
          bossKey: 'test',
          bossName: '시험보스나 FX Mk.0',
          season: 88,
          terrain: 'street',
          portraitUrl: '/images/bosses/banner/test.png',
          lobbyBgUrl: '/images/bosses/lobby-bg/test/street.png',
          portraitFace: { x: 50, y: 50, scale: 1 },
          ...assault,
        },
      });
    // Every type color; 진행 중 has the small cards at 1280, the next ones the wide cards.
    const forecast = sampleForecast({
      items: [
        raid('ongoing', 'total_assault', { armorTypes: ['elastic'], attackType: 'mystic' }),
        raid('ongoing', 'grand_assault', {
          armorTypes: ['light', 'heavy', 'special'],
          attackType: 'pierce',
        }),
        raid('upcoming', 'total_assault', { armorTypes: ['elastic'], attackType: 'explosion' }),
        raid('upcoming', 'grand_assault', {
          armorTypes: ['light', 'heavy', 'special'],
          attackType: 'mystic',
        }),
      ],
    });
    await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
    await page.setViewportSize({ width, height: 900 });
    await page.goto(path);
    const cards = page.locator('.future-card.is-boss');
    await expect(cards.first()).toBeVisible();
    expect(await cards.count()).toBeGreaterThanOrEqual(2);
    const under: string[] = [];
    for (const [index, card] of (await cards.all()).entries()) {
      await expect(card.locator('.future-season')).toBeVisible();
      for (const word of await wordsUnder45(page, card)) under.push(`card ${index + 1}: ${word}`);
    }
    expect(under).toEqual([]);
  });
}

// Forced colours repaint a card's words CanvasText and drop the navy fade: on the home and the
// 미래시 they stand on a Canvas plate, as on 보스 정보.
for (const [scheme, canvas] of [
  ['light', 'rgb(255, 255, 255)'],
  ['dark', 'rgb(0, 0, 0)'],
] as const)
  for (const [place, path] of [
    ['home', '/'],
    ['future', '/future'],
  ] as const)
    test(`the ${place} cards' words are on a Canvas plate in forced ${scheme}`, async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== 'chromium', 'only Chromium paints forced colours');
      await page.emulateMedia({ forcedColors: 'active', colorScheme: scheme });
      await serveForecast(page);
      await serveRaidPictures(page);
      await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: raidForecast() }));
      await page.goto(path);
      const cards = page.locator('.future-card');
      for (const width of [390, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(cards.first()).toBeVisible();
        for (const [index, card] of (await cards.all()).entries()) {
          const folder = process.env.BOSS_SHOTS;
          if (folder)
            await card.screenshot({
              path: `${folder}/cards-${place}-${width}-forced-${scheme}-${index + 1}.png`,
            });
          await expect
            .soft(card.locator('.ig-text'), `card ${index + 1} at ${width}`)
            .toHaveCSS('background-color', canvas);
        }
      }
    });

// The plate is never wider than the words' box without forced colours: a long name keeps its "…"
// and the season stays whole inside the card.
for (const scheme of ['light', 'dark'] as const)
  for (const [place, path] of [
    ['home', '/'],
    ['future', '/future'],
  ] as const)
    test(`a long card name keeps its … and its season on the ${place} in forced ${scheme}`, async ({
      page,
      browserName,
    }) => {
      test.skip(browserName !== 'chromium', 'only Chromium paints forced colours');
      await page.emulateMedia({ forcedColors: 'active', colorScheme: scheme });
      await serveForecast(page);
      await serveRaidPictures(page);
      const forecast = raidForecast();
      const floor = forecast.items.find((each) => each.kind === 'multi_floor_raid')?.multiFloorRaid;
      if (!floor) throw new Error('no 제약해제결전');
      floor.bossName = '아주 길게 지어낸 시험용 보스의 이름 하나';
      await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
      await page.goto(path);
      const cards = page.locator('.future-card', {
        has: page.locator('.ig-boss-name', { hasText: floor.bossName }),
      });
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(cards.first()).toBeVisible();
        for (const [index, card] of (await cards.all()).entries()) {
          const folder = process.env.BOSS_SHOTS;
          if (folder)
            await card.screenshot({
              path: `${folder}/long-name-${place}-${width}-forced-${scheme}-${index + 1}.png`,
            });
          const fit = await card.evaluate((element) => {
            const box = (selector: string) => {
              const found = element.querySelector(selector);
              if (!found) throw new Error(`no ${selector}`);
              return found.getBoundingClientRect();
            };
            const outer = element.getBoundingClientRect();
            const name = element.querySelector('.ig-boss-name');
            return {
              plate: box('.ig-text').right <= outer.right - 1,
              season: box('.future-season').right <= outer.right - 1,
              cut: name !== null && name.scrollWidth > name.clientWidth,
            };
          });
          expect.soft(fit, `card ${index + 1} at ${width}`).toEqual({
            plate: true,
            season: true,
            cut: true,
          });
        }
      }
    });

// 43.5 item 1, 52.1: the kind line and the next badge above the card, the tactics link under it.
for (const width of [1920, 1280, 390, 320]) {
  test(`at ${width} a boss row has the badge above its card and the tactics link under it`, async ({
    page,
  }) => {
    await serveForecast(page);
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/future');
    await waitForRows(page);

    const row = page.locator('.future-row.k-total');
    await expect(row.locator('.future-kind .plate-tag.is-info:not(.is-plain)')).toHaveText(
      '다음 총력전',
    );
    const link = row.getByRole('link', { name: '이 보스 택틱 보기' });
    await expect(link).toHaveAttribute(
      'href',
      '/tactics?boss=test&content=total_assault&armorType=light&armorType=special',
    );
    expect(await link.evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(
      44,
    );
    await expect(page.getByText(/택틱 \d+개/)).toHaveCount(0);
    const card = row.locator('.future-card');
    await expect(card.locator('img.ig-boss')).toHaveAttribute(
      'src',
      '/images/bosses/banner/test.png',
    );
    const box = await card.boundingBox();
    const kind = await row.locator('.future-kind').boundingBox();
    const under = await link.boundingBox();
    if (!box || !kind || !under) throw new Error('the boss row is not drawn');
    expect(box.y).toBeGreaterThanOrEqual(kind.y + kind.height);
    expect(under.y + 10).toBeGreaterThanOrEqual(box.y + box.height);
    // The 8rem card in a column of 34rem or more; under it, stacked (52.1).
    const column = await row.evaluate(
      (el) => (el.closest('.future-group') as HTMLElement).clientWidth,
    );
    if (column >= 544) expect(Math.round(box.height)).toBe(128);
    else
      expect(
        await card.evaluate((el) => getComputedStyle(el).getPropertyValue('--card-h').trim()),
      ).toBe('auto');
    // Line 2 is one line: the terrain, then the types.
    await expect(card.locator('.ig-meta')).toHaveText('시가지 방어 타입 특수부 방어 타입 경장');
    await expectFits(page, width, `the boss row at ${width}`);
  });
}

// 52.5, 80.5: from a 60rem page 진행 중 is a sticky right half as wide as the list, under the
// timeline.
for (const [width, column] of [
  [1920, true],
  [1280, true],
  [390, false],
] as const) {
  test(`at ${width} 진행 중 is ${column ? 'a sticky right column' : 'the first group'}`, async ({
    page,
  }) => {
    await serveForecast(page);
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/future');
    await waitForRows(page);

    const ongoing = page.locator('.future-group.is-ongoing');
    const next = page.locator('.future-group:not(.is-ongoing)').first();
    const timeline = await page.locator('.future-timeline').boundingBox();
    const right = await ongoing.boundingBox();
    const left = await next.boundingBox();
    if (!timeline || !right || !left) throw new Error('the groups are not drawn');
    expect(right.y).toBeGreaterThanOrEqual(timeline.y + timeline.height);
    if (column) {
      expect(Math.abs(right.width - left.width)).toBeLessThanOrEqual(1);
      expect(right.x).toBeGreaterThan(left.x + left.width);
      expect(await ongoing.evaluate((el) => getComputedStyle(el).position)).toBe('sticky');
      // Scrolled down, it stays in view: by its top when it fits the window, by its bottom 32px
      // above the window's foot when it is taller (52.5; WebKit's column is 835px at 1920).
      // The pointer over the page: over the sidebar the page is held on purpose (overscroll-behavior).
      await page.locator('main').hover();
      await page.mouse.wheel(0, 600);
      // The page moved: a column that fits has box.y >= 0 below even when nothing scrolled.
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
      await expect
        .poll(async () => {
          const box = await ongoing.boundingBox();
          if (!box) return false;
          return box.height <= 800 - 64 ? box.y >= 0 : Math.abs(box.y + box.height - 768) < 1;
        })
        .toBe(true);
    } else {
      expect(right.y).toBeLessThan(left.y);
      expect(Math.round(right.x)).toBe(Math.round(left.x));
    }
    await expectFits(page, width, `the groups at ${width}`, { axe: false });
  });
}

// 52.5 "A column taller than the window": the 진행 중 column sticks by its top when it fits and by
// its bottom (32px above the window's foot) when it does not, so every card is reachable while the
// left list still scrolls; scrolled back up, it returns to its place under the timeline.
for (const [width, height, times] of [
  [1440, 800, 4],
  [1440, 600, 1],
  [1920, 1080, 1],
] as const) {
  test(`at ${width}×${height} with the 진행 중 rows ×${times} every card of the column is reachable`, async ({
    page,
  }) => {
    // ×4 rows and a scroll in steps: past the 30s default on WebKit.
    test.slow();
    await serveForecast(page);
    const forecast = sampleForecast();
    // Every row repeated: a long left list, and with ×4 a 진행 중 column far taller than the window.
    forecast.items = Array.from({ length: Math.max(times, 2) }, () => forecast.items).flat();
    if (times === 1)
      forecast.items = forecast.items.filter(
        (each, index) => each.group !== 'ongoing' || index < forecast.items.length / 2,
      );
    await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
    await page.setViewportSize({ width, height });
    await page.goto('/future');
    // Not waitForRows: WebKit never loads the lazy pictures far below the window of a page this long.
    await expect(page.getByRole('heading', { level: 2, name: '진행 중' })).toBeVisible();
    await expect(page.locator('.future-rows > .is-ongoing')).toHaveCSS('--ongoing-h', /px$/);

    const column = page.locator('.future-rows > .is-ongoing');
    const place = await column.evaluate(
      (element) => element.getBoundingClientRect().top + window.scrollY,
    );
    const tall = await column.evaluate((element) => element.getBoundingClientRect().height);
    const end = await page.evaluate(
      () => document.documentElement.scrollHeight - window.innerHeight,
    );
    const fits = tall <= height - 64;
    // Down the page in steps, short of its end: the column's bottom never stays below the window.
    for (let y = 0; y < end - height; y += 200) {
      await page.evaluate((top) => window.scrollTo(0, top), y);
      const box = await column.evaluate((element) => element.getBoundingClientRect().toJSON());
      if (y > place - 32) {
        if (fits) expect(Math.abs(box.top - 32), `top at ${y}`).toBeLessThan(1);
        else if (y > place + tall - height + 32)
          expect(Math.abs(box.bottom - (height - 32)), `bottom at ${y}`).toBeLessThan(1);
      }
    }
    if (!fits) {
      // Every card came into view before the page end.
      const last = column.locator('.future-row').last();
      await page.evaluate((top) => window.scrollTo(0, top), Math.min(end - height, place + tall));
      const box = await last.evaluate((element) => element.getBoundingClientRect().toJSON());
      expect(box.bottom).toBeLessThanOrEqual(height);
    }
    // Back at the top, the column is at its own place under the timeline.
    await page.evaluate(() => window.scrollTo(0, 0));
    expect(
      Math.abs((await column.evaluate((element) => element.getBoundingClientRect().top)) - place),
    ).toBeLessThan(1);
    await expectFits(page, width, `the tall column at ${width}`, { axe: false });
  });
}

// 52.1 and 80.5: a card stacks (the words at the bottom, the art the card's full height behind
// them, 2026-12-19) when the column it sits in is under 34rem (the side-by-side card's need),
// whatever the window: the two halves are equal, so at 1280 and at the 60rem edge both stack and at
// 1920 neither does. An ongoing 대결전 with three types keeps every line on one line.
for (const size of ['1920', '1280', 'edge'] as const) {
  test(`at ${size} a raid card stacks in a column under 34rem`, async ({ page }) => {
    const forecast = raidForecast();
    const grand = forecast.items.find((each) => each.kind === 'grand_assault');
    if (!grand) throw new Error('no 대결전');
    grand.group = 'ongoing';
    await serveForecast(page);
    await serveRaidPictures(page);
    await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
    let width = size === 'edge' ? 1280 : Number(size);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/future');
    await waitForRows(page);
    // The page container's inline size: its content box.
    const pageWidth = () =>
      page.locator('.page:has(> .future)').evaluate((el) => {
        const style = getComputedStyle(el);
        return (
          el.clientWidth -
          Number.parseFloat(style.paddingLeft) -
          Number.parseFloat(style.paddingRight)
        );
      });
    if (size === 'edge') {
      // The narrowest window where the page is 60rem: 진행 중 a column, the left one under 40rem.
      width += 960 - (await pageWidth());
      await page.setViewportSize({ width, height: 900 });
      expect(await pageWidth()).toBe(960);
    }

    const ongoing = page
      .locator('.future-group.is-ongoing .future-card.is-boss')
      .filter({ hasText: '시즌 12' });
    await expect(ongoing).toHaveCount(1);
    const cards = page.locator('.future-card');
    expect(await cards.count()).toBeGreaterThan(1);
    for (const card of await cards.all()) {
      const fit = await card.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const art = (element.querySelector('.ig-art') as HTMLElement).getBoundingClientRect();
        const text = (element.querySelector('.ig-text') as HTMLElement).getBoundingClientRect();
        const lines = [...element.querySelectorAll('.ig-top, .ig-meta')].map((line) => {
          const rect = line.getBoundingClientRect();
          const height = Number.parseFloat(getComputedStyle(line).lineHeight) || 24;
          return { oneLine: rect.height < 2 * height, inside: rect.right <= box.right + 0.5 };
        });
        const column = (element.closest('.future-group') as HTMLElement).clientWidth;
        return {
          narrow: column < 544,
          stacked: getComputedStyle(element).getPropertyValue('--card-h').trim() === 'auto',
          // 52.3: a square-art card is one block, the words over its art.
          square: element.classList.contains('is-square-art'),
          covered: art.top <= box.top + 1.5 && art.bottom >= box.bottom - 1.5,
          lower: text.top >= box.top + box.height / 3,
          lines,
          textInside: text.right <= box.right + 0.5 && text.bottom <= box.bottom + 0.5,
        };
      });
      expect(fit.stacked).toBe(fit.narrow);
      // Stacked, the art box is the whole card and the words sit in its lower part.
      if (fit.stacked && !fit.square)
        expect({ covered: fit.covered, lower: fit.lower }).toEqual({
          covered: true,
          lower: true,
        });
      expect(fit.textInside).toBe(true);
      for (const line of fit.lines) expect(line).toEqual({ oneLine: true, inside: true });
    }
    // The halves are equal, so a card in either stacks alike: under 34rem at 1280 and the edge,
    // side by side at 1920.
    const ongoingWidth = await ongoing.evaluate(
      (el) => (el.closest('.future-group') as HTMLElement).clientWidth,
    );
    const left = page.locator('.future-group:not(.is-ongoing) .future-card').first();
    const leftWidth = await left.evaluate(
      (el) => (el.closest('.future-group') as HTMLElement).clientWidth,
    );
    expect(Math.abs(ongoingWidth - leftWidth)).toBeLessThanOrEqual(1);
    if (size === '1920') {
      expect(ongoingWidth).toBeGreaterThanOrEqual(544);
      await expect(ongoing).not.toHaveCSS('--card-h', 'auto');
    } else {
      expect(ongoingWidth).toBeLessThan(544);
      await expect(left).toHaveCSS('--card-h', 'auto');
    }
    await expectFits(page, width, `the raid cards at ${size}`, { axe: false });
  });
}

// QA of PR 229, design 53 on line 1: a made-up 15-letter boss name at 320 is cut with "…" (the
// whole name in title), and the season chip stays whole inside the card.
test('at 320 a 15-letter boss name is cut, its season chip whole inside the card', async ({
  page,
}) => {
  await serveForecast(page);
  await serveRaidPictures(page);
  const forecast = raidForecast();
  const grand = forecast.items.find((each) => each.kind === 'grand_assault')?.assault;
  if (!grand) throw new Error('no 대결전');
  grand.bossName = '가나다라마바사아자차카타파하거';
  await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto('/future');
  await waitForRows(page);

  const card = page.locator('.future-card').filter({ hasText: '가나다라마바사아자차카타파하거' });
  const name = card.locator('.ig-boss-name');
  await expect(name).toHaveAttribute('title', '가나다라마바사아자차카타파하거');
  await expect(name).toHaveCSS('text-overflow', 'ellipsis');
  const fit = await card.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const chip = (element.querySelector('.future-season') as HTMLElement).getBoundingClientRect();
    const name = element.querySelector('.ig-boss-name') as HTMLElement;
    return {
      chipInside: chip.right <= box.right - 1,
      chipWhole:
        (element.querySelector('.future-season') as HTMLElement).scrollWidth <= chip.width + 0.5,
      cut: name.scrollWidth > name.clientWidth,
    };
  });
  expect(fit).toEqual({ chipInside: true, chipWhole: true, cut: true });
});

// 52.1: the column alone decides. Between a phone and 40rem the window rules of the shared band
// must not reach the card: in a column of 34rem or more it is the side-by-side card, under it the
// stacked one, and either way whole (576 is just under 34rem, 600 and 639 over).
for (const width of [576, 600, 639]) {
  test(`at ${width} a raid card follows its column alone, nothing clipped`, async ({ page }) => {
    await serveForecast(page);
    await serveRaidPictures(page);
    await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: raidForecast() }));
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/future');
    await waitForRows(page);

    const cards = page.locator('.future-card');
    expect(await cards.count()).toBeGreaterThan(1);
    for (const card of await cards.all()) {
      const fit = await card.evaluate((element) => {
        const box = element.getBoundingClientRect();
        const art = element.querySelector('.ig-art') as HTMLElement;
        const text = (element.querySelector('.ig-text') as HTMLElement).getBoundingClientRect();
        const words = [...element.querySelectorAll('.ig-text *')].map((each) =>
          each.getBoundingClientRect(),
        );
        return {
          wide: (element.closest('.future-group') as HTMLElement).clientWidth >= 544,
          stacked: getComputedStyle(element).getPropertyValue('--card-h').trim() === 'auto',
          artInFlow: getComputedStyle(art).position !== 'absolute',
          clipped:
            text.bottom > box.bottom + 0.5 ||
            words.some((rect) => rect.width > 0 && rect.bottom > box.bottom + 0.5),
        };
      });
      expect({ stacked: fit.stacked, artInFlow: fit.artInFlow, clipped: fit.clipped }).toEqual({
        stacked: !fit.wide,
        // 52.1 (2026-12-19) and 52.3: no card has a strip; the art fills the card.
        artInFlow: false,
        clipped: false,
      });
    }
    await expectFits(page, width, `the raid cards at ${width}`, { axe: false });
  });
}

// 52.1 on a phone: line 2 of a stacked card wraps only between its chips, each chip whole and
// inside the card; line 1 (the name and the season chip) stays one line.
for (const width of [390, 320]) {
  test(`at ${width} a 3-type 대결전 card wraps its chips whole, nothing past the card`, async ({
    page,
  }) => {
    await serveForecast(page);
    await serveRaidPictures(page);
    await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: raidForecast() }));
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/future');
    await waitForRows(page);

    const card = page.locator('.future-card.is-boss').filter({ hasText: '시즌 12' });
    await expect(card).toHaveCount(1);
    await expect(card).toHaveCSS('--card-h', 'auto');
    const fit = await card.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const top = (element.querySelector('.ig-top') as HTMLElement).getBoundingClientRect();
      const lineHeight = (el: Element) => Number.parseFloat(getComputedStyle(el).lineHeight);
      const chips = [...element.querySelectorAll('.ig-meta .icon-name')].map((chip) => {
        const rect = chip.getBoundingClientRect();
        return {
          oneLine: rect.height < 1.5 * Math.max(lineHeight(chip), 20),
          inside: rect.left >= box.left - 0.5 && rect.right <= box.right + 0.5,
          top: Math.round(rect.top),
        };
      });
      return {
        topOneLine: top.height < 1.5 * lineHeight(element.querySelector('.ig-top') as Element),
        topInside: top.right <= box.right + 0.5,
        chips,
        lines: new Set(chips.map((chip) => chip.top)).size,
      };
    });
    expect(fit.topOneLine).toBe(true);
    expect(fit.topInside).toBe(true);
    expect(fit.chips).toHaveLength(4);
    for (const chip of fit.chips) expect([chip.oneLine, chip.inside]).toEqual([true, true]);
    expect(fit.lines).toBeLessThanOrEqual(2);
    await expectFits(page, width, `the 대결전 card at ${width}`, { axe: false });
  });
}

// direction.md 5.14, the names rule: a long main story name stays on one line, steps down to
// 16px once, then ends in "…" with the whole name in its title.
test('at 320 a 40-character main story volume keeps to one line, stepped down and cut', async ({
  page,
}) => {
  const volume = '가짜 권 이름'.padEnd(40, '가');
  const forecast = sampleForecast();
  const story = forecast.items.find((item) => item.kind === 'main_story');
  if (!story?.mainStory) throw new Error('the sample has no main story');
  story.mainStory = { part: 1, volume, chapter: 3 };
  await serveForecast(page);
  await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/future');
  await waitForRows(page);

  const name = page.locator('.future-name.future-fit', { hasText: volume });
  await expect(name).toHaveText(`1부 ${volume} 3장`);
  await expect(name).toHaveClass(/is-step/);
  await expect(name).toHaveAttribute('title', `1부 ${volume} 3장`);
  const fit = await name.evaluate((element) => ({
    size: getComputedStyle(element).fontSize,
    lineHeight: Number.parseFloat(getComputedStyle(element).lineHeight),
    height: element.getBoundingClientRect().height,
    cut: element.scrollWidth > element.clientWidth,
    overflow: getComputedStyle(element).textOverflow,
  }));
  expect(fit.size).toBe('16px');
  expect(fit.height).toBeLessThan(fit.lineHeight * 1.5);
  expect(fit.cut).toBe(true);
  expect(fit.overflow).toBe('ellipsis');
});

// The names rule (5.14, rules 6) on the 기타 row and the undated 종합전술시험 line: one line, never
// wrapped; a long made-up label steps down to 16px, then ends in "…" with the whole name in title.
test('at 320 a long 기타 name and the undated drills keep to one line', async ({ page }) => {
  const label = '가짜 기타 일정 이름이 아주 길어서 좁은 화면에 다 들어가지 않습니다';
  const forecast = sampleForecast();
  forecast.items.push(
    item({
      kind: 'other',
      label,
      startsAt: '2027-01-05T02:00:00Z',
      endsAt: '2027-01-12T02:00:00Z',
    }),
  );
  await serveForecast(page);
  await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/future');
  await waitForRows(page);
  await page.evaluate(() => document.fonts.ready);

  const other = page.locator('.future-name', { hasText: label });
  const drills = page.locator('.future-name', { hasText: '호위 시험 · 사격 시험' });
  for (const name of [other, drills]) {
    const fit = await name.evaluate((element) => ({
      lineHeight: Number.parseFloat(getComputedStyle(element).lineHeight),
      height: element.getBoundingClientRect().height,
      wrap: getComputedStyle(element).whiteSpace,
    }));
    expect(fit.height, 'one line').toBeLessThan(fit.lineHeight * 1.5);
    expect(fit.wrap).toBe('nowrap');
  }
  await expect(other).toHaveClass(/is-step/);
  await expect(other).toHaveAttribute('title', label);
  expect(await other.evaluate((element) => getComputedStyle(element).textOverflow)).toBe(
    'ellipsis',
  );
});

// A name measured before the site font arrives is measured again once it loads: with the fallback
// font "1부 Vol.4 가짜바노 토끼 편 2장" may need the 16px step at 320, with 경기천년제목 it fits at 18px.
test('at 320 a main story name is fitted again after the font loads late', async ({ page }) => {
  const forecast = sampleForecast();
  const story = forecast.items.find((item) => item.kind === 'main_story');
  if (!story?.mainStory) throw new Error('the sample has no main story');
  story.mainStory = { part: 1, volume: 'Vol.4 가짜바노 토끼 편', chapter: 2 };
  await serveForecast(page);
  await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
  // The title font comes 4s late, after the first measure.
  await page.route('**/*GyeonggiTitle*', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 4000));
    await route.continue();
  });
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/future');
  await waitForRows(page);
  await page.evaluate(() => document.fonts.ready);

  const name = page.locator('.future-name.future-fit', { hasText: 'Vol.4' });
  await expect(name).toHaveText('1부 Vol.4 가짜바노 토끼 편 2장');
  await expect(name).not.toHaveClass(/is-step/);
  expect(await name.evaluate((element) => getComputedStyle(element).fontSize)).toBe('18px');
  await expect(name).not.toHaveAttribute('title');
});

// 62.8 (v1.220): the 미래시 writes the home's first line, 부 and half included; the longest name
// (made up, as long as "2부 Vol.2 … 편 1장 전반") keeps one line uncut on the card at 390.
test('at 390 the 미래시 writes a main story with its part and half, uncut', async ({ page }) => {
  const forecast = sampleForecast();
  const story = forecast.items.find((item) => item.kind === 'main_story');
  if (!story?.mainStory) throw new Error('the sample has no main story');
  story.mainStory = { part: 2, volume: 'Vol.2 가짜바다섬 편', chapter: 1, half: 'first' };
  await serveForecast(page);
  await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/future');
  await waitForRows(page);
  await page.evaluate(() => document.fonts.ready);

  const name = page.locator('.future-name.future-fit', { hasText: 'Vol.2' });
  await expect(name).toHaveText('2부 Vol.2 가짜바다섬 편 1장 전반');
  const fit = await name.evaluate((element) => ({
    size: getComputedStyle(element).fontSize,
    cut: element.scrollWidth > element.clientWidth,
  }));
  console.log(`MEASURE future 390: ${fit.size}, cut ${fit.cut}`);
  expect(fit.cut).toBe(false);
});

/** The 8-week timeline's scrolling region. */
const timelineOf = (page: Page) => page.getByRole('region', { name: '8주 일정' });

// 43.5 item 5: one timeline above a full-width list at every width; it scrolls only under about
// 49rem of box (the 5rem lane names and 8 weeks of 5.5rem).
for (const width of [1920, 1280, 390, 320]) {
  test(`at ${width} one 8-week timeline sits above the full-width list`, async ({ page }) => {
    await serveForecast(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/future');
    await waitForRows(page);

    const region = timelineOf(page);
    await expect(region).toBeVisible();
    await expect(page.locator('.future-htl')).toHaveCount(1);
    await expect(page.locator('.future-panel')).toHaveCount(0);
    await expect(page.locator('.future-tl-span')).toHaveText('2026.11.30 ~ 2027.01.24');
    const box = await page.locator('.future-timeline').boundingBox();
    const list = await page.locator('.future-rows').boundingBox();
    if (!box || !list) throw new Error('the timeline is not drawn');
    expect(box.y + box.height).toBeLessThanOrEqual(list.y);
    // The list as wide as the timeline box: no 48rem cap, no panel beside it.
    expect(Math.abs(list.width - box.width)).toBeLessThan(1);
    const [scroll, client] = await region.evaluate((element) => [
      element.scrollWidth,
      element.clientWidth,
    ]);
    if (client >= 49 * 16) expect(scroll).toBeLessThanOrEqual(client + 1);
    else expect(scroll).toBeGreaterThan(client);
    await expect(region.locator('.future-week-heads > span')).toHaveCount(8);
    // The six lanes in the user's order (2026-12-23, 2026-12-25), each name on one line in the lane
    // column.
    await expect(region.locator('.future-lane-name')).toHaveText([
      '이벤트',
      '모집',
      '메인 스토리',
      '총력전·대결전',
      '종합전술시험',
      '제약해제결전',
    ]);
    const tooWide = await region.locator('.future-lane-name').evaluateAll((names) =>
      names
        .filter((name) => {
          const range = document.createRange();
          range.selectNodeContents(name);
          return range.getBoundingClientRect().width > name.getBoundingClientRect().width - 4;
        })
        .map((name) => name.textContent),
    );
    expect(tooWide, 'lane names with under 4px to spare').toEqual([]);
    if (width >= 1280) {
      // Each name whole where it fits its bar's days, else cut with "…". The bar that began last
      // week is drawn from the first day with a square left end, its label starting "‹ "; its 8
      // days fit the name at 1920 and 1280 (the run left the name for a tag, direction.md 77).
      const cut = await region
        .locator('.future-bar-label')
        .evaluateAll((labels) =>
          labels
            .filter((label) => label.scrollWidth > label.clientWidth + 1)
            .map((label) => [label.textContent, getComputedStyle(label).textOverflow]),
        );
      expect(cut).toEqual([]);
      const before = region.locator('.future-bar.is-before').first();
      await expect(before.locator('.future-bar-label')).toHaveText('‹ 시험 이벤트 하나');
      // A square left end that keeps the 3px kind-colour edge.
      expect(
        await before.evaluate((bar) => {
          const style = getComputedStyle(bar);
          return [style.borderTopLeftRadius, style.borderLeftWidth];
        }),
      ).toEqual(['0px', '3px']);
    }
    await expectFits(page, width, `the 미래시 at ${width}`);
  });
}

// A main story is a mark on its release day (user decision 2026-12-22 "공개일만 표시"): the 3px
// tick and the whole name on one line, one target at least 24px wide; near the right edge the name
// goes left of the tick. The names are as long as the longest real one (made-up words).
const LONG_STORY = {
  part: 1,
  volume: 'Vol.4 가짜바노그의 토끼 편',
  chapter: 2,
  half: 'second',
} as const;
for (const width of [390, 1440, 1920]) {
  test(`at ${width} a main story is a mark with its whole name, flipped near the right edge`, async ({
    page,
  }) => {
    const forecast = sampleForecast();
    forecast.items.push(
      item({
        group: 'upcoming',
        kind: 'main_story',
        startsAt: '2026-12-15T02:00:00Z',
        mainStory: LONG_STORY,
      }),
      item({
        group: 'upcoming',
        kind: 'main_story',
        startsAt: '2027-01-20T02:00:00Z',
        mainStory: { ...LONG_STORY, chapter: 3 },
      }),
    );
    await serveForecast(page);
    await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/future');
    await waitForRows(page);
    const region = timelineOf(page);
    const marks = region.locator('.future-mark');
    await expect(marks).toHaveCount(2);
    await expect(marks.locator('.visually-hidden')).toHaveText([
      '1부 Vol.4 가짜바노그의 토끼 편 2장 후반, 2026년 12월 15일 공개',
      '1부 Vol.4 가짜바노그의 토끼 편 3장 후반, 2027년 1월 20일 공개',
    ]);
    // Measured once the fonts are in: the right one flips.
    await expect(marks.nth(1)).toHaveClass(/is-flip/);
    await expect(marks.nth(0)).not.toHaveClass(/is-flip/);
    const shapes = await marks.evaluateAll((all) =>
      all.map((mark) => {
        // At 390 the timeline scrolls: bring the mark into view for the hit test.
        mark.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        const box = mark.getBoundingClientRect();
        const name = mark.querySelector('.future-mark-label') as HTMLElement;
        const label = name.getBoundingClientRect();
        const track = (mark.parentElement as HTMLElement).getBoundingClientRect();
        const style = getComputedStyle(mark);
        // The middle of the name hits the mark: tick and name are one target.
        const hit = document.elementFromPoint(
          label.x + label.width / 2,
          label.y + label.height / 2,
        );
        return {
          flip: mark.classList.contains('is-flip'),
          width: box.width,
          nameWidth: name.scrollWidth,
          cut: name.scrollWidth > name.clientWidth + 0.5,
          tickLeft: style.borderLeftWidth,
          tickRight: style.borderRightWidth,
          nameLeftOfTick: label.right <= box.right - 3 + 0.5,
          inside: box.left >= track.left - 0.5 && box.right <= track.right + 0.5,
          hits: hit !== null && mark.contains(hit),
        };
      }),
    );
    console.log(
      `mark widths at ${width}: ${shapes.map((each) => `${each.nameWidth}px name, ${each.width.toFixed(1)}px mark`).join('; ')}`,
    );
    for (const each of shapes) {
      expect(each.width).toBeGreaterThanOrEqual(24);
      expect(each.cut, 'the whole name on one line').toBe(false);
      expect(each.inside).toBe(true);
      expect(each.hits).toBe(true);
    }
    expect([shapes[0].tickLeft, shapes[0].tickRight]).toEqual(['3px', '0px']);
    expect([shapes[1].tickLeft, shapes[1].tickRight]).toEqual(['0px', '3px']);
    expect(shapes[1].nameLeftOfTick).toBe(true);
    await expectFits(page, width, `the marks at ${width}`);
  });
}

// A forecast main story (from the Japan schedule): only the tick is dashed, no box around the name
// (QA of PR 376: border-style on all four sides drew a 3px dashed box through the name), and it is
// read as 공개 예상 (direction.md 43.6).
test('a forecast main story mark dashes its tick alone and is read as 공개 예상', async ({
  page,
}) => {
  const forecast = sampleForecast();
  for (const [startsAt, chapter] of [
    ['2026-12-15T02:00:00Z', 2],
    ['2027-01-20T02:00:00Z', 3],
  ] as const)
    forecast.items.push(
      item({
        group: 'upcoming',
        state: 'forecast',
        kind: 'main_story',
        startsAt,
        mainStory: { ...LONG_STORY, chapter },
      }),
    );
  await serveForecast(page);
  await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/future');
  await waitForRows(page);
  const marks = timelineOf(page).locator('.future-mark.is-forecast');
  await expect(marks).toHaveCount(2);
  await expect(marks.nth(1)).toHaveClass(/is-flip/);
  await expect
    .soft(marks.locator('.visually-hidden'))
    .toHaveText([
      '1부 Vol.4 가짜바노그의 토끼 편 2장 후반, 2026년 12월 15일 공개 예상',
      '1부 Vol.4 가짜바노그의 토끼 편 3장 후반, 2027년 1월 20일 공개 예상',
    ]);
  const borders = await marks.evaluateAll((all) =>
    all.map((mark) => {
      const style = getComputedStyle(mark);
      return [
        `${style.borderLeftWidth} ${style.borderLeftStyle}`,
        `${style.borderRightWidth} ${style.borderRightStyle}`,
        style.borderTopWidth,
        style.borderBottomWidth,
      ];
    }),
  );
  expect.soft(borders).toEqual([
    ['3px dashed', '0px none', '0px', '0px'],
    ['0px none', '3px dashed', '0px', '0px'],
  ]);
});

// A permanent event with no end (43.6, user 2027-01-02 「C」): the 3px edge on its day (solid, or
// dashed for a forecast), a ground that fades out, no end; it runs to the next bar of its sub-row
// less 4px, or to the span's end; placed as 14 days; opened before the span it has 「‹ 」 and no edge.
const permanent = (eventId: number, name: string, startsAt: string, state = 'confirmed') =>
  item({
    group: 'ongoing',
    state: state as ForecastItem['state'],
    kind: 'event',
    startsAt,
    event: { eventId, runType: 'permanent', name, bannerUrl: null, enterUrl: null },
  });
for (const width of [390, 1280, 1440, 1920]) {
  test(`at ${width} a permanent event is an edge and a fading ground with no end`, async ({
    page,
  }) => {
    const forecast = sampleForecast();
    forecast.items = forecast.items.filter((each) => each.kind !== 'event');
    const event = (eventId: number, name: string, startsAt: string, endsAt: string) =>
      item({
        kind: 'event',
        startsAt,
        endsAt,
        event: { eventId, runType: 'first', name, bannerUrl: null, enterUrl: null },
      });
    forecast.items.push(
      permanent(901, '시험 상시 이전', '2026-11-20T02:00:00Z'),
      permanent(902, '시험 상시 하나', '2026-12-08T02:00:00Z'),
      event(903, '시험 사이', '2026-12-15T02:00:00Z', '2026-12-29T02:00:00Z'),
      event(904, '시험 다음', '2026-12-22T02:00:00Z', '2027-01-05T02:00:00Z'),
      permanent(905, '시험 상시 예상', '2027-01-12T02:00:00Z', 'forecast'),
    );
    await serveForecast(page);
    await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/future');
    await waitForRows(page);
    const lane = timelineOf(page).locator('.future-lane').first();
    const open = lane.locator('.future-bar.is-open');
    await expect(open).toHaveCount(3);
    await expect(open.locator('.visually-hidden')).toHaveText([
      '(이벤트 상시 개방, 2026년 11월 20일부터)',
      '(이벤트 상시 개방, 2026년 12월 8일부터)',
      '(이벤트 상시 개방, 2027년 1월 12일부터 예상)',
    ]);
    await expect(open.first().locator('.future-bar-label')).toHaveText('‹ 시험 상시 이전');
    // Placed as 14 days, the lane keeps two sub-rows.
    expect(Math.round((await lane.boundingBox())?.height ?? 0)).toBe(56);
    const shapes = await lane.evaluate((element) => {
      const track = (element.querySelector('.future-track') as HTMLElement).getBoundingClientRect();
      return [...element.querySelectorAll<HTMLElement>('.future-bar')].map((bar) => {
        const style = getComputedStyle(bar);
        const box = bar.getBoundingClientRect();
        return {
          name: bar.querySelector('.future-bar-label')?.textContent,
          edge: `${style.borderLeftWidth} ${style.borderLeftStyle}`,
          outline: style.outlineStyle,
          fades: style.backgroundImage.startsWith('linear-gradient'),
          left: box.left,
          right: box.right,
          trackRight: track.right - 1,
        };
      });
    });
    const by = (name: string) => shapes.find((each) => each.name?.endsWith(name));
    const [before, one, next, guess] = ['상시 이전', '상시 하나', '시험 다음', '상시 예상'].map(
      (name) =>
        by(name) ?? { edge: '', outline: '', fades: false, left: 0, right: 0, trackRight: 0 },
    );
    expect(before.edge).toMatch(/^0px /);
    expect([one.edge, one.outline, one.fades]).toEqual(['3px solid', 'none', true]);
    expect([guess.edge, guess.outline, guess.fades]).toEqual(['3px dashed', 'none', true]);
    // Cut 4px before the next bar of its sub-row; with none after, to the span's end.
    expect(Math.abs(next.left - one.right - 4)).toBeLessThan(0.6);
    expect(Math.abs(guess.trackRight - guess.right)).toBeLessThan(1);
    await expectNoSidewaysScroll(page, `the permanent events at ${width}`);
  });
}

test('at 390 the timeline starts at today, scrolls inside itself, keeps the lane names in place', async ({
  page,
}) => {
  await serveForecast(page);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/future');
  await waitForRows(page);

  const band = timelineOf(page);
  // A keyboard stop that scrolls sideways; the page itself does not.
  await band.focus();
  await expect(band).toBeFocused();
  const widths = await band.evaluate((element) => [element.scrollWidth, element.clientWidth]);
  expect(widths[0]).toBeGreaterThan(widths[1]);
  expect(widths[0]).toBeGreaterThanOrEqual(49 * 16 - 1);
  // No line marks today: the weeks move, not a line.
  await expect(band.locator('.future-today')).toHaveCount(0);

  const name = band.locator('.future-lane-name').first();
  const before = await name.boundingBox();
  await band.evaluate((element) => {
    element.scrollLeft = 200;
  });
  const after = await name.boundingBox();
  expect(Math.round(after?.x ?? 0)).toBe(Math.round(before?.x ?? 1));
  // A label that fits the visible part of its bar starts at the lane column's edge or right of it,
  // on first view and after the sideways scroll: it sticks there.
  for (const scrollLeft of [0, 200]) {
    await band.evaluate((element, left) => {
      element.scrollLeft = left;
    }, scrollLeft);
    const under = await band.evaluate((element) => {
      const edge = (
        element.querySelector('.future-lane-name') as HTMLElement
      ).getBoundingClientRect().right;
      return [...element.querySelectorAll<HTMLElement>('.future-bar-label')]
        .filter((label) => {
          const bar = (label.parentElement as HTMLElement).getBoundingClientRect();
          const visible = bar.right - Math.max(bar.left, edge);
          return label.getBoundingClientRect().width <= visible && bar.right > edge;
        })
        .filter((label) => label.getBoundingClientRect().left < edge - 0.5)
        .map((label) => label.textContent);
    });
    expect(under, `scrolled ${scrollLeft}px`).toEqual([]);
  }
  // The bars carry the names, on one line.
  await expect(band.locator('.future-bar').first()).toContainText('시험 이벤트 하나');
});

// Design standard 55: each row's pickups in one pink zone labelled "Pick Up!" (40px, half over the
// panel's top edge), 신규 first with the tilted "New" sticker; text in their places without them.
const GACHA_PICTURES: Record<string, string> = {
  pickup: svg(201, 78, '<rect x="4" y="10" width="193" height="58" rx="8" fill="#f25c8a"/>'),
  new: svg(110, 48, '<rect x="2" y="4" width="106" height="40" rx="6" fill="#ffd23a"/>'),
};

/** Two event rows: two 신규 students alone, and six mixed with a costume name and the longest band. */
function pickupForecast() {
  const forecast = sampleForecast();
  const event = (eventId: number, name: string, students: ReturnType<typeof student>[]) =>
    item({
      kind: 'event',
      startsAt: '2027-01-20T02:00:00Z',
      endsAt: '2027-02-03T02:00:00Z',
      event: { eventId, runType: 'first', name, bannerUrl: null, enterUrl: null },
      pickups: [
        pickup({ startsAt: '2027-01-20T02:00:00Z', endsAt: '2027-02-03T02:00:00Z', students }),
      ],
    });
  forecast.items.push(
    event(9101, '신규만 있는 이벤트', [
      student(201, '신규가', { kind: 'limited' }),
      student(202, '신규나(아르바이트)', { kind: 'fes' }),
    ]),
    event(9102, '여섯 학생 이벤트', [
      student(211, '복각가', { runType: 'rerun', kind: 'limited' }),
      student(212, '신규다', { kind: 'limited' }),
      student(213, '복각나(아르바이트)', { runType: 'rerun', kind: 'welfare' }),
      student(214, '신규라', { kind: 'regular' }),
      student(215, '아카이브가', { kind: 'archive' }),
      student(216, '신규마(아르바이트)', { kind: 'welfare' }),
    ]),
  );
  return forecast;
}

async function servePickups(
  page: Page,
  pictures: boolean,
  forecast = pickupForecast(),
): Promise<void> {
  await serveForecast(page);
  await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
  await page.route('**/api/v1/icons', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.gacha = {
      pickup: '/images/ui/gacha/pickup-0123456789ab.png',
      new: '/images/ui/gacha/new-0123456789ab.png',
    };
    await route.fulfill({ response, json: body });
  });
  await page.route('**/images/ui/gacha/**', (route) => {
    if (!pictures) return route.fulfill({ status: 404 });
    const name = route.request().url().includes('/pickup-') ? 'pickup' : 'new';
    return route.fulfill({ contentType: 'image/svg+xml', body: GACHA_PICTURES[name] });
  });
}

// The opened 다음 모집 예정 is a scroll box at wide widths, which would cut a focus ring drawn
// outside its summary or a portrait.
for (const width of [390, 1440]) {
  test(`at ${width} the home's opened 다음 모집 예정 cuts no focus ring`, async ({ page }) => {
    await servePickups(page, true);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const next = page.locator('.home-pickups-next');
    // By the keyboard, so the ring is drawn.
    await next.locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(next).toHaveAttribute('open', '');
    const targets = next.locator('summary, a');
    expect(await targets.count()).toBeGreaterThan(1);
    for (const target of await targets.all()) {
      await target.focus();
      const cut = await target.evaluate((element) => {
        const style = getComputedStyle(element);
        const out = Number.parseFloat(style.outlineOffset) + Number.parseFloat(style.outlineWidth);
        const own = element.getBoundingClientRect();
        const found: string[] = [];
        for (let up = element.parentElement; up && up !== document.body; up = up.parentElement) {
          const { overflowX, overflowY } = getComputedStyle(up);
          if (overflowX === 'visible' && overflowY === 'visible') continue;
          const box = up.getBoundingClientRect();
          const over = Math.max(
            box.left - (own.left - out),
            box.top - (own.top - out),
            own.right + out - box.right,
            own.bottom + out - box.bottom,
          );
          if (over > 0.5) found.push(`${up.className}: ${over}px`);
        }
        return { ring: style.outlineStyle, cut: found };
      });
      expect(cut.ring).not.toBe('none');
      expect(cut.cut).toEqual([]);
    }
    // A short test: the icons route may still be fetching when it ends.
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });
}

/** Where a zone's parts are, in the page's pixels. */
async function measureZone(page: Page, eventName: string) {
  const row = page.locator('.future-row', { hasText: eventName });
  const zone = row.locator('.future-pickups');
  await expect(zone.locator('.pickup-tab')).toBeVisible();
  return zone.evaluate((element) => {
    const box = (part: Element) => {
      const r = part.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, height: r.height };
    };
    const tab = element.querySelector('.pickup-tab') as HTMLElement;
    const above = element.previousElementSibling as HTMLElement;
    const tiles = [...element.querySelectorAll('.portrait')];
    return {
      zone: box(element),
      main: box(element.closest('.future-main') as HTMLElement),
      tab: { ...box(tab), tag: tab.tagName, text: tab.textContent },
      above: box(above),
      stickers: [...element.querySelectorAll('.pickup-new')].map((each) => ({
        ...box(each),
        tag: each.tagName,
        text: each.textContent,
      })),
      tileTops: tiles.map((tile) => Math.round(tile.getBoundingClientRect().top)),
      names: tiles.map((tile) => tile.querySelector('.portrait-base')?.textContent),
      oneLine: [
        ...element.querySelectorAll('.portrait-base, .portrait-costume, .portrait-badge span'),
      ].every(
        (line) =>
          line.getBoundingClientRect().height <
          1.8 * Number.parseFloat(getComputedStyle(line).lineHeight || '16'),
      ),
      cursor: getComputedStyle(element).cursor,
    };
  });
}

for (const theme of THEMES) {
  for (const width of [1280, 390, 320]) {
    test(`at ${width} (${theme}) a row's pickups are one zone, Pick Up! clear of the name and the stickers`, async ({
      page,
    }) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await servePickups(page, true);
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/future');
      await waitForRows(page);

      for (const [eventName, names, news] of [
        ['신규만 있는 이벤트', ['신규가', '신규나'], 2],
        ['여섯 학생 이벤트', ['신규다', '신규라', '신규마', '복각가', '복각나', '아카이브가'], 3],
      ] as const) {
        const m = await measureZone(page, eventName);
        expect(m.names, `${eventName}: 신규 first`).toEqual(names);
        expect(m.stickers.map((each) => each.tag)).toEqual(Array(news).fill('IMG'));
        expect(m.tab.tag).toBe('IMG');
        expect(Math.round(m.tab.height)).toBe(40);
        // Above the panel's top edge (80.4: 42px up), 6px in; clear of the line above and of the
        // stickers.
        expect(Math.abs(m.tab.top - (m.zone.top - 42))).toBeLessThan(1);
        expect(Math.abs(m.tab.left - (m.zone.left + 6))).toBeLessThan(1);
        expect(m.tab.top, 'tab clear of the line above').toBeGreaterThanOrEqual(
          m.above.bottom - 0.5,
        );
        for (const sticker of m.stickers.filter((each) => each.left < m.tab.right)) {
          expect(sticker.top, 'tab clear of the sticker').toBeGreaterThanOrEqual(m.tab.bottom - 1);
        }
        expect(m.zone.right, 'zone inside the row').toBeLessThanOrEqual(m.main.right + 0.5);
        expect(m.oneLine, 'names and bands on one line').toBe(true);
        expect(m.cursor).toBe('auto');
        // 80.4: as many 72px tiles, 8px apart, as the room inside the 10px padding holds (3 or 4 at
        // 390, as the engine leaves room for a scrollbar or not).
        const perRow = Math.min(
          m.tileTops.length,
          Math.floor((m.main.right - m.main.left - 20 + 8) / 80),
        );
        expect(
          m.tileTops.filter((top) => top === m.tileTops[0]),
          `room ${m.main.right - m.main.left}`,
        ).toHaveLength(perRow);
      }
      await expectFits(page, width, `the pickup zones at ${width}`, { axe: width === 1280 });
    });
  }
}

test('without the pictures, "Pick Up!" and "New" are text in the same places', async ({ page }) => {
  await servePickups(page, false);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/future');
  await waitForRows(page);

  const m = await measureZone(page, '여섯 학생 이벤트');
  expect({ tag: m.tab.tag, text: m.tab.text }).toEqual({ tag: 'SPAN', text: 'Pick Up!' });
  expect(Math.abs(m.tab.top - (m.zone.top - 42))).toBeLessThan(1);
  expect(Math.abs(m.tab.left - (m.zone.left + 6))).toBeLessThan(1);
  expect(Math.round(m.tab.height)).toBe(40);
  expect(m.stickers.map((each) => [each.tag, each.text])).toEqual(Array(3).fill(['SPAN', 'New']));
  await expect(
    page.locator('.future-pickups').first().getByRole('img', { name: 'Pick Up!' }),
  ).toHaveCount(0);
  await expectFits(page, 390, 'the pickup zones without pictures', { axe: true });
});

// 101: a pickup portrait wears the rim of the student's 모집 유형, the record's rim (63.4), with
// the band 3px inside it (B); 배포 keeps the default rim and its band at the panel's edges.
for (const theme of THEMES) {
  test(`(${theme}) a 한정 pickup wears the limited rim with its band 3px in, 배포 the default rim`, async ({
    page,
  }) => {
    if (theme === 'dark') await applyDarkTheme(page);
    await servePickups(page, true);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/future');
    await waitForRows(page);
    const zone = page.locator('.future-row', { hasText: '여섯 학생 이벤트' }).locator('.portrait');
    const drawn = async (name: string) =>
      zone.filter({ hasText: name }).evaluate((card) => {
        const gradient = (top: string, foot: string) => {
          const probe = document.createElement('div');
          probe.style.background = `linear-gradient(to bottom, var(${top}), var(${foot}))`;
          card.append(probe);
          const value = getComputedStyle(probe).backgroundImage;
          probe.remove();
          return value;
        };
        const pic = card.querySelector('.portrait-pic') as HTMLElement;
        const image = getComputedStyle(pic).backgroundImage;
        const p = pic.getBoundingClientRect();
        const f = (card.querySelector('.portrait-frame') as HTMLElement).getBoundingClientRect();
        const b = (card.querySelector('.portrait-badge') as HTMLElement).getBoundingClientRect();
        return {
          rim:
            image === gradient('--rim-limited-top', '--rim-limited-foot')
              ? 'limited'
              : image === gradient('--portrait-rim-top', '--portrait-rim-foot')
                ? 'default'
                : image,
          frame: Math.round(f.left - p.left),
          band: [b.left - p.left, p.right - b.right, p.bottom - b.bottom].map(Math.round),
          height: Math.round(b.height),
        };
      });
    expect(await drawn('신규다')).toEqual({
      rim: 'limited',
      frame: 3,
      band: [3, 3, 3],
      height: 19,
    });
    expect(await drawn('복각나')).toEqual({
      rim: 'default',
      frame: 2,
      band: [0, 0, 0],
      height: 19,
    });
  });
}

/** No sideways scroll: scrolled to the far right, the page has not moved (scrollWidth hides 15px). */
async function expectNoSidewaysScroll(page: Page, what: string): Promise<void> {
  const x = await page.evaluate(() => {
    window.scrollTo(9999, window.scrollY);
    const moved = window.scrollX;
    window.scrollTo(0, window.scrollY);
    return moved;
  });
  expect(x, `${what}: no sideways scroll`).toBe(0);
}

// 80.5: from a 60rem page the list and 진행 중 are two equal halves, the gap between them the grid's
// own; under it one column. Either way the DOM keeps 진행 중 first, and names keep one line.
for (const theme of THEMES) {
  for (const [width, halves] of [
    [1024, false],
    [1280, true],
    [1440, true],
    [1920, true],
    [2560, true],
  ] as const) {
    test(`at ${width} (${theme}) the list and 진행 중 are ${halves ? 'two equal halves' : 'one column'}`, async ({
      page,
    }) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await serveForecast(page);
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/future');
      await waitForRows(page);
      const m = await page.locator('.future-rows').evaluate((rows) => {
        const box = (el: Element) => el.getBoundingClientRect().toJSON() as DOMRect;
        const groups = [...rows.children].filter((el) => el.classList.contains('future-group'));
        const names = [
          ...rows.querySelectorAll('.future-line, .future-name.future-fit, .portrait-base'),
        ];
        return {
          rows: box(rows),
          first: groups[0]?.classList.contains('is-ongoing'),
          ongoing: box(rows.querySelector('.is-ongoing') as Element),
          list: groups.filter((el) => !el.classList.contains('is-ongoing')).map(box),
          wrapped: names
            .filter(
              (el) =>
                el.getBoundingClientRect().height >=
                1.8 * (Number.parseFloat(getComputedStyle(el).lineHeight) || 16),
            )
            .map((el) => el.textContent),
        };
      });
      expect(m.first, '진행 중 first in the DOM').toBe(true);
      expect(m.wrapped, 'names on one line').toEqual([]);
      for (const group of m.list) {
        expect(Math.abs(group.left - m.rows.left)).toBeLessThan(1);
        if (halves) expect(Math.abs(group.width - m.ongoing.width)).toBeLessThanOrEqual(1);
        else expect(Math.abs(group.width - m.rows.width)).toBeLessThan(1);
      }
      if (halves) {
        // The right half ends at the rows' edge; the gap is --space-5 (24px).
        expect(Math.abs(m.ongoing.right - m.rows.right)).toBeLessThan(1);
        expect(Math.round(m.ongoing.left - m.list[0].right)).toBe(24);
      } else {
        expect(Math.abs(m.ongoing.left - m.rows.left)).toBeLessThan(1);
        expect(m.ongoing.bottom).toBeLessThanOrEqual(m.list[0].top + 0.5);
      }
      await expectNoSidewaysScroll(page, `the 미래시 at ${width}`);
    });
  }
}

// 99: the home's 현재 픽업 is one band in the panel, the 미래시's tint and line: flush with the
// panel's inner edges (from 60rem down to its foot and up to the 다음 모집 예정 divider), square, as
// wide as the column with one student, the panel still 300px; the tab 8px under the group line.
for (const theme of THEMES) {
  for (const width of [320, 390, 1280, 1920]) {
    test(`at ${width} (${theme}) the home's 현재 픽업 is one band in its panel`, async ({
      page,
    }) => {
      if (theme === 'dark') await applyDarkTheme(page);
      const six = pickupForecast().items.find((each) => each.event?.name === '여섯 학생 이벤트')
        ?.pickups[0].students;
      if (!six) throw new Error('no six');
      let count = 1;
      await servePickups(page, true);
      await page.route('**/api/v1/forecast', (route) => {
        const forecast = sampleForecast();
        const running = forecast.items.find(
          (each) => each.kind === 'event' && each.group === 'ongoing',
        );
        if (!running?.pickups[0]) throw new Error('no running event pickup');
        running.welfareStudents = [];
        running.pickups[0].students = six.slice(0, count);
        return route.fulfill({ json: forecast });
      });
      await page.setViewportSize({ width, height: 900 });
      const wide = width >= 1280;
      for (const students of [1, 4, 5, 6]) {
        count = students;
        await page.goto('/');
        const zone = page.locator('.home-pickups-scroll .future-pickups');
        await expect(zone).toHaveCount(1);
        await expect(zone.locator('.portrait')).toHaveCount(students);
        await expect(zone.getByRole('img', { name: 'Pick Up!' })).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        const m = await page.locator('.home-pickups').evaluate((panel) => {
          const box = (el: Element) => el.getBoundingClientRect().toJSON() as DOMRect;
          const scroller = panel.querySelector('.home-pickups-scroll') as HTMLElement;
          const zoneEl = scroller.querySelector('.future-pickups') as HTMLElement;
          const style = getComputedStyle(zoneEl);
          const next = panel.querySelector('.home-pickups-next');
          return {
            panel: box(panel),
            panelGround: getComputedStyle(panel).backgroundColor,
            scroller: box(scroller),
            overflows: scroller.scrollWidth > scroller.clientWidth,
            zone: box(zoneEl),
            line: box(scroller.querySelector('.home-pickup-line') as Element),
            tab: box(zoneEl.querySelector('.pickup-tab') as Element),
            next: next ? box(next) : null,
            ground: style.backgroundColor,
            edge: style.boxShadow,
            frame: [style.borderTopWidth, style.borderLeftWidth, style.borderTopLeftRadius],
            wrapped: [
              ...zoneEl.querySelectorAll('.portrait-base, .portrait-costume, .portrait-badge span'),
            ].filter(
              (el) =>
                el.getBoundingClientRect().height >=
                1.8 * (Number.parseFloat(getComputedStyle(el).lineHeight) || 16),
            ).length,
          };
        });
        const what = `${students} students`;
        expect(m.ground, `${what}: tinted`).not.toBe(m.panelGround);
        expect(m.edge).toMatch(/inset/);
        expect(m.edge).toMatch(/0px 2px 0px/);
        // One frame: the band has no edge or corner of its own.
        expect(m.frame).toEqual(['0px', '0px', '0px']);
        // Flush with the panel's inner left edge, inside the panel.
        expect(Math.abs(m.scroller.left - (m.panel.left + 1)), what).toBeLessThan(1);
        expect(m.scroller.right).toBeLessThanOrEqual(m.panel.right - 0.5);
        if (wide) {
          expect(m.next, `${what}: 다음 모집 예정 beside it`).not.toBeNull();
          if (!m.next) throw new Error('no next');
          // It ends at the 다음 모집 예정 divider.
          expect(Math.abs(m.scroller.right - m.next.left), what).toBeLessThan(1);
        } else {
          expect(Math.abs(m.scroller.right - (m.panel.right - 1)), what).toBeLessThan(1);
        }
        if (wide) {
          // Down to the panel's foot; the panel stays 300px.
          expect(Math.round(m.panel.height)).toBe(300);
          expect(Math.abs(m.zone.bottom - (m.panel.bottom - 1)), what).toBeLessThan(1.5);
        }
        // Never narrower than its column, and past it only when the students scroll.
        expect(m.zone.width).toBeGreaterThanOrEqual(m.scroller.width - 0.5);
        if (!m.overflows) expect(m.zone.right).toBeLessThanOrEqual(m.scroller.right + 0.5);
        // The tab: 8px under the group line, 42px above the band, no wider than the band.
        expect(Math.round(m.tab.top - m.line.bottom), `${what}: tab clear of the line`).toBe(8);
        expect(Math.abs(m.tab.top - (m.zone.top - 42))).toBeLessThan(1);
        expect(m.tab.width).toBeLessThanOrEqual(m.zone.width);
        expect(m.wrapped, `${what}: names on one line`).toBe(0);
        const contrast = await new AxeBuilder({ page })
          .include('.home-pickups')
          .withRules(['color-contrast'])
          .analyze();
        expect(
          contrast.violations.flatMap((rule) => rule.nodes.map((node) => node.target.join(' '))),
          `${what}: portrait words on the tint`,
        ).toEqual([]);
        await expectNoSidewaysScroll(page, `the home at ${width} with ${what}`);
      }
    });
  }
}

/** The home's 현재 픽업 at 390 with [count] students of the six, the pictures on. */
async function serveBand(page: Page, count: number): Promise<void> {
  const six = pickupForecast().items.find((each) => each.event?.name === '여섯 학생 이벤트')
    ?.pickups[0].students;
  if (!six) throw new Error('no six');
  await servePickups(page, true);
  await page.route('**/api/v1/forecast', (route) => {
    const forecast = sampleForecast();
    const running = forecast.items.find(
      (each) => each.kind === 'event' && each.group === 'ongoing',
    );
    if (!running?.pickups[0]) throw new Error('no running event pickup');
    running.welfareStudents = [];
    running.pickups[0].students = six.slice(0, count);
    return route.fulfill({ json: forecast });
  });
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/');
  await expect(page.locator('.home-pickups-scroll .portrait')).toHaveCount(count);
  await page.evaluate(() => document.fonts.ready);
}

// The wide tables' scroll cue on the home band (67.2): a shade at each side with hidden students,
// following the scroll; none when nothing overflows.
for (const theme of THEMES) {
  test(`at 390 (${theme}) the home band shades the side with hidden students`, async ({ page }) => {
    if (theme === 'dark') await applyDarkTheme(page);
    await serveBand(page, 5);
    const cue = page.locator('.home-pickups-cue');
    const scroller = cue.locator('.home-pickups-scroll');
    expect(await scroller.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    // At rest: the end shade only.
    await expect(cue).toHaveClass('home-pickups-cue has-end');
    const shade = await cue.evaluate((el) => {
      const after = getComputedStyle(el, '::after');
      return { width: after.width, ground: after.backgroundImage, line: after.borderRightWidth };
    });
    expect(shade.width).toBe('32px');
    expect(shade.ground).toMatch(/^linear-gradient/);
    expect(shade.line).toBe('0px');
    // The first portrait's tab and "New" sticker are clear of any shade.
    const clear = await cue.evaluate((el) => {
      const right = el.getBoundingClientRect().right - 32;
      const parts = [el.querySelector('.pickup-tab'), el.querySelector('.pickup-new')];
      return {
        before: getComputedStyle(el, '::before').content,
        clear: parts.map((part) => (part as Element).getBoundingClientRect().right <= right),
      };
    });
    expect(clear).toEqual({ before: 'none', clear: [true, true] });
    // Scrolled to the end: the start shade only.
    await scroller.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
    await expect(cue).toHaveClass('home-pickups-cue has-start');
    expect(await cue.evaluate((el) => getComputedStyle(el, '::before').width)).toBe('24px');
  });
}

test('at 390 the home band with one student draws no shade', async ({ page }) => {
  await serveBand(page, 1);
  await expect(page.locator('.home-pickups-cue')).toHaveClass('home-pickups-cue');
});

test('at 390 the home band’s shade stops above a classic scrollbar', async ({ page }) => {
  // Headless engines hide the scrollbar, styled or not: a 15px bottom border stands in for the
  // room a classic one takes, as both sit under the scroller's client box (offsetHeight less
  // clientHeight).
  await page.addInitScript(() =>
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = '.home-pickups-scroll { border-bottom: 15px solid gray }';
      document.head.append(style);
    }),
  );
  await serveBand(page, 5);
  const cue = page.locator('.home-pickups-cue');
  await expect(cue).toHaveClass('home-pickups-cue has-end');
  const m = await cue.evaluate((el) => {
    const scroller = el.querySelector('.home-pickups-scroll') as HTMLElement;
    const after = getComputedStyle(el, '::after');
    return {
      bar: scroller.offsetHeight - scroller.clientHeight,
      bottom: after.bottom,
      shadeFoot: el.getBoundingClientRect().top + Number.parseFloat(after.height),
      barTop: scroller.getBoundingClientRect().top + scroller.clientHeight,
    };
  });
  expect(m.bar, 'the stand-in takes room').toBeGreaterThanOrEqual(15);
  expect(m.bottom).toBe(`${m.bar}px`);
  expect(Math.abs(m.shadeFoot - m.barTop)).toBeLessThan(1);
});

test('at 390 in forced colors the home band draws a 2px line for each shade', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await serveBand(page, 5);
  const cue = page.locator('.home-pickups-cue');
  await expect(cue).toHaveClass('home-pickups-cue has-end');
  const line = (side: '::before' | '::after') =>
    cue.evaluate((el, pseudo) => {
      const style = getComputedStyle(el, pseudo);
      return [style.borderLeftWidth, style.borderRightWidth, style.backgroundImage];
    }, side);
  expect(await line('::after')).toEqual(['0px', '2px', 'none']);
  await cue.locator('.home-pickups-scroll').evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
  await expect(cue).toHaveClass('home-pickups-cue has-start');
  expect(await line('::before')).toEqual(['2px', '0px', 'none']);
});

// 68.4: a shared portrait is one link to its student. On the home band the keyboard reaches the
// portraits in their order, each focus ring inside the band, the arrow keys scroll it, the name
// turns --link-hover on hover, and Back from the student finds the home where it was.
test('at 390 the home band portraits are links in order, their rings inside the band', async ({
  page,
  browserName,
}, testInfo) => {
  await serveBand(page, 5);
  await page.setViewportSize({ width: 390, height: 700 });
  const scroller = page.locator('.home-pickups-scroll');
  const links = scroller.locator('a.portrait-link');
  await expect(links).toHaveCount(5);
  const hrefs = await links.evaluateAll((all) => all.map((link) => link.getAttribute('href')));
  expect(hrefs.every((href) => /^\/students\/\d+$/.test(href ?? ''))).toBe(true);

  // The band's scroll as it stands once it has stopped moving: the same scrollLeft over two frames.
  // An arrow key scrolls with an animation (Chromium and WebKit), which otherwise goes on after the
  // checks below start and moves a just-focused link back out of view.
  const settled = () =>
    scroller.evaluate(
      (el) =>
        new Promise<boolean>((done) => {
          const at = el.scrollLeft;
          requestAnimationFrame(() =>
            requestAnimationFrame(() => done(Math.abs(el.scrollLeft - at) < 0.5)),
          );
        }),
    );
  await scroller.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => scroller.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await expect.poll(settled).toBe(true);
  await scroller.evaluate((el) => el.scrollTo({ left: 0 }));
  await expect.poll(settled).toBe(true);
  expect(await scroller.evaluate((el) => el.scrollLeft)).toBe(0);
  const seen: (string | null)[] = [];
  // WebKit's Tab skips links by default: there each link is focused in turn, the ring still checked.
  for (const [at] of hrefs.entries()) {
    if (browserName === 'webkit') await links.nth(at).focus();
    else await page.keyboard.press('Tab');
    await expect.poll(settled).toBe(true);
    const m = await page.evaluate(() => {
      const link = document.activeElement as HTMLElement;
      const band = link.closest('.home-pickups-scroll') as HTMLElement;
      const ring = link.getBoundingClientRect();
      const box = band.getBoundingClientRect();
      // The ring is 2px, 2px out: 4px round the link.
      return {
        href: link.getAttribute('href'),
        numbers: `scrollLeft ${band.scrollLeft}, ring ${ring.left - 4}..${ring.right + 4}, band left ${box.left}, clientWidth ${band.clientWidth}`,
        inside:
          ring.left - 4 >= box.left - 0.5 &&
          ring.right + 4 <= box.left + band.clientWidth + 0.5 &&
          ring.top - 4 >= box.top - 0.5 &&
          ring.bottom + 4 <= box.top + band.clientHeight + 0.5,
      };
    });
    expect(m.inside, `${m.href}: the focus ring inside the band (${m.numbers})`).toBe(true);
    seen.push(m.href);
  }
  expect(seen).toEqual(hrefs);
  await links.nth(1).focus();
  if (SHOTS) await page.screenshot({ path: testInfo.outputPath('home-390-focus.png') });

  // The hover colour of links (rules 2): the name turns --link-hover.
  await links.first().hover();
  const colours = await links.first().evaluate((link) => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--link-hover)';
    link.append(probe);
    const want = getComputedStyle(probe).color;
    probe.remove();
    return { name: getComputedStyle(link.querySelector('.portrait-base') as Element).color, want };
  });
  expect(colours.name).toBe(colours.want);

  // A press opens the student; Back finds the home where it was.
  await page.evaluate(() => window.scrollTo(0, 0));
  await scroller.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 40));
  const place = await page.evaluate(() => window.scrollY);
  expect(place).toBeGreaterThan(0);
  await links.first().click();
  await expect(page).toHaveURL(new RegExp(`${hrefs[0]}$`));
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expect(links).toHaveCount(5);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(place);
});

test('at 390 a touch drag scrolls the home band without opening a student', async ({
  browser,
  browserName,
}) => {
  // Playwright drags a finger only through the Chromium protocol; WebKit has tap alone.
  test.skip(browserName !== 'chromium', 'a touch drag needs the Chromium protocol');
  const context = await browser.newContext({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 900 },
  });
  const page = await context.newPage();
  await serveBand(page, 5);
  const scroller = page.locator('.home-pickups-scroll');
  const box = await scroller.locator('a.portrait-link').nth(3).boundingBox();
  if (!box) throw new Error('no portrait');
  const cdp = await context.newCDPSession(page);
  const y = box.y + box.height / 2;
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
    });
  let x = box.x + box.width / 2;
  await touch('touchStart', x);
  for (let step = 0; step < 12; step++) {
    x -= 20;
    await touch('touchMove', x);
  }
  await touch('touchEnd', x);
  await expect.poll(() => scroller.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  expect(new URL(page.url()).pathname).toBe('/');
  await context.close();
});

// 68.4 on the 미래시: a portrait press opens the student, Back finds the list where it was; the
// home and the 미래시 with their links fit 320, 390 and 1440 with no sideways scroll, and pass axe.
test('the 미래시 portraits open the student and Back keeps the place', async ({ page }) => {
  await servePickups(page, true);
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.goto('/future');
  await waitForRows(page);
  const link = page.locator('.future-pickups a.portrait-link').last();
  await link.scrollIntoViewIfNeeded();
  const place = await page.evaluate(() => window.scrollY);
  expect(place).toBeGreaterThan(0);
  const href = await link.getAttribute('href');
  expect(href).toMatch(/^\/students\/\d+$/);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`${href}$`));
  await page.goBack();
  await waitForRows(page);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(place);
});

for (const width of [320, 390, 1440]) {
  test(`at ${width} the home and the 미래시 with portrait links fit and pass axe`, async ({
    page,
  }, testInfo) => {
    await servePickups(page, true);
    await page.setViewportSize({ width, height: 800 });
    for (const path of ['/', '/future']) {
      await page.goto(path);
      await expect(page.locator('a.portrait-link').first()).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await expectFits(page, width, `${path} with portrait links`);
      await expectNoSidewaysScroll(page, `${path} at ${width}`);
      if (SHOTS && width !== 320) {
        await page.locator('a.portrait-link').first().focus();
        await page.screenshot({
          path: testInfo.outputPath(`${path === '/' ? 'home' : 'future'}-${width}-focus.png`),
          fullPage: true,
        });
      }
    }
  });
}

/** The home band's room from 60rem: nothing scrolls it up and down, every name inside the panel. */
async function expectBandFits(page: Page, what: string, reserve = 0): Promise<void> {
  const m = await page.locator('.home-pickups').evaluate((panel) => {
    const scroller = panel.querySelector('.home-pickups-scroll') as HTMLElement;
    const names = [...scroller.querySelectorAll('.portrait-base, .portrait-costume')].map(
      (el) => el.getBoundingClientRect().bottom,
    );
    return {
      scrollHeight: scroller.scrollHeight,
      clientHeight: scroller.clientHeight,
      lastName: Math.max(...names),
      inner: Math.min(
        panel.getBoundingClientRect().bottom - 1,
        scroller.getBoundingClientRect().top + scroller.clientHeight,
      ),
      panel: panel.getBoundingClientRect().height,
    };
  });
  expect(m.scrollHeight, `${what}: no up-and-down scroll in the band`).toBeLessThanOrEqual(
    m.clientHeight,
  );
  expect(m.lastName, `${what}: the names inside the panel`).toBeLessThanOrEqual(
    m.inner - reserve + 0.5,
  );
  expect(Math.round(m.panel)).toBe(300);
}

// PR 485 review F1: the fixed 300px panel keeps room for (A) the longest running-event line and
// (B) a sideways scrollbar under many students. Headless engines hide the scrollbar, so (B) checks
// the room a classic 15px bar would take, less any bar the engine draws; the students carry a
// costume line, the tallest name block.
for (const width of [1280, 1920]) {
  test(`at ${width} the home band keeps a long event line and its students in the panel`, async ({
    page,
  }) => {
    await serveForecast(page);
    const forecast = sampleForecast();
    const running = forecast.items.find(
      (each) => each.kind === 'event' && each.group === 'ongoing',
    );
    if (!running?.event?.name || !running.pickups[0]) throw new Error('no running event pickup');
    running.event.name = 'Code: BOX 가짜학원에 다가오는 그림자 ~두 가지의 시험과 세 가지 정답~';
    running.event.runType = 'rerun';
    await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await expect(page.locator('.home-pickups-scroll .portrait').first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    // One line: only the name is cut with …, its whole text in title; the tag and the period whole.
    const line = page.locator('.home-pickups-scroll .home-pickup-line').first();
    const fit = await line.evaluate((element) => {
      const name = element.querySelector('b') as HTMLElement;
      const tag = element.querySelector('.plate-tag') as HTMLElement;
      const period = element.querySelector('small') as HTMLElement;
      const top = (el: Element) => Math.round(el.getBoundingClientRect().top);
      return {
        oneRow: top(period) === top(name) || Math.abs(top(period) - top(name)) < 8,
        cut: name.scrollWidth > name.clientWidth,
        title: name.getAttribute('title'),
        tagWhole: tag.scrollWidth <= tag.clientWidth,
        periodWhole: period.scrollWidth <= period.clientWidth,
      };
    });
    expect(fit).toEqual({
      oneRow: true,
      // Cut only where the line is too short for it.
      cut: width === 1280,
      title: 'Code: BOX 가짜학원에 다가오는 그림자 ~두 가지의 시험과 세 가지 정답~ 픽업',
      tagWhole: true,
      periodWhole: true,
    });
    // The whole name stays the text read aloud; only the drawing is cut.
    await expect(line.locator('b')).toHaveText(
      'Code: BOX 가짜학원에 다가오는 그림자 ~두 가지의 시험과 세 가지 정답~ 픽업',
    );
    await expectBandFits(page, `the long event line at ${width}`);
  });

  for (const groups of [1, 2]) {
    test(`at ${width} with a classic scrollbar under ${groups === 1 ? 'one group' : 'two groups'} the band keeps its students in the panel`, async ({
      page,
    }) => {
      // The pictures on: the "New" sticker at its full size.
      await servePickups(page, true);
      const forecast = sampleForecast();
      const running = forecast.items.find(
        (each) => each.kind === 'event' && each.group === 'ongoing',
      );
      if (!running?.pickups[0]) throw new Error('no running event pickup');
      running.welfareStudents = [];
      running.pickups[0].students = Array.from(
        { length: (width === 1280 ? 8 : 16) / groups },
        (_, index) => student(300 + index, `시험학생${index}(수영복)`),
      );
      if (groups === 2)
        forecast.items.push(
          item({
            group: 'ongoing',
            kind: 'pickup',
            startsAt: '2026-12-01T02:00:00Z',
            endsAt: '2026-12-15T02:00:00Z',
            students: Array.from({ length: (width === 1280 ? 8 : 16) / 2 }, (_, index) =>
              student(400 + index, `시험학생${index}(수영복)`),
            ),
          }),
        );
      await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      await expect(page.locator('.home-pickups-scroll .portrait').first()).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const bar = await page
        .locator('.home-pickups-scroll')
        .evaluate((el: HTMLElement) => [
          el.offsetHeight - el.clientHeight,
          el.scrollWidth - el.clientWidth,
        ]);
      // The students overflow sideways, so a classic scrollbar would show.
      expect(bar[1], 'the students overflow sideways').toBeGreaterThan(0);
      await expectBandFits(page, `the scrollbar at ${width}`, Math.max(0, 15 - bar[0]));
      // The first "New" sticker, moved up with its student, is still inside the scroller's clip.
      const sticker = await page.locator('.home-pickups-scroll').evaluate((el) => {
        const first = el.querySelector('.pickup-new') as HTMLElement;
        const zone = el.querySelector('.future-pickups') as HTMLElement;
        const top = first.getBoundingClientRect().top;
        return {
          tag: first.tagName,
          belowClip: top - el.getBoundingClientRect().top,
          belowLine: top - (zone.getBoundingClientRect().top + 2),
        };
      });
      console.log(`STICKER ${width} ${groups} ${JSON.stringify(sticker)}`);
      expect(sticker.tag).toBe('IMG');
      expect(sticker.belowClip, 'the sticker inside the clip').toBeGreaterThanOrEqual(0);
    });
  }
}

/** Event rows of 1, 4 and 6 students, each with and without a banner (80.4). */
function panelForecast() {
  const forecast = pickupForecast();
  const six = forecast.items.find((each) => each.event?.name === '여섯 학생 이벤트')?.pickups[0]
    .students;
  if (!six) throw new Error('no six');
  let eventId = 9200;
  for (const count of [1, 4, 6]) {
    for (const banner of [true, false]) {
      eventId += 1;
      forecast.items.push(
        item({
          kind: 'event',
          startsAt: '2027-01-20T02:00:00Z',
          endsAt: '2027-02-03T02:00:00Z',
          event: {
            eventId,
            runType: 'first',
            name: `패널 ${count}명 ${banner ? '배너' : '글'}`,
            bannerUrl: banner ? `/images/events/banner/${eventId}.webp` : null,
            enterUrl: null,
          },
          pickups: [
            pickup({
              startsAt: '2027-01-20T02:00:00Z',
              endsAt: '2027-02-03T02:00:00Z',
              students: six.slice(0, count),
            }),
          ],
        }),
      );
    }
  }
  return forecast;
}

// 80.4: on the 미래시 rows the Pick Up! zone is a light panel as wide as the content column, its
// top edge the 2px line, square at the top left; the tab 42px up and 6px in, clear of the event
// name; the portrait words readable on the tint; nothing past the row, no sideways scroll.
for (const theme of THEMES) {
  for (const width of [320, 390, 1280, 1920]) {
    test(`at ${width} (${theme}) the pickups of a 미래시 row are a light panel`, async ({
      page,
    }) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await servePickups(page, true, panelForecast());
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/future');
      // Not waitForRows: the lazy pictures far below the window never load; each row is brought
      // into view and its pictures waited for below.
      await expect(page.getByRole('heading', { level: 2, name: '진행 중' })).toBeVisible();

      for (const count of [1, 4, 6]) {
        for (const banner of ['배너', '글']) {
          const eventName = `패널 ${count}명 ${banner}`;
          const row = page.locator('.future-row', { hasText: eventName });
          await row.scrollIntoViewIfNeeded();
          await row.evaluate((element) =>
            Promise.all(
              [...element.querySelectorAll('img')].map(
                (image) =>
                  image.complete ||
                  new Promise((resolve) => {
                    image.addEventListener('load', resolve, { once: true });
                    image.addEventListener('error', resolve, { once: true });
                  }),
              ),
            ),
          );
          const m = await measureZone(page, eventName);
          expect(m.names).toHaveLength(count);
          const look = await page.locator('.future-row', { hasText: eventName }).evaluate((row) => {
            const zone = row.querySelector('.future-pickups') as HTMLElement;
            const style = getComputedStyle(zone);
            const name = (row.querySelector('.future-name') as HTMLElement).getBoundingClientRect();
            return {
              ground: style.backgroundColor,
              row: getComputedStyle(row).backgroundColor,
              edge: style.boxShadow,
              corners: [
                style.borderTopLeftRadius,
                style.borderTopRightRadius,
                style.borderBottomRightRadius,
                style.borderBottomLeftRadius,
              ],
              nameBottom: name.bottom,
              rowRight: row.getBoundingClientRect().right,
              banner: Boolean(row.querySelector('.future-banner')),
            };
          });
          expect(look.banner).toBe(banner === '배너');
          expect(look.ground, `${eventName}: a tinted ground`).not.toBe(look.row);
          expect(look.ground).not.toBe('rgba(0, 0, 0, 0)');
          expect(look.edge).toMatch(/inset/);
          expect(look.edge).toMatch(/0px 2px 0px/);
          expect(look.corners).toEqual(['0px', '8px', '8px', '8px']);
          // As wide as the content column, whatever the number of students.
          expect(Math.abs(m.zone.left - m.main.left)).toBeLessThan(1);
          expect(Math.abs(m.zone.right - m.main.right)).toBeLessThan(1);
          expect(m.zone.right).toBeLessThanOrEqual(look.rowRight);
          expect(Math.abs(m.tab.top - (m.zone.top - 42))).toBeLessThan(1);
          expect(Math.abs(m.tab.left - (m.zone.left + 6))).toBeLessThan(1);
          expect(m.tab.top, `${eventName}: tab clear of the name`).toBeGreaterThanOrEqual(
            look.nameBottom - 0.5,
          );
          expect(m.oneLine, 'names and bands on one line').toBe(true);
        }
      }
      const contrast = await new AxeBuilder({ page })
        .include('.future-pickups')
        .withRules(['color-contrast'])
        .analyze();
      expect(
        contrast.violations.flatMap((rule) => rule.nodes.map((node) => node.target.join(' '))),
        'portrait words on the tint',
      ).toEqual([]);
      await expectNoSidewaysScroll(page, `the pickup panels at ${width}`);
    });
  }
}

for (const theme of THEMES) {
  test(`(${theme}) the text "New" reads at 4.5:1 or more on its own plate`, async ({ page }) => {
    if (theme === 'dark') await applyDarkTheme(page);
    await servePickups(page, false);
    await page.goto('/future');
    await waitForRows(page);

    const ratio = await page
      .locator('.pickup-new.is-text')
      .first()
      .evaluate((element) => {
        const style = getComputedStyle(element);
        const channels = (css: string) =>
          (css.match(/[\d.]+/g) ?? []).slice(0, 3).map((each) => {
            const v = Number(each) / 255;
            return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
          });
        const luminance = (css: string) => {
          const [r, g, b] = channels(css);
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const [high, low] = [luminance(style.color), luminance(style.backgroundColor)].sort(
          (a, b) => b - a,
        );
        return (high + 0.05) / (low + 0.05);
      });
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });
}

// direction.md 77: an event name is two single lines, the main name, then the "~…~" subtitle at
// 14px Medium, muted; the run is a tag in the kind row. Made-up names as long as the longest real
// ones: line 1 "우리는 오컬트 연구회!", line 2 "~에라의 야망과 정의의 자격~", and the 44-character
// "Code: BOX …" name (63.0), whose long main name and subtitle are the widest pair.
const TWO_LINE_NAMES = {
  longest: { name: '가짜는 오컬트 시험회! ~가짜의 야망과 시험의 자격~', runType: 'rerun' },
  codeBox: {
    name: 'Code: BOX 가짜학원에 다가오는 그림자 ~두 가지의 시험과 세 가지 정답~',
    runType: 'first',
  },
  plain: { name: 'Test-Bing!', runType: 'permanent' },
} as const;

function twoLineForecast() {
  const forecast = sampleForecast();
  Object.values(TWO_LINE_NAMES).forEach(({ name, runType }, index) => {
    forecast.items.push(
      item({
        kind: 'event',
        startsAt: '2026-12-15T02:00:00Z',
        endsAt: '2026-12-29T02:00:00Z',
        event: { eventId: 9800 + index, runType, name, bannerUrl: null, enterUrl: null },
      }),
    );
  });
  return forecast;
}

for (const theme of THEMES) {
  for (const width of [1920, 1280, 390, 320]) {
    test(`at ${width} in ${theme} an event name is two single lines, the subtitle under it`, async ({
      page,
    }) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await serveForecast(page);
      await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: twoLineForecast() }));
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/future');
      await waitForRows(page);
      await page.evaluate(() => document.fonts.ready);

      const measure = (eventName: string) =>
        page.locator('.future-name', { hasText: eventName }).evaluate((element) =>
          [...element.children].map((line) => {
            const style = getComputedStyle(line);
            return {
              text: line.textContent,
              lines: line.getClientRects().length,
              height: line.getBoundingClientRect().height,
              lineHeight: Number.parseFloat(style.lineHeight),
              cut: line.scrollWidth > line.clientWidth,
              size: style.fontSize,
              weight: style.fontWeight,
              color: style.color,
              title: element.getAttribute('title'),
            };
          }),
        );
      const longest = await measure('가짜는 오컬트 시험회!');
      const codeBox = await measure('Code: BOX');
      const plain = await measure('Test-Bing!');
      console.log(`MEASURE ${width} ${theme}: ${JSON.stringify({ longest, codeBox })}`);

      // The longest real-length pair: two lines, nothing cut, no title; the run in the kind row.
      expect(longest.map((line) => line.text)).toEqual([
        '가짜는 오컬트 시험회!',
        '~가짜의 야망과 시험의 자격~',
      ]);
      expect(longest.map((line) => line.cut)).toEqual([false, false]);
      expect(longest[0].title).toBeNull();
      expect(longest.map((line) => [line.size, line.weight])).toEqual([
        ['18px', '700'],
        ['14px', '500'],
      ]);
      expect(longest[1].color).not.toBe(longest[0].color);
      // Each line is one line, also when cut.
      for (const line of [...longest, ...codeBox, ...plain]) {
        expect(line.lines).toBe(1);
        expect(line.height).toBeLessThan(line.lineHeight * 1.5);
      }

      // The "Code: BOX …" name: where a line is cut it ends in "…" and the whole name is the title.
      expect(codeBox.map((line) => line.text)).toEqual([
        'Code: BOX 가짜학원에 다가오는 그림자',
        '~두 가지의 시험과 세 가지 정답~',
      ]);
      if (codeBox.some((line) => line.cut))
        expect(codeBox[0].title).toBe(TWO_LINE_NAMES.codeBox.name);
      else expect(codeBox[0].title).toBeNull();

      // No subtitle: one line, no reserved second line.
      expect(plain.map((line) => line.text)).toEqual(['Test-Bing!']);
      const kindRow = (eventName: string) =>
        page
          .locator('.future-row', { has: page.locator('.future-name', { hasText: eventName }) })
          .locator('.future-kind');
      await expect(kindRow('가짜는 오컬트 시험회!')).toHaveText('이벤트확정복각');
      await expect(kindRow('Test-Bing!')).toHaveText('이벤트확정상시 개방');
      await expect(kindRow('Code: BOX')).toHaveText('이벤트확정');

      // No sideways scroll.
      const scrollX = await page.evaluate(() => {
        window.scrollTo(9999, window.scrollY);
        return window.scrollX;
      });
      expect(scrollX).toBe(0);
    });
  }
}

// direction.md 77 and 62.7: the home's 픽업 학생 group line reads "{event name} 픽업", then the
// run's tag on the same row; a long name is cut with "…" (its title whole) before the tag moves.
for (const width of [390, 320]) {
  test(`at ${width} the home's pickup group line keeps the rerun tag on the name's row`, async ({
    page,
  }) => {
    await serveForecast(page);
    const long = 'Code: BOX 가짜학원에 다가오는 그림자 ~두 가지의 시험과 세 가지 정답~';
    const forecast = sampleForecast();
    const running = forecast.items.find(
      (each) => each.kind === 'event' && each.group === 'ongoing',
    );
    if (!running?.event) throw new Error('no running event');
    running.event.name = long;
    await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    const line = page.locator('.home-pickup-line', { hasText: 'Code: BOX' }).first();
    const name = line.locator('b');
    await expect(name).toHaveText(`${long} 픽업`);
    await expect(name).toHaveAttribute('title', `${long} 픽업`);
    await expect(line.locator('.plate-tag')).toHaveText('복각');
    const fit = await name.evaluate((element) => ({
      cut: element.scrollWidth > element.clientWidth,
      overflow: getComputedStyle(element).textOverflow,
      lines: element.getClientRects().length,
    }));
    expect(fit).toEqual({ cut: true, overflow: 'ellipsis', lines: 1 });
    const [box, tag, row, scroller] = await Promise.all([
      name.boundingBox(),
      line.locator('.plate-tag').boundingBox(),
      line.boundingBox(),
      page.locator('.home-pickups-scroll').boundingBox(),
    ]);
    if (!box || !tag || !row || !scroller) throw new Error('the group line is not drawn');
    // The line stays inside the 현재 픽업 panel; the page has no sideways scroll.
    expect(row.x + row.width).toBeLessThanOrEqual(scroller.x + scroller.width + 0.5);
    const scrollX = await page.evaluate(() => {
      window.scrollTo(9999, window.scrollY);
      return window.scrollX;
    });
    expect(scrollX).toBe(0);
    // The tag 12px after the name, on its row, inside the line.
    expect(Math.round(tag.x - (box.x + box.width))).toBe(12);
    expect(Math.abs(tag.y + tag.height / 2 - (box.y + box.height / 2))).toBeLessThan(2);
    expect(tag.x + tag.width).toBeLessThanOrEqual(row.x + row.width + 0.5);
  });
}

// 62.7: the 현재 픽업 groups sit side by side and scroll sideways when their portraits are wider
// than the panel; the cap on a long group line (77) never squeezes a group under its portraits.
for (const width of [390, 320]) {
  test(`at ${width} two current pickup groups keep their portraits apart and the scroller scrolls`, async ({
    page,
  }) => {
    await serveForecast(page);
    const forecast = sampleForecast();
    const running = forecast.items.find(
      (each) => each.kind === 'event' && each.group === 'ongoing',
    );
    if (!running?.event || !running.pickups[0]) throw new Error('no running event pickup');
    running.pickups[0].students = [91, 92, 93, 94].map((id) => student(id, `시험학생${id}`));
    forecast.items.push(
      item({
        group: 'ongoing',
        kind: 'pickup',
        startsAt: '2026-12-01T02:00:00Z',
        endsAt: '2026-12-15T02:00:00Z',
        students: [student(95, '시험학생95')],
      }),
    );
    await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    const scroller = page.locator('.home-pickups-scroll');
    const groups = scroller.locator('.home-pickup-group');
    await expect(groups).toHaveCount(2);
    const measured = await scroller.evaluate((element) => {
      const [first, second] = [...element.querySelectorAll('.home-pickup-group')];
      const portraits = [...first.querySelectorAll('.portraits > *')];
      const lastRight = portraits[portraits.length - 1].getBoundingClientRect().right;
      const secondLeft = second.getBoundingClientRect().left;
      // Measured before the scroll below moves both.
      const before = element.scrollLeft;
      element.scrollLeft = 100;
      return {
        count: portraits.length,
        lastRight,
        secondLeft,
        overflows: element.scrollWidth > element.clientWidth,
        moved: element.scrollLeft > before,
      };
    });
    expect(measured.count).toBe(4);
    expect(measured.lastRight).toBeLessThanOrEqual(measured.secondLeft);
    expect(measured.overflows).toBe(true);
    expect(measured.moved).toBe(true);
  });
}

// Plan 4.8 and design's 리콜렉트 sheet: a 리콜렉트·앙코르 run is its own 미래시 row (tagged 픽업,
// titled from its mode, the candidates in the notice's order with the kind alone as band), one bar
// in the 8주 일정's 모집 lane (user 2026-12-25 "「모집」 줄 추가"), and its own group in the home's
// 픽업 학생.
for (const width of [390, 1280]) {
  test(`at ${width} a 리콜렉트 run is its own 미래시 row, a 모집 bar and a home pickup group`, async ({
    page,
  }) => {
    const forecast = sampleForecast();
    forecast.items.splice(
      forecast.items.findIndex((each) => each.group === 'upcoming'),
      0,
      item({
        kind: 'recollect',
        startsAt: '2026-12-03T02:00:00Z',
        endsAt: '2026-12-10T01:59:00Z',
        group: 'ongoing',
        recollect: { mode: 'recollect' },
        students: [
          student(91041, '후보학생하나', { runType: 'rerun', kind: 'limited' }),
          student(91042, '후보학생둘', { runType: 'rerun', kind: 'fes' }),
        ],
      }),
    );
    await serveForecast(page);
    await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/future');
    await waitForRows(page);

    const row = page.locator('.future-row', { hasText: '후보학생하나' });
    await expect(row).toHaveCount(1);
    await expect(row).toHaveClass(/k-pickup/);
    await expect(row.locator('.future-kind')).toContainText('픽업');
    await expect(row.locator('.future-name')).toHaveText('리콜렉트 모집');
    await expect(row.locator('.portrait')).toHaveCount(2);
    await expect(row.locator('.portrait').first()).toContainText('후보학생하나');
    await expect(row.locator('.portrait').first()).toContainText('한정');
    // No New sticker: every candidate is a rerun.
    await expect(row.locator('.pickup-new')).toHaveCount(0);
    const lane = page.locator('.future-lane').nth(1);
    await expect(lane.locator('.future-lane-name')).toHaveText('모집');
    await expect(lane.locator('.future-bar')).toHaveCount(1);
    await expect(lane.locator('.future-bar')).toContainText('리콜렉트');
    await expectFits(page, width, `the 미래시 at ${width} with a 리콜렉트 run`);

    await page.goto('/');
    await expect(page.locator('.home-pickups')).toBeVisible();
    await expect(page.locator('.home-pickups')).toContainText('리콜렉트 모집');
    await expect(page.locator('.home-pickups')).toContainText('후보학생하나');
  });
}
