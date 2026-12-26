import { expect, type Locator, type Page, test } from '@playwright/test';
import { sampleForecast } from '../src/testing/forecastFixtures';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { createTactic, editPath } from './editor';
import { inkAbove, inkAboveOnWholePixel, inkRows, onWholePixel, settledBox } from './ink';
import { READ_EXAMPLE_ID, readPath } from './tactics';

// The places that the font's metric overrides (direction.md 3.5) would move by half a pixel or
// more. Released Safari ignores ascent-override, descent-override and line-gap-override (MDN
// browser-compat-data: Safari "preview" only), so each place must hold with them and without:
// the project webkit-no-font-override runs this file with the three taken out of the CSS. The
// answers of the list and the 미래시 are faked on their routes; the read screen is the seeded one.
//
// The tolerance is the standard's 0.5px (direction.md 3.5 rule 3). Ink rows are whole device
// pixels, so at DPR 1 and 2 "< 0.75" means "<= 0.5"; a middle against a box that sits on a
// fraction of a pixel adds that fraction, hence "< 0.6" there. The Chromium project runs at DPR 1
// only; DPR 2 and 3 are measured outside the repository (the PR's tables).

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

const DESCRIPTORS = ['ascent-override', 'descent-override', 'line-gap-override'];

/**
 * The font the page measures is 경기천년제목, both weights loaded, its two @font-face rules with
 * all three overrides [on] or none of them: the project's switch, checked. Without this a failed
 * font load would let every check pass on the fallback, since each compares two parts drawn alike.
 */
async function expectOverrides(page: Page, on: boolean): Promise<void> {
  const font = await page.evaluate(async (descriptors) => {
    const loaded = await Promise.all(
      ['500', '700'].map(async (weight) => {
        const faces = await document.fonts.load(`${weight} 16px GyeonggiTitle`);
        return faces.some((face) => face.weight === weight && face.status === 'loaded');
      }),
    );
    const rules = [...document.styleSheets]
      .flatMap((sheet) => [...sheet.cssRules])
      .filter((rule) => rule instanceof CSSFontFaceRule && rule.cssText.includes('GyeonggiTitle'));
    return {
      loaded,
      rules: rules.map((rule) => descriptors.filter((name) => rule.cssText.includes(name))),
    };
  }, DESCRIPTORS);
  expect(font.loaded, '경기천년제목 500 and 700 loaded').toEqual([true, true]);
  expect(font.rules, 'the overrides in its two @font-face rules').toEqual(
    on ? [DESCRIPTORS, DESCRIPTORS] : [[], []],
  );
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

/**
 * The sky tick's ends against the text's beside it (direction.md 3.5): within half a pixel. The
 * tick's top may sit up to [topHigh] px above the text's, where the standard names it.
 */
async function expectTickAsTallAsText(page: Page, slot: Locator, topHigh = 0.5): Promise<void> {
  await page.addStyleTag({ content: '.ink-no-tick::before { visibility: hidden !important; }' });
  await slot.scrollIntoViewIfNeeded();
  // A late answer above the list can still push the cards down (306px seen in WebKit).
  await settledBox(slot);
  const text = await inkRows(page, slot, slot, textHidden);
  const tick = await inkRows(page, slot, slot, (element) => element.classList.add('ink-no-tick'));
  if (!text || !tick) throw new Error('the slot drew nothing');
  // The tick stands on the text's baseline, so it moves with the text.
  const top = `top: tick ${tick.top}, text ${text.top}`;
  expect(tick.top - text.top, top).toBeGreaterThan(-topHigh - 0.25);
  expect(tick.top - text.top, top).toBeLessThan(0.75);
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
    // Design standard 3.5, exception 4 (Firefox DPR 2, the card tick): at 1280 the card's tick top sits up
    // to 1px above the text's at two of eight sub-pixel places of the card (measured 2026-12-08;
    // its bottom stays within 0.5px). Every other engine, DPR and width keeps 0.5px.
    const dpr = await page.evaluate(() => window.devicePixelRatio);
    const firefoxDpr2 = testInfo.project.name === 'firefox' && dpr === 2 && width === 1280;
    await expectTickAsTallAsText(page, cards.first().locator('.pc'), firefoxDpr2 ? 1 : 0.5);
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

test("the popup's like count meets the heart's middle", async ({ page }, testInfo) => {
  // The popup shows the board card's mark (LikeMark): the same rules, on another screen.
  await page.goto(`${readPath(READ_EXAMPLE_ID)}/popup`);
  const mark = page.locator('.read-like-mark');
  await expect(mark).toBeVisible();
  await expectOverrides(page, testInfo.project.metadata.fontOverride !== 'off');
  const above = await inkAbove(
    page,
    mark,
    mark.locator('.react-count'),
    mark.locator('.react-icon, .like-heart'),
  );
  expect(Math.abs(above), `the count sits ${above}px above the heart`).toBeLessThan(0.75);
});

test("the empty party box's words sit on its middle", async ({ page }, testInfo) => {
  const cards = await openCards(page, 1280);
  await expectOverrides(page, testInfo.project.metadata.fontOverride !== 'off');
  // Without the overrides Chromium drew them 0.9 to 1.15px high (2026-12-08).
  const box = cards.first().locator('.party-none');
  await expect(box).toHaveText('파티1에 아직 학생이 없습니다.');
  // The list's late answers can still move the cards (as in expectTickAsTallAsText).
  await settledBox(box);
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
    // The strip on a whole pixel, by moving its card: the rows above leave it on any part of a
    // pixel, which each engine rounds its own way (Chromium 0.03 to 0.98px, Firefox -0.9 to 0px
    // over one pixel, measured 2026-12-13). One place, one answer.
    await onWholePixel(
      strip.locator('xpath=ancestor::*[contains(concat(" ", @class, " "), " portrait ")][1]'),
      strip,
    );
    // Late answers can still move the strip between inkRows' two screenshots.
    await settledBox(strip);
    const box = await strip.boundingBox();
    const rows = await inkRows(page, strip, strip.locator('span'), textHidden);
    if (!box || !rows) throw new Error('the strip drew nothing');
    const off = (rows.top + rows.bottom) / 2 - box.height / 2;
    // Within half a pixel; the strip's own place adds a part of a pixel to the measure. Firefox
    // has the named exception 3 of direction.md 3.5: the word 0.82px high (the -0.4px transform
    // moves it half a pixel there too). It may sit that high there, and no lower.
    const high = testInfo.project.name === 'firefox' ? -0.83 : -0.6;
    const message = `the word sits ${off}px below the strip's middle`;
    expect(off, message).toBeGreaterThan(high);
    expect(off, message).toBeLessThan(0.6);
    // The slant cuts 1.4px off the left and 5.6px off the right at the top, 0 and 7px at
    // the foot, so at the word's height its seen middle is 2.8px left of its box's. The word sat
    // 3 to 3.8px right of it. Chromium puts the word on a whole pixel, hence the 0.8.
    const across = (rows.left + rows.right) / 2 - (box.width / 2 - 2.8);
    expect(Math.abs(across), `the word sits ${across}px right of the middle`).toBeLessThan(0.8);
  });
}

/**
 * The read example's first card as five skill pieces of 학생10001 (the one with a face): a basic
 * skill, a copy and three EX step tags, a number, ON and OFF (direction.md 4.2 "Label tabs").
 */
async function openCardOfTabs(page: Page, width: number): Promise<Locator> {
  await page.route(`**/api/v1/tactics/${READ_EXAMPLE_ID}`, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    const tag = (id: number, mark: string, number: number | null, modeState: string | null) => ({
      id,
      name: `태그${id}`,
      mark,
      number,
      modeState,
      order: id,
    });
    json.exTags = [
      tag(1, 'designate', 1, null),
      tag(2, 'mode', null, 'on'),
      tag(3, 'mode', null, 'off'),
    ];
    const blocks = [
      { type: 'basic', id: 't1', studentId: 10001 },
      { type: 'copy', id: 't2', studentId: 10001 },
      ...[1, 2, 3].map((exTagId) => ({
        type: 'ex',
        id: `t${exTagId + 2}`,
        studentId: 10001,
        exTagId,
      })),
    ];
    json.tactic.document.parties[0].steps[0].blocks = blocks;
    await route.fulfill({ response, json });
  });
  await page.setViewportSize({ width, height: 900 });
  await page.goto(readPath(READ_EXAMPLE_ID));
  const card = page.locator('.tactic-card').first();
  await expect(card.locator('.label-tab')).toHaveText(['기본', '사본', '지정1', 'ON', 'OFF']);
  await page.evaluate(() => document.fonts.ready);
  return card;
}

for (const width of [1280, 390]) {
  // direction.md 4.2 "Label tabs": centred by padding only (round 7 item 3, "보일 때 정렬이
  // 되어있어야해"). Each tab is first put on a whole pixel, so the answer does not depend on the
  // sub-pixel place the layout gave: then "< 0.75" means "<= 0.5".
  test(`at ${width} the label tabs' words sit on their middles`, async ({ page }, testInfo) => {
    const card = await openCardOfTabs(page, width);
    await expectOverrides(page, testInfo.project.metadata.fontOverride !== 'off');
    const tabs = card.locator('.label-tab');
    for (let at = 0; at < 5; at++) {
      const tab = tabs.nth(at);
      await tab.scrollIntoViewIfNeeded();
      await onWholePixel(card, tab);
      const box = await tab.boundingBox();
      if (!box) throw new Error('no tab');
      // The word and, on 지정1, the digit in its cell: each part's ink against the tab's middle.
      const parts = tab.locator('.label-tab-text, .label-tab-number');
      for (let part = 0; part < (await parts.count()); part++) {
        const rows = await inkRows(page, tab, parts.nth(part), textHidden);
        if (!rows) throw new Error('the tab drew nothing');
        const off = (rows.top + rows.bottom) / 2 - box.height / 2;
        const text = await parts.nth(part).textContent();
        expect(Math.abs(off), `${text} sits ${off}px below the tab's middle`).toBeLessThan(0.75);
      }
    }
  });
}

/**
 * Where the ink of [part] sits against [box]'s middle, in CSS px (x to the right, y down), with
 * [box] first moved onto a whole pixel both ways by its translate (which leaves its place and size
 * in the layout alone, unlike a top or left on a positioned box), so the answer does not depend on
 * the sub-pixel place the layout gave.
 */
async function inkOffset(box: Locator, part: Locator): Promise<{ x: number; y: number }> {
  await box.evaluate((element) => {
    // Mid-screen: away from the bars that stick to the screen's top and bottom.
    element.scrollIntoView({ block: 'center' });
    element.style.removeProperty('translate');
  });
  const at = await settledBox(box);
  await box.evaluate(
    (element, [x, y]) => {
      element.style.setProperty('translate', `${-x}px ${-y}px`);
    },
    [at.x - Math.floor(at.x), at.y - Math.floor(at.y)],
  );
  const area = await settledBox(box);
  const ink = await inkRows(box.page(), box, part, textHidden);
  if (!ink) throw new Error('the part drew nothing');
  return {
    x: +((ink.left + ink.right) / 2 - area.width / 2).toFixed(2),
    y: +((ink.top + ink.bottom) / 2 - area.height / 2).toFixed(2),
  };
}

// The labels the centring probe of 2026-12-14 found more than a pixel off (the PR's before and
// after table), each measured on a whole pixel, with the overrides and without: within half a
// pixel ("< 0.75" on whole-pixel ink rows). The tolerance is direction.md 3.5 rule 3's.
/**
 * The centring limit: [other] for Chromium and WebKit, [firefox] for Firefox, which draws this
 * font's ink lower and ignores `text-box` (direction.md 3.5 "Label centring guard", 2026-12-14:
 * 0.5px more, the labels without a named value 1px).
 */
function within(browserName: string, other: number, firefox = 1): number {
  return browserName === 'firefox' ? firefox : other;
}

test.describe('centring', () => {
  for (const width of [1280, 390]) {
    test(`at ${width} the 참고 영상 button's triangle and words sit on its middle`, async ({
      page,
      browserName,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(readPath(READ_EXAMPLE_ID));
      const play = page.locator('.read-play');
      await expect(play.locator('svg')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await expectOverrides(page, testInfo.project.metadata.fontOverride !== 'off');
      const off = await inkOffset(play, play);
      expect
        .soft(Math.abs(off.x), `the ink sits ${off.x}px right of the middle`)
        .toBeLessThan(within(browserName, 0.75));
      expect
        .soft(Math.abs(off.y), `the ink sits ${off.y}px below the middle`)
        .toBeLessThan(within(browserName, 0.75));
    });
  }

  test("the 상세 조건 toggle's chevron and words sit on its middle", async ({
    page,
    browserName,
  }, testInfo) => {
    await openCards(page, 1280);
    await expectOverrides(page, testInfo.project.metadata.fontOverride !== 'off');
    const toggle = page.locator('.filter-detail-toggle');
    const off = await inkOffset(toggle, toggle);
    expect(Math.abs(off.x), `the ink sits ${off.x}px right of the middle`).toBeLessThan(
      within(browserName, 0.75),
    );
  });

  for (const width of [1280, 700, 390]) {
    // The skill card's name stands in for a missing face, so it sits on the portrait window's
    // middle, which ends above the card's band: against the whole card it is about 2px high.
    test(`at ${width} the editor's switch, start-skill band and card name sit on their middles`, async ({
      page,
      context,
      browserName,
    }, testInfo) => {
      test.setTimeout(90_000);
      await resetAccounts();
      await setSignupOpen(true);
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      await signUp(page, MEMBER_SUBJECT, '작성자');
      const id = await createTactic(context, page);
      await page.goto(editPath(id));
      const growth = page.locator('.growth-switch').first();
      await expect(growth).toBeVisible({ timeout: 15_000 });
      await page.evaluate(() => document.fonts.ready);
      await expectOverrides(page, testInfo.project.metadata.fontOverride !== 'off');
      const below = (part: string, y: number) => `${part}: the ink sits ${y}px below the middle`;
      const word = await inkOffset(growth, growth.locator('.growth-switch-text'));
      // The ON/OFF text: Firefox ignores its `text-box` trim.
      expect
        .soft(Math.abs(word.y), below('the switch', word.y))
        .toBeLessThan(within(browserName, 0.75, 1.25));
      const band = page.locator('.skill-toggle + .skill-band').first();
      const lines = await inkOffset(band, band);
      // Not changed by this round, held where it is (2026-12-14): one line (700, 1280) reads 0 in
      // WebKit and up to 1px low in Chromium; on a phone the tag and the label wrap to two lines,
      // whose ink runs from the tag's border at the top to the label's glyphs at the bottom, which
      // end above their line, so the stack reads 1 to 1.25px high. A shift for two lines would put
      // one line low, and CSS cannot tell the wrap.
      const [tagTop, labelTop] = await Promise.all(
        ['.skill-band-tag', '.skill-band-label'].map((part) =>
          band.locator(part).evaluate((element) => element.getBoundingClientRect().top),
        ),
      );
      const twoLines = labelTop - tagTop > 4;
      const held = twoLines
        ? within(browserName, 1.5, 2)
        : width >= 1280
          ? within(browserName, 0.75, 1.25)
          : within(browserName, 1.25, 1.75);
      expect
        .soft(Math.abs(lines.y), below(`the band (${twoLines ? 2 : 1} lines)`, lines.y))
        .toBeLessThan(held);
      const card = page.locator('.skill-card:has(.fcard-noface)').first();
      const name = await inkOffset(card.locator('.fcard-win'), card.locator('.fcard-noface'));
      expect
        .soft(Math.abs(name.y), below('the card name', name.y))
        .toBeLessThan(within(browserName, 0.75));
      // A name cut with "…" keeps the cut glyph's room after the ellipsis (the line is laid out from
      // its start), so it reads up to 3px left; only a whole name is checked across.
      const cut = await card
        .locator('.fcard-noface > span')
        .evaluate((element) => element.scrollWidth > element.clientWidth);
      // The full-size card at 1280 shows the whole name: there it is checked across.
      if (width === 1280) expect.soft(cut, 'the name at 1280 is whole').toBe(false);
      if (!cut)
        expect
          .soft(Math.abs(name.x), `the card name sits ${name.x}px right`)
          .toBeLessThan(within(browserName, 0.75));
    });
  }
});

// The /references links: the external icon and the words in a 44px box (direction.md 4.6, 5.12),
// standing in their item's sentence. The words sit on the sentence's baseline, as any word on the
// line (the box once took its baseline from the icon's bottom and drew them 4px high, 2026-12-22).
// A zero-size inline-block sits with its bottom on the baseline of the line it is on: one goes
// right before the link, kept on the link's line, and one goes before the link's words.
for (const width of [390, 1440]) {
  test(`at ${width} the references links sit on their sentence's baseline`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/references');
    const links = page.locator('main .references a');
    // Eight links: the five sources (SchaleDB, 몰루로그, 아카라이브, 나무위키, font license), the 보물찾기
    // preset source (#494, the user asked for it in the references on 2026-12-24), the recruitment
    // guide (#418) and the X·YouTube marks note (#412).
    await expect(links).toHaveCount(8);
    await page.evaluate(() => document.fonts.ready);
    await expectOverrides(page, testInfo.project.metadata.fontOverride !== 'off');
    const rows = await links.evaluateAll((anchors) => {
      const probe = () => {
        const element = document.createElement('span');
        element.style.cssText = 'display: inline-block; width: 0; height: 0;';
        return element;
      };
      const heights = anchors.map((a) => a.getBoundingClientRect().height);
      // A link with words before it in its item, as the font license's has none.
      const inSentence = anchors.map((a) => {
        const before = document.createRange();
        before.setStart(a.parentElement as HTMLElement, 0);
        before.setEndBefore(a);
        return before.toString().trim() !== '';
      });
      return anchors.map((a, index) => {
        const name = a.textContent?.trim() ?? '';
        const outer = probe();
        const keep = document.createElement('span');
        keep.style.whiteSpace = 'nowrap';
        a.before(keep);
        keep.append(outer, a);
        const words = [...a.childNodes].find(
          (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
        ) as Text;
        const inner = probe();
        const wrap = document.createElement('span');
        words.before(wrap);
        wrap.append(inner, words);
        return {
          name,
          inSentence: inSentence[index],
          height: heights[index],
          off: inner.getBoundingClientRect().bottom - outer.getBoundingClientRect().bottom,
        };
      });
    });
    expect(rows.filter((row) => row.inSentence).map((row) => row.name)).toEqual([
      'SchaleDB',
      '몰루로그',
      '아카라이브 블루 아카이브 채널',
      '나무위키',
      'alphaorderly/blueaka_game',
    ]);
    for (const row of rows) {
      expect(row.height, `${row.name}: the box's height`).toBeGreaterThanOrEqual(44);
      expect
        .soft(Math.abs(row.off), `${row.name}: the words sit ${-row.off}px above the baseline`)
        .toBeLessThan(1);
    }
  });
}
