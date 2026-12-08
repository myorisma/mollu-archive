import { expect, type Locator, type Page, test } from '@playwright/test';
import { sampleForecast } from '../src/testing/forecastFixtures';
import { inkAboveOnWholePixel, inkRows } from './ink';
import { READ_EXAMPLE_ID, readPath } from './tactics';

// The places that the font's metric overrides (direction.md 3.5) would move by half a pixel or
// more. Released Safari ignores ascent-override, descent-override and line-gap-override (MDN
// browser-compat-data: Safari "preview" only), so each place must hold with them and without:
// the project webkit-no-font-override runs this file with the three taken out of the CSS. The
// answers of the list and the 미래시 are faked on their routes; the read screen is the seeded one.

const BOSS = { key: 'binah', name: '비나', armorType: 'heavy', subArmorType: null };
const card = (n: number, liked: boolean) => ({
  publicId: `fontMetrics0000000000000${n}`,
  title: '비나 토먼트 39M 3파티',
  boss: { ...BOSS, portraitUrl: null, lobbyBgUrl: null, portraitFace: null },
  content: 'grand_assault',
  difficulty: 'torment',
  terrain: 'outdoor',
  armorType: 'heavy',
  likeCount: 3,
  liked,
  partyCount: 3,
  score: '999',
  preview: { members: [], startSkills: [] },
  students: [],
  visibility: 'public',
  hidden: false,
  hasDraft: false,
  author: { displayName: '테스트선생' },
  createdAt: '2026-12-01T03:00:00Z',
  updatedAt: '2026-12-04T03:00:00Z',
  publishedAt: '2026-12-01T03:00:00Z',
});

test.beforeEach(async ({ page }, testInfo) => {
  if (testInfo.project.metadata.fontOverride !== 'off') return;
  await page.route('**/*.css', async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      /(ascent|descent|line-gap)-override:[^;}]*;?/g,
      '',
    );
    await route.fulfill({ response, body });
  });
});

/** Whether the page's @font-face rules carry the overrides: the project's switch, checked. */
async function expectOverrides(page: Page, on: boolean): Promise<void> {
  const found = await page.evaluate(() =>
    [...document.styleSheets].some((sheet) =>
      [...sheet.cssRules].some(
        (rule) => rule instanceof CSSFontFaceRule && rule.cssText.includes('ascent-override'),
      ),
    ),
  );
  expect(found, 'the @font-face overrides').toBe(on);
}

async function openCards(page: Page, width: number): Promise<Locator> {
  await page.route(/\/api\/v1\/tactics(\?|$)/, (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({
          json: { items: [card(1, true), card(2, false)], page: 1, totalCount: 2, totalPages: 1 },
        })
      : route.continue(),
  );
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/tactics');
  const cards = page.locator('main .board-list > li.mine-item');
  await expect(cards).toHaveCount(2);
  await page.evaluate(() => document.fonts.ready);
  return cards;
}

const textHidden = (element: HTMLElement | SVGElement) => {
  element.style.setProperty('color', 'transparent', 'important');
  element.style.setProperty('-webkit-text-fill-color', 'transparent', 'important');
};

/** The sky tick's ends against the text's beside it (direction.md 3.5): within half a pixel. */
async function expectTickAsTallAsText(page: Page, slot: Locator): Promise<void> {
  await page.addStyleTag({ content: '.ink-no-tick::before { visibility: hidden !important; }' });
  await slot.scrollIntoViewIfNeeded();
  const text = await inkRows(page, slot, slot, textHidden);
  const tick = await inkRows(page, slot, slot, (element) => element.classList.add('ink-no-tick'));
  if (!text || !tick) throw new Error('the slot drew nothing');
  // The tick stands on the text's baseline, so it moves with the text.
  expect(Math.abs(tick.top - text.top), `top: tick ${tick.top}, text ${text.top}`).toBeLessThan(
    0.75,
  );
  expect(
    Math.abs(tick.bottom - text.bottom),
    `bottom: tick ${tick.bottom}, text ${text.bottom}`,
  ).toBeLessThan(0.75);
}

for (const width of [1280, 390]) {
  test(`at ${width} the card's sky tick is as tall as the party count beside it`, async ({
    page,
  }, testInfo) => {
    const cards = await openCards(page, width);
    await expectOverrides(page, testInfo.project.metadata.fontOverride !== 'off');
    await expectTickAsTallAsText(page, cards.first().locator('.pc'));
  });

  test(`at ${width} the read head's sky tick is as tall as the content word`, async ({
    page,
  }, testInfo) => {
    // 대결전, not the seeded 총력전: the dot of its ㅊ stands 1px above the other syllables'
    // tops, and the tick is as tall as the word's body (measured 2026-12-08).
    await page.route(`**/api/v1/tactics/${READ_EXAMPLE_ID}`, async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      json.tactic.content = 'grand_assault';
      await route.fulfill({ response, json });
    });
    await page.setViewportSize({ width, height: 900 });
    await page.goto(readPath(READ_EXAMPLE_ID));
    const slot = page.locator('.read-band .read-content');
    await expect(slot).toContainText('대결전');
    await page.evaluate(() => document.fonts.ready);
    await expectOverrides(page, testInfo.project.metadata.fontOverride !== 'off');
    await expectTickAsTallAsText(page, slot);
  });
}

test("the card's like count meets the heart's middle", async ({ page }, testInfo) => {
  const cards = await openCards(page, 1280);
  await expectOverrides(page, testInfo.project.metadata.fontOverride !== 'off');
  for (const index of [0, 1]) {
    const likes = cards.nth(index).locator('.ig-meta .mine-likes');
    const above = await inkAboveOnWholePixel(
      page,
      cards.nth(index),
      likes,
      likes.locator('.react-count'),
      likes.locator('.react-icon'),
    );
    expect(
      Math.abs(above),
      `card ${index}: the count sits ${above}px above the heart`,
    ).toBeLessThan(0.75);
  }
});

test("the empty party box's words sit on its middle", async ({ page }, testInfo) => {
  const cards = await openCards(page, 1280);
  await expectOverrides(page, testInfo.project.metadata.fontOverride !== 'off');
  // Without the overrides Chromium drew them 0.9 to 1.15px high (2026-12-08).
  const box = cards.first().locator('.party-none');
  await expect(box).toHaveText('파티1에 아직 학생이 없습니다.');
  const rows = await inkRows(page, box, box, textHidden);
  const area = await box.boundingBox();
  if (!rows || !area) throw new Error('the box drew nothing');
  const off = (rows.top + rows.bottom) / 2 - area.height / 2;
  expect(Math.abs(off), `the words sit ${off}px below the box's middle`).toBeLessThan(0.6);
});

for (const width of [1280, 390]) {
  test(`at ${width} the 복각 word sits on its strip's middle`, async ({ page }, testInfo) => {
    await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: sampleForecast() }));
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/future');
    const strip = page.locator('.portrait-badge').first();
    await expect(strip).toHaveText('복각');
    await page.evaluate(() => document.fonts.ready);
    await expectOverrides(page, testInfo.project.metadata.fontOverride !== 'off');
    await strip.scrollIntoViewIfNeeded();
    const box = await strip.boundingBox();
    const rows = await inkRows(page, strip, strip.locator('span'), textHidden);
    if (!box || !rows) throw new Error('the strip drew nothing');
    const off = (rows.top + rows.bottom) / 2 - box.height / 2;
    // Within half a pixel; the strip's own place adds a part of a pixel to the measure.
    expect(Math.abs(off), `the word sits ${off}px below the strip's middle`).toBeLessThan(0.6);
  });
}
