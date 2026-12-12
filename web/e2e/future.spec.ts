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
};

async function serveForecast(page: Page): Promise<void> {
  await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: sampleForecast() }));
  // The assault rows' tactic counts: 27 for one boss, none for the other.
  await page.route('**/api/v1/tactics?boss=*', (route) =>
    route.fulfill({
      json: {
        items: [],
        page: 1,
        totalPages: 0,
        totalCount: route.request().url().includes('boss=test&') ? 27 : 0,
      },
    }),
  );
  const picture = (kind: string) => (route: Parameters<Parameters<Page['route']>[1]>[0]) =>
    route.fulfill({ contentType: 'image/svg+xml', body: PICTURES[kind] });
  await page.route('**/images/events/banner/**', picture('banner'));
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
    '진행 중',
    '2026년 12월',
    '2027년 1월',
    '지금과 다음',
  ]);
  await expect(page.getByText('종합전술시험: 일정 확인 중')).toBeVisible();
});

// axe can leave a pair it cannot settle out of its violations, so the kind word's colour is also
// asserted: the kind colour pulled toward --ink, neither the raw kind colour nor --ink-muted.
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

// The timeline bars and the panel cards take their kind colour from the .k-* class: a default that
// sets --kc after (or heavier than) the class paints them all the --ink-muted grey.
for (const theme of THEMES) {
  test(`the panel's bars and cards carry their kind colour, not the grey default, in ${theme}`, async ({
    page,
  }) => {
    if (theme === 'dark') await applyDarkTheme(page);
    await serveForecast(page);
    await page.setViewportSize({ width: 1920, height: 900 });
    await page.goto('/future');
    await waitForRows(page);
    await expectWide(page);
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
      const elements = document.querySelectorAll<HTMLElement>(
        '.future-panel .future-bar, .future-panel .future-next > li',
      );
      const out = [...elements].map((element) => {
        const kind = Object.keys(kinds).find((name) => element.classList.contains(name));
        return {
          part: element.matches('.future-bar') ? 'bar' : 'card',
          kind: kind ?? 'k-other',
          kc: colour(getComputedStyle(element).getPropertyValue('--kc')),
          expected: kind ? kinds[kind] : null,
          muted: token('--ink-muted'),
        };
      });
      probe.remove();
      return out;
    });
    for (const part of ['bar', 'card'])
      for (const kind of ['k-event', 'k-total', 'k-grand'])
        expect(
          found.some((each) => each.part === part && each.kind === kind),
          `${part} ${kind}`,
        ).toBe(true);
    expect(found.some((each) => each.part === 'bar' && each.kind === 'k-pickup')).toBe(true);
    for (const each of found.filter((one) => one.kind !== 'k-other')) {
      expect(each.kc, `${each.part} ${each.kind}`).toBe(each.expected);
      expect(each.kc).not.toBe(each.muted);
    }
  });
}

// Bars of one lane that overlap in time must not overlap on the screen: one drawn over another
// hides its words (the 12/18 event over the 12/8 one in the sample).
for (const [width, scope] of [
  [390, '.future-htl'],
  [1920, '.future-vtl'],
] as const) {
  test(`at ${width} the timeline's bars of one lane do not cover each other`, async ({ page }) => {
    await serveForecast(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/future');
    await waitForRows(page);
    // The band's lanes are rows; the panel's are the quarters of its track, sub-columns included.
    const lanes = await page.evaluate((root) => {
      const groups = new Map<
        string,
        { name: string; x: number; y: number; w: number; h: number }[]
      >();
      for (const bar of document.querySelectorAll<HTMLElement>(`${root} .future-bar`)) {
        const lane = bar.closest('.future-lane');
        const box = bar.getBoundingClientRect();
        // The panel's lane is a quarter of its track; its sub-columns share it, so the lane is
        // where the bar's left edge falls among the four quarters, not its own left value.
        const track = bar.parentElement as HTMLElement;
        const key = lane
          ? String([...(lane.parentElement?.children ?? [])].indexOf(lane))
          : String(
              Math.floor(
                (box.x - track.getBoundingClientRect().x - track.clientLeft) /
                  (track.clientWidth / 4) +
                  0.01,
              ),
            );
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
    }, scope);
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
      if ([1920, 1024, 390].includes(width)) await shoot(page, testInfo, `${width}-${theme}`);
    }
  });
}

test('at 1280 a row is a card: the kind strip, the 7.5rem date cell, a small banner, the content', async ({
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
  const banner = await first.locator('.future-banner').boundingBox();
  const main = await first.locator('.future-main').boundingBox();
  if (!date || !banner || !main) throw new Error('the row is not drawn');
  expect(Math.round(date.width)).toBe(120);
  // The banner is 8rem at 16:7, between the date and the content.
  expect(Math.round(banner.width)).toBe(128);
  expect(Math.round(banner.height)).toBe(56);
  expect(banner.x).toBeGreaterThan(date.x + date.width);
  expect(main.x).toBeGreaterThan(banner.x + banner.width);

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

// The compact pickups (43.1) with the longest names measured: the collaboration students and a
// costume line.
const LONG_NAMES = [
  student(91021, '미사카 미코토', { runType: 'rerun' }),
  student(91022, '쇼쿠호 미사키'),
  student(91023, '하나에(크리스마스)', { runType: 'rerun' }),
];

// At 1280 the panel takes the width (the list is under 48rem), so the row end is at 1920.
for (const width of [1920, 390]) {
  test(`at ${width} the pickups are 4.5rem cells, names on one line, ${width === 1920 ? 'at the row end' : 'under the name'}`, async ({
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
    await expect(cards).toHaveCount(3);
    const boxes: { x: number; y: number }[] = [];
    for (let index = 0; index < 3; index++) {
      const card = cards.nth(index);
      const box = await card.boundingBox();
      const pic = await card.locator('.portrait-pic').boundingBox();
      const base = await card.locator('.portrait-base').boundingBox();
      if (!box || !pic || !base) throw new Error('the card is not drawn');
      expect(Math.round(box.width)).toBe(72);
      expect(Math.round(pic.width)).toBe(40);
      // One 12px line each, within the cell.
      expect(Math.round(base.height)).toBe(15);
      expect(base.width).toBeLessThanOrEqual(72);
      boxes.push(box);
    }
    // One line of cells, 6px apart.
    expect(boxes.every((box) => Math.abs(box.y - boxes[0].y) < 1)).toBe(true);
    expect(Math.round(boxes[1].x - boxes[0].x)).toBe(78);
    // The costume on its own muted line under the name.
    await expect(cards.nth(2).locator('.portrait-costume')).toHaveText('크리스마스');

    const name = await row.locator('.future-name').boundingBox();
    if (!name) throw new Error('the name is not drawn');
    if (width === 1920) expect(boxes[0].x).toBeGreaterThan(name.x + name.width);
    else expect(boxes[0].y).toBeGreaterThan(name.y + name.height - 1);
  });
}

test('a picture that fails: the banner goes, the portrait draws its shape', async ({ page }) => {
  await serveForecast(page);
  await page.route('**/images/events/banner/**', (route) => route.fulfill({ status: 404 }));
  await page.route('**/images/students/collection/**', (route) => route.fulfill({ status: 404 }));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/future');
  await waitForRows(page);

  await expect(page.locator('.future-banner')).toHaveCount(0);
  const portrait = page.locator('.portrait').first();
  await expect(portrait.locator('.portrait-shape')).toBeAttached();
  await expect(portrait.locator('.portrait-base')).toHaveText('시험학생가');
});

/** The page's content width, which the layout asks (43.2). */
function contentWidth(page: Page): Promise<number> {
  return page.locator('.site-frame > .page').evaluate((element) => {
    const style = getComputedStyle(element);
    return (
      element.clientWidth -
      Number.parseFloat(style.paddingLeft) -
      Number.parseFloat(style.paddingRight)
    );
  });
}

async function expectWide(page: Page): Promise<void> {
  const panel = page.getByRole('complementary', { name: '지금과 다음' });
  await expect(panel).toBeVisible();
  await expect(page.getByRole('region', { name: '12주 일정' })).toBeHidden();
  const list = await page.locator('.future-rows').boundingBox();
  const box = await panel.boundingBox();
  if (!list || !box) throw new Error('the columns are not drawn');
  expect(list.width).toBeLessThanOrEqual(48 * 16 + 0.5);
  expect(Math.round(box.width)).toBe(19 * 16);
  expect(box.x).toBeGreaterThan(list.x + list.width);
}

async function expectNarrow(page: Page): Promise<void> {
  await expect(page.getByRole('complementary', { name: '지금과 다음' })).toBeHidden();
  const band = page.getByRole('region', { name: '12주 일정' });
  await expect(band).toBeVisible();
  const bandBox = await band.boundingBox();
  const list = await page.locator('.future-rows').boundingBox();
  if (!bandBox || !list) throw new Error('the band is not drawn');
  expect(bandBox.y + bandBox.height).toBeLessThanOrEqual(list.y);
}

test('the list and the sticky 19rem panel at 1920; the panel stays while the list scrolls', async ({
  page,
}) => {
  await serveForecast(page);
  await page.setViewportSize({ width: 1920, height: 900 });
  await page.goto('/future');
  await waitForRows(page);
  await expectWide(page);

  const panel = page.getByRole('complementary', { name: '지금과 다음' });
  // Scroll inside the row: its end carries a sticky box up with it, so the test stops short of
  // the page end (the list is the row's height).
  const listBefore = (await page.locator('.future-rows').boundingBox())?.y ?? 0;
  await page.evaluate(() => window.scrollTo(0, 300));
  await expect
    .poll(async () => (await page.locator('.future-rows').boundingBox())?.y ?? 0)
    .toBeLessThan(listBefore - 200);
  await expect.poll(async () => (await panel.boundingBox())?.y ?? -1).toBeGreaterThanOrEqual(0);
  // Stuck at its top offset (--space-4), not carried up with the list.
  await expect.poll(async () => (await panel.boundingBox())?.y ?? -1).toBeLessThanOrEqual(24);
  // Taller than the window, it scrolls inside itself (43.2).
  expect(await panel.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  // The 12 weeks there are not read; the cards are.
  await expect(panel.locator('.future-vtl')).toHaveAttribute('aria-hidden', 'true');
  await expect(panel.getByRole('link', { name: '택틱 27개' })).toBeVisible();
});

test('the page switches at 59rem of content, measured round 1024', async ({ page }) => {
  await serveForecast(page);
  await page.setViewportSize({ width: 1024, height: 800 });
  await page.goto('/future');
  await waitForRows(page);
  // Whatever the sidebar takes, the switch is where the content is 59rem (944px).
  const side = 1024 - (await contentWidth(page));
  for (const [width, wide] of [
    [944 + side - 1, false],
    [944 + side + 1, true],
    [1024, 1024 - side >= 944],
  ] as const) {
    await page.setViewportSize({ width: Math.round(width), height: 800 });
    if (wide) await expectWide(page);
    else await expectNarrow(page);
    await expectFits(page, Math.round(width), `the 미래시 at ${Math.round(width)}`);
  }
});

test('at 390 the band starts at today, scrolls inside itself, keeps the lane names in place', async ({
  page,
}) => {
  await serveForecast(page);
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/future');
  await waitForRows(page);
  await expectNarrow(page);

  const band = page.getByRole('region', { name: '12주 일정' });
  // A keyboard stop that scrolls sideways; the page itself does not.
  await band.focus();
  await expect(band).toBeFocused();
  const widths = await band.evaluate((element) => [element.scrollWidth, element.clientWidth]);
  expect(widths[0]).toBeGreaterThan(widths[1]);
  expect(widths[0]).toBeGreaterThanOrEqual(40 * 16);
  // The today line is in this week, near the start.
  const today = await band.locator('.future-today').boundingBox();
  const bandBox = await band.boundingBox();
  if (!today || !bandBox) throw new Error('the band is not drawn');
  expect(today.x - bandBox.x).toBeLessThan(56 + (40 * 16 - 56) / 12 + 2);

  const name = band.locator('.future-lane-name').first();
  const before = await name.boundingBox();
  await band.evaluate((element) => {
    element.scrollLeft = 200;
  });
  const after = await name.boundingBox();
  expect(Math.round(after?.x ?? 0)).toBe(Math.round(before?.x ?? 1));
  // The bars carry the names, on one line.
  await expect(band.locator('.future-bar').first()).toContainText('시험 이벤트 하나 · 복각');
});
