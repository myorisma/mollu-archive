import { expect, type Page, test } from '@playwright/test';
import type { ForecastItem, Home } from '../src/api';
import { item, sampleForecast } from '../src/testing/forecastFixtures';
import { expectDatesOneLine } from './dates';
import { applyDarkTheme } from './theme-attribute';

// 업데이트 소식's Korean notice that opens into its items (direction.md 71.6; home update news plan
// 5.1), in Chromium and WebKit: every notice closed on load, its title the outside link and its own
// toggle (user 2026-12-23), the 점검 line and the start groups, no sideways scroll and no name cut
// at 1920, 1440, 390 and 320, light and dark; the toggle by keyboard; the 한국 and 일본 blocks
// together (no stretched gap between them); opening one never moves the left column. Made-up
// names, titles and pictures only.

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
    updateNews: news(jp),
    mainStory: { kr: null, jp: null },
    officialMarks: { xBlackUrl: null, xWhiteUrl: null, youtubeUrl: null },
    campaigns: [],
    openOffers: [],
    openOffersTotal: 0,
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
      const notes = korea.locator('.home-note');
      await expect(notes).toHaveCount(2);
      const toggles = korea.getByRole('button', { name: /항목/ });
      await expect(toggles).toHaveCount(2);
      await expect(toggles.nth(0)).toHaveAttribute('aria-expanded', 'false');
      await toggles.nth(0).click();
      await expect(toggles.nth(0)).toHaveAttribute('aria-expanded', 'true');
      await expect(toggles.nth(1)).toHaveAttribute('aria-expanded', 'false');
      // The head is the date, the whole title and the count.
      await expect(notes.nth(0).locator('.home-note-head')).toHaveText(
        /2026\.12\.21\s*12\/22\(화\) 가짜 업데이트 상세 안내\s*\(새 탭\)\s*8개$/,
      );
      await expect(notes.nth(0).locator('.home-note-maint')).toHaveText(
        '점검2026.12.22 11:00 ~ 15:00',
      );
      await expect(notes.nth(0).locator('.home-note-group h5')).toHaveText([
        '2026.12.22 점검 후부터',
        '2026.12.29 11:00부터',
      ]);
      // Each end writes its year only when it is not its start's (direction.md 102), on one line.
      expect(
        await expectDatesOneLine(
          notes.nth(0).locator('.home-note-maint b, .home-note-group h5, .home-note-until'),
          `note dates ${width} ${theme}`,
        ),
      ).toEqual([
        '2026.12.22 11:00 ~ 15:00',
        '2026.12.22 점검 후부터',
        '~ 2027.01.05',
        '~ 12.29',
        '~ 2027.01.05',
        '~ 2027.01.05',
        '2026.12.29 11:00부터',
        '~ 2027.01.05',
      ]);
      await expect(notes.nth(0).locator('.home-note-face')).toHaveText(STUDENTS);
      // The plain notice and the Japanese ones stay 71.5 lines.
      await expect(korea.locator('.home-updates-lines > li:not(.home-note-line) a')).toHaveCount(1);
      await expect(
        page.getByRole('region', { name: /^일본\s?서버$/ }).locator('.home-note'),
      ).toHaveCount(0);
      // Each closed line is 44px tall, and its toggle a 44px target (the phone target).
      expect(
        Math.round((await notes.nth(1).locator('.home-note-head').boundingBox())?.height ?? 0),
      ).toBe(44);
      const toggleBox = await toggles.nth(1).boundingBox();
      expect(Math.min(toggleBox?.width ?? 0, toggleBox?.height ?? 0)).toBeGreaterThanOrEqual(44);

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
      // No foot link in the body: the title goes to the notice (design 79.3).
      await expect(notes.nth(0).locator('.home-note-body a')).toHaveCount(0);

      const measured = await measure(page);
      console.log(`MEASURE ${width} ${theme}: ${JSON.stringify(measured)}`);
      expect(measured.sideways).toEqual([]);
      expect(measured.page).toBeLessThanOrEqual(0);
      expect(measured.names).toEqual([]);
    });
  }
}

// A 점검 across the new year at 320 and 390 (direction.md 102, design 2026-12-27): each side, the
// day with its time, is one piece; a narrow line breaks only after "~".
for (const width of [320, 390]) {
  test(`102 at ${width}: a 점검 line breaks only after "~"`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const data = home();
    data.updateNews.kr[0].entries[0] = {
      kind: 'maintenance',
      startsAt: '2026-12-31T23:00+09:00',
      endsAt: '2027-01-01T05:00+09:00',
    };
    await open(page, data);
    await page
      .getByRole('region', { name: /^한국\s?서버$/ })
      .getByRole('button')
      .first()
      .click();
    const maint = page.locator('.home-note-body:not([hidden]) .home-note-maint b');
    await expect(maint).toHaveText('2026.12.31 23:00 ~ 2027.01.01 05:00');
    expect(await expectDatesOneLine(maint.locator('.nowrap'), `maint ${width}`)).toEqual([
      '2026.12.31 23:00',
      '2027.01.01 05:00',
    ]);
    expect((await measure(page)).page).toBeLessThanOrEqual(0);
  });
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
    await page
      .getByRole('region', { name: /^한국\s?서버$/ })
      .getByRole('button')
      .first()
      .click();
    const names = await page
      .locator('.home-note-body:not([hidden]) .home-note-name')
      .evaluateAll((each) =>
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

// User 2026-12-23: "드롭다운 기본으로 모두 닫아놔. / 드롭다운 있는 메뉴도 폰트를 누르면 아웃링크로 보내.
// / 아웃링크 마우스 반응이되는 영역은 폰트만".
for (const at of ['2026-12-16T03:00:00Z', '2026-12-29T02:00:00Z']) {
  test(`71.6 at ${at}: every notice is closed, its title goes out in a new tab, its toggle works by keyboard`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, home(), at);
    const korea = page.getByRole('region', { name: /^한국\s?서버$/ });
    const toggles = korea.getByRole('button', { name: /항목/ });
    await expect(toggles).toHaveCount(2);
    for (const toggle of await toggles.all()) {
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    }
    await expect(korea.locator('.home-note-body:not([hidden])')).toHaveCount(0);

    // The title of a notice that opens is the outside link, as on a plain line.
    const title = korea.locator('.home-note').first().getByRole('link').first();
    await expect(title).toHaveAttribute('href', `${KR}3`);
    await expect(title).toHaveAttribute('target', '_blank');
    await expect(title).toHaveAttribute('rel', 'noopener noreferrer');
    await expect(title.locator('svg.external-icon')).toHaveCount(1);

    // The link area is the words only: on every line the link is narrower than its row.
    const spans = await page.locator('.home-updates-lines > li').evaluateAll((lines) =>
      lines.map((line) => {
        const link = line.querySelector('a') as HTMLElement;
        const head = (line.querySelector('.home-note-head') ?? line) as HTMLElement;
        const row = head.getBoundingClientRect();
        const box = link.getBoundingClientRect();
        const time = head.querySelector('time')?.getBoundingClientRect();
        const words = link.querySelector('.home-updates-title') as HTMLElement;
        // Wrapped to two lines (or cut after them): the link then fills its column.
        const cut = words.getBoundingClientRect().height > 30;
        return { link: box.width, free: row.right - (time?.right ?? row.left), cut };
      }),
    );
    expect(spans).toHaveLength(6);
    // A title on two lines fills its column; every other link ends with its words.
    const whole = spans.filter((span) => !span.cut);
    expect(whole.length).toBeGreaterThanOrEqual(1);
    for (const span of whole) expect(span.link).toBeLessThan(span.free - 8);

    // A click on the title opens a new tab and leaves the home where it is.
    await page
      .context()
      .route(`${KR}3`, (route) =>
        route.fulfill({ contentType: 'text/html', body: '<title>notice</title>' }),
      );
    const [tab] = await Promise.all([page.context().waitForEvent('page'), title.click()]);
    await tab.close();
    expect(new URL(page.url()).pathname).toBe('/');
    await expect(toggles.nth(0)).toHaveAttribute('aria-expanded', 'false');

    // Enter and Space on the toggle open and close it.
    await toggles.nth(0).focus();
    await page.keyboard.press('Enter');
    await expect(toggles.nth(0)).toHaveAttribute('aria-expanded', 'true');
    await expect(korea.locator('.home-note-body:not([hidden])')).toHaveCount(1);
    await page.keyboard.press('Space');
    await expect(toggles.nth(0)).toHaveAttribute('aria-expanded', 'false');
    await expect(korea.locator('.home-note-body:not([hidden])')).toHaveCount(0);
  });
}

// User 2026-12-23: "업데이트 소식: 드롭다운을 열면 전술 대회 영역이 아래로 밀려나". Each column is its own
// stack: opening a notice on the right never moves a panel on the left.
for (const width of [1280, 1440, 1920]) {
  test(`71.6 at ${width}: opening a notice leaves 전술 대회 where it is`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, home());
    const place = () =>
      page.evaluate(() => {
        const box = (selector: string) => {
          const at = document.querySelector(selector)?.getBoundingClientRect();
          return at ? { top: at.top + window.scrollY, left: at.left, width: at.width } : null;
        };
        return {
          tactical: box('.home-left > :last-child'),
          battle: box('.home-left > :first-child'),
          stack: box('.home-stack'),
        };
      });
    const closed = await place();
    expect(closed.tactical).not.toBeNull();
    expect(closed.stack).not.toBeNull();
    await page
      .getByRole('region', { name: /^한국\s?서버$/ })
      .getByRole('button')
      .first()
      .click();
    const opened = await place();
    expect(Math.abs((opened.tactical?.top ?? 0) - (closed.tactical?.top ?? 0))).toBeLessThanOrEqual(
      0.5,
    );
    expect(Math.abs((opened.battle?.top ?? 0) - (closed.battle?.top ?? 0))).toBeLessThanOrEqual(
      0.5,
    );
    // Order and widths stay: the left column first and twice as wide (2fr 1fr, 24px apart).
    for (const at of [closed, opened]) {
      expect((at.stack?.left ?? 0) > (at.tactical?.left ?? 0)).toBe(true);
      const left = at.tactical?.width ?? 0;
      const right = at.stack?.width ?? 0;
      expect(Math.abs(left - 2 * right)).toBeLessThanOrEqual(1);
    }
  });
}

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
        .getByRole('button')
        .first()
        .click();
      const opened = await bottoms();
      expect(opened.right).toBeGreaterThan(opened.left);
      expect(opened.leftLast).toBeLessThanOrEqual(closed.leftLast);
    });
  }
}

// User 2027-01-02 ("홈에서 소식열면 영역이 벌어지면서 공백이 생겨", then "생일을 왼쪽 칸 바로 아래에
// 붙이기"; design 79.6 from 2027-01-02): side by side, 이번 달 생일 sits 24px under the left column and
// 공식 링크 24px under 업데이트 소식. A notice opening grows the right stack only: every left panel,
// 생일 included, keeps its top and height, and 공식 링크 follows the stack. With every notice closed
// both start on one line, equally high, as before; closing again puts everything back. In one column
// the order stays the left column, the stack, 이번 달 생일, 공식 링크.
const BIRTHDAYS: Home['birthdays'] = Array.from({ length: 8 }, (_, index) => ({
  id: 20001 + index,
  name: `가짜학생${index + 1}`,
  month: 12,
  day: index + 10,
  collectionUrl: `/images/students/collection/${20001 + index}.webp`,
  imageUrl: `/images/students/icon/${20001 + index}.webp`,
}));

/** The tops and heights of the home panels, the page scroll added. */
function panels(page: Page) {
  return page.evaluate(() => {
    const box = (element: Element | null) => {
      const at = element?.getBoundingClientRect() as DOMRect;
      return {
        top: Math.round((at.top + window.scrollY) * 10) / 10,
        bottom: Math.round((at.bottom + window.scrollY) * 10) / 10,
        height: Math.round(at.height * 10) / 10,
        left: Math.round(at.left * 10) / 10,
      };
    };
    const one = (selector: string) => box(document.querySelector(selector));
    return {
      leftPanels: [...document.querySelectorAll('.home-left .home-panel, .home-birthdays')].map(
        (each) => `${each.className.split(' ').at(-1)} ${JSON.stringify(box(each))}`,
      ),
      left: one('.home-left'),
      stack: one('.home-stack'),
      updates: one('.home-updates'),
      birthdays: one('.home-birthdays'),
      links: one('.home-links'),
    };
  });
}

/** The viewport width whose home content (the grid) is [content] px wide, read at 1440. */
async function viewportFor(page: Page, content: number): Promise<number> {
  const grid = await page
    .locator('.home-grid')
    .evaluate((element) => element.getBoundingClientRect().width);
  return Math.round(1440 - grid + content);
}

const near = (a: number, b: number, what: string) =>
  expect(Math.abs(a - b), `${what}: ${a} vs ${b}`).toBeLessThanOrEqual(0.5);

for (const [width, theme] of [
  [1280, 'light'],
  ['content 1300', 'light'],
  [1440, 'light'],
  [1440, 'dark'],
  [1920, 'light'],
  [1920, 'dark'],
  [2560, 'light'],
] as const) {
  for (const [notice, index] of [
    ['the newest notice', 0],
    ['a one-item notice', 1],
  ] as const) {
    test(`79.6 at ${width} in ${theme}: opening ${notice} moves nothing on the left, 생일 included`, async ({
      page,
    }) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await page.setViewportSize({ width: 1440, height: 900 });
      await open(page, { ...home(), birthdays: BIRTHDAYS });
      if (typeof width === 'number') await page.setViewportSize({ width, height: 900 });
      else {
        await page.setViewportSize({ width: await viewportFor(page, 1300), height: 900 });
        await expect
          .poll(() =>
            page.locator('.home-grid').evaluate((grid) => grid.getBoundingClientRect().width),
          )
          .toBe(1300);
      }
      await page.evaluate(() => new Promise(requestAnimationFrame));
      const closed = await panels(page);
      near(closed.birthdays.top, closed.links.top, 'closed: 생일 and 링크 on one line');
      near(closed.birthdays.height, closed.links.height, 'closed: equally high');
      near(closed.birthdays.top - closed.left.bottom, 24, 'closed: 생일 under the left column');
      near(closed.links.top - closed.stack.bottom, 24, 'closed: 링크 under the stack');
      near(closed.left.bottom, closed.stack.bottom, 'closed: the columns end together');
      const toggle = page
        .getByRole('region', { name: /^한국\s?서버$/ })
        .locator('.home-note-toggle')
        .nth(index);
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      const opened = await panels(page);
      expect(opened.leftPanels, 'open: the left panels and 생일 keep their places').toEqual(
        closed.leftPanels,
      );
      if (index === 1) {
        // The one-item notice fits in the room the stack had under 일본 (review of PR 694): nothing
        // moves, 공식 링크 included.
        near(opened.stack.bottom, closed.stack.bottom, 'open: the stack keeps its end');
        near(opened.links.top, closed.links.top, 'open: 링크 stays');
      } else {
        expect(opened.stack.bottom, 'open: the stack grew').toBeGreaterThan(closed.stack.bottom);
      }
      near(opened.links.top - opened.updates.bottom, 24, 'open: 링크 right under 업데이트 소식');
      near(opened.links.height, closed.links.height, 'open: 링크 keeps its height');
      expect(opened.links.left).toBeGreaterThan(opened.birthdays.left);
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(await panels(page), 'closed again').toEqual(closed);
    });
  }
}

for (const width of [390, 1024]) {
  test(`79.6 at ${width}: one column keeps the order left column, stack, 생일, 링크`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, { ...home(), birthdays: BIRTHDAYS });
    for (const state of ['closed', 'open']) {
      if (state === 'open') await page.locator('.home-note-toggle').first().click();
      const at = await panels(page);
      near(at.stack.top - at.left.bottom, 24, `${state}: stack under the left column`);
      near(at.birthdays.top - at.stack.bottom, 24, `${state}: 생일 under the stack`);
      near(at.links.top - at.birthdays.bottom, 24, `${state}: 링크 under 생일`);
    }
    // The tab order follows: every 생일 link comes after the stack's and before 공식 링크's.
    const order = await page.evaluate(() => {
      const all = [...document.querySelectorAll('main a, main button')];
      const last = (selector: string) =>
        Math.max(...[...document.querySelectorAll(selector)].map((each) => all.indexOf(each)));
      const first = (selector: string) =>
        Math.min(...[...document.querySelectorAll(selector)].map((each) => all.indexOf(each)));
      return {
        stackLast: last('.home-stack a, .home-stack button'),
        birthdaysFirst: first('.home-birthdays a'),
        birthdaysLast: last('.home-birthdays a'),
        linksFirst: first('.home-links a'),
      };
    });
    expect(order.birthdaysFirst).toBeGreaterThan(order.stackLast);
    expect(order.linksFirst).toBeGreaterThan(order.birthdaysLast);
  });
}

// 79.6 from 2027-01-02: side by side the reading order follows the columns as seen (전투 콘텐츠, 전술
// 대회, 생일, then the stack down to 공식 링크); with no 생일 panel 공식 링크 still ends the stack.
test('79.6 at 1440: the reading order follows the columns, 생일 before the stack', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { ...home(), birthdays: BIRTHDAYS });
  const order = await page.evaluate(() => {
    const all = [...document.querySelectorAll('main a, main button')];
    const at = (selector: string) =>
      [...document.querySelectorAll(selector)].map((each) => all.indexOf(each));
    return {
      left: Math.max(...at('.home-left a, .home-left button')),
      birthdays: at('.home-birthdays a'),
      stack: Math.min(...at('.home-stack a, .home-stack button')),
      links: Math.min(...at('.home-links a')),
    };
  });
  expect(Math.min(...order.birthdays)).toBeGreaterThan(order.left);
  expect(Math.max(...order.birthdays)).toBeLessThan(order.stack);
  expect(order.links).toBeGreaterThan(order.stack);
});

// 이번 달 생일 is drawn in its other place when the width crosses 60rem (79.6): a 생일 link with the
// keyboard focus keeps it there, as the other panels' links and toggles do.
test('79.6: a focused 생일 link keeps the focus when the width crosses 60rem', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, { ...home(), birthdays: BIRTHDAYS });
  const third = page.locator('.home-birthdays a').nth(2);
  await third.focus();
  const name = await third.textContent();
  for (const width of [900, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator('.home-birthdays a').nth(2)).toBeFocused();
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe(name);
  }
});

for (const width of [1440, 1920]) {
  test(`79.6 at ${width} with no 생일: 공식 링크 ends the stack, closed and open`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, home());
    const closed = await page.evaluate(() => {
      const box = (selector: string) =>
        document.querySelector(selector)?.getBoundingClientRect() as DOMRect;
      return { left: box('.home-left'), stack: box('.home-stack'), links: box('.home-links') };
    });
    expect(closed.links.left).toBeGreaterThan(closed.left.right);
    near(closed.links.top - closed.stack.bottom, 24, 'closed: 링크 under the stack');
    near(closed.left.bottom, closed.stack.bottom, 'closed: the columns end together');
    await page.locator('.home-note-toggle').first().click();
    const opened = await page.evaluate(() => {
      const box = (selector: string) =>
        document.querySelector(selector)?.getBoundingClientRect() as DOMRect;
      return { left: box('.home-left'), stack: box('.home-stack'), links: box('.home-links') };
    });
    near(opened.links.top - opened.stack.bottom, 24, 'open: 링크 under the stack');
    near(opened.left.height, closed.left.height, 'open: the left column keeps its height');
  });
}
