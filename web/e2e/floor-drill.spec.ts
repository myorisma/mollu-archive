import { expect, type Locator, type Page, test } from '@playwright/test';
import { expectFits } from './editor';
import { serve as serveRaids } from './raids-data';
import { applyDarkTheme } from './theme-attribute';

// The 제약해제결전 and 종합전술시험 boss pages (direction.md 88.15), in Chromium and WebKit, on
// made-up answers served by the test: at 320 to 1440, light and dark, no sideways scroll and the
// names on one line; the 단계 picker starts on the highest and marks its 능력치 row; the 보스 스킬
// tiles; a drill's season picking (facts, rules and the address together); 「—」 for a season with
// no number; 더 보기 with 「20 / {total}」.

/** A folder for the width shots, set only on a local run; CI takes none. */
const SHOTS = process.env.FLOOR_DRILL_SHOTS;

const NOW = new Date('2027-01-10T03:00:00Z');

const run = (startsAt: string, endsAt: string | null, forecast = false) => ({
  startsAt,
  endsAt,
  forecast,
});

const SECTIONS = [1, 25, 50, 75, 100].map((from, at) => ({
  fromFloor: from,
  toFloor: at === 4 ? 124 : from + 24 - (at === 0 ? 1 : 0),
  minLevel: 10 + at * 10,
  maxLevel: 19 + at * 10,
  attackType: at >= 2 ? 'mystic' : 'normal',
  skills: [
    {
      name: `가짜 스킬 ${at + 1}`,
      description: '<b:공격력>이 오르는 가짜 설명입니다.',
      kind: null,
      iconUrl: '/e2e-floor/skill.png',
    },
    {
      name: '그림 없는 가짜 스킬',
      description: '<s:불안정한 화염>을 남기는 그림 없는 가짜 설명입니다.',
      kind: 'ex',
      iconUrl: null,
    },
  ],
}));

// 25 seasons, so the list opens with 20 and 더 보기; the oldest has no number.
const FLOOR_SEASONS = Array.from({ length: 25 }, (_, at) => {
  const number = 40 - at;
  const start = new Date(Date.UTC(2027, 0, 5) - at * 28 * 86400_000);
  const end = new Date(start.getTime() + 7 * 86400_000);
  return {
    season: at === 24 ? null : number,
    multiFloorRaidId: 1,
    armorType: at % 2 ? 'heavy' : 'special',
    terrain: 'indoor',
    jp: run(
      new Date(start.getTime() - 100 * 86400_000).toISOString(),
      new Date(end.getTime() - 100 * 86400_000).toISOString(),
    ),
    kr: run(start.toISOString(), end.toISOString()),
  };
});

const FLOOR = {
  boss: {
    bossKey: 'fake',
    name: '가짜 층 보스',
    armorTypes: ['heavy', 'special'],
    terrains: ['indoor'],
    portraitUrl: null,
    lobbyBgUrl: null,
    portraitFace: { x: 50, y: 50, scale: 1 },
  },
  sections: SECTIONS,
  seasons: FLOOR_SEASONS,
};

const step = (
  n: number,
  rules: { name: string; description: string | null; iconUrl: string | null }[],
) => ({
  step: n,
  level: [25, 40, 65, 78][n - 1],
  battleSeconds: 180 + n * 30,
  rules,
});

const drillSeason = (
  season: number | null,
  armorType: string,
  terrain: string,
  start: string,
  rule: string,
) => ({
  season,
  armorType,
  terrain,
  attackType: 'normal',
  jp: run(`${start}T02:00:00Z`, null),
  kr: null,
  steps: [1, 2, 3, 4].map((n) =>
    step(
      n,
      n === 1
        ? []
        : [
            {
              name: `${rule} ${n}단계 가짜 규칙`,
              description: '<d:방어력>이 내려가는 가짜 규칙 설명입니다.',
              iconUrl: null,
            },
          ],
    ),
  ),
});

const DRILL = {
  drill: { dungeonType: 'shooting', artUrl: null as string | null, groundUrl: null },
  seasons: [
    {
      ...drillSeason(57, 'light', 'outdoor', '2027-01-06', '새'),
      kr: run('2027-01-06T02:00:00Z', '2027-01-13T02:00:00Z'),
    },
    drillSeason(null, 'elastic', 'street', '2026-10-01', '옛'),
  ],
};

async function serve(page: Page, drill = DRILL) {
  await page.clock.setFixedTime(NOW);
  await page.route('**/api/v1/multi-floor-raids/*', (route) => {
    const key = new URL(route.request().url()).pathname.split('/')[4];
    return key === 'fake'
      ? route.fulfill({ json: FLOOR })
      : route.fulfill({ status: 404, contentType: 'application/problem+json', json: {} });
  });
  await page.route('**/api/v1/drills/*', (route) => route.fulfill({ json: drill }));
  await page.route('**/e2e-floor/*.png', (route) =>
    route.fulfill({
      contentType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
        'base64',
      ),
    }),
  );
}

const main = (page: Page) => page.getByRole('main');

/** Whether the h1 and every season row's cells keep to one line. */
async function namesOnOneLine(page: Page) {
  return main(page)
    .locator('h1, .raid-skills h3:not(.floor-drill-rules h3), .raid-dated-season')
    .evaluateAll((list) =>
      list.every(
        (each) => (each as HTMLElement).scrollWidth <= (each as HTMLElement).clientWidth + 1,
      ),
    );
}

for (const scheme of ['light', 'dark'] as const) {
  for (const width of [320, 390, 768, 1024, 1440]) {
    test(`제약해제결전 at ${width} ${scheme}: fits, the picker in its rows, the table on one line`, async ({
      page,
    }) => {
      if (scheme === 'dark') await applyDarkTheme(page);
      await serve(page);
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/raids/floor/fake');
      await expect(main(page).getByRole('heading', { level: 1 })).toHaveText('가짜 층 보스');
      await page.evaluate(() => document.fonts.ready);
      await expect(
        main(page).getByRole('radiogroup', { name: '단계' }).getByRole('radio'),
      ).toHaveCount(5);
      const tops = await main(page)
        .locator('.raid-picker label')
        .evaluateAll((list) => list.map((each) => Math.round(each.getBoundingClientRect().top)));
      // One row from 390; at 320 rows of three (3 + 2), as the 난이도 picker breaks there.
      expect(new Set(tops).size, 'the picker rows').toBe(width < 360 ? 2 : 1);
      // Each part's words inside its own part: 「100~124」 ran past its edge on one row at 320.
      const outside = await main(page)
        .locator('.raid-picker label')
        .evaluateAll((list) =>
          list.flatMap((each) => {
            const part = each.getBoundingClientRect();
            const walker = document.createTreeWalker(each, NodeFilter.SHOW_TEXT);
            const out: string[] = [];
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              if (node.parentElement?.closest('.visually-hidden')) continue;
              const range = document.createRange();
              range.selectNodeContents(node);
              const words = range.getBoundingClientRect();
              if (words.left < part.left - 0.5 || words.right > part.right + 0.5)
                out.push(
                  `${node.textContent} ${Math.round(words.right - words.left)} in ${Math.round(part.right - part.left)}`,
                );
            }
            return out;
          }),
        );
      expect(outside, 'the words inside their parts').toEqual([]);
      // Each cell's text on one line: its text boxes share one top (within a few px for mixed fonts).
      const rows = await main(page)
        .locator('.raid-stat-table tbody tr')
        .evaluateAll((list) =>
          list.every((row) =>
            [...row.children].every((cell) => {
              const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
              const tops: number[] = [];
              for (let node = walker.nextNode(); node; node = walker.nextNode()) {
                if (node.parentElement?.closest('.visually-hidden')) continue;
                const range = document.createRange();
                range.selectNodeContents(node);
                for (const box of range.getClientRects()) tops.push(box.top);
              }
              return tops.length > 0 && Math.max(...tops) - Math.min(...tops) < 8;
            }),
          ),
        );
      expect(rows, 'three columns on one line').toBe(true);
      expect(await namesOnOneLine(page), 'names on one line').toBe(true);
      await expectFits(page, width, `floor ${width} ${scheme}`);
      if (SHOTS)
        await page.screenshot({
          path: `${SHOTS}/floor-${width}-${scheme}.png`,
          fullPage: true,
        });
    });

    test(`종합전술시험 at ${width} ${scheme}: fits, names on one line`, async ({ page }) => {
      if (scheme === 'dark') await applyDarkTheme(page);
      await serve(page);
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/raids/drill/shooting');
      await expect(main(page).getByRole('heading', { level: 1 })).toHaveText('사격 시험');
      await page.evaluate(() => document.fonts.ready);
      expect(await namesOnOneLine(page), 'names on one line').toBe(true);
      await expectFits(page, width, `drill ${width} ${scheme}`);
      if (SHOTS)
        await page.screenshot({
          path: `${SHOTS}/drill-${width}-${scheme}.png`,
          fullPage: true,
        });
    });
  }
}

test('제약해제결전: the highest 구간 first, its row marked; picking 1~24 changes skills and row', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/raids/floor/fake');
  const skills = main(page).locator('section.raid-skills');
  await expect(skills.locator('.raid-basis')).toHaveText('100~124단계 기준');
  await expect(main(page).getByRole('radio', { name: /^100~124/ })).toBeChecked();
  await expect(main(page).locator('.raid-stat-table tbody.is-picked th')).toContainText(
    '100~124단계',
  );
  // Every picture has its navy tile; the one without a picture keeps an empty column.
  await expect(skills.locator('.raid-skill-icon.is-tile')).toHaveCount(1);
  await expect(skills.locator('.raid-skill-icon')).toHaveCount(2);
  await expect(main(page).locator('.raid-facts')).toContainText('50단계부터, 그 아래는 일반');
  // SchaleDB's marks read as their words.
  await expect(skills.locator('li p')).toHaveText([
    '공격력이 오르는 가짜 설명입니다.',
    '불안정한 화염을 남기는 그림 없는 가짜 설명입니다.',
  ]);

  // A user presses the visible plate: the clipped radio under it takes no click of its own.
  await main(page).getByRole('radiogroup', { name: '단계' }).getByText('1~24').click();
  await expect(main(page).getByRole('radio', { name: /^1~24/ })).toBeChecked();
  await expect(skills.locator('.raid-basis')).toHaveText('1~24단계 기준');
  await expect(skills.getByRole('heading', { level: 3 }).first()).toHaveText('가짜 스킬 1');
  await expect(main(page).locator('.raid-stat-table tbody.is-picked th')).toContainText('1~24단계');
});

test('제약해제결전: 20 seasons then 더 보기, and a season with no number reads 「—」', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/raids/floor/fake?tab=seasons');
  const rows = main(page).locator('.raid-dated-row');
  await expect(rows).toHaveCount(20);
  await expect(main(page).locator('.raid-count')).toHaveText('20 / 25');
  await main(page).getByRole('button', { name: '더 보기' }).click();
  await expect(rows).toHaveCount(25);
  await expect(rows.last().locator('.raid-dated-season')).toContainText('번호 없음');
  await expect(rows.last().locator('.raid-dated-season [aria-hidden="true"]')).toHaveText('—');
  // No season picking on this page.
  await expect(main(page).locator('.floor-drill-row')).toHaveCount(0);
});

test('an unknown 제약해제결전 boss is not found', async ({ page }) => {
  await serve(page);
  await page.goto('/raids/floor/nobody');
  await expect(main(page).getByRole('heading', { level: 1 })).toHaveText('없는 보스입니다.');
});

test('종합전술시험: pressing the other season changes facts, rules and the address together', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/raids/drill/shooting');
  const facts = main(page).locator('.raid-facts');
  const rules = main(page).locator('section.raid-skills');
  // Opens on the running season, at 4단계.
  await expect(rules.locator('.raid-basis')).toHaveText(
    '시즌 57 · 4단계 기준 · 지형과 방어 타입 말고',
  );
  await expect(facts).toContainText('방어 타입경장');
  await expect(main(page).locator('.floor-drill-hint')).toBeVisible();
  const buttons = main(page).locator('.floor-drill-row');
  await expect(buttons.first()).toHaveAttribute('aria-pressed', 'true');

  // 1단계 stays picked across the season change; it has no other rule.
  const picker = main(page).getByRole('radiogroup', { name: '단계' });
  await picker.getByText('1단계', { exact: true }).click();
  await expect(rules).toContainText('이 단계에는 지형과 방어 타입 말고 다른 규칙이 없어요.');
  // Muted as the page's other muted lines (88.15).
  const look = (node: Element) => {
    const style = getComputedStyle(node);
    return `${style.color} ${style.fontSize} ${style.fontWeight}`;
  };
  expect(await rules.locator('p.raid-muted').evaluate(look)).toBe(
    await main(page).locator('.floor-drill-hint').evaluate(look),
  );
  await picker.getByText('2단계', { exact: true }).click();
  await expect(main(page).getByRole('radio', { name: '2단계' })).toBeChecked();

  // Scrolled to the row first, so the click itself scrolls nothing: the pick must not either.
  await buttons.nth(1).scrollIntoViewIfNeeded();
  const scroll = await page.evaluate(() => window.scrollY);
  await buttons.nth(1).click();
  await expect(page).toHaveURL(/\/raids\/drill\/shooting$/);
  await expect(buttons.nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(rules.locator('.raid-basis')).toHaveText(
    '2026.10.01 시즌 · 2단계 기준 · 지형과 방어 타입 말고',
  );
  await expect(rules.getByRole('heading', { level: 3 })).toHaveText('옛 2단계 가짜 규칙');
  await expect(rules.locator('li p')).toHaveText('방어력이 내려가는 가짜 규칙 설명입니다.');
  // The old Japan-only round has no known end, but a later season has started: not 진행 중.
  await expect(buttons.nth(1)).not.toContainText('진행 중');
  await expect(facts).toContainText('방어 타입탄력');
  await expect(facts).toContainText('시가지');
  await expect(facts).toContainText('일본');
  // The page's own live line (the frame has another).
  await expect(main(page).locator('.raids > p[aria-live="polite"]')).toHaveText(
    '번호 없는 시즌 규칙을 보여 줘요',
  );
  expect(await page.evaluate(() => window.scrollY), 'the scroll stays').toBe(scroll);

  await buttons.first().click();
  await expect(page).toHaveURL(/\?season=57$/);
  await page.reload();
  await expect(rules.locator('.raid-basis')).toContainText('시즌 57');
});

test('종합전술시험: from 46.125rem of the list each cell of a button row stands under its head', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 1920, height: 900 });
  await page.goto('/raids/drill/shooting');
  const head = main(page).locator('.raid-dated-head');
  await expect(head).toBeVisible();
  expect(
    await main(page)
      .locator('.raid-seasons')
      .evaluate((node) => node.clientWidth),
  ).toBeGreaterThanOrEqual(738);
  const lefts = (selector: string) =>
    main(page)
      .locator(selector)
      .evaluateAll((list) => list.map((each) => Math.round(each.getBoundingClientRect().left)));
  for (const row of [0, 1])
    expect(await lefts(`.floor-drill-row >> nth=${row} >> xpath=./*`)).toEqual(
      await lefts('.raid-dated-head > span'),
    );
});

test('종합전술시험 with one season: no hint, no button rows', async ({ page }) => {
  await serve(page, { ...DRILL, seasons: DRILL.seasons.slice(0, 1) });
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/raids/drill/shooting');
  await expect(main(page).getByRole('heading', { level: 1 })).toHaveText('사격 시험');
  await expect(main(page).locator('.floor-drill-hint')).toHaveCount(0);
  await expect(main(page).locator('.floor-drill-row')).toHaveCount(0);
  await expect(main(page).locator('.raid-dated-row.is-picked')).toHaveCount(0);
  // A rule with no picture is the empty shape on the head card, not a bare white tile. Without a
  // picture the head card is 52.1's whole, so the rule also stands in the facts' 「규칙」 row (88.16).
  await expect(main(page).locator('.raid-facts .future-rule')).toHaveCount(1);
  const tile = main(page).locator('.raid-head .future-rule');
  await expect(tile).toHaveCount(1);
  await expect(tile).toHaveClass(/is-empty/);
  expect(await tile.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe(
    'rgba(0, 0, 0, 0)',
  );
});

test('Back from a boss page comes back to the scroll place of /bosses', async ({ page }) => {
  await serveRaids(page);
  await page.route('**/api/v1/multi-floor-raids', (route) =>
    route.fulfill({ json: { bosses: [FLOOR.boss] } }),
  );
  await page.route('**/api/v1/drills', (route) =>
    route.fulfill({ json: { drills: [DRILL.drill] } }),
  );
  await serve(page);
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto('/bosses');
  // The last card of the page, under the lists that load on their own.
  const card = main(page).getByRole('region', { name: '종합전술시험' }).getByRole('link');
  await card.scrollIntoViewIfNeeded();
  const place = await page.evaluate(() => window.scrollY);
  expect(place).toBeGreaterThan(0);
  await card.click();
  await expect(main(page).getByRole('heading', { level: 1, name: '사격 시험' })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL('/bosses');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(place);
});

test('/bosses lists the two contents after the 총력전·대결전 bosses, while no 콘텐츠 is pressed', async ({
  page,
}) => {
  await serveRaids(page);
  await page.route('**/api/v1/multi-floor-raids', (route) =>
    route.fulfill({
      json: { bosses: [FLOOR.boss, { ...FLOOR.boss, bossKey: 'set', name: '세트의 분노' }] },
    }),
  );
  await page.route('**/api/v1/drills', (route) =>
    route.fulfill({
      json: { drills: [DRILL.drill, { dungeonType: 'escort', artUrl: null, groundUrl: null }] },
    }),
  );
  await serve(page);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/bosses');
  const floor = main(page).getByRole('region', { name: '제약해제결전' });
  const drill = main(page).getByRole('region', { name: '종합전술시험' });
  await expect(floor.locator('.boss-card')).toHaveCount(2);
  await expect(drill.getByRole('heading', { level: 3 })).toHaveText(['사격 시험', '호위 시험']);
  // The name keeps its space under it, as on the 총력전·대결전 cards.
  const under = (card: Locator) =>
    card.evaluate((node) => {
      const name = node.querySelector('.boss-card-name') as HTMLElement;
      const next = name.nextElementSibling as HTMLElement;
      return Math.round(next.getBoundingClientRect().top - name.getBoundingClientRect().bottom);
    });
  expect(await under(floor.locator('.boss-card').first())).toBe(
    await under(main(page).locator('.boss-cards').first().locator('.boss-card').first()),
  );
  await expectFits(page, 390, 'bosses with the two groups');
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    if (SHOTS)
      await page.screenshot({ path: `${SHOTS}/bosses-${width}-light.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 390, height: 900 });
  await main(page).getByRole('button', { name: '총력전' }).click();
  await expect(floor).toHaveCount(0);
  await main(page).getByRole('button', { name: '총력전' }).click();
  await floor.getByRole('link').first().click();
  await expect(page).toHaveURL('/raids/floor/fake');
  await expect(main(page).getByRole('heading', { level: 1, name: '가짜 층 보스' })).toBeFocused();
});

test('/bosses keeps the other cards when the drill list fails, with the error in its group', async ({
  page,
}) => {
  await serveRaids(page);
  await page.route('**/api/v1/multi-floor-raids', (route) =>
    route.fulfill({ json: { bosses: [FLOOR.boss] } }),
  );
  let fail = true;
  await page.route('**/api/v1/drills', (route) =>
    fail
      ? route.fulfill({ status: 500, contentType: 'application/problem+json', json: {} })
      : route.fulfill({ json: { drills: [DRILL.drill] } }),
  );
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/bosses');
  const drill = main(page).getByRole('region', { name: '종합전술시험' });
  await expect(drill.getByRole('alert')).toBeVisible();
  await expect(main(page).locator('.boss-cards').first().locator('.boss-card')).not.toHaveCount(0);
  await expect(
    main(page).getByRole('region', { name: '제약해제결전' }).locator('.boss-card'),
  ).toHaveCount(1);
  fail = false;
  await drill.getByRole('button', { name: '다시 불러오기' }).click();
  await expect(drill.locator('.boss-card')).toHaveCount(1);
});

// A season with no 단계 (no ID yet): one empty box in place of picker, rules and table (88.15).
const NO_STEPS = { ...drillSeason(56, 'heavy', 'indoor', '2026-12-01', '빈'), steps: [] };

test('종합전술시험 at 390: a picked season with no 단계 shows the empty box and says so', async ({
  page,
}) => {
  await serve(page, { ...DRILL, seasons: [DRILL.seasons[0], NO_STEPS, DRILL.seasons[1]] });
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/raids/drill/shooting');
  await expect(main(page).getByRole('radiogroup', { name: '단계' })).toBeVisible();
  await main(page).locator('.floor-drill-row').nth(1).click();
  const box = main(page).locator('.floor-drill-empty');
  await expect(box.locator('p')).toHaveText([
    '이 시즌은 단계 정보가 아직 없어요.',
    '시즌 목록에서 다른 시즌을 누르면 그 시즌의 규칙을 볼 수 있어요.',
  ]);
  await expect(main(page).getByRole('radiogroup', { name: '단계' })).toHaveCount(0);
  await expect(main(page).locator('.raid-picker-label')).toHaveCount(0);
  await expect(main(page).locator('section.raid-skills')).toHaveCount(0);
  await expect(main(page).locator('.raid-stat-table')).toHaveCount(0);
  await expect(main(page).locator('.raids > p[aria-live="polite"]')).toHaveText(
    '시즌 56을 보여 줘요. 이 시즌은 단계 정보가 아직 없어요.',
  );
  // The facts still follow the pick.
  await expect(main(page).locator('.raid-facts')).toContainText('방어 타입중장');
  await expect(main(page).locator('.raid-facts')).toContainText('시즌 56');
  await expectFits(page, 390, 'drill with no 단계');
  await page.screenshot({
    path: `${SHOTS ?? 'test-results'}/drill-no-steps-390-light.png`,
    fullPage: true,
  });

  // With one season the row is no button: no line about pressing another.
  await serve(page, { ...DRILL, seasons: [NO_STEPS] });
  await page.reload();
  await expect(main(page).locator('.floor-drill-empty p')).toHaveText([
    '이 시즌은 단계 정보가 아직 없어요.',
  ]);
});

// 「예상」 stands beside the end date; across two years, where that part is too wide with it, beside
// the start date.
for (const [years, startsAt, endsAt, beside] of [
  ['one year', '2027-01-06T02:00:00Z', '2027-01-13T02:00:00Z', 'end'],
  ['two years', '2027-12-29T02:00:00Z', '2028-01-05T02:00:00Z', 'start'],
] as const)
  test(`종합전술시험 at 320, ${years}: the range breaks only before 「~」, 「예상」 beside its ${beside}`, async ({
    page,
  }) => {
    const [first, ...rest] = DRILL.seasons;
    await serve(page, {
      ...DRILL,
      seasons: [{ ...first, kr: run(startsAt, endsAt, true) }, ...rest],
    } as typeof DRILL);
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto('/raids/drill/shooting');
    const dates = main(page).locator('.raid-facts .floor-drill-note').first();
    await expect(dates).toContainText('~');
    await page.evaluate(() => document.fonts.ready);
    // The characters that start a new line inside the date range, how far the 「예상」 tag's middle
    // is from the middle of the start's and of the end's characters, and how far the words and the
    // tag run past the value cell.
    const { starts, tagOff, past } = await dates.evaluate((element) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const starts: string[] = [];
      const boxes: DOMRect[] = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.parentElement?.closest('.plate-tag')) continue;
        const text = node.textContent ?? '';
        for (let at = 0; at < text.length; at++) {
          if (text[at] === ' ') continue;
          const range = document.createRange();
          range.setStart(node, at);
          range.setEnd(node, at + 1);
          const box = range.getBoundingClientRect();
          const last = boxes.at(-1);
          if (last && box.top > last.top + 8) starts.push(text[at] as string);
          boxes.push(box);
        }
      }
      const drawn = [...element.querySelectorAll('.plate-tag')].filter(
        (each) => each.getClientRects().length > 0,
      );
      const tag = drawn.length === 1 ? drawn[0]?.getBoundingClientRect() : undefined;
      const middle = (box?: DOMRect) => (box ? box.top + box.height / 2 : Number.NaN);
      const right = (element.closest('dd') as HTMLElement).getBoundingClientRect().right;
      return {
        starts,
        tagOff: {
          start: Math.abs(middle(tag) - middle(boxes[0])),
          end: Math.abs(middle(tag) - middle(boxes.at(-1))),
        },
        past: Math.max(...boxes.map((box) => box.right), tag?.right ?? Number.NaN) - right,
      };
    });
    expect(starts).toEqual(['~']);
    expect(tagOff[beside], `the tag on the ${beside} date line`).toBeLessThan(8);
    expect(past, 'inside the value cell').toBeLessThanOrEqual(0.5);
  });

for (const [width, years, startsAt, endsAt] of [
  [375, 'two years', '2027-12-29T02:00:00Z', '2028-01-05T02:00:00Z'],
  [390, 'two years', '2027-12-29T02:00:00Z', '2028-01-05T02:00:00Z'],
  [1280, 'one year', '2027-01-06T02:00:00Z', '2027-01-13T02:00:00Z'],
  [1280, 'two years', '2027-12-29T02:00:00Z', '2028-01-05T02:00:00Z'],
] as const)
  test(`종합전술시험 at ${width}, ${years}: 「예상」 6px after the end date, inside the cell`, async ({
    page,
  }) => {
    const [first, ...rest] = DRILL.seasons;
    await serve(page, {
      ...DRILL,
      seasons: [{ ...first, kr: run(startsAt, endsAt, true) }, ...rest],
    } as typeof DRILL);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/raids/drill/shooting');
    const dates = main(page).locator('.raid-facts .floor-drill-note').first();
    await expect(dates).toContainText('~');
    await page.evaluate(() => document.fonts.ready);
    // The drawn tag against the end date's last character, and against the value cell.
    const { drawn, off, gap, past } = await dates.evaluate((element) => {
      const tags = [...element.querySelectorAll('.plate-tag')].filter(
        (each) => each.getClientRects().length > 0,
      );
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      let last = new DOMRect();
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const end = (node.textContent ?? '').trimEnd().length;
        if (end === 0 || node.parentElement?.closest('.plate-tag')) continue;
        range.setStart(node, end - 1);
        range.setEnd(node, end);
        last = range.getBoundingClientRect();
      }
      const tag = tags[0]?.getBoundingClientRect() ?? new DOMRect();
      const right = (element.closest('dd') as HTMLElement).getBoundingClientRect().right;
      return {
        drawn: tags.length,
        off: Math.abs(tag.top + tag.height / 2 - (last.top + last.height / 2)),
        gap: tag.left - last.right,
        past: tag.right - right,
      };
    });
    expect(drawn, 'one tag drawn').toBe(1);
    expect(off, 'the tag on the end date line').toBeLessThan(8);
    expect(Math.abs(gap - 6), `gap ${gap}px`).toBeLessThanOrEqual(1);
    expect(past, 'inside the value cell').toBeLessThanOrEqual(0.5);
  });

// direction.md 88.16: 제약해제결전 in the two tabs, 종합전술시험 without; neither has 「보스 통계 ›」.
test('제약해제결전 has the 스킬·능력치 | 시즌 tabs, 종합전술시험 none, and neither links to 보스 통계', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/raids/floor/fake');
  const tabs = main(page).getByRole('tablist', { name: '보스 정보 탭' }).getByRole('tab');
  await expect(tabs).toHaveText(['스킬·능력치', '시즌']);
  await expect(main(page).locator('.raid-seasons')).toHaveCount(0);
  await tabs.nth(1).click();
  await expect(page).toHaveURL(/\/raids\/floor\/fake\?tab=seasons$/);
  await expect(main(page).locator('.raid-dated-row').first()).toBeVisible();
  await expect(main(page).getByRole('link', { name: '보스 통계 ›' })).toHaveCount(0);

  await page.goto('/raids/drill/shooting');
  await expect(main(page).getByRole('heading', { level: 1 })).toBeVisible();
  await expect(main(page).getByRole('tablist')).toHaveCount(0);
  await expect(main(page).locator('.raid-seasons')).toBeVisible();
  await expect(main(page).getByRole('link', { name: '보스 통계 ›' })).toHaveCount(0);
  await expectFits(page, 1440, '종합전술시험 without tabs', { axe: false });
});

// 88.18 (user's picks, 2027-01-02): on the /bosses band a picture of its own shape is k × 7.5rem
// high at its own width, its face point at 55% + 1.25rem across, the top as the raid rule, both side
// edges faded over 32px; 티페레트 keeps the raid rule at the scale 1.2. Stand-in pictures only.
const OWN_SHAPE = [
  { name: '세트의 분노', k: 2.0, fx: 50, fy: 32 },
  { name: '호크마', k: 2.3, fx: 40, fy: 52 },
  { name: '사격 시험', k: 1.5, fx: 50, fy: 42 },
  { name: '방어 시험', k: 2.4, fx: 50, fy: 64 },
  { name: '돌파 시험', k: 2.15, fx: 50, fy: 50 },
  { name: '호위 시험', k: 2.15, fx: 50, fy: 40 },
];
const PICTURE_SIZES: Record<string, [number, number]> = {
  square: [800, 800],
  wide: [1200, 800],
  band: [1300, 400],
};

test('/bosses places the pictures of their own shape by 88.18, at 390, 1280, 1440 and 1920', async ({
  page,
}) => {
  test.slow();
  await serveRaids(page);
  const floorBoss = (bossKey: string, name: string, shape: string, scale: number) => ({
    ...FLOOR.boss,
    bossKey,
    name,
    portraitUrl: `/e2e-band/${shape}.svg`,
    portraitFace: { x: 46, y: 22, scale },
  });
  await page.route('**/api/v1/multi-floor-raids', (route) =>
    route.fulfill({
      json: {
        bosses: [
          floorBoss('set', '세트의 분노', 'square', 1.4),
          floorBoss('chokmah', '호크마', 'wide', 2.6),
          floorBoss('tiphareth', '티페레트', 'band', 1.4),
        ],
      },
    }),
  );
  await page.route('**/api/v1/drills', (route) =>
    route.fulfill({
      json: {
        drills: ['shooting', 'defense', 'destruction', 'escort'].map((dungeonType) => ({
          dungeonType,
          artUrl: '/e2e-band/square.svg',
          groundUrl: null,
        })),
      },
    }),
  );
  await page.route('**/e2e-band/*.svg', (route) => {
    const shape = new URL(route.request().url()).pathname.split('/')[2].replace('.svg', '');
    const [width, height] = PICTURE_SIZES[shape];
    return route.fulfill({
      contentType: 'image/svg+xml',
      body: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#5a3d7a"/></svg>`,
    });
  });
  await serve(page);
  await page.goto('/bosses');
  const card = (name: string) =>
    main(page)
      .locator('.boss-card')
      .filter({ has: page.getByRole('heading', { name }) });
  await expect(card('호위 시험').locator('.ig-boss')).toBeVisible();
  for (const width of [390, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    for (const { name, k, fx, fy } of OWN_SHAPE) {
      const band = card(name).locator('.boss-card-band');
      await expect(band).toHaveClass(/is-own-shape/);
      const [outer, picture] = await Promise.all([
        band.boundingBox(),
        band.locator('.ig-boss').boundingBox(),
      ]);
      if (!outer || !picture) throw new Error(`${name} has no box`);
      const [naturalWidth, naturalHeight] = PICTURE_SIZES[name === '호크마' ? 'wide' : 'square'];
      const h = 120 * k;
      const w = (naturalWidth / naturalHeight) * h;
      const expected = {
        width: w,
        height: h,
        left: 0.55 * outer.width + 20 - (fx * w) / 100,
        top: Math.max(120 - h, Math.min(0, 60 - (fy * h) / 100)),
      };
      const seen = {
        width: picture.width,
        height: picture.height,
        left: picture.x - outer.x,
        top: picture.y - outer.y,
      };
      for (const key of ['width', 'height', 'left', 'top'] as const)
        expect(Math.abs(seen[key] - expected[key]), `${name} ${key} at ${width}`).toBeLessThan(1);
      // Both side edges fade, so no straight picture edge shows.
      expect(
        await band
          .locator('.ig-boss')
          .evaluate(
            (image) => getComputedStyle(image).maskImage || getComputedStyle(image).webkitMaskImage,
          ),
      ).toContain('32px');
    }
    // 티페레트 keeps the raid rule, 1.2 × the band high.
    const tiphareth = card('티페레트').locator('.boss-card-band');
    await expect(tiphareth).not.toHaveClass(/is-own-shape/);
    expect(Math.round((await tiphareth.locator('.ig-boss').boundingBox())?.height ?? 0)).toBe(144);
    await expectFits(page, width, `bosses own-shape pictures ${width}`, { axe: false });
  }
});

// 52.3: the square-art head cards (종합전술시험, 세트의 분노) stay one 8.5rem block on a phone, with no
// picture and with one that fails: 136px, not the 10rem floor of the other boss cards, and nothing
// inside past the card's bottom.
for (const picture of ['none', 'failed'] as const)
  for (const [name, path] of [
    ['종합전술시험', '/raids/drill/shooting'],
    ['세트의 분노', '/raids/floor/set'],
  ] as const)
    test(`${name} at 390 with ${picture === 'none' ? 'no picture' : 'a failed picture'}: the head card 136px, nothing cut`, async ({
      page,
    }) => {
      const url = picture === 'none' ? null : '/e2e-floor/gone.webp';
      await serve(page, { ...DRILL, drill: { ...DRILL.drill, artUrl: url } });
      await page.route('**/api/v1/multi-floor-raids/set', (route) =>
        route.fulfill({
          json: {
            ...FLOOR,
            boss: { ...FLOOR.boss, bossKey: 'set', name: '세트', portraitUrl: url },
          },
        }),
      );
      await page.route('**/e2e-floor/gone.webp', (route) => route.fulfill({ status: 404 }));
      await page.setViewportSize({ width: 390, height: 900 });
      await page.goto(path);
      const card = main(page).locator('.raid-head .future-card');
      await expect(card).toHaveClass(/\bis-square-art\b/);
      await page.evaluate(() => document.fonts.ready);
      const at = await card.evaluate((element) => {
        const box = element.getBoundingClientRect();
        return {
          height: box.height,
          over: [...element.querySelectorAll('*')]
            .filter((each) => each.getBoundingClientRect().bottom > box.bottom + 0.5)
            .map((each) => each.className),
        };
      });
      expect(at.over, 'nothing inside the card past its bottom').toEqual([]);
      expect(Math.abs(at.height - 136), `height ${at.height}px`).toBeLessThanOrEqual(0.5);
    });
