import { expect, type Page, test } from '@playwright/test';
import type { ForecastItem, Home } from '../src/api';
import { item, sampleForecast } from '../src/testing/forecastFixtures';
import { hideAriaReflection, seriousViolations } from './editor';
import { applyDarkTheme } from './theme-attribute';

// The home of direction.md 71 (Chromium): both columns of the battle row end at the same pixel,
// the bottom row (이번 달 생일, 공식 링크) sits on the same two columns with the same gaps, 메인
// 스토리 has one picture per server, both one height, and 업데이트 소식 one block per server. Made-up names, titles and pictures only.

const THEMES = ['light', 'dark'] as const;

function svg(width: number, height: number, body: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${body}</svg>`;
}

const FACE = svg(200, 226, '<rect width="200" height="226" fill="#9cc3e6"/>');
const VOLUME = svg(983, 345, '<path d="M60 0H983L923 345H0Z" fill="#456"/>');

// Base-form names as long as long real ones (four to six syllables).
const NAMES = ['가짜나루미', '가짜아스나', '가짜시로코', '가짜호시노', '가짜미야코', '가짜카즈사'];

function birthdays(count: number): Home['birthdays'] {
  return Array.from({ length: count }, (_, index) => ({
    id: 10001 + index,
    name: `${NAMES[index % NAMES.length]}${index >= NAMES.length ? index : ''}`,
    month: 12,
    day: index + 1,
    collectionUrl: `/images/students/collection/${10001 + index}.webp`,
    imageUrl: `/images/students/icon/${10001 + index}.webp`,
  }));
}

const NOTICE = (server: 'kr' | 'jp', n: number, title: string) => ({
  title,
  // Titles only here (the first 한국 notice gets one item to open, below); the items' own looks
  // are home-update-note.spec.ts's.
  entries: [],
  names: { students: [], bosses: [], events: [], multiFloorRaids: [] },
  faces: [],
  noticeDate: `2026-12-0${n}`,
  sourceUrl:
    server === 'kr'
      ? `https://forum.nexon.com/bluearchive/board_view?board=1076&thread=${n}`
      : `https://bluearchive.jp/news/newsJump/${n}`,
});

const KR_NEWS = [
  {
    ...NOTICE('kr', 3, '12/22(화) 가짜 업데이트 상세 안내'),
    entries: [
      {
        kind: 'maintenance' as const,
        startsAt: '2026-12-22T11:00+09:00',
        endsAt: '2026-12-22T15:00+09:00',
      },
    ],
  },
  NOTICE('kr', 2, '12/22(화) 가짜 업데이트 정기점검 예정 안내'),
  NOTICE('kr', 1, '(완료) 12/14(월) 가짜 임시점검 예정 안내 (12:30~14:30) (추가)'),
];
const JP_NEWS = [
  NOTICE('jp', 3, 'テストメンテナンスのお知らせ（12/9 11:00 - 17:00予定）'),
  NOTICE('jp', 2, 'テストメンテナンスのお知らせ（11/25 11:00 - 19:00予定）'),
  NOTICE('jp', 1, '【新規コンテンツ】「テスト試験BETA」について'),
];

const KR_STORY: Home['mainStory']['kr'] = {
  part: 1,
  volume: 'Vol.4 가짜바노그의 토끼 편',
  chapter: 3,
  startsAt: '2026-12-01T02:00:00Z',
  pictureUrl: '/images/stories/main-volume/fake-4.webp',
};

function home(
  count: number,
  empty: 'none' | 'jp',
  campaigns: Home['campaigns'] = [],
  story: Home['mainStory'] = {
    kr: KR_STORY,
    jp: {
      part: 2,
      volume: 'Ex. 가짜추적 편',
      chapter: 3,
      startsAt: '2026-11-27T02:00:00Z',
      pictureUrl: null,
    },
  },
): Home {
  return {
    birthdays: birthdays(count),
    updateNews: { kr: KR_NEWS, jp: empty === 'jp' ? [] : JP_NEWS },
    mainStory: story,
    officialMarks: { xBlackUrl: null, xWhiteUrl: null, youtubeUrl: null },
    campaigns,
    openOffers: [],
    openOffersTotal: 0,
  };
}

/** Three made-up campaigns: two running, one next (design 81.3). */
const CAMPAIGNS: Home['campaigns'] = [
  {
    areas: ['bounty', 'scrimmage'],
    multiplier: 3,
    startsAt: '2026-12-01T19:00:00Z',
    endsAt: '2026-12-08T18:59:00Z',
  },
  {
    areas: ['account_exp'],
    multiplier: 2,
    startsAt: '2026-11-30T19:00:00Z',
    endsAt: '2026-12-10T18:59:00Z',
  },
  {
    areas: ['mission_hard'],
    multiplier: 2,
    startsAt: '2026-12-08T19:00:00Z',
    endsAt: '2026-12-15T18:59:00Z',
  },
];

/** The 전술 대회 seasons: the running one, and a next one the home leaves out (81.2), or none. */
function tactical(both: boolean): ForecastItem[] {
  const season = (group: 'ongoing' | 'upcoming', number: number, startsAt: string) =>
    item({
      group,
      kind: 'tactical_challenge',
      startsAt,
      endsAt: group === 'ongoing' ? '2026-12-09T19:00:00Z' : '2026-12-23T19:00:00Z',
      tacticalChallenge: {
        season: number,
        terrain: 'street',
        mapKey: null,
        mapUrl: null,
        endForecast: false,
      },
    });
  return [
    season('ongoing', 12, '2026-11-25T02:00:00Z'),
    ...(both ? [season('upcoming', 13, '2026-12-16T02:00:00Z')] : []),
  ];
}

async function open(page: Page, data: Home, items: ForecastItem[]): Promise<void> {
  await page.clock.setFixedTime(new Date('2026-12-04T03:00:00Z'));
  const forecast = sampleForecast();
  forecast.items.push(...items);
  await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
  await page.route('**/api/v1/home', (route) => route.fulfill({ json: data }));
  await page.route('**/images/students/**', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: FACE }),
  );
  await page.route('**/images/stories/main-volume/**', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: VOLUME }),
  );
  await page.goto('/');
  // The first paint waits on GET /home; under a loaded machine it has taken over 5s.
  await expect(page.getByRole('region', { name: '업데이트 소식' })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByRole('region', { name: '전술 대회' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

/**
 * The 메인 스토리 form (71.4): "tiles" (picture on top, two side by side), "tile" (picture on top,
 * one per server under each other), "rows" (picture beside tag, name and date) or "rows-under"
 * (the name under the picture and tag, at the panel's full width). Also each item's width.
 */
function storyForm(page: Page) {
  return page.evaluate(() => {
    const box = (element: Element | null) => element?.getBoundingClientRect() as DOMRect;
    const rows = [...document.querySelectorAll('.home-story-row')].map((row) => ({
      row: box(row),
      pic: box(row.querySelector('.home-story-pic')),
      tags: box(row.querySelector('.home-story-tags')),
      name: box(row.querySelector('.home-story-text b')),
    }));
    const first = rows[0];
    const onTop = first.pic.bottom <= first.tags.top + 0.5;
    const form = onTop
      ? rows.length > 1 && Math.round(rows[1].row.top) === Math.round(first.row.top)
        ? 'tiles'
        : 'tile'
      : Math.abs(first.name.left - first.pic.left) < 1
        ? 'rows-under'
        : 'rows';
    const panel = document.querySelector('.home-story') as HTMLElement;
    const style = getComputedStyle(panel);
    const content =
      panel.clientWidth -
      Number.parseFloat(style.paddingLeft) -
      Number.parseFloat(style.paddingRight);
    return {
      form,
      widths: rows.map((each) => Math.round(each.row.width)),
      content: Math.round(content),
    };
  });
}

/** The bottoms of both columns, the panels that scroll sideways and the names that are cut. */
function measure(page: Page) {
  return page.evaluate(() => {
    const bottom = (selector: string) =>
      Math.round(document.querySelector(selector)?.getBoundingClientRect().bottom ?? -1);
    const cut = (selector: string) =>
      [...document.querySelectorAll(selector)]
        .filter((each) => each.scrollWidth > each.clientWidth)
        .map((each) => each.textContent);
    return {
      left: bottom('.home-left > :last-child'),
      // How far each dashed "일정 없음" box ends above its slot's padding edge (71.2: it fills).
      emptyGap: [
        ...document.querySelectorAll('.home-left > :last-child .home-slot .home-slot-none'),
      ].map((box) => {
        const slot = box.closest('.home-slot') as HTMLElement;
        const style = getComputedStyle(slot);
        const inner =
          slot.getBoundingClientRect().bottom -
          Number.parseFloat(style.paddingBottom) -
          Number.parseFloat(style.borderBottomWidth);
        return Math.round(inner - box.getBoundingClientRect().bottom);
      }),
      right: bottom('.home-stack > :last-child'),
      sideways: [...document.querySelectorAll('.home-panel')]
        .filter((each) => each.scrollWidth > each.clientWidth)
        .map((each) => each.querySelector('h3')?.textContent),
      names: [
        ...cut('.home-birthdays .portrait-name'),
        ...cut('.home-story-text :is(b, .home-story-title, .home-story-original)'),
      ],
    };
  });
}

for (const theme of THEMES) {
  // 1280 is the 60rem edge (rows with the name under the picture); 1366 the next common width.
  for (const width of [1920, 1440, 1366, 1280]) {
    for (const count of [15, 8]) {
      test(`71.2 at ${width} in ${theme} with ${count} birthdays both columns end together`, async ({
        page,
      }) => {
        if (theme === 'dark') await applyDarkTheme(page);
        await page.setViewportSize({ width, height: 1000 });
        // (1) a season and no campaign, (2) a season and three campaigns, (3) no season and one
        // campaign, (4) an empty 업데이트 소식 server (81.4).
        const cases = [
          { name: 'season', items: tactical(true), empty: 'none' as const, campaigns: [] },
          {
            name: 'three campaigns',
            items: tactical(true),
            empty: 'none' as const,
            campaigns: CAMPAIGNS,
          },
          {
            name: 'no season',
            items: [],
            empty: 'none' as const,
            campaigns: CAMPAIGNS.slice(0, 1),
          },
          { name: 'empty server', items: tactical(true), empty: 'jp' as const, campaigns: [] },
        ];
        for (const each of cases) {
          await open(page, home(count, each.empty, each.campaigns), each.items);
          const measured = await measure(page);
          console.log(
            `MEASURE ${width} ${theme} ${count} ${each.name}: left ${measured.left}, right ${measured.right}`,
          );
          expect(measured.left, each.name).toBeGreaterThan(0);
          expect(measured.right, each.name).toBe(measured.left);
          expect(
            measured.emptyGap.filter((gap) => Math.abs(gap) > 1),
            each.name,
          ).toEqual([]);
          expect(measured.sideways, each.name).toEqual([]);
          expect(measured.names, each.name).toEqual([]);
          // 71.6, 79.6: with a notice open the left column keeps its own height at the top. Its
          // panels stay where they were, and only its bottom edge may rise above the right's.
          const tops = () =>
            page.evaluate(() =>
              [...document.querySelectorAll('.home-left > *')].map((panel) =>
                Math.round(panel.getBoundingClientRect().top + window.scrollY),
              ),
            );
          const closedTops = await tops();
          const toggle = page.locator('.home-note-toggle').first();
          await toggle.click();
          await expect(toggle).toHaveAttribute('aria-expanded', 'true');
          const opened = await measure(page);
          expect(await tops(), `${each.name}, open`).toEqual(closedTops);
          expect(opened.left, `${each.name}, open`).toBeLessThanOrEqual(opened.right);
          await page.unrouteAll({ behavior: 'wait' });
        }
      });
    }
  }
}

// 71.2 from 71.4's tiles: at 1920 one tile alone (one server only, or both on the same chapter)
// keeps the first column's width, shows its plate, and both columns still end together.
for (const count of [15, 8]) {
  test(`71.2 at 1920 with ${count} birthdays one tile alone keeps a column and ends level`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1920, height: 1000 });
    const cases = [
      { name: 'one server', story: { kr: KR_STORY, jp: null } },
      { name: 'same chapter', story: { kr: KR_STORY, jp: KR_STORY } },
    ];
    for (const each of cases) {
      await open(page, home(count, 'none', [], each.story), tactical(true));
      const story = page.getByRole('region', { name: '메인 스토리' });
      await expect(story.locator('.home-story-plate b')).toHaveText(['3장']);
      const shape = await storyForm(page);
      expect(shape.form, each.name).toBe('tile');
      expect(Math.abs(shape.widths[0] - (shape.content - 16) / 2), each.name).toBeLessThanOrEqual(
        1,
      );
      const measured = await measure(page);
      expect(measured.right, each.name).toBe(measured.left);
      expect(measured.sideways, each.name).toEqual([]);
      expect(measured.names, each.name).toEqual([]);
      await page.unrouteAll({ behavior: 'wait' });
    }
  });
}

// 71.3 (user 2026-12-23: "해당 부분 여백 비율이 안 맞아 뒤틀려있어"): the bottom row is on the battle
// row's columns, so the left edges and the right edges line up across the rows and the gap between
// panels is the same across and down. 이번 달 생일 shows every card, wrapping when they do not fit.
for (const width of [1920, 1440, 1280]) {
  for (const count of [15, 8]) {
    test(`71.3 at ${width} with ${count} birthdays the rows share their column edges and gaps`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 });
      await open(page, home(count, 'none'), tactical(true));
      const grid = await page.evaluate(() => {
        const box = (selector: string) =>
          document.querySelector(selector)?.getBoundingClientRect() as DOMRect;
        const panel = box('.home-birthdays');
        return {
          tactical: box('.home-left > :last-child'),
          updates: box('.home-stack > :last-child'),
          birthdays: panel,
          links: box('.home-links'),
          cards: [...document.querySelectorAll('.home-birthdays .portrait-list')].filter((each) => {
            const card = each.getBoundingClientRect();
            return card.right <= panel.right + 0.5 && card.bottom <= panel.bottom + 0.5;
          }).length,
        };
      });
      const near = (a: number, b: number, what: string) =>
        expect(Math.abs(a - b), `${what}: ${a} vs ${b}`).toBeLessThanOrEqual(0.5);
      near(grid.birthdays.left, grid.tactical.left, 'left edge of the left column');
      near(grid.birthdays.right, grid.tactical.right, 'right edge of the left column');
      near(grid.links.left, grid.updates.left, 'left edge of the right column');
      near(grid.links.right, grid.updates.right, 'right edge of the right column');
      const across = grid.updates.left - grid.tactical.right;
      near(grid.links.left - grid.birthdays.right, across, 'gap across, bottom row');
      near(grid.birthdays.top - grid.tactical.bottom, across, 'gap down, left column');
      near(grid.links.top - grid.updates.bottom, across, 'gap down, right column');
      expect(grid.cards).toBe(count);
    });
  }
}

// 메인 스토리 (user 2026-12-23: "하단 설명 높이가 달라 … 일본쪽 스토리에 부제가 없어서"): the Korean
// item has a subtitle and the Japanese one none. Side by side (1920 tiles) the Japanese item keeps the
// line empty, so both are one height and the date lines level (79.2). Stacked (the 1440 and 1280
// thumbnail rows, the 390 tile) nothing is reserved: no empty gap above the Japanese date line.
for (const [width, side] of [
  [1920, true],
  [1440, false],
  [1280, false],
  [390, false],
] as const) {
  test(`79.2 at ${width}: ${side ? 'side by side, both items one height' : 'stacked, no reserved line'}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const story: Home['mainStory'] = {
      kr: { ...(KR_STORY as NonNullable<Home['mainStory']['kr']>), chapterTitle: '가짜 부제' },
      jp: {
        part: 2,
        volume: 'Ex. 가짜추적 편',
        chapter: 3,
        startsAt: '2026-11-27T02:00:00Z',
        pictureUrl: null,
      },
    };
    await open(page, home(8, 'none', [], story), tactical(true));
    const items = await page.locator('.home-story-row').evaluateAll((rows) =>
      rows.map((row) => {
        const box = row.getBoundingClientRect();
        const pic = (row.querySelector('.home-story-pic') as HTMLElement).getBoundingClientRect();
        const date = (
          row.querySelector('.home-story-text > small') as HTMLElement
        ).getBoundingClientRect();
        const reserved = row.querySelector('.home-story-reserved') as HTMLElement | null;
        return {
          height: box.height,
          pic: pic.height,
          under: box.bottom - pic.bottom,
          // The date line's place inside its item, so stacked items compare too.
          date: date.top - box.top,
          reserved: reserved ? reserved.getClientRects().length > 0 : null,
        };
      }),
    );
    expect(items).toHaveLength(2);
    await expect(page.locator('.home-story-title[title]')).toHaveCount(1);
    // Only the Japanese item holds a reserved line; drawn only side by side.
    expect(items.map((item) => item.reserved)).toEqual([null, side]);
    expect(Math.abs(items[0].pic - items[1].pic)).toBeLessThanOrEqual(0.5);
    if (side) {
      expect(Math.abs(items[0].height - items[1].height)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(items[0].under - items[1].under)).toBeLessThanOrEqual(0.5);
      expect(Math.abs(items[0].date - items[1].date)).toBeLessThanOrEqual(0.5);
    } else if (width === 1440) {
      // The 21rem edge: the words may sit beside the picture (Firefox, WebKit), where it sets the height.
      expect(items[1].height).toBeLessThanOrEqual(items[0].height + 0.5);
    } else {
      // The words under the picture: the Japanese item is a subtitle line shorter, no hole.
      expect(items[0].height - items[1].height).toBeGreaterThan(8);
    }
  });
}

// 71.4 and 71.5 at every measured width: the form the panel's content width picks, the names whole,
// no sideways scroll, each update line 44px tall, a long title on at most two lines with the whole
// title in its title and its link's name.
for (const [width, form] of [
  [1920, 'tiles'],
  // The story panel sits at the 21rem edge here (71.4): Chromium puts the name under the picture,
  // Firefox and WebKit (a few px wider) beside it. Pinned per engine so a flip in any is still caught.
  [1440, 'rows-under|firefox:rows|webkit:rows'],
  [1366, 'rows-under'],
  [1280, 'rows-under'],
  [1000, 'tiles'],
  [390, 'tile'],
  [320, 'tile'],
] as const) {
  test(`71.4 and 71.5 at ${width}: ${form}, a plate per server, update lines 44px each`, async ({
    page,
    browserName,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await open(page, home(8, 'none'), tactical(true));
    // Firefox crashes on the reads below without it (e2e/editor.ts).
    await hideAriaReflection(page);
    const story = page.getByRole('region', { name: '메인 스토리' });
    // No chapter key art yet: a 16:9 plate per row, never the old volume banner.
    await expect(story.locator('img')).toHaveCount(0);
    await expect(story.locator('.home-story-plate b')).toHaveText(['3장', '3장']);
    await expect(story.locator('.home-story-plate small')).toHaveText(['1부 Vol.4', '2부 Ex.']);
    const rows = await story
      .locator('.home-story-row')
      .evaluateAll((each) => each.map((row) => Math.round(row.getBoundingClientRect().height)));
    const [own, ...engines] = form.split('|');
    const expected =
      engines.find((each) => each.startsWith(`${browserName}:`))?.split(':')[1] ?? own;
    expect((await storyForm(page)).form).toBe(expected);
    // Both items the same height (the 16:9 box sets it).
    expect(Math.abs(rows[0] - rows[1])).toBeLessThanOrEqual(1);
    const lines = await page.locator('.home-updates-lines > li').evaluateAll((each) =>
      each.map((line) => {
        const title = line.querySelector('.home-updates-title') as HTMLElement;
        return {
          // The line box without its top rule; 44px, its title two 20px lines at most.
          height: line.clientHeight,
          atMostTwo: title.getBoundingClientRect().height <= 40,
        };
      }),
    );
    expect(lines).toHaveLength(6);
    expect(lines.every((line) => line.height === 44 && line.atMostTwo)).toBe(true);
    const long = KR_NEWS[2].title;
    const link = page.getByRole('link', { name: `${long} (새 탭)` });
    await expect(link).toHaveAttribute('title', long);
    await expect(link).toHaveAttribute('target', '_blank');
    const measured = await measure(page);
    expect(measured.names).toEqual([]);
    expect(measured.sideways).toEqual([]);
  });
}

// Design 2026-12-27 (rules §6): an update title is a sentence, so two lines, then "…"; the line
// stays 44px.
test('at 390 a long update title takes two lines then "…"', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const two = '12/22(화) 가짜 업데이트 점검 안내 (11시)';
  const over = '가짜 업데이트 정기점검 예정 안내 '.repeat(6).trim();
  const data = home(8, 'none');
  data.updateNews.kr = [{ ...KR_NEWS[0], title: two }, NOTICE('kr', 2, over), NOTICE('kr', 1, two)];
  await open(page, data, tactical(true));
  // The notice with items, the clamped one, the plain one.
  const titles = await page
    .locator('.home-updates-server')
    .first()
    .locator('.home-updates-title')
    .evaluateAll((each) =>
      each.map((title) => ({
        lines: Math.round(
          title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight),
        ),
        clamped: title.scrollHeight > title.clientHeight,
        sideways: title.scrollWidth > title.clientWidth,
        row: (title.closest('.home-note-head') ?? title.closest('li'))?.clientHeight,
      })),
    );
  const line = { lines: 2, sideways: false, row: 44 };
  expect(titles).toEqual([
    { ...line, clamped: false },
    { ...line, clamped: true },
    { ...line, clamped: false },
  ]);
  await expect(page.getByRole('link', { name: `${over} (새 탭)` })).toHaveAttribute('title', over);
});

// 7.3 and 71.5: the head link "전체 보기 ›" is a press target of 44px under a 40rem window and 28px
// from there, as the 공지 게시판 links, with its text as it was; the 공식 링크 links are 44px (74.4).
for (const [width, least] of [
  [390, 44],
  [1440, 28],
] as const) {
  test(`7.3 at ${width}: 전체 보기 and the 공식 링크 links are at least ${least}px tall`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await open(page, home(8, 'none'), tactical(true));
    const news = page.locator('.home-news');
    const heights = (selector: string) =>
      page
        .locator(selector)
        .evaluateAll((each) => each.map((link) => link.getBoundingClientRect().height));
    const all = await news.getByRole('link', { name: '전체 보기 ›' }).boundingBox();
    expect(all?.height).toBeGreaterThanOrEqual(least);
    // The block padding adds to the press area only: the head row is as tall as with a plain link.
    const head = news
      .locator('.home-panel-head')
      .filter({ has: page.locator('.home-panel-note a') });
    const tall = await head.evaluate((row) => row.getBoundingClientRect().height);
    await page.addStyleTag({
      content: '.home-panel-note a { padding-block: 0; }',
    });
    const plain = await head.evaluate((row) => row.getBoundingClientRect().height);
    expect(Math.abs(tall - plain), `head ${tall} vs plain ${plain}`).toBeLessThanOrEqual(0.5);
    // 74.4: the 공식 링크 links are 44px at every width, xs 14px.
    const links = await heights('.home-links a');
    expect(links).toHaveLength(8);
    expect(links.every((height) => height >= 44)).toBe(true);
    expect(
      await page
        .locator('.home-links a')
        .first()
        .evaluate((link) => getComputedStyle(link).fontSize),
    ).toBe('14px');
  });
}

// 74.2 and 74.4: the 공식 링크 marks, made-up stand-ins at the owners' file ratios (the X about
// 2400×2453, YouTube's icon with its clear space 43×37, the icon 27×20 inside). The X is 18px
// tall, YouTube's icon 18px (its file box with the clear space about 33px), each at its ratio, the
// X following the theme, the word beside each mark.
const MARK_X = svg(2400, 2453, '<rect width="2400" height="2453" fill="#000"/>');
const MARK_YT = svg(430, 370, '<rect x="80" y="85" width="270" height="200" fill="#f00"/>');
const MARKS: Home['officialMarks'] = {
  xBlackUrl: '/images/brand/x-black-000000000000.png',
  xWhiteUrl: '/images/brand/x-white-000000000000.svg',
  youtubeUrl: '/images/brand/youtube-000000000000.png',
};

/** The panel's content width at which it turns two columns (74.4, a container query). */
const WIDE_FROM = 28 * 16;

/** The 공식 링크 panel's layout: its columns, its lines, its link boxes and sideways overflow. */
function measureLinks(page: Page) {
  return page.getByRole('region', { name: '공식 링크' }).evaluate((root) => {
    // A text that wraps has its text pieces on more than one line.
    const wraps = (element: Element) => {
      const tops: number[] = [];
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) if (rect.width > 0) tops.push(rect.top);
      }
      return tops.length > 0 && Math.max(...tops) - Math.min(...tops) > 2;
    };
    const style = getComputedStyle(root);
    const content =
      root.clientWidth -
      Number.parseFloat(style.paddingLeft) -
      Number.parseFloat(style.paddingRight);
    const box = (element: Element | null) => element?.getBoundingClientRect();
    const group = root.querySelector('dl > div');
    const dt = box(group?.querySelector('dt') ?? null);
    const dd = box(group?.querySelector('dd') ?? null);
    const owner = root.querySelector('.home-links-owner');
    const name = box(owner?.querySelector('.home-links-name') ?? null);
    const link = box(owner?.querySelector('a') ?? null);
    const marks = [...root.querySelectorAll<HTMLImageElement>('img')]
      .filter((img) => img.getBoundingClientRect().width > 0)
      .map((img) => {
        const shown = img.getBoundingClientRect();
        return { w: shown.width, h: shown.height, ratio: img.naturalWidth / img.naturalHeight };
      });
    return {
      content,
      // The country beside its owners (wide) or above them (narrow).
      countryBeside: !!dt && !!dd && dt.right <= dd.left && dt.top < dd.bottom,
      // The owner's name beside its links (wide) or above them (narrow).
      nameBeside: !!name && !!link && name.right <= link.left + 8 && link.top < name.bottom,
      wrapped: [...root.querySelectorAll('.home-links-name, a')]
        .filter(wraps)
        .map((each) => each.textContent),
      heights: [...root.querySelectorAll('a')].map((a) => a.getBoundingClientRect().height),
      ruleWidth: getComputedStyle(root.querySelector('dd') as Element).borderLeftWidth,
      // 74.5: a block per country, the gap between them and no line across.
      blocks: [...root.querySelectorAll('dl > div')].map((block) => {
        const own = getComputedStyle(block);
        return {
          filled: own.backgroundColor !== 'rgba(0, 0, 0, 0)',
          border: own.borderTopWidth,
        };
      }),
      blockGap: (() => {
        const [first, second] = [...root.querySelectorAll('dl > div')].map((each) => box(each));
        return first && second ? second.top - first.bottom : NaN;
      })(),
      // The links of the longest row (한국 블루 아카이브) stand on one line.
      firstRowLines: new Set(
        [...(owner?.querySelectorAll('a') ?? [])].map((a) =>
          Math.round(a.getBoundingClientRect().top),
        ),
      ).size,
      marks,
      sideways: root.scrollWidth > root.clientWidth + 0.5,
      // Links that run past the panel's content box (a row too long for it and not wrapping).
      past: [...root.querySelectorAll('a')]
        .filter(
          (a) =>
            a.getBoundingClientRect().right >
            root.getBoundingClientRect().right - Number.parseFloat(style.paddingRight) + 0.5,
        )
        .map((a) => a.getAttribute('aria-label')),
    };
  });
}

/** How far the page scrolls sideways (a Chromium scrollbar hides up to 15px from scrollWidth). */
async function pageSideways(page: Page): Promise<number> {
  return page.evaluate(() => {
    window.scrollTo(9999, window.scrollY);
    const x = window.scrollX;
    window.scrollTo(0, window.scrollY);
    return x;
  });
}

for (const theme of THEMES) {
  for (const width of [320, 390, 1280, 1440, 1920]) {
    test(`74.4 at ${width} in ${theme}: one line each, 44px links, the columns at 28rem`, async ({
      page,
    }) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await page.setViewportSize({ width, height: 1000 });
      await page.route('**/images/brand/**', (route) =>
        route.fulfill({
          contentType: 'image/svg+xml',
          body: route.request().url().includes('youtube') ? MARK_YT : MARK_X,
        }),
      );
      await open(page, { ...home(8, 'none'), officialMarks: MARKS }, tactical(true));
      const panel = page.getByRole('region', { name: '공식 링크' });
      const x = panel.getByRole('link', { name: '블루 아카이브 X (새 탭)' }).first();
      await expect(x.locator('img:visible')).toHaveCount(1);
      await expect(x.locator('img:visible')).toHaveAttribute(
        'src',
        theme === 'dark' ? (MARKS.xWhiteUrl ?? '') : (MARKS.xBlackUrl ?? ''),
      );
      await expect(
        panel.getByRole('link', { name: '블루 아카이브 유튜브 (새 탭)' }).first(),
      ).toHaveText('유튜브');
      const measured = await measureLinks(page);
      // Three X marks and two YouTube marks, each at its own ratio and size.
      expect(measured.marks).toHaveLength(5);
      for (const mark of measured.marks) {
        expect(Math.abs(mark.w / mark.h - mark.ratio)).toBeLessThan(0.02);
        expect([18, 33]).toContain(Math.round(mark.h));
      }
      expect(measured.wrapped).toEqual([]);
      expect(measured.heights).toHaveLength(8);
      expect(measured.heights.every((height) => height >= 44)).toBe(true);
      expect(measured.ruleWidth).toBe('0px');
      expect(measured.blocks).toEqual(Array(2).fill({ filled: true, border: '0px' }));
      expect(measured.blockGap).toBeCloseTo(8, 0);
      // 74.5: the longest row on one line; at 320 it may break, between links only (`wrapped`).
      if (width >= 390) expect(measured.firstRowLines).toBe(1);
      expect(measured.sideways).toBe(false);
      expect(measured.past).toEqual([]);
      expect(await pageSideways(page)).toBe(0);
      // 320, 390 and the right column at 1280 and 1440 are narrow, 1920's is wide.
      const wide = measured.content >= WIDE_FROM;
      expect(wide, `content ${measured.content}`).toBe(width === 1920);
      expect(measured.countryBeside).toBe(wide);
      expect(measured.nameBeside).toBe(wide);
    });
  }
}

// 74.4: at 320 a long row breaks between links, and the first link of every line, the wrapped
// ones too, puts its mark under the owner's name.
test('74.4 at 320: the first mark of every line lines up with the name', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 1000 });
  await page.route('**/images/brand/**', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: route.request().url().includes('youtube') ? MARK_YT : MARK_X,
    }),
  );
  await open(page, { ...home(8, 'none'), officialMarks: MARKS }, tactical(true));
  const panel = page.getByRole('region', { name: '공식 링크' });
  await expect(panel.locator('img:visible')).toHaveCount(5);
  const owners = await panel.locator('.home-links-owner').evaluateAll((elements) =>
    elements.map((owner) => {
      const name = owner.querySelector('.home-links-name')?.getBoundingClientRect().left ?? NaN;
      const lines = new Map<number, number>();
      for (const link of owner.querySelectorAll('a')) {
        const mark = [...link.querySelectorAll('img, svg')].find(
          (each) => each.getBoundingClientRect().width > 0,
        );
        const top = Math.round(link.getBoundingClientRect().top);
        if (mark && !lines.has(top)) lines.set(top, mark.getBoundingClientRect().left);
      }
      return { name, lines: [...lines.values()] };
    }),
  );
  // The 한국 블루 아카이브 row (X, 유튜브, 넥슨 커뮤니티) does not fit on one line at 320.
  expect(owners[0]?.lines.length ?? 0).toBeGreaterThan(1);
  for (const owner of owners)
    for (const left of owner.lines) expect(Math.abs(left - owner.name)).toBeLessThanOrEqual(1);
});

// 74.4: the switch is the panel's own width at 28rem, not the window's.
test('74.4: the panel turns two columns at 28rem of its own width', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  await open(page, home(8, 'none'), tactical(true));
  const at = async (content: string) => {
    await page.addStyleTag({
      content: `.home-links { box-sizing: content-box; width: ${content}; justify-self: start; }`,
    });
    return measureLinks(page);
  };
  const narrow = await at('calc(28rem - 1px)');
  expect(narrow.content).toBeCloseTo(WIDE_FROM - 1, 0);
  expect(narrow.countryBeside).toBe(false);
  expect(narrow.nameBeside).toBe(false);
  const wide = await at('28rem');
  expect(wide.content).toBeCloseTo(WIDE_FROM, 0);
  expect(wide.countryBeside).toBe(true);
  expect(wide.nameBeside).toBe(true);
  expect(wide.wrapped).toEqual([]);
});

// 71.2 (user 2027-01-01, "보스카드 글자를 키울 필요는 없는데"): with a taller right stack the left
// column's card rows grow, the pictures only. Every word, icon and the 예상 mark of a grown card keeps
// the size and the place inside its card of the same card at its own height.
for (const width of [1920, 1440, 1280, 1024]) {
  test(`71.2 at ${width}: a grown card keeps its words and icons as at its own height`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await open(page, home(15, 'none'), tactical(true));
    const row = page.locator('.home-battle-row');
    const sideBySide = width >= 1280;
    if (!sideBySide) {
      // Under 60rem of content nothing grows.
      await expect(row.locator('.home-left .future-card').first()).toHaveCSS('height', '128px');
      await expectNoSidewaysScroll(page);
      return;
    }
    await expect(row).toHaveAttribute('data-grow', '');
    // Both reads in one go: the growth script puts data-grow back at the next resize.
    const { grown, natural } = await row.evaluate((element) => {
      const read = () =>
        [...element.querySelectorAll('.home-left > :first-child .home-slot')].map((slot) => {
          const card = slot.querySelector('.future-card');
          const top = (card ?? slot).getBoundingClientRect().top;
          return {
            height: Math.round(card?.getBoundingClientRect().height ?? 0),
            parts: [
              ...slot.querySelectorAll(
                '.ig-boss-name, .future-season, .ig-meta, .ig-meta .game-icon, .future-rule, .future-rule img, .future-kind .plate-tag',
              ),
            ].map((part) => {
              const box = part.getBoundingClientRect();
              return [
                part.className,
                getComputedStyle(part).fontSize,
                Math.round((box.top - top) * 10) / 10,
                Math.round(box.width * 10) / 10,
                Math.round(box.height * 10) / 10,
              ].join(' ');
            }),
          };
        });
      const grown = read();
      delete (element as HTMLElement).dataset.grow;
      const natural = read();
      (element as HTMLElement).dataset.grow = '';
      return { grown, natural };
    });
    expect(grown.map((slot) => slot.parts)).toEqual(natural.map((slot) => slot.parts));
    expect(grown.flatMap((slot) => slot.parts).length).toBeGreaterThan(4);
    const cards = grown.filter((slot) => slot.height > 0);
    expect(cards.length).toBeGreaterThan(0);
    for (const [index, slot] of grown.entries()) {
      if (slot.height === 0) continue;
      expect(slot.height, `card ${index} grew`).toBeGreaterThan(natural[index].height);
      expect(slot.height - natural[index].height, `card ${index} at most 3rem`).toBeLessThanOrEqual(
        48,
      );
    }
    await expectNoSidewaysScroll(page);
    expect(await seriousViolations(page)).toEqual([]);
  });
}

// 71.2a, 79.6 (plan and design, 2027-01-01): a notice opening moves nothing on the left. With a taller
// right stack the grown left column keeps, while a notice is open, the top and the height of every
// panel it has with every notice closed: the 전투 콘텐츠 cards, 전술 대회's card and 캠페인.
test('71.2a at 1440: opening and closing a notice keeps every left panel in place and size', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open(page, home(15, 'none', CAMPAIGNS), tactical(true));
  await expect(page.locator('.home-battle-row')).toHaveAttribute('data-grow', '');
  const boxes = () =>
    page.evaluate(() =>
      [
        ...document.querySelectorAll(
          '.home-left .home-panel, .home-left .home-slot, .home-left .future-card',
        ),
      ].map((each) => {
        const box = each.getBoundingClientRect();
        return `${each.className.split(' ')[0]} ${Math.round(box.top + window.scrollY)} ${Math.round(box.height)}`;
      }),
    );
  const closed = await boxes();
  const toggle = page.locator('.home-note-toggle').first();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  expect(await boxes(), 'open').toEqual(closed);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(await boxes(), 'closed again').toEqual(closed);
});

// 71.2a: 전술 대회's card takes the rest of a grown column, 8rem to 20rem, its words where they are at
// its own height.
test('71.2a at 1440: the 전술 대회 card grows within 8rem and 20rem, its words in place', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open(page, home(15, 'none', CAMPAIGNS), tactical(false));
  const row = page.locator('.home-battle-row');
  await expect(row).toHaveAttribute('data-grow', '');
  const read = (own: boolean) =>
    page.evaluate((own) => {
      const row = document.querySelector('.home-battle-row') as HTMLElement;
      // Read at its own height in the same task, before the observer measures again.
      if (own) delete row.dataset.grow;
      const card = document.querySelector(
        '.home-tac-row > :first-child .future-card',
      ) as HTMLElement;
      const box = card.getBoundingClientRect();
      return {
        height: box.height,
        words: [...card.querySelectorAll('.ig-boss-name, .future-season, .ig-meta')].map((each) => {
          const at = each.getBoundingClientRect();
          return `${each.className} ${getComputedStyle(each).fontSize} ${Math.round(at.top - box.top)} ${Math.round(at.left - box.left)}`;
        }),
      };
    }, own);
  const grown = await read(false);
  expect(grown.height).toBeGreaterThan(128);
  expect(grown.height).toBeLessThanOrEqual(320);
  const own = await read(true);
  expect(own.height).toBe(128);
  expect(grown.words).toEqual(own.words);
});

test('71.2a at 1440 between 전술 대회 seasons: 일정 없음 stays in the middle of its grown box', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open(page, home(15, 'none', CAMPAIGNS), []);
  await expect(page.locator('.home-battle-row')).toHaveAttribute('data-grow', '');
  const off = await page.evaluate(() => {
    const none = document.querySelector(
      '.home-tac-row > :first-child .home-slot-none',
    ) as HTMLElement;
    const words = document.createRange();
    words.selectNodeContents(none);
    const box = none.getBoundingClientRect();
    const text = words.getBoundingClientRect();
    return {
      grown: box.height > 128,
      middle: Math.abs(text.top + text.height / 2 - (box.top + box.height / 2)),
    };
  });
  expect(off.grown, 'the box grew').toBe(true);
  expect(off.middle, 'the words in the middle').toBeLessThanOrEqual(1);
});

// 71.2a: the height kept while a notice is open is the wide layout's only. A notice opened in one
// column, then the window widened, leaves the left column at its own height, as when opened wide.
test('71.2a: a notice opened in one column and then widened keeps no one-column height', async ({
  page,
}) => {
  const leftHeight = () =>
    page.locator('.home-left').evaluate((left) => Math.round(left.getBoundingClientRect().height));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open(page, home(15, 'none', CAMPAIGNS), tactical(true));
  const toggle = page.locator('.home-note-toggle').first();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  const wide = await leftHeight();
  await toggle.click();
  await page.setViewportSize({ width: 390, height: 1000 });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect.poll(leftHeight).toBeLessThanOrEqual(wide);
});

async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const x = await page.evaluate(() => {
    window.scrollTo(9999, window.scrollY);
    const moved = window.scrollX;
    window.scrollTo(0, window.scrollY);
    return moved;
  });
  expect(x, 'no sideways scroll').toBe(0);
}

// Review shots of 71.2a (MOLLU_SCREENSHOTS=1 only): the battle row at each width, light, 1440 dark,
// and 1440 with a notice open.
for (const [width, theme, opened] of [
  [1280, 'light', false],
  [1440, 'light', false],
  [1620, 'light', false],
  [1920, 'light', false],
  [1440, 'dark', false],
  [1920, 'dark', false],
  [1440, 'light', true],
] as const) {
  test(`71.2a shot at ${width} ${theme}${opened ? ' with a notice open' : ''}`, async ({
    page,
  }, testInfo) => {
    test.skip(!process.env.MOLLU_SCREENSHOTS, 'shots only');
    if (theme === 'dark') await applyDarkTheme(page);
    await page.setViewportSize({ width, height: 1100 });
    await open(page, home(15, 'none', CAMPAIGNS), tactical(true));
    if (opened) await page.locator('.home-note-toggle').first().click();
    await page.locator('.home-battle-row').screenshot({
      path: testInfo.outputPath(`home-grow-${width}-${theme}${opened ? '-open' : ''}.png`),
    });
  });
}
