import { expect, type Page, type TestInfo, test } from '@playwright/test';
import { sampleForecast, student } from '../src/testing/forecastFixtures';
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

for (const theme of THEMES) {
  test(`the kind words are the 35% mix of their kind colour in ${theme}`, async ({ page }) => {
    if (theme === 'dark') await applyDarkTheme(page);
    await serveForecast(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/future');
    await waitForRows(page);
    const result = await page.evaluate(() => {
      const probe = document.createElement('span');
      document.body.append(probe);
      const colour = (css: string) => {
        probe.style.color = css;
        return getComputedStyle(probe).color;
      };
      const root = getComputedStyle(document.documentElement);
      const words = [
        ...document.querySelectorAll<HTMLElement>('.future-row:not(.k-other) .future-k'),
      ];
      const out = words.map((word) => {
        const row = word.closest('.future-row') as HTMLElement;
        const kind = getComputedStyle(row).getPropertyValue('--kc');
        return {
          actual: getComputedStyle(word).color,
          expected: colour(`color-mix(in srgb, ${kind} 35%, ${root.getPropertyValue('--ink')})`),
          raw: colour(kind),
          muted: colour(root.getPropertyValue('--ink-muted')),
        };
      });
      probe.remove();
      return out;
    });
    expect(result.length).toBeGreaterThan(0);
    for (const word of result) {
      expect(word.actual).toBe(word.expected);
      expect(word.actual).not.toBe(word.raw);
      expect(word.actual).not.toBe(word.muted);
    }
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
        'k-pickup': token('--kind-pickup'),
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
    for (const kind of ['k-event', 'k-total', 'k-grand', 'k-pickup'])
      expect(
        found.some((each) => each.kind === kind),
        kind,
      ).toBe(true);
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
      for (const bar of document.querySelectorAll<HTMLElement>('.future-htl .future-bar')) {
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

test('at 1280 a row is a card: the kind strip, the 7.5rem date cell, then the kind, the banner and the name stacked', async ({
  page,
}) => {
  await serveForecast(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/future');
  await waitForRows(page);

  const first = page.locator('.future-row').first();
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
  expect(Math.round(date.width)).toBe(120);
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
  await expect(forecast.locator('.future-confirmed')).toHaveCount(0);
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

for (const [width, perRow] of [
  [1280, 5],
  [390, 4],
  [320, 3],
] as const) {
  test(`at ${width} the pickups are 72px slanted tiles, ${perRow} to a row, band and names on one line`, async ({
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
    await expect(cards.locator('.portrait-badge')).toHaveText([
      '복각 한정',
      '신규 배포',
      '아카이브',
      '신규 페스',
      '신규',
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
      expect(Math.round(band.y + band.height)).toBe(Math.round(pic.y + pic.height));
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
    const firstRow = boxes.filter((box) => Math.abs(box.y - boxes[0].y) < 1);
    expect(firstRow).toHaveLength(perRow);
    expect(Math.round(boxes[1].x - boxes[0].x)).toBe(80);
    await expect(cards.nth(2).locator('.portrait-costume')).toHaveText('크리스마스');
    await expectFits(page, width, `the 미래시 at ${width}`);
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
    await page.route('**/images/students/collection/**', (route) => route.fulfill({ status: 404 }));
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/future');
    await waitForRows(page);

    await expect(page.locator('.future-banner')).toHaveCount(0);
    const portrait = page.locator('.portrait').first();
    await expect(portrait.locator('.portrait-shape')).toBeAttached();
    await expect(portrait.locator('.portrait-base')).toHaveText('시험학생가');
    // The two assault bosses on the 시가지 gradient and the 제약해제결전 boss on the 야외 one (it
    // has no pictures yet): no picture, no text.
    const arts = page.locator('.future-boss-art');
    await expect(arts).toHaveCount(3);
    await expect(arts.locator('img')).toHaveCount(0);
    await expect(arts.locator('.future-boss-bg.is-fallback.is-street')).toHaveCount(2);
    await expect(arts.locator('.future-boss-bg.is-fallback.is-outdoor')).toHaveCount(1);
    // A filled box at every width (docs 344): an opaque terrain gradient, a box with a size.
    for (const width of [1920, 1280, 390, 320]) {
      await page.setViewportSize({ width, height: 800 });
      for (const art of await arts.all()) {
        expect(await art.innerText()).toBe('');
        const bg = art.locator('.future-boss-bg');
        expect(await bg.evaluate((el) => getComputedStyle(el).backgroundImage)).toMatch(
          /^linear-gradient\(90deg, rgb\(\d+, \d+, \d+\)/,
        );
        const box = await bg.boundingBox();
        expect(box?.width ?? 0, `at ${width}`).toBeGreaterThan(40);
        expect(box?.height ?? 0, `at ${width}`).toBeGreaterThan(20);
      }
      await shoot(page, testInfo, `fallback-${width}-${theme}`);
    }
  });
}

// 43.5 items 1 and 2: the next assault's badge, the boss picture at the row end from 40rem and
// under the name below it, and the tactics link with no count.
for (const width of [1280, 390, 320]) {
  test(`at ${width} a boss row shows the boss, the next badge and the tactics link`, async ({
    page,
  }) => {
    await serveForecast(page);
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/future');
    await waitForRows(page);

    const row = page.locator('.future-row.k-total');
    await expect(row.locator('.future-next-badge')).toHaveText('다음 총력전');
    const link = row.getByRole('link', { name: '이 보스 택틱 보기' });
    await expect(link).toHaveAttribute('href', '/tactics?boss=test&content=total_assault');
    expect(await link.evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(
      44,
    );
    await expect(page.getByText(/택틱 \d+개/)).toHaveCount(0);
    // A boss hit by two armor types shows both, each icon with its name, on the terrain's line.
    const meta = row.locator('.future-meta > *');
    await expect(meta).toHaveText(['시가지', '특수장갑', '경장갑']);
    const tops = await meta.evaluateAll((items) =>
      items.map((el) => el.getBoundingClientRect().top),
    );
    expect(Math.max(...tops) - Math.min(...tops), `one line at ${width}`).toBeLessThan(1);

    const art = row.locator('.future-boss-art');
    await expect(art.locator('img')).toHaveAttribute('src', '/images/bosses/banner/test.png');
    const box = await art.boundingBox();
    const main = await row.locator('.future-main').boundingBox();
    const name = await row.locator('.future-name').boundingBox();
    if (!box || !main || !name) throw new Error('the boss row is not drawn');
    expect(box.height).toBeCloseTo((box.width * 284) / 923, 0);
    if (width >= 640) {
      // 14rem at the content's right end, beside the words.
      expect(Math.round(box.width)).toBe(224);
      expect(box.x + box.width).toBeCloseTo(main.x + main.width, 0);
      expect(box.x).toBeGreaterThan(name.x + name.width);
    } else {
      // Under the name at the content's full width.
      expect(Math.round(box.width)).toBe(Math.round(main.width));
      expect(box.y).toBeGreaterThanOrEqual(name.y + name.height);
    }
    await expectFits(page, width, `the boss row at ${width}`);
  });
}

// 43.5 item 4: the drills are 시험, each with the 32px stand-in of its first syllable.
test('a drill row names the drill with its stand-in icon', async ({ page }) => {
  const forecast = sampleForecast();
  forecast.items.push({
    ...forecast.items[0],
    kind: 'time_attack',
    event: null,
    pickups: [],
    students: [],
    timeAttack: {
      timeAttackId: 50,
      dungeonType: 'destruction',
      terrain: 'indoor',
      armorTypes: [],
      rules: [],
    },
  });
  await serveForecast(page);
  await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/future');
  await waitForRows(page);

  const icon = page.locator('.future-drill-icon');
  await expect(icon).toHaveText('돌');
  await expect(icon).toHaveAttribute('aria-hidden', 'true');
  const box = await icon.boundingBox();
  if (!box) throw new Error('the icon is not drawn');
  expect(Math.round(box.width)).toBe(32);
  expect(Math.round(box.height)).toBe(32);
  await expect(icon.locator('xpath=..')).toContainText('돌파 시험');
  await expect(page.getByText('호위 시험 · 사격 시험')).toBeVisible();
});

// direction.md 5.14, the names rule: a long main story name stays on one line, steps down to
// 16px once, then ends in "…" with the whole name in its title.
test('at 320 a 40-character main story volume keeps to one line, stepped down and cut', async ({
  page,
}) => {
  const volume = '가짜 권 이름'.padEnd(40, '가');
  const forecast = sampleForecast();
  const story = forecast.items.find((item) => item.kind === 'main_story');
  if (!story?.mainStory) throw new Error('the sample has no main story');
  story.mainStory = { volume, chapter: 3 };
  await serveForecast(page);
  await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/future');
  await waitForRows(page);

  const name = page.locator('.future-name.future-fit');
  await expect(name).toHaveText(`${volume} 3장`);
  await expect(name).toHaveClass(/is-step/);
  await expect(name).toHaveAttribute('title', `${volume} 3장`);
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

// A name measured before the site font arrives is measured again once it loads: with the fallback
// font "Vol.4 카르바노그의 토끼 편 2장" needs the 16px step at 320, with 경기천년제목 it fits at 18px.
test('at 320 a main story name is fitted again after the font loads late', async ({ page }) => {
  const forecast = sampleForecast();
  const story = forecast.items.find((item) => item.kind === 'main_story');
  if (!story?.mainStory) throw new Error('the sample has no main story');
  story.mainStory = { volume: 'Vol.4 카르바노그의 토끼 편', chapter: 2 };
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

  const name = page.locator('.future-name.future-fit');
  await expect(name).toHaveText('Vol.4 카르바노그의 토끼 편 2장');
  await expect(name).not.toHaveClass(/is-step/);
  expect(await name.evaluate((element) => getComputedStyle(element).fontSize)).toBe('18px');
  await expect(name).not.toHaveAttribute('title');
});

/** The 8-week timeline's scrolling region. */
const timelineOf = (page: Page) => page.getByRole('region', { name: '8주 일정' });

// 43.5 item 5: one timeline above a full-width list at every width; it scrolls only under about
// 48.5rem of box.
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
    await expect(page.locator('.future-tl-span')).toHaveText('11월 30일 ~ 1월 24일');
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
    if (client >= 48.5 * 16) expect(scroll).toBeLessThanOrEqual(client + 1);
    else expect(scroll).toBeGreaterThan(client);
    await expect(region.locator('.future-week-heads > span')).toHaveCount(8);
    if (width >= 1280) {
      // Each name whole where it fits its bar's days, else cut with "…". The bar that began last
      // week is drawn from the first day with a square left end, its label starting "‹ "; its 8
      // days fit the name at 1920, and end in "…" at 1280 (123px for 128px).
      const cut = await region
        .locator('.future-bar-label')
        .evaluateAll((labels) =>
          labels
            .filter((label) => label.scrollWidth > label.clientWidth + 1)
            .map((label) => [label.textContent, getComputedStyle(label).textOverflow]),
        );
      expect(cut).toEqual(width === 1280 ? [['‹ 시험 이벤트 하나 · 복각', 'ellipsis']] : []);
      const before = region.locator('.future-bar.is-before').first();
      await expect(before.locator('.future-bar-label')).toHaveText('‹ 시험 이벤트 하나 · 복각');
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
  expect(widths[0]).toBeGreaterThanOrEqual(48.5 * 16 - 1);
  // The today line is in this week (the first 5.5rem past the 4.5rem names).
  const today = await band.locator('.future-today').boundingBox();
  const bandBox = await band.boundingBox();
  if (!today || !bandBox) throw new Error('the timeline is not drawn');
  expect(today.x - bandBox.x).toBeLessThan(72 + 88 + 2);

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
  await expect(band.locator('.future-bar').first()).toContainText('시험 이벤트 하나 · 복각');
});
