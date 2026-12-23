import { expect, type Page, test } from '@playwright/test';
import type { ForecastItem, Home } from '../src/api';
import { item, sampleForecast } from '../src/testing/forecastFixtures';
import { applyDarkTheme } from './theme-attribute';

// The home of direction.md 71 (Chromium): both columns of the battle row end at the same pixel,
// 이번 달 생일 is as wide as its cards with 공식 링크 the rest, 메인 스토리 has one picture per
// server, and 업데이트 소식 one block per server. Made-up names, titles and pictures only.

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
  // Titles only here; the notice that opens into its items is home-update-note.spec.ts's.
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
  NOTICE('kr', 3, '12/22(화) 가짜 업데이트 상세 안내'),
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
    updateNotes: [],
    updateNews: { kr: KR_NEWS, jp: empty === 'jp' ? [] : JP_NEWS },
    mainStory: story,
    tacticalChallengeNext: null,
    officialMarks: { xBlackUrl: null, xWhiteUrl: null, youtubeUrl: null },
    campaigns: [],
  };
}

/** The 전술 대회 seasons: both slots filled, or the running one and "일정 없음". */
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
      emptyGap: [...document.querySelectorAll('.home-left > :last-child .home-slot-none')].map(
        (box) => {
          const slot = box.closest('.home-slot') as HTMLElement;
          const style = getComputedStyle(slot);
          const inner =
            slot.getBoundingClientRect().bottom -
            Number.parseFloat(style.paddingBottom) -
            Number.parseFloat(style.borderBottomWidth);
          return Math.round(inner - box.getBoundingClientRect().bottom);
        },
      ),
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
        // (1) both 전술 대회 slots filled, (2) one filled and one "일정 없음", (4) an empty
        // 업데이트 소식 server. (3) 캠페인 is not drawn until its schedule kind exists (62.6).
        const cases = [
          { name: 'both slots', items: tactical(true), empty: 'none' as const },
          { name: 'one slot', items: tactical(false), empty: 'none' as const },
          { name: 'empty server', items: tactical(true), empty: 'jp' as const },
        ];
        for (const each of cases) {
          await open(page, home(count, each.empty), each.items);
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
      await open(page, home(count, 'none', each.story), tactical(true));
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

// 71.3: 이번 달 생일 shows every card in one row; 공식 링크 sits beside it, or under it at full
// width when less than 22rem is left (1440 with 15).
for (const [width, count, beside] of [
  [1920, 15, true],
  [1920, 8, true],
  [1440, 15, false],
  [1440, 8, true],
] as const) {
  test(`71.3 at ${width} with ${count} birthdays every card shows in one row`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await open(page, home(count, 'none'), tactical(true));
    const band = await page.evaluate(() => {
      const box = (element: Element | null) => element?.getBoundingClientRect();
      const cards = [...document.querySelectorAll('.home-birthdays .portrait-list')].map(
        (each) => box(each)?.top,
      );
      const panel = box(document.querySelector('.home-birthdays'));
      const links = box(document.querySelector('.home-links'));
      return {
        rows: new Set(cards).size,
        cards: cards.length,
        beside: Boolean(panel && links && Math.round(links.top) === Math.round(panel.top)),
        hidden: [...document.querySelectorAll('.home-birthdays .portrait-list')].filter((each) => {
          const card = box(each);
          return !card || !panel || card.right > panel.right + 0.5;
        }).length,
      };
    });
    expect(band.cards).toBe(count);
    expect(band.rows).toBe(1);
    expect(band.hidden).toBe(0);
    expect(band.beside).toBe(beside);
  });
}

// 71.4 and 71.5 at every measured width: the form the panel's content width picks, the names whole,
// no sideways scroll, each update line 44px tall, a long title cut on one line with the whole
// title in its title and its link's name.
for (const [width, form] of [
  [1920, 'tiles'],
  // The story panel sits at the 21rem edge here (71.4): Chromium puts the name under the picture,
  // WebKit (a few px wider) beside it. Pinned per engine so a flip in either is still caught.
  [1440, 'rows-under|webkit:rows'],
  [1366, 'rows-under'],
  [1280, 'rows-under'],
  [1000, 'tiles'],
  [390, 'tile'],
  [320, 'tile'],
] as const) {
  test(`71.4 and 71.5 at ${width}: ${form}, a plate per server, update lines one line each`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    await open(page, home(8, 'none'), tactical(true));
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
      engines.find((each) => each.startsWith(`${testInfo.project.name}:`))?.split(':')[1] ?? own;
    expect((await storyForm(page)).form).toBe(expected);
    // Both items the same height (the 16:9 box sets it).
    expect(Math.abs(rows[0] - rows[1])).toBeLessThanOrEqual(1);
    const lines = await page.locator('.home-updates-lines > li').evaluateAll((each) =>
      each.map((line) => {
        const title = line.querySelector('.home-updates-title') as HTMLElement;
        return {
          // The line box without its top rule; one 44px line, not two.
          height: line.clientHeight,
          oneLine:
            title.getClientRects().length === 1 && title.getBoundingClientRect().height <= 44,
        };
      }),
    );
    expect(lines).toHaveLength(6);
    expect(lines.every((line) => line.height === 44 && line.oneLine)).toBe(true);
    const long = KR_NEWS[2].title;
    const link = page.getByRole('link', { name: `${long} (새 탭)` });
    await expect(link).toHaveAttribute('title', long);
    await expect(link).toHaveAttribute('target', '_blank');
    const measured = await measure(page);
    expect(measured.names).toEqual([]);
    expect(measured.sideways).toEqual([]);
  });
}

// 7.3 and 71.5: the head link "전체 보기 ›" and the 공식 링크 links are press targets of 44px under a
// 40rem window and 28px from there, as the 공지 게시판 links, with their text as it was.
for (const [width, least] of [
  [390, 44],
  [1440, 28],
] as const) {
  test(`7.3 at ${width}: 전체 보기 and the 공식 링크 links are at least ${least}px tall`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    await open(page, home(8, 'none'), tactical(true));
    const story = page.getByRole('region', { name: '메인 스토리' });
    const heights = (selector: string) =>
      page
        .locator(selector)
        .evaluateAll((each) => each.map((link) => link.getBoundingClientRect().height));
    const all = await story.getByRole('link', { name: '전체 보기 ›' }).boundingBox();
    expect(all?.height).toBeGreaterThanOrEqual(least);
    // The block padding adds to the press area only: the head row is as tall as with a plain link.
    const head = story
      .locator('.home-panel-head')
      .filter({ has: page.locator('.home-panel-note a') });
    const tall = await head.evaluate((row) => row.getBoundingClientRect().height);
    await page.addStyleTag({
      content: '.home-panel-note a { padding-block: 0; }',
    });
    const plain = await head.evaluate((row) => row.getBoundingClientRect().height);
    expect(Math.abs(tall - plain), `head ${tall} vs plain ${plain}`).toBeLessThanOrEqual(0.5);
    const links = await heights('.home-links a');
    expect(links).toHaveLength(8);
    expect(links.every((height) => height >= least)).toBe(true);
    // 74.2 with no brand file: the mark's text stand-in ("X") keeps the mark's target width,
    // 44px under a 40rem window and 32px from there.
    const words = await page
      .getByRole('link', { name: / X \(새 탭\)$/ })
      .evaluateAll((each) => each.map((link) => link.getBoundingClientRect().width));
    expect(words.length).toBeGreaterThan(0);
    expect(words.every((w) => w >= (width < 640 ? 44 : 32))).toBe(true);
    // The text keeps its size.
    expect(
      await page
        .locator('.home-links a')
        .first()
        .evaluate((link) => getComputedStyle(link).fontSize),
    ).toBe('13px');
  });
}

// 74: the 공식 링크 marks, made-up stand-ins at the owners' file ratios (the X about 2400×2453,
// YouTube's icon with its clear space 43×37). Each mark keeps its ratio at its height (X 20px,
// YouTube 37px), the X follows the theme, and the targets are 44px under a 40rem window, the
// image box from there. Owner names stay on one line and nothing scrolls sideways.
const MARK_X = svg(2400, 2453, '<rect width="2400" height="2453" fill="#000"/>');
const MARK_YT = svg(430, 370, '<rect x="80" y="85" width="270" height="200" fill="#f00"/>');
const MARKS: Home['officialMarks'] = {
  xBlackUrl: '/images/brand/x-black-000000000000.png',
  xWhiteUrl: '/images/brand/x-white-000000000000.svg',
  youtubeUrl: '/images/brand/youtube-000000000000.png',
};

for (const theme of THEMES) {
  for (const [width, least] of [
    [390, 44],
    [1440, 32],
  ] as const) {
    test(`74 at ${width} in ${theme}: the official marks keep their ratio and targets`, async ({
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
      const youtube = panel.getByRole('link', { name: '블루 아카이브 유튜브 (새 탭)' }).first();
      await expect(x.locator('img:visible')).toHaveCount(1);
      await expect(x.locator('img:visible')).toHaveAttribute(
        'src',
        theme === 'dark' ? (MARKS.xWhiteUrl ?? '') : (MARKS.xBlackUrl ?? ''),
      );
      const measured = await panel.evaluate((root) => {
        const shown = (img: HTMLImageElement) => {
          const box = img.getBoundingClientRect();
          return { w: box.width, h: box.height, ratio: img.naturalWidth / img.naturalHeight };
        };
        const marks = [...root.querySelectorAll<HTMLImageElement>('img')]
          .filter((img) => img.getBoundingClientRect().width > 0)
          .map(shown);
        const links = [...root.querySelectorAll('a')].map((a) => a.getBoundingClientRect());
        const names = [...root.querySelectorAll('.home-links-name')].map(
          (name) => name.getBoundingClientRect().height,
        );
        return {
          marks,
          heights: links.map((box) => box.height),
          widths: links.map((box) => box.width),
          names,
          sideways: root.scrollWidth > root.clientWidth + 0.5,
        };
      });
      // Three X marks and two YouTube marks, each at its own ratio.
      expect(measured.marks).toHaveLength(5);
      for (const mark of measured.marks) {
        expect(Math.abs(mark.w / mark.h - mark.ratio)).toBeLessThan(0.02);
        expect([20, 37]).toContain(Math.round(mark.h));
      }
      expect(measured.heights.every((height) => height >= least)).toBe(true);
      expect(measured.widths.every((each) => each >= least)).toBe(true);
      // 13px Bold at line-height 1.6: one line.
      expect(measured.names.every((height) => height < 25)).toBe(true);
      expect(measured.sideways).toBe(false);
      await expect(youtube.locator('img')).toHaveAttribute('src', MARKS.youtubeUrl ?? '');
    });
  }
}
