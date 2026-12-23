import { expect, type Page, test } from '@playwright/test';
import type { ForecastItem, Home } from '../src/api';
import { item, sampleForecast } from '../src/testing/forecastFixtures';
import { applyDarkTheme } from './theme-attribute';

// 업데이트 소식's Korean notice that opens into its items (direction.md 71.6; home update news plan
// 5.1), in Chromium and WebKit: the newest notice with items open until its last start, the 점검
// line and the start groups, no sideways scroll and no name cut at 1920, 1440, 390 and 320, light
// and dark; the native disclosure by keyboard; the 한국 and 일본 blocks together (no stretched gap
// between them). Made-up names, titles and pictures only.

type NewsItem = Home['updateNews']['kr'][number];
type Entry = NewsItem['entries'][number];

const FACE = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#9cc3e6"/></svg>`;
const NO_NAMES: NewsItem['names'] = { students: [], bosses: [], events: [], multiFloorRaids: [] };
const KR = 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=';
const JP = 'https://bluearchive.jp/news/newsJump/';

function plain(title: string, noticeDate: string, sourceUrl: string): NewsItem {
  return { title, noticeDate, sourceUrl, entries: [], names: NO_NAMES, faces: [] };
}

// Like the real notice of 2026-12-21: one 점검, seven items, a four-student pickup, two starts.
const AFTER = { startsAt: '2026-12-22T15:00+09:00', afterMaintenance: true } as const;
const UNTIL = '2027-01-05T10:59+09:00';
const ENTRIES: Entry[] = [
  { kind: 'maintenance', startsAt: '2026-12-22T11:00+09:00', endsAt: '2026-12-22T15:00+09:00' },
  { kind: 'pickup', ...AFTER, endsAt: UNTIL, studentIds: [1], runType: 'first' },
  { kind: 'pickup', ...AFTER, endsAt: UNTIL, studentIds: [2, 3, 4, 5], runType: 'rerun' },
  {
    kind: 'main_story',
    ...AFTER,
    part: 2,
    volume: 'Vol.2 가짜오디세이아 편',
    chapter: 1,
    half: 'second',
    chapterTitle: '가짜 눈동자에 비친 수평선',
  },
  { kind: 'event', ...AFTER, endsAt: UNTIL, eventId: 801, runType: 'rerun' },
  {
    kind: 'time_attack',
    ...AFTER,
    endsAt: '2026-12-29T03:59+09:00',
    dungeonType: 'shooting',
    terrain: 'outdoor',
    armorTypes: ['special'],
  },
  { kind: 'event', startsAt: '2026-12-29T11:00+09:00', eventId: 802, runType: 'permanent' },
  {
    kind: 'grand_assault',
    startsAt: '2026-12-29T11:00+09:00',
    endsAt: UNTIL,
    bossKey: 'fake',
    terrain: 'street',
    armorTypes: ['light', 'special', 'elastic'],
  },
];

// Costume-form names as long as the longest real ones.
const STUDENTS = [
  '가짜카스미(수영복)',
  '가짜모에(수영복)',
  '가짜후부키(수영복)',
  '가짜세이아(수영복)',
  '가짜하스미(수영복)',
];

function news(jp: 'three' | 'none'): Home['updateNews'] {
  return {
    kr: [
      {
        ...plain('12/22(화) 가짜 업데이트 상세 안내', '2026-12-21', `${KR}3`),
        entries: ENTRIES,
        names: {
          students: STUDENTS.map((name, index) => ({ id: index + 1, name })),
          bosses: [{ key: 'fake', name: '가짜시로&가짜쿠로' }],
          events: [
            { id: 801, name: '가짜 여름 하늘의 프로미스' },
            { id: 802, name: '가짜 Say-Bing!' },
          ],
          multiFloorRaids: [],
        },
        faces: STUDENTS.map((_, index) => ({
          id: index + 1,
          imageUrl: index === 4 ? null : `/images/students/icon/${index + 1}.webp`,
        })),
      },
      {
        ...plain('가짜 업데이트 공지', '2026-12-07', `${KR}2`),
        entries: [
          {
            kind: 'main_story',
            startsAt: '2026-12-08T15:00+09:00',
            afterMaintenance: true,
            part: 2,
            volume: 'Vol.2 가짜오디세이아 편',
            chapter: 1,
            half: 'first',
          },
        ],
      },
      plain(
        '(완료) 12/14(월) 가짜 임시점검 예정 안내 (12:30~14:30) (추가)',
        '2026-12-05',
        `${KR}1`,
      ),
    ],
    jp:
      jp === 'none'
        ? []
        : [
            plain('テストメンテナンスのお知らせ（12/9 11:00 - 17:00予定）', '2026-12-08', `${JP}3`),
            plain(
              'テストメンテナンスのお知らせ（11/25 11:00 - 19:00予定）',
              '2026-11-24',
              `${JP}2`,
            ),
            plain('【新規コンテンツ】「テスト試験BETA」について', '2026-11-10', `${JP}1`),
          ],
  };
}

function home(jp: 'three' | 'none' = 'three'): Home {
  return {
    birthdays: [],
    updateNotes: [],
    updateNews: news(jp),
    mainStory: { kr: null, jp: null },
    tacticalChallengeNext: null,
    officialMarks: { xBlackUrl: null, xWhiteUrl: null, youtubeUrl: null },
    campaigns: [],
  };
}

const TACTICAL: ForecastItem[] = [
  item({
    group: 'ongoing',
    kind: 'tactical_challenge',
    startsAt: '2026-11-25T02:00:00Z',
    endsAt: '2026-12-29T19:00:00Z',
    tacticalChallenge: {
      season: 12,
      terrain: 'street',
      mapKey: null,
      mapUrl: null,
      endForecast: false,
    },
  }),
];

/** Before the notice's last start (12월 29일 11:00) by default. */
async function open(page: Page, data: Home, at = '2026-12-16T03:00:00Z'): Promise<void> {
  await page.clock.setFixedTime(new Date(at));
  const forecast = sampleForecast();
  forecast.items.push(...TACTICAL);
  await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: forecast }));
  await page.route('**/api/v1/home', (route) => route.fulfill({ json: data }));
  await page.route('**/images/students/**', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: FACE }),
  );
  await page.goto('/');
  // The first paint waits on GET /home; under a loaded machine it has taken over 5s.
  await expect(page.getByRole('region', { name: '업데이트 소식' })).toBeVisible({
    timeout: 15_000,
  });
  await page.evaluate(() => document.fonts.ready);
}

/** The panels that scroll sideways, the page's sideways scroll, and the names that are cut. */
function measure(page: Page) {
  return page.evaluate(() => {
    const cut = (selector: string) =>
      [...document.querySelectorAll(selector)]
        .filter((each) => each.scrollWidth > each.clientWidth + 0.5)
        .map((each) => each.textContent);
    const korea = document.querySelector('.home-updates-server') as HTMLElement;
    const japan = korea.nextElementSibling as HTMLElement;
    return {
      sideways: [...document.querySelectorAll('.home-panel')]
        .filter((each) => each.scrollWidth > each.clientWidth)
        .map((each) => each.querySelector('h3')?.textContent),
      page: document.documentElement.scrollWidth - window.innerWidth,
      // A row's name may end in "…" (one line, whole in its title; checked below).
      names: cut('.home-note-face, .home-note-sub, .home-note-group h5, .home-note-maint b'),
      // The space between the 한국 block's end and the 일본 block's start when stacked.
      gap: Math.round(japan.getBoundingClientRect().top - korea.getBoundingClientRect().bottom),
      stacked: japan.getBoundingClientRect().top >= korea.getBoundingClientRect().bottom,
      cols: getComputedStyle(korea.parentElement as HTMLElement).rowGap,
    };
  });
}

for (const theme of ['light', 'dark'] as const) {
  for (const width of [1920, 1440, 390, 320]) {
    test(`71.6 at ${width} in ${theme}: the newest notice opens into its items, nothing cut or scrolled`, async ({
      page,
    }) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await page.setViewportSize({ width, height: 900 });
      await open(page, home());
      const korea = page.getByRole('region', { name: /^한국\s?서버$/ });
      const notes = korea.locator('details');
      await expect(notes).toHaveCount(2);
      await expect(notes.nth(0)).toHaveJSProperty('open', true);
      await expect(notes.nth(1)).toHaveJSProperty('open', false);
      // The summary's name is the date, the whole title and the count.
      await expect(notes.nth(0).locator('summary')).toHaveText(
        /12월 21일\s*12\/22\(화\) 가짜 업데이트 상세 안내\s*8개/,
      );
      await expect(notes.nth(0).locator('.home-note-maint')).toHaveText(
        '점검12월 22일 11:00 ~ 15:00',
      );
      await expect(notes.nth(0).locator('.home-note-group h5')).toHaveText([
        '12월 22일 점검 후부터',
        '12월 29일 11:00부터',
      ]);
      await expect(notes.nth(0).locator('.home-note-face')).toHaveText(STUDENTS);
      // The plain notice and the Japanese ones stay 71.5 lines.
      await expect(korea.locator('.home-updates-lines > li:not(.home-note-line) a')).toHaveCount(1);
      await expect(
        page.getByRole('region', { name: /^일본\s?서버$/ }).locator('details'),
      ).toHaveCount(0);
      // Each closed line is 44px tall (the phone target).
      expect(Math.round((await notes.nth(1).locator('summary').boundingBox())?.height ?? 0)).toBe(
        44,
      );

      // Each row is one column inside its kind strip: the top line, the name, the chips and the
      // sub line all start at the row's content edge and span its width; no rule above a row.
      const rows = await notes
        .nth(0)
        .locator('.home-note-row')
        .evaluateAll((each) =>
          each.map((row) => {
            const style = getComputedStyle(row);
            const box = row.getBoundingClientRect();
            const left =
              box.left +
              Number.parseFloat(style.borderLeftWidth) +
              Number.parseFloat(style.paddingLeft);
            const right = box.right - Number.parseFloat(style.paddingRight);
            return {
              top: style.borderTopWidth,
              parts: [...row.children].map((part) => {
                const at = part.getBoundingClientRect();
                return `${part.className}:${Math.round(at.left - left)}:${Math.round(right - at.right)}`;
              }),
            };
          }),
        );
      expect(rows).toHaveLength(7);
      for (const row of rows) {
        expect(row.top).toBe('0px');
        for (const part of row.parts) {
          const [name, left, right] = part.split(':');
          expect(Number(left), part).toBe(0);
          // The top line and the name span the row; chips and the sub line may end short.
          if (name === 'home-note-top') expect(Number(right), part).toBe(0);
        }
      }
      // "공식 공지" is 2xs Bold, 44px tall under a 40rem window and 28px from 40rem.
      const source = notes.nth(0).locator('.home-note-src');
      expect(await source.evaluate((link) => getComputedStyle(link).fontSize)).toBe('12px');
      expect(Math.round((await source.boundingBox())?.height ?? 0)).toBe(width < 640 ? 44 : 28);

      const measured = await measure(page);
      console.log(`MEASURE ${width} ${theme}: ${JSON.stringify(measured)}`);
      expect(measured.sideways).toEqual([]);
      expect(measured.page).toBeLessThanOrEqual(0);
      expect(measured.names).toEqual([]);
    });
  }
}

// A wrapped name is a defect: each name is one line, cut with "…" when it does not fit, and the
// whole name is its title. A 33-character event name and the real-length main story name.
const LONG_EVENT = '가짜 아비도스 대책위원회의 여름 휴가 대작전 ~끝나지 않는 여름~';
for (const width of [390, 320]) {
  test(`71.6 at ${width}: long names stay on one line with the whole name in the title`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const data = home();
    data.updateNews.kr[0].names.events[0].name = LONG_EVENT;
    await open(page, data);
    const names = await page.locator('details[open] .home-note-name').evaluateAll((each) =>
      each.map((name) => ({
        title: name.getAttribute('title'),
        text: name.textContent,
        lines: Math.round(
          name.getBoundingClientRect().height /
            Number.parseFloat(getComputedStyle(name).lineHeight),
        ),
      })),
    );
    expect(names.map((name) => name.text)).toContain(LONG_EVENT);
    for (const name of names) {
      expect(name.lines, name.text ?? '').toBe(1);
      expect(name.title).toBe(name.text);
    }
    expect((await measure(page)).page).toBeLessThanOrEqual(0);
    expect((await measure(page)).sideways).toEqual([]);
  });
}

test('71.6: every notice is closed once the last start has passed, and opens by keyboard', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // 12월 29일 11:00 in Korea: the notice's last start.
  await open(page, home(), '2026-12-29T02:00:00Z');
  const notes = page.getByRole('region', { name: /^한국\s?서버$/ }).locator('details');
  await expect(notes.nth(0)).toHaveJSProperty('open', false);
  await expect(notes.nth(1)).toHaveJSProperty('open', false);
  const summary = notes.nth(0).locator('summary');
  await summary.focus();
  await page.keyboard.press('Enter');
  await expect(notes.nth(0)).toHaveJSProperty('open', true);
  await page.keyboard.press('Space');
  await expect(notes.nth(0)).toHaveJSProperty('open', false);
});

// QA's finding on 71.5: in the right stack the blocks stood apart by the stretched height. They
// stay together now, with the leftover under 일본; the stack still ends with the left column while
// every notice is closed (71.2), and the left column does not stretch while one is open (71.6).
for (const width of [1920, 1440]) {
  for (const jp of ['three', 'none'] as const) {
    test(`71.5 at ${width} with ${jp} Japanese notices: the 한국 and 일본 blocks stay together`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await open(page, home(jp), '2026-12-29T02:00:00Z');
      const measured = await measure(page);
      expect(measured.stacked).toBe(true);
      expect(measured.gap).toBeLessThanOrEqual(Number.parseFloat(measured.cols));
      const bottoms = () =>
        page.evaluate(() => ({
          left: Math.round(
            document.querySelector('.home-left')?.getBoundingClientRect().bottom ?? -1,
          ),
          leftLast: Math.round(
            document.querySelector('.home-left > :last-child')?.getBoundingClientRect().height ??
              -1,
          ),
          right: Math.round(
            document.querySelector('.home-stack')?.getBoundingClientRect().bottom ?? -1,
          ),
        }));
      const closed = await bottoms();
      expect(closed.right).toBe(closed.left);
      // Open: the stack grows past the left column, whose last panel keeps its own height.
      await page
        .getByRole('region', { name: /^한국\s?서버$/ })
        .locator('summary')
        .first()
        .click();
      const opened = await bottoms();
      expect(opened.right).toBeGreaterThan(opened.left);
      expect(opened.leftLast).toBeLessThanOrEqual(closed.leftLast);
    });
  }
}
