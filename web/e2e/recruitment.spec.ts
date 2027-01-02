import zlib from 'node:zlib';
import { expect, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { expectDatesOneLine } from './dates';
import { expectFits } from './editor';
import { firstMarkClearance } from './first-mark';
import { applyDarkTheme } from './theme-attribute';

// 내 모집 기록 in the browser (direction.md 63): the list, the form, a save, a delete, and a guest.
// Made-up data only, served in place of the API; the pictures are a made-up 1×1 picture.

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
});

test.afterEach(async () => {
  await setSignupOpen(false);
  await resetAccounts();
});

// The longest real names: the longest Korean event name in our data (63.0) and a long student name.
const LONG_EVENT = 'Code: BOX 밀레니엄에 다가오는 그림자 ~한 가지의 물음과 두 가지 대답~';
const LONG_STUDENT = '세리나(크리스마스)';
const ART = '/e2e-made-up/art.png';
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

const student = (id: number, name: string) => ({
  id,
  name,
  aliases: [],
  attackType: 'explosion',
  defenseType: 'light',
  exTags: [],
  hasUniqueItem: true,
  releasedGlobal: true,
  releasedJp: true,
  role: 'striker',
  tacticRole: 'dealer',
  starGrade: 3,
  imageUrl: ART,
});

const PERIOD = { startsAt: '2026-12-08T02:00:00Z', endsAt: '2026-12-22T01:59:00Z' };

const banner = (id: number, name: string, over: Record<string, unknown> = {}) => ({
  id,
  periodId: 10,
  type: 'pickup',
  rerun: false,
  stackScope: 'regular',
  ...PERIOD,
  pickups: [{ id: 90_000 + id, name, collectionUrl: ART }],
  recorded: true,
  event: { id: 5, name: LONG_EVENT, bannerUrl: ART },
  pickupPictureUrl: null as string | null,
  ...over,
});

const record = (b: ReturnType<typeof banner>, over: Record<string, unknown> = {}) => ({
  banner: b,
  createdAt: '2026-12-16T03:00:00Z',
  updatedAt: '2026-12-16T03:00:00Z',
  pulls: 70,
  gemPulls: 50,
  ticketPulls: 10,
  freePulls: 10,
  star3Count: 1,
  studentsUnnamed: false,
  startStack: 37,
  startStackTyped: false,
  endStack: 7,
  halfFailures: 0,
  derivedHalfFailures: 0,
  pityMode: 'auto',
  manualReason: null,
  ownChoice: false,
  memo: '메모',
  students: [
    {
      studentId: b.pickups[0].id,
      kind: 'pickup',
      pityTag: 'half',
      tagSource: 'auto',
      isNew: false,
    },
  ],
  warnings: [],
  ...over,
});

const LONG = banner(1, LONG_STUDENT);
const PLAIN = banner(2, '학생둘', {
  event: { id: 6, name: '그림 없는 이벤트' },
  type: 'special_pickup',
  stackScope: 'special',
});
const FRESH = banner(3, '학생셋', { recorded: false, event: null });

type Sent = { method: string; url: string; body: unknown };

const GACHA = { pickup: '/e2e-made-up/gacha-pickup.svg', new: '/e2e-made-up/gacha-new.svg' };
const PICKUP_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="201" height="78"><rect x="4" y="10" width="193" height="58" rx="8" fill="#f25c8a"/></svg>';
const NEW_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="110" height="48"><rect x="2" y="4" width="106" height="40" rx="6" fill="#ffd23a"/></svg>';

/** Made-up stand-ins for the Pick Up! and New pictures, at the pictures' ratios. */
async function serveGacha(page: Page): Promise<void> {
  await page.route('**/api/v1/icons', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.gacha = { pickup: GACHA.pickup, new: GACHA.new };
    await route.fulfill({ response, json: body });
  });
  await page.route('**/e2e-made-up/gacha-*', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: route.request().url().includes('pickup') ? PICKUP_SVG : NEW_SVG,
    }),
  );
}

/** Serves the made-up API and keeps every write. */
async function serve(
  page: Page,
  {
    empty = false,
    stats = {} as Record<string, unknown>,
    more = [] as ReturnType<typeof student>[],
    owned = [] as number[],
    records = null as unknown[] | null,
    gacha = false,
    older = [] as unknown[],
  } = {},
): Promise<Sent[]> {
  const sent: Sent[] = [];
  const students = [
    ...[LONG, PLAIN, FRESH].map((b) => student(b.pickups[0].id, b.pickups[0].name)),
    ...more,
  ];
  await page.route(`**${ART}`, (route) => route.fulfill({ contentType: 'image/png', body: PIXEL }));
  if (gacha) await serveGacha(page);
  await page.route('**/api/v1/students', (route) =>
    route.fulfill({ json: { students, anyReleasedOn: false } }),
  );
  await page.route('**/api/v1/me/students', (route) =>
    route.fulfill({
      json: {
        students: owned.map((studentId) => ({
          studentId,
          spec: { star: 3 },
          recruitedOn: '2026-12-01',
          updatedAt: '2026-12-01T00:00:00Z',
        })),
      },
    }),
  );
  await page.route('**/api/v1/me/recruitment', (route) =>
    route.fulfill({
      json: {
        periods: empty
          ? []
          : [
              {
                id: 10,
                ...PERIOD,
                pulls: 140,
                mileageTickets: 2,
                // 140 pulls, 20 other tickets, 20 free: the tickets at 70 and 130 cover 20 (plan 5.3).
                gems: {
                  carriedIn: 0,
                  carriedOut: 0,
                  freePulls: 20,
                  gems: 9600,
                  leftTickets: 0,
                  mileageEarned: 2,
                  otherTicketPulls: 20,
                  override: null,
                  overrideMismatch: false,
                  paidBelowZero: false,
                  paidPulls: 80,
                  ticketsUsed: 2,
                },
                records: records ?? [
                  record(LONG),
                  record(PLAIN, { students: [], star3Count: 0, startStack: 7, endStack: 77 }),
                ],
              },
              ...older,
            ],
        pityAuto: true,
        addNewStudents: 'ask',
        stacks: empty
          ? { regular: null, special: null }
          : { regular: { bannerId: 1, endStack: 7 }, special: { bannerId: 2, endStack: 77 } },
        stats: {
          records: 2,
          ceilings: 0,
          halfSuccesses: 1,
          halfFailures: 0,
          gemPulls: 100,
          ticketPulls: 20,
          freePulls: 20,
          gemsSpent: 12000,
          mileageTickets: 2,
          general: { pulls: 140, star3: 1, pickups: 1, namedPulls: 140, exchanges: 0 },
          fes: { pulls: 0, star3: 0, pickups: 0, namedPulls: 0, exchanges: 0 },
          ...stats,
        },
      },
    }),
  );
  await page.route('**/api/v1/me/recruitment/settings', (route) => {
    const request = route.request();
    sent.push({ method: request.method(), url: request.url(), body: request.postDataJSON() });
    return route.fulfill({ json: request.postDataJSON() });
  });
  await page.route('**/api/v1/me/recruitment/banners*', (route) =>
    route.fulfill({
      json: { hasMore: false, periods: [{ id: 10, ...PERIOD, banners: [LONG, PLAIN, FRESH] }] },
    }),
  );
  await page.route('**/api/v1/me/recruitment/records/*', async (route) => {
    const request = route.request();
    const id = Number(request.url().split('/').pop());
    const b = [LONG, PLAIN, FRESH].find((each) => each.id === id) ?? FRESH;
    const answer = {
      banner: b,
      record: b === FRESH ? null : record(b),
      prefill: { value: 7, fromBannerId: 1 },
    };
    if (request.method() === 'GET') return route.fulfill({ json: answer });
    sent.push({ method: request.method(), url: request.url(), body: request.postDataJSON() });
    if (request.method() === 'DELETE') return route.fulfill({ status: 204 });
    return route.fulfill({ json: answer });
  });
  return sent;
}

/**
 * A cut event name ends in "…" (63.0): every name and line wider than its box draws the ellipsis,
 * which only a block box with nowrap, hidden overflow and text-overflow does (a flex box cuts bare).
 * Returns how many were cut, so a caller can make sure the check saw some.
 */
async function expectEllipsis(page: Page, what: string): Promise<number> {
  const cut = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.rr-event-line, .rr-event-name')]
      .filter((element) => element.scrollWidth > element.clientWidth)
      .map((element) => {
        const style = getComputedStyle(element);
        const drawn =
          ['block', 'inline-block'].includes(style.display) &&
          style.textOverflow === 'ellipsis' &&
          style.whiteSpace === 'nowrap' &&
          style.overflowX === 'hidden';
        return { text: element.textContent, drawn };
      }),
  );
  expect
    .soft(
      cut.filter((each) => !each.drawn),
      `${what}: cut with …`,
    )
    .toEqual([]);
  return cut.length;
}

/** No line of the banner's meta ends in a lone "·" (63.5 "chosen banner"). */
async function expectNoTrailingDot(page: Page, what: string): Promise<void> {
  const ends = await page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLElement>(
        '.rr-pick-meta, .rr-card-meta, .rr-pulls, .rr-period-head',
      ),
    ].flatMap((meta) => {
      // The text of each drawn line: the words grouped by their top.
      const lines = new Map<number, string>();
      const walk = document.createTreeWalker(meta, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      while (walk.nextNode()) {
        const text = walk.currentNode.textContent ?? '';
        for (let at = 0; at < text.length; at++) {
          range.setStart(walk.currentNode, at);
          range.setEnd(walk.currentNode, at + 1);
          const box = range.getClientRects()[0];
          if (!box) continue;
          const top = Math.round(box.top);
          lines.set(top, (lines.get(top) ?? '') + text[at]);
        }
      }
      return [...lines.values()].map((line) => line.trim()).filter((line) => line.endsWith('·'));
    }),
  );
  expect.soft(ends, `${what}: no line ends in ·`).toEqual([]);
}

/** The names and event lines stay one line, inside their box (direction.md 53, 63.0). */
async function expectOneLine(page: Page, what: string): Promise<void> {
  const broken = await page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLElement>(
        '.rr-name, .rr-pick-name, .rr-event-line, .rr-event-name, .rr-stars .portrait-base, .rr-stars .portrait-costume',
      ),
    ]
      .filter((element) => {
        const line = Number.parseFloat(getComputedStyle(element).lineHeight) || 24;
        return (
          element.getBoundingClientRect().height > line * 1.5 ||
          element.scrollHeight > element.clientHeight + 1
        );
      })
      .map((element) => element.textContent),
  );
  expect.soft(broken, `${what}: one line`).toEqual([]);
}

test('a guest who opens it goes home with the login notice', async ({ page }) => {
  await page.goto('/me/recruitment');
  await expect(page.getByText('로그인하면 볼 수 있는 페이지예요')).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test('the list shows the stacks, 통계, the settings strip and the cards, names on one line from 320 to 1920', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  const sent = await serve(page);
  await page.goto('/me/recruitment');
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1, name: '내 모집 기록' })).toBeVisible();
  await expect(main.getByRole('img', { name: '통상 스택 7/200' })).toBeVisible();
  await expect(main.getByRole('img', { name: '한정 스택 77/200' })).toBeVisible();
  await expect(main.getByText('기록한 모집 140회 · 청휘석 9,600개')).toBeVisible();
  const card = main.getByRole('article', { name: LONG_STUDENT });
  await expect(card.getByText('반천장 성공')).toBeVisible();
  // The records sit under their event's head (63.4 rework); an event without its picture is the name.
  const heads = main.locator('.rr-event-head');
  await expect(heads).toHaveText([LONG_EVENT, '그림 없는 이벤트']);
  await expect(heads.first().locator('.rr-event-art')).toBeVisible();
  await expect(heads.nth(1).locator('.rr-event-art')).toHaveCount(0);

  for (const width of [320, 390, 768, 1024, 1280, 1440, 1920]) {
    await expectFits(page, width, `list ${width}`);
    await expectOneLine(page, `list ${width}`);
    await expectNoTrailingDot(page, `list ${width}`);
    // Each date with its year, on one line (direction.md 102).
    for (const date of await expectDatesOneLine(
      main.locator('.rr-period-days, .rr-card-meta > span:last-child'),
      `list ${width} dates`,
    ))
      expect.soft(date).toMatch(/^\d{4}\.\d{2}\.\d{2}( ~ (\d{4}\.)?\d{2}\.\d{2}| 기록)$/);
    // The page title keeps one line; 기록하기 drops below it instead (QA 12-23: two lines at 320 on Chromium).
    const titleLines = await main.getByRole('heading', { level: 1 }).evaluate((h) => {
      const range = document.createRange();
      range.selectNodeContents(h);
      return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
    });
    expect.soft(titleLines, `list ${width}: the title on one line`).toBe(1);
    // From 64rem of content the stacks are a side column on the right (63.3).
    const side = await main.locator('.rr-stacks').boundingBox();
    const records = await main.locator('.rr-records').boundingBox();
    expect
      .soft(side && records && side.x > records.x, `list ${width}: the side column`)
      .toBe(width >= 1440);
    // One column: the stacks, the records, then 통계 (63.3).
    const tops = await Promise.all(
      ['.rr-stacks', '.rr-records', '.rr-stats'].map(
        async (part) => (await main.locator(part).boundingBox())?.y ?? -1,
      ),
    );
    // From 40rem to under 64rem of content, 모집 스택 and 통계 share the first row, half each, as
    // one surface (63.3); the records follow.
    const content = await main.locator('.rr-page').evaluate((page) => page.clientWidth / 16);
    // The settings strip right under the records head (63.7a): both on one line from 40rem of the
    // records column, a line each under it; each name and its segments on one line.
    const strip = await main.getByRole('group', { name: '기록 설정' }).evaluate((group) => {
      const top = (el: Element | null) => Math.round(el?.getBoundingClientRect().top ?? -1);
      const settings = [...group.querySelectorAll('.rr-strip-setting')];
      return {
        afterHead: group.previousElementSibling?.className,
        column: (group.closest('.rr-records') as HTMLElement).clientWidth / 16,
        lines: new Set(settings.map((each) => top(each))).size,
        names: [...group.querySelectorAll('.rr-strip-name, .segment')].every(
          (each) => each.getClientRects().length === 1,
        ),
      };
    });
    expect.soft(strip.afterHead, `list ${width}: the strip under the head`).toBe('rr-records-head');
    expect.soft(strip.lines, `list ${width}: the strip's lines`).toBe(strip.column >= 40 ? 1 : 2);
    expect.soft(strip.names, `list ${width}: the strip's words on one line`).toBe(true);
    // The head's banner (63.0): 192×90, 256×120 from 100rem of content, 128×60 under 30rem.
    const art = await heads.first().locator('.rr-event-art').boundingBox();
    expect
      .soft(art && [Math.round(art.width), Math.round(art.height)], `list ${width}: the banner`)
      .toEqual(content >= 100 ? [256, 120] : content < 30 ? [128, 60] : [192, 90]);
    if (content >= 40 && content < 64) {
      const [stack, stats] = await Promise.all(
        ['.rr-stacks', '.rr-stats'].map(async (part) => await main.locator(part).boundingBox()),
      );
      const at = `list ${width} (content ${content}rem): the half row`;
      expect.soft(stack && stats && Math.abs(stack.y - stats.y), `${at}, one row`).toBeLessThan(1);
      expect
        .soft(stack && stats && Math.abs(stack.height - stats.height), `${at}, one height`)
        .toBeLessThan(1);
      expect
        .soft(stack && stats && Math.abs(stack.width - stats.width), `${at}, halves`)
        .toBeLessThan(2);
      expect
        .soft(stack && stats && Math.abs(stack.x + stack.width - stats.x), `${at}, joined`)
        .toBeLessThan(1);
      expect.soft(tops[1], `${at}, the records under it`).toBeGreaterThan(tops[2]);
    } else if (width < 1440) {
      expect.soft(tops, `list ${width}: the order`).toEqual([...tops].sort((a, b) => a - b));
    }
  }
  // Wide: the event name whole; narrow: cut with "…".
  const band = heads.first().locator('.rr-event-name');
  await page.setViewportSize({ width: 1920, height: 900 });
  expect(await band.evaluate((tab) => tab.scrollWidth <= tab.clientWidth)).toBe(true);
  await page.setViewportSize({ width: 390, height: 900 });
  expect(await band.evaluate((tab) => tab.scrollWidth > tab.clientWidth)).toBe(true);
  expect(await expectEllipsis(page, 'list 390')).toBeGreaterThan(0);
  await expect(heads.first()).toHaveAttribute('title', LONG_EVENT);

  const stats = main.getByRole('region', { name: '통계' });
  await expect(stats.getByRole('region', { name: '일반 확률' })).toContainText('0.71%');
  await expect(stats.locator('.rr-stat-results > div').first()).toHaveText('반천장 성공1회');
  // The results start at the surface's text edge, like the summary box above them.
  const resultStart = (await stats.locator('.rr-stat-results').boundingBox())?.x;
  const sumStart = (await stats.locator('.rr-stat-sum').boundingBox())?.x;
  expect(resultStart).toBe(sumStart);
  // The setting saves on change (63.7).
  await main
    .getByRole('group', { name: '천장 결과 자동 계산' })
    .getByRole('button', { name: '끔' })
    .click();
  await expect.poll(() => sent.map((each) => each.method)).toEqual(['PUT']);
  expect(sent[0].body).toEqual({ pityAuto: false });

  await main.getByRole('textbox', { name: '학생·이벤트 이름 찾기' }).fill('학생둘');
  await expect(main.getByRole('article')).toHaveCount(1);
});

test('a two-pickup card title is cut with … on a phone, and nothing scrolls sideways', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  const pickups = [
    { id: 90_901, name: '긴이름시험학생(크리스마스)', collectionUrl: ART },
    { id: 90_902, name: '아주긴이름시험학생(수영복)', collectionUrl: ART },
  ];
  await serve(page, {
    more: pickups.map((each) => student(each.id, each.name)),
    records: [record(banner(9, '', { pickups }))],
  });
  await page.goto('/me/recruitment');
  const name = pickups.map((each) => each.name).join(' & ');
  const card = page.getByRole('main').getByRole('article', { name });
  const title = card.getByRole('heading', { name });
  await expect(title).toBeVisible();
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => document.fonts.ready);
    // Not scrollWidth - clientWidth on the page: Chromium's scrollbar gutter hides up to 15px.
    const sideways = await page.evaluate(() => {
      window.scrollTo(9999, window.scrollY);
      const x = window.scrollX;
      window.scrollTo(0, window.scrollY);
      return x;
    });
    expect.soft(sideways, `${width}: no sideways scroll`).toBe(0);
    const over = await card.evaluate((element) => element.scrollWidth - element.clientWidth);
    expect.soft(over, `${width}: the card holds its content`).toBe(0);
    await expect.soft(title).toHaveCSS('white-space', 'nowrap');
    await expect.soft(title).toHaveCSS('text-overflow', 'ellipsis');
    const cut = await title.evaluate((element) => element.scrollWidth > element.clientWidth);
    expect.soft(cut, `${width}: the long name is cut`).toBe(true);
    await expectOneLine(page, `${width}`);
  }
});

test('an empty list offers 첫 기록하기', async ({ page }) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page, { empty: true });
  await page.goto('/me/recruitment');
  await expect(page.getByText('아직 모집 기록이 없어요.')).toBeVisible();
  // The settings strip stays over the empty surface, in the records column (63.7a).
  await page.setViewportSize({ width: 1440, height: 900 });
  const strip = page.getByRole('group', { name: '기록 설정' });
  await expect(strip).toBeVisible();
  const [stripBox, emptyBox] = await Promise.all([
    strip.boundingBox(),
    page.locator('.rr-empty').boundingBox(),
  ]);
  expect(stripBox && emptyBox && stripBox.y + stripBox.height < emptyBox.y).toBe(true);
  expect(stripBox && emptyBox && Math.round(stripBox.x - emptyBox.x)).toBe(0);
  await page.getByRole('link', { name: '첫 기록하기' }).click();
  await expect(page).toHaveURL(/\/me\/recruitment\/new$/);
  await expect(page.getByRole('heading', { level: 1, name: '모집 기록하기' })).toBeVisible();
});

test('a new record: pick a banner, type the pulls, save, back on the list', async ({ page }) => {
  test.setTimeout(120_000);
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  const sent = await serve(page);
  await page.goto('/me/recruitment/new');
  const main = page.getByRole('main');
  await expect(main.getByRole('radio')).toHaveCount(3);
  for (const width of [320, 390, 1440]) {
    await expectFits(page, width, `picker ${width}`);
    await expectOneLine(page, `picker ${width}`);
    await expectNoTrailingDot(page, `picker ${width}`);
  }
  await page.setViewportSize({ width: 390, height: 900 });
  expect(await expectEllipsis(page, 'picker 390')).toBeGreaterThan(0);
  // The arrow keys move along the list; they pick nothing (63.5).
  await main.getByRole('radio').first().focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(main.getByRole('radio')).toHaveCount(3);
  await expect(page).toHaveURL(/\/me\/recruitment\/new$/);
  await main.locator('.rr-pick-row').filter({ hasText: '학생셋' }).click();
  await expect(main.getByRole('textbox', { name: '시작 스택' })).toHaveValue('7');
  await main.getByRole('textbox', { name: '모집' }).fill('30');
  // The period's 청휘석 as typed, with the two saved records' 140: 170 pulls, the 170 ticket left.
  await expect(main.getByRole('region', { name: '모집 횟수' })).toContainText(
    '이번 기간 쓴 청휘석 12,000개 · 남은 티켓 1장',
  );
  await main.getByRole('textbox', { name: /^끝 스택/ }).fill('37');
  await main.getByRole('button', { name: '저장' }).click();
  await expect(page).toHaveURL(/\/me\/recruitment$/);
  await expect(page.getByText('기록을 저장했습니다.').first()).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0].method).toBe('PUT');
  expect(sent[0].url).toMatch(/\/records\/3$/);
  expect(sent[0].body).toMatchObject({
    pulls: 30,
    gemPulls: 30,
    startStack: 7,
    endStack: 37,
    students: [],
  });
});

test('an existing record opens from its card, edits at every width, and deletes after one question', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  const sent = await serve(page);
  await page.goto('/me/recruitment');
  await page.getByRole('link', { name: `${LONG_STUDENT} 기록 편집` }).click();
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1, name: '모집 기록 고치기' })).toBeVisible();
  await expect(main.getByRole('textbox', { name: '모집' })).toHaveValue('70');
  for (const width of [320, 390, 1280, 1920]) {
    await expectFits(page, width, `form ${width}`);
    await expectOneLine(page, `form ${width}`);
    await expectNoTrailingDot(page, `form ${width}`);
    // The chosen row and the summary both cut the long event name at the phone widths.
    if (width < 1280) expect(await expectEllipsis(page, `form ${width}`)).toBeGreaterThanOrEqual(2);
    // 취소 and 저장 share one row (63.5; 삭제 is at the page end from 94.4).
    const tops = await page
      .locator('.rr-actions > *')
      .evaluateAll(
        (all) => new Set(all.map((each) => Math.round(each.getBoundingClientRect().top))).size,
      );
    expect.soft(tops, `form ${width}: the actions on one row`).toBe(1);
  }
  await main.getByRole('button', { name: '이 기록 삭제' }).click();
  const dialog = page.getByRole('dialog', { name: '기록 삭제' });
  await dialog.getByRole('button', { name: '삭제' }).click();
  await expect(page).toHaveURL(/\/me\/recruitment$/);
  await expect(page.getByText('기록을 삭제했습니다.').first()).toBeVisible();
  expect(sent.map((each) => each.method)).toEqual(['DELETE']);
});

test('the reopened picker takes the focus and gives it back to 바꾸기 (WAI-ARIA)', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page);
  await page.goto('/me/recruitment/1');
  const banner = page.getByRole('main').getByRole('region', { name: '배너' });
  const change = banner.getByRole('button', { name: '바꾸기' });
  await change.click();
  // Open too: the picker took the button's place, its list takes the focus.
  await expect(banner.getByRole('radiogroup', { name: '배너' })).toBeFocused();
  await banner.getByRole('button', { name: '취소' }).click();
  await expect(change).toBeFocused();
  // A pick closes it too: the same place.
  await change.click();
  await banner.locator('.rr-pick-row').filter({ hasText: '학생셋' }).click();
  await expect(change).toBeFocused();
});

test('a saved record moves to another banner on 저장; another recorded banner is off (63.5, plan 4.4)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const sent = await serve(page);
    await page.goto('/me/recruitment/1');
    const main = page.getByRole('main');
    await expect(main.getByRole('textbox', { name: '모집' })).toHaveValue('70');
    await main
      .getByRole('region', { name: '배너' })
      .getByRole('button', { name: '바꾸기' })
      .click();
    // The picker opens on the saved banner; the other recorded one is off, dashed, with no fill.
    await expect(main.getByRole('radio', { checked: true })).toHaveCount(1);
    const off = main.locator('.rr-pick-row').filter({ hasText: '학생둘' });
    await expect(off.getByRole('radio')).toHaveAttribute('aria-disabled', 'true');
    await off.hover();
    const look = await off.evaluate((row) => {
      const style = getComputedStyle(row);
      return [style.borderTopStyle, style.backgroundColor];
    });
    expect(look, `off row ${width}`).toEqual(['dashed', 'rgba(0, 0, 0, 0)']);
    // Playwright will not click an aria-disabled control; Enter is the same press (63.5).
    await off.getByRole('radio').focus();
    await page.keyboard.press('Enter');
    // A "!" toast says why (65.5).
    const line = page.locator('.toast.is-refused .toast-text', {
      hasText: '이미 기록한 배너예요. 그 기록에서 고쳐 주세요.',
    });
    await expect(line).toBeVisible();
    await expectFits(page, width, `move picker ${width}`);

    await main.locator('.rr-pick-row').filter({ hasText: '학생셋' }).click();
    await expect(main.getByRole('heading', { level: 1, name: '모집 기록 고치기' })).toBeVisible();
    await expect(main.getByRole('textbox', { name: '시작 스택' })).toHaveValue('7');
    // The period's 청휘석 counts the moved record once, here: 140 pulls as listed, not 210.
    await expect(main.getByRole('region', { name: '모집 횟수' })).toContainText(
      '이번 기간 쓴 청휘석 9,600개',
    );
    await expectFits(page, width, `moved form ${width}`);
    await main.getByRole('button', { name: '저장' }).click();
    await expect(page).toHaveURL(/\/me\/recruitment$/);
    expect(sent.map((each) => `${each.method} ${new URL(each.url).search}`)).toEqual([
      'PUT ?movedFrom=1',
    ]);
    expect(sent[0].url).toContain('/api/v1/me/recruitment/records/3?');
    expect(sent[0].body).toMatchObject({
      pulls: 70,
      ownChoice: false,
      startStack: 7,
      memo: '메모',
      students: [{ studentId: 90_001, pityTag: null }],
    });
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  }
});

test('the form works the result and the warnings out while typing (63.6)', async ({ page }) => {
  test.setTimeout(120_000);
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page);
  await page.goto('/me/recruitment/1');
  const main = page.getByRole('main');
  const part = main.getByRole('region', { name: '스택' });
  await expect(part.locator('.rr-result-box')).toContainText('반천장 성공');
  await main.getByRole('textbox', { name: '시작 스택' }).fill('45');
  await expect(part.locator('.rr-result-box')).toContainText('반천장 실패 1');
  await expect(part.getByText(/시작 스택 45가 지난 기록/)).toBeVisible();
  await expect(main.getByRole('button', { name: '경고 2개' })).toBeVisible();
  for (const width of [320, 390, 1440, 1920]) {
    await expectFits(page, width, `live form ${width}`);
    await expectOneLine(page, `live form ${width}`);
  }
});

test('the stack field labels stay on one line on a phone', async ({ page }) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page);
  // The 한정 스택 banner: "끝 스택 게임의 분홍 숫자" wrapped at 320.
  await page.goto('/me/recruitment/2');
  await expect(page.getByRole('main').getByRole('textbox', { name: '시작 스택' })).toBeVisible();
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 800 });
    const lines = await page.locator('.rr-number label').evaluateAll((labels) =>
      labels.map((label) => {
        const range = document.createRange();
        range.selectNodeContents(label);
        // One line: every box overlaps the others (the hint is smaller, so its top sits lower).
        const rects = [...range.getClientRects()].filter((rect) => rect.width > 0);
        const oneLine =
          Math.max(...rects.map((rect) => rect.top)) <
          Math.min(...rects.map((rect) => rect.bottom));
        return `${label.textContent}: ${oneLine ? 1 : 'more'}`;
      }),
    );
    expect
      .soft(
        lines.filter((line) => !line.endsWith(': 1')),
        `labels at ${width}`,
      )
      .toEqual([]);
  }
});

/** 통계's labels, heads and values (63.3 layout b): each one line at every width. */
const STAT_TEXTS =
  '.rr-stats :is(dt, h3, .rr-stat-pulls, .plate-tag, strong, small, .rr-stat-sum dd, .rr-stat-results dd)';

/**
 * Every match on one line: its text boxes all overlap (63.3, 63.5). Text for screen readers only
 * (`.visually-hidden`, clipped to 1px) is never drawn, so it is left out.
 */
async function linesOf(page: Page, selector: string): Promise<string[]> {
  return page.locator(selector).evaluateAll((cells) =>
    cells.map((cell) => {
      const rects: DOMRect[] = [];
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.parentElement?.closest('.visually-hidden')) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        rects.push(...[...range.getClientRects()].filter((rect) => rect.width > 0));
      }
      const oneLine =
        Math.max(...rects.map((rect) => rect.top)) < Math.min(...rects.map((rect) => rect.bottom));
      return `${cell.textContent}: ${oneLine ? 1 : 'more'}`;
    }),
  );
}

test('large counts fit on a phone: 통계 on one line, and 9999 in each pull field', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  // Design's large counts (63.3): 2,840 pulls, 104 ★3, 192,000 gems, 140회.
  const pulls = { pulls: 2840, star3: 104, pickups: 40, namedPulls: 2840, exchanges: 0 };
  await serve(page, {
    stats: {
      gemsSpent: 192000,
      gemPulls: 1600,
      ticketPulls: 1100,
      freePulls: 140,
      general: pulls,
      fes: pulls,
    },
  });
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/me/recruitment');
    const stats = page.getByRole('main').getByRole('region', { name: '통계' });
    await expect(stats.getByRole('region', { name: '일반 확률' })).toContainText('2,840');
    const lines = await linesOf(page, STAT_TEXTS);
    expect
      .soft(
        lines.filter((line) => !line.endsWith(': 1')),
        `통계 at ${width}`,
      )
      .toEqual([]);
    expect
      .soft(
        await page.evaluate(() => document.documentElement.scrollWidth),
        `no page overflow at ${width}`,
      )
      .toBeLessThanOrEqual(width);

    await page.goto('/me/recruitment/1');
    const main = page.getByRole('main');
    // The total takes the three parts' 9999 each; 다른 티켓 and 무료 show with the record's own.
    for (const [name, value] of [
      ['모집', '29997'],
      ['다른 티켓', '9999'],
      ['무료', '9999'],
    ]) {
      const field = main.getByRole('textbox', { name, exact: true });
      await field.fill(value);
      const fits = await field.evaluate(
        (input) =>
          `${input.scrollWidth} <= ${input.clientWidth}: ${input.scrollWidth <= input.clientWidth}`,
      );
      expect.soft(fits, `${value} in ${name} at ${width}`).toMatch(/true$/);
      // Its 「회」 stays at every width (design, after PR 425).
      expect
        .soft(
          await field.evaluate((input) =>
            Boolean(input.closest('.ig-field')?.querySelector('.rr-unit')?.checkVisibility()),
          ),
          `회 after ${name} at ${width}`,
        )
        .toBe(true);
    }
    // 학생둘's 70 (10 other, 10 free) and these: 30067 pulls, all eight tickets used.
    await expect(main.locator('.rr-sum')).toContainText('이번 기간 쓴 청휘석 1,196,280개');
    // With the students unnamed, the typed ★3 count fits its pull-sized number too (72.2).
    await main.getByRole('switch', { name: '학생은 적지 않기' }).check();
    const star3 = main.getByRole('textbox', { name: '★3 학생 수' });
    await star3.fill('29997');
    expect
      .soft(
        await star3.evaluate((input) => input.scrollWidth <= input.clientWidth),
        `★3 학생 수 at ${width}`,
      )
      .toBe(true);
    expect
      .soft(
        await page.evaluate(() => document.documentElement.scrollWidth),
        `no form overflow at ${width}`,
      )
      .toBeLessThanOrEqual(width);
  }
});

// Large made-up counts: five-digit pulls, a seven-digit gem total, three-digit results; then the
// widest figure in each column: 100.00% for ★3, and a four-digit 픽업 1명당 (1,426.7회, 171,200).
const WIDE_STATS = [
  {
    total: '15,680회',
    stats: {
      ceilings: 12,
      halfSuccesses: 120,
      halfFailures: 34,
      gemsSpent: 1920000,
      gemPulls: 16000,
      general: { pulls: 12840, star3: 1104, pickups: 140, namedPulls: 12840, exchanges: 0 },
      fes: { pulls: 2840, star3: 204, pickups: 40, namedPulls: 2840, exchanges: 0 },
    },
  },
  {
    total: '15,680회',
    stats: {
      ceilings: 12,
      halfSuccesses: 120,
      halfFailures: 34,
      gemsSpent: 1920000,
      gemPulls: 16000,
      general: { pulls: 12840, star3: 12840, pickups: 9, namedPulls: 12840, exchanges: 0 },
      fes: { pulls: 2840, star3: 2840, pickups: 2840, namedPulls: 2840, exchanges: 0 },
    },
  },
];

for (const [set, { total, stats: counts }] of WIDE_STATS.entries())
  for (const scheme of ['light', 'dark'] as const) {
    test(`통계 layout b fits on one line from 320 to 1440, and the stack foot shows its tags (set ${set + 1}, ${scheme})`, async ({
      page,
    }) => {
      // Dark is the site's own setting, not the OS's (direction.md 2.6).
      if (scheme === 'dark') await applyDarkTheme(page);
      await signUp(page, MEMBER_SUBJECT, '모집회원');
      await serve(page, { stats: counts });
      // 63.3 names 324 (the half row at 40rem), 358 (a 390 phone) and 360 (the side column at 1440).
      // The one-column surface is the viewport less 47px, so 371 gives a 324px surface; 768 and 1024
      // are the half row, and 704 its narrowest edge (40rem of content, a 320px surface); 320 is the
      // narrowest phone.
      for (const width of [320, 324, 358, 360, 371, 390, 704, 720, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto('/me/recruitment');
        const main = page.getByRole('main');
        const stats = main.getByRole('region', { name: '통계' });
        await expect(stats.locator('.rr-stat-sum')).toContainText(total);
        // Widths only mean something in the site font; the fallback is wider until it loads.
        await page.evaluate(() => document.fonts.ready);
        const at = `set ${set + 1} ${scheme} ${width} (surface ${Math.round((await stats.boundingBox())?.width ?? 0)})`;
        // scrollX, not scrollWidth: Chromium's 15px scrollbar hides up to 15px of overflow (QA 12-23).
        const sideways = await page.evaluate(() => {
          window.scrollTo(9999, window.scrollY);
          const x = window.scrollX;
          window.scrollTo(0, window.scrollY);
          return x;
        });
        expect.soft(sideways, `no sideways scroll at ${at}`).toBe(0);
        const lines = await linesOf(page, STAT_TEXTS);
        expect.soft(lines.length, `texts at ${at}`).toBeGreaterThan(20);
        expect
          .soft(
            lines.filter((line) => !line.endsWith(': 1')),
            `one line at ${at}`,
          )
          .toEqual([]);
        // Nothing runs past its cell or past the padding of its box.
        const over = await stats.evaluate((surface) => {
          const out: string[] = [];
          const cells = surface.querySelectorAll<HTMLElement>(
            '.rr-stat-sum > div, .rr-stat-head, .rr-stat-figures > div, .rr-stat-results > div',
          );
          for (const cell of cells) {
            if (cell.scrollWidth > cell.clientWidth) out.push(`cell ${cell.textContent}`);
          }
          for (const box of surface.querySelectorAll<HTMLElement>('.rr-stat-sum, .rr-stat-card')) {
            const style = getComputedStyle(box);
            const right =
              box.getBoundingClientRect().right -
              Number.parseFloat(style.paddingRight) -
              Number.parseFloat(style.borderRightWidth);
            for (const text of box.querySelectorAll<HTMLElement>('dd, h3, .rr-stat-pulls')) {
              const range = document.createRange();
              range.selectNodeContents(text);
              if (range.getBoundingClientRect().right > right + 0.5)
                out.push(`box ${text.textContent}`);
            }
          }
          return out;
        });
        expect.soft(over, `overflow at ${at}`).toEqual([]);
        // Under 18rem inside the 통계 surface the result columns take their content width, not equal
        // thirds: the 320 phone and the half row's narrow edge.
        if (width === 320 || width === 704) {
          const tracks = await stats
            .locator('.rr-stat-results')
            .first()
            .evaluate((row) =>
              getComputedStyle(row)
                .gridTemplateColumns.split(' ')
                .map((track) => Number.parseFloat(track)),
            );
          // Equal thirds differ by a rounding; content widths differ by the [천장] tag's ~35px.
          expect
            .soft(
              Math.max(...tracks) - Math.min(...tracks),
              `content-width results at ${at}: ${tracks}`,
            )
            .toBeGreaterThan(5);
        }
        // The narrow edge is 18rem of surface: the half row at 1024 keeps its 19px figures, the half
        // row's narrow edge at 704 takes 16px (design, 2026-12-23).
        if (width === 704 || width === 1024) {
          const sizes = await stats
            .locator('.rr-stat-figures strong')
            .evaluateAll((cells) => [
              ...new Set(cells.map((cell) => getComputedStyle(cell).fontSize)),
            ]);
          expect.soft(sizes, `figures at ${at}`).toEqual([width === 1024 ? '19px' : '16px']);
        }
        // The stack panel's foot: [통상] under 통상 스택, [한정][페스] under 한정 스택 (63.2).
        const stacks = main.getByRole('region', { name: '모집 스택' });
        const tags = stacks.locator('.rr-gauge-foot .plate-tag');
        await expect(tags).toHaveText(['통상', '한정', '페스']);
        for (const tag of await tags.all()) await expect(tag).toBeVisible();
        await expect(stacks.locator('.rr-gauge-to').first()).toBeVisible();
      }
    });
  }

test('absurd totals keep the summary row on one line inside the 통계 surface', async ({ page }) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  // Made-up totals far past any real account: a seven-digit 총 모집 and gem total, five-digit gem
  // pulls (QA 12-23: the row ran ~5px past the surface at 320).
  const pulls = {
    pulls: 1_000_000,
    star3: 30_000,
    pickups: 9_000,
    namedPulls: 1_000_000,
    exchanges: 0,
  };
  await serve(page, {
    stats: {
      gemsSpent: 9_876_000,
      gemPulls: 82_300,
      general: pulls,
      // Nine pickups in 234,567 pulls: a five-digit 픽업 1명당 (26,063.0회).
      fes: { ...pulls, pulls: 234_567, namedPulls: 234_567, pickups: 9 },
    },
  });
  for (const width of [320, 324, 358, 371, 390, 704, 720, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/me/recruitment');
    const stats = page.getByRole('main').getByRole('region', { name: '통계' });
    const sum = stats.locator('.rr-stat-sum');
    await expect(sum).toContainText('1,234,567회');
    await page.evaluate(() => document.fonts.ready);
    const lines = await linesOf(page, '.rr-stat-sum :is(dt, dd)');
    expect
      .soft(
        lines.filter((line) => !line.endsWith(': 1')),
        `one line at ${width}`,
      )
      .toEqual([]);
    const over = await sum.evaluate((box) => {
      const style = getComputedStyle(box);
      const inner =
        box.getBoundingClientRect().right -
        Number.parseFloat(style.paddingRight) -
        Number.parseFloat(style.borderRightWidth);
      const surface = box.closest('.rr-stats')?.getBoundingClientRect().right ?? 0;
      const out: string[] = [];
      if (box.scrollWidth > box.clientWidth)
        out.push(`row ${box.scrollWidth} > ${box.clientWidth}`);
      if (box.getBoundingClientRect().right > surface + 0.5) out.push('row past the surface');
      for (const text of box.querySelectorAll('dd')) {
        const range = document.createRange();
        range.selectNodeContents(text);
        const right = range.getBoundingClientRect().right;
        if (right > inner + 0.5)
          out.push(`${text.textContent} ${Math.round(right - inner)}px over`);
      }
      return out;
    });
    expect.soft(over, `summary overflow at ${width}`).toEqual([]);
    const figures = await stats
      .locator('.rr-stat-figures')
      .evaluateAll((rows) =>
        rows
          .filter((row) => row.scrollWidth > row.clientWidth)
          .map((row) => `${row.scrollWidth} > ${row.clientWidth}`),
      );
    expect.soft(figures, `figures overflow at ${width}`).toEqual([]);
  }
});

for (const scheme of ['light', 'dark'] as const)
  test(`the 통계 card r2: ★3 and 픽업 1명당 with 횟수 and 청휘석 환산, from 320 to 1920 (95.4, ${scheme})`, async ({
    page,
  }) => {
    // Dark is the site's own setting, not the OS's (direction.md 2.6).
    if (scheme === 'dark') await applyDarkTheme(page);
    await signUp(page, MEMBER_SUBJECT, '모집회원');
    // Made-up counts: 2,469 named pulls over 2 pickups (1,234.5회, 148,140); 페스 with tickets only
    // (no 청휘석 spent) still converts; then no pickup at all.
    await serve(page, {
      stats: {
        gemsSpent: 192000,
        gemPulls: 1600,
        general: { pulls: 2500, star3: 70, pickups: 1, namedPulls: 2469, exchanges: 1 },
        fes: { pulls: 300, star3: 9, pickups: 3, namedPulls: 300, exchanges: 0 },
      },
    });
    for (const width of [320, 390, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/me/recruitment');
      const stats = page.getByRole('main').getByRole('region', { name: '통계' });
      const general = stats.getByRole('region', { name: '일반 확률' });
      await expect(general.locator('.rr-stat-pair strong')).toHaveText(['1,234.5회', '148,140']);
      await page.evaluate(() => document.fonts.ready);
      const at = `${scheme} ${width}`;
      // The 기준 count is pickups + old-rule exchanges.
      await expect(general.locator('.rr-stat-basis')).toHaveText('2명 기준');
      const fes = stats.getByRole('region', { name: '페스 확률' });
      await expect(fes.locator('.rr-stat-pair strong')).toHaveText(['100회', '12,000']);
      await expect(stats).not.toContainText('픽업 ★3');
      await expect(stats).not.toContainText('쓴 청휘석');
      await expect(stats.locator('.rr-stat-sum dt')).toHaveText(['총 모집 횟수', '사용한 청휘석']);
      await expect(stats.locator('.rr-stat-sum dd').nth(1)).toHaveText('192,000');
      // 횟수 and 청휘석 환산 at one size.
      const labels = general.locator('.rr-stat-pair dt');
      await expect(labels).toHaveText(['픽업 1명당 횟수', '픽업 1명당 청휘석 환산']);
      const sizes = await labels.evaluateAll((cells) => [
        ...new Set(cells.map((cell) => getComputedStyle(cell).fontSize)),
      ]);
      expect.soft(sizes, `label sizes at ${at}`).toEqual(['12px']);
      const lines = await linesOf(page, STAT_TEXTS);
      expect
        .soft(
          lines.filter((line) => !line.endsWith(': 1')),
          `one line at ${at}`,
        )
        .toEqual([]);
      const sideways = await page.evaluate(() => {
        window.scrollTo(9999, window.scrollY);
        const x = window.scrollX;
        window.scrollTo(0, window.scrollY);
        return x;
      });
      expect.soft(sideways, `no sideways scroll at ${at}`).toBe(0);
      const over = await general.evaluate((card) => {
        const style = getComputedStyle(card);
        const right =
          card.getBoundingClientRect().right -
          Number.parseFloat(style.paddingRight) -
          Number.parseFloat(style.borderRightWidth);
        return [...card.querySelectorAll('strong, small, dt')].flatMap((text) => {
          if (text.closest('.visually-hidden')) return [];
          const range = document.createRange();
          range.selectNodeContents(text);
          return range.getBoundingClientRect().right > right + 0.5 ? [text.textContent] : [];
        });
      });
      expect.soft(over, `past the padding at ${at}`).toEqual([]);
      // The parts: side by side, ★3's figure on the line of the 픽업 1명당 figures; at 320 one column.
      const [star, per] = await Promise.all(
        ['.rr-stat-star', '.rr-stat-figures > div:last-child'].map(
          async (part) => await general.locator(part).boundingBox(),
        ),
      );
      const [starFigure, perFigure] = await Promise.all(
        ['.rr-stat-star strong', '.rr-stat-pair strong'].map(
          async (part) => await general.locator(part).first().boundingBox(),
        ),
      );
      if (width === 320) {
        expect
          .soft(per?.y ?? 0, `stacked at ${at}`)
          .toBeGreaterThanOrEqual((star?.y ?? 0) + (star?.height ?? 0));
      } else {
        expect.soft(per?.y, `side by side at ${at}`).toBe(star?.y);
        expect
          .soft(Math.abs((starFigure?.y ?? 0) - (perFigure?.y ?? 0)), `figure line at ${at}`)
          .toBeLessThan(1);
      }
    }
  });

test('a group with no pickup shows "—" twice and no 기준 (95.4)', async ({ page }) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  // 페스 holds only "학생은 적지 않기" records: pulls and ★3, no named pulls, no pickup.
  await serve(page, {
    stats: { fes: { pulls: 300, star3: 9, pickups: 0, namedPulls: 0, exchanges: 0 } },
  });
  await page.goto('/me/recruitment');
  const fes = page.getByRole('main').getByRole('region', { name: '페스 확률' });
  await expect(fes.locator('.rr-stat-pair strong')).toHaveText(['—', '—']);
  await expect(fes.locator('.rr-stat-basis')).toHaveCount(0);
  await expect(fes.locator('.rr-stat-star strong')).toHaveText('3.00%');
});

// 63.4 "Kind rim": the left portrait and the obtained pickup's ★3 tile take the banner kind's rim
// (the --rim-<kind>-top to -foot gradient, the frame 3px in); another ★3 keeps the default rim.
test('each record wears its banner kind rim, and only the pickup tile shares it (63.4)', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  const off = { studentId: PLAIN.pickups[0].id, kind: 'other', pityTag: null, isNew: false };
  const kinds = [
    ['pickup', 'regular'],
    ['special_pickup', 'limited'],
    ['fes', 'fes'],
    ['recollect', 'archive'],
    ['encore', 'archive'],
  ] as const;
  await serve(page, {
    records: kinds.map(([type], index) => {
      const b = { ...LONG, id: 40 + index, type };
      return record(b, { students: [{ ...record(LONG).students[0] }, off], star3Count: 2 });
    }),
  });
  for (const theme of ['light', 'dark'] as const) {
    if (theme === 'dark') {
      await applyDarkTheme(page);
      await page.reload();
    } else await page.goto('/me/recruitment');
    await expect(page.locator('.rr-card')).toHaveCount(kinds.length);
    const drawn = await page.locator('.rr-card').evaluateAll((cards) => {
      const gradient = (top: string, foot: string) => {
        const probe = document.createElement('div');
        probe.style.background = `linear-gradient(to bottom, var(${top}), var(${foot}))`;
        document.body.append(probe);
        const value = getComputedStyle(probe).backgroundImage;
        probe.remove();
        return value;
      };
      const rim = (pic: Element | null | undefined) => {
        if (!pic) return 'none';
        const frame = pic.querySelector('.portrait-frame') as HTMLElement;
        const inset = frame.getBoundingClientRect().left - pic.getBoundingClientRect().left;
        const image = getComputedStyle(pic).backgroundImage;
        const kind = ['regular', 'limited', 'fes', 'archive'].find(
          (each) => image === gradient(`--rim-${each}-top`, `--rim-${each}-foot`),
        );
        const plain = image === gradient('--portrait-rim-top', '--portrait-rim-foot');
        return `${kind ?? (plain ? 'default' : image)} ${Math.round(inset)}px`;
      };
      return cards.map((card) => {
        const tiles = [...card.querySelectorAll('.rr-stars .portrait')];
        const pickup = tiles.find((tile) => tile.querySelector('.rr-pu'));
        const other = tiles.find((tile) => !tile.querySelector('.rr-pu'));
        return [
          card.id,
          rim(card.querySelector('.portrait-pic')),
          rim(pickup?.querySelector('.portrait-pic')),
          rim(other?.querySelector('.portrait-pic')),
        ];
      });
    });
    expect(drawn.sort(), theme).toEqual(
      kinds.map(([, rim], index) => [
        `record-${40 + index}`,
        `${rim} 3px`,
        `${rim} 3px`,
        'default 2px',
      ]),
    );
  }
});

// The pickup picture (63.4): made-up stand-ins at the notices' ratios, 16:9 and the early 2:1.
const PICK_169 = '/e2e-made-up/pickup-169.svg';
const PICK_21 = '/e2e-made-up/pickup-21.svg';
const PICK_GONE = '/e2e-made-up/pickup-gone.svg';
const pickSvg = (width: number, height: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#5aa0e6"/><circle cx="${width / 2}" cy="${height / 2}" r="${height / 3}" fill="#f2b14a"/></svg>`;

test('a card under a head with no event banner shows its pickup picture; a 404 leaves no box and a load moves nothing (63.4)', async ({
  page,
}, testInfo) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  const loose = (id: number, name: string, url: string) =>
    record(banner(id, name, { event: null, pickupPictureUrl: url }));
  await serve(page, {
    records: [
      // A head with its event's banner: the card keeps no pickup picture.
      record({ ...LONG, pickupPictureUrl: PICK_169 }),
      loose(51, '학생와이드', PICK_169),
      loose(52, LONG_STUDENT, PICK_21),
      loose(53, '학생없음', PICK_GONE),
    ],
  });
  // The 16:9 picture waits until released, to see that its load moves nothing.
  let release = () => {};
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route('**/e2e-made-up/pickup-*.svg', async (route) => {
    const url = route.request().url();
    if (url.endsWith(PICK_GONE)) return route.fulfill({ status: 404, body: '' });
    if (url.endsWith(PICK_169)) await held;
    return route.fulfill({
      contentType: 'image/svg+xml',
      body: url.endsWith(PICK_21) ? pickSvg(701, 351) : pickSvg(1280, 720),
    });
  });
  // Tall enough that every card is on screen: the pictures are lazy.
  await page.setViewportSize({ width: 1280, height: 3000 });
  await page.goto('/me/recruitment');
  const card = (id: number) => page.locator(`#record-${id}`);
  await expect(card(51).locator('.rr-pickpic')).toBeVisible();
  const before = await card(51).boundingBox();
  release();
  // Painted, not only placed: the picture itself arrived.
  for (const id of [51, 52])
    await expect
      .poll(
        () =>
          card(id)
            .locator('img.rr-pickpic')
            .evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0),
        { message: `card ${id} painted its picture` },
      )
      .toBe(true);
  await expect(card(53)).not.toHaveClass(/has-pickpic/);
  await page.waitForLoadState('networkidle');
  expect(await card(51).boundingBox(), 'the load moves nothing').toEqual(before);

  for (const width of [390, 1280]) {
    await expectFits(page, width, `pickup pictures ${width}`);
    await expect(page.locator('.rr-pickpic')).toHaveCount(2);
    await expect(card(1).locator('.rr-pickpic')).toHaveCount(0);
    await expect(card(53).locator('.rr-pickpic')).toHaveCount(0);
    const placed = await page.evaluate(() =>
      [51, 52].map((id) => {
        const box = (selector: string) =>
          document.querySelector(`#record-${id} ${selector}`)?.getBoundingClientRect() as DOMRect;
        const slot = box('> .rr-pickpic');
        return {
          size: `${Math.round(slot.width)}x${Math.round(slot.height)}`,
          // Wide: level with the portrait's top. Narrow: under the text, at its left.
          top: Math.round(slot.top - box('> .rr-left').top),
          left: Math.round(slot.left - box('> .rr-card-text').left),
          below: Math.round(slot.top - box('> .rr-card-text').bottom),
          inside: slot.right <= box('').right ? 'in' : 'out',
        };
      }),
    );
    for (const each of placed) {
      if (width === 1280) {
        expect(each.size).toBe('160x90');
        expect(each.top).toBe(0);
      } else {
        expect(each.size).toBe('120x68');
        expect(each.left).toBe(0);
        expect(each.below).toBeGreaterThanOrEqual(0);
      }
      expect(each.inside).toBe('in');
    }
    await expectOneLine(page, `pickup pictures ${width}`);
    if (process.env.MOLLU_SCREENSHOTS)
      await page.screenshot({ path: testInfo.outputPath(`pickup-${width}.png`), fullPage: true });
  }
});

test('the longest real names stay whole beside the pickup picture at every list width from 480 to 530 (63.4)', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  const names = ['세리나(크리스마스)', '하나에(크리스마스)', '스미레(아르바이트)'];
  await serve(page, {
    records: names.map((name, index) =>
      record(banner(70 + index, name, { event: null, pickupPictureUrl: PICK_169 })),
    ),
  });
  await page.route('**/e2e-made-up/pickup-*.svg', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: pickSvg(1280, 720) }),
  );
  await page.setViewportSize({ width: 1280, height: 1200 });
  await page.goto('/me/recruitment');
  await expect(page.locator('.rr-card.has-pickpic')).toHaveCount(names.length);
  // Every width in one evaluate: reading the layout lays the page out again (WebKit is slow per call).
  const widths = await page.evaluate(() => {
    const style = document.head.appendChild(document.createElement('style'));
    return Array.from({ length: 51 }, (_, index) => {
      const width = 480 + index;
      style.textContent = `.page > .rr-page { box-sizing: content-box !important; width: ${width}px !important; padding-inline: 0 !important; }`;
      return {
        width,
        list: Number.parseFloat(
          getComputedStyle(document.querySelector('.rr-page') as Element).width,
        ),
        cards: [...document.querySelectorAll<HTMLElement>('.rr-card.has-pickpic')].map((card) => {
          const name = card.querySelector('.rr-name') as HTMLElement;
          const slot = (card.querySelector('.rr-pickpic') as HTMLElement).getBoundingClientRect();
          const portrait = (card.querySelector('.rr-left') as HTMLElement).getBoundingClientRect();
          const text = (card.querySelector('.rr-card-text') as HTMLElement).getBoundingClientRect();
          return {
            name: name.textContent,
            cut: name.scrollWidth - name.clientWidth,
            // The portrait fills its column: the whole column gap stays between it and the text.
            gap: Math.round(
              text.left - portrait.right - Number.parseFloat(getComputedStyle(card).columnGap),
            ),
            size: `${Math.round(slot.width)}x${Math.round(slot.height)}`,
          };
        }),
      };
    });
  });
  for (const { width, ...seen } of widths) {
    expect(seen.list, 'the list is as wide as asked').toBe(width);
    for (const card of seen.cards) {
      expect.soft(card.cut, `${card.name} whole at ${width}`).toBeLessThanOrEqual(0);
      expect.soft(card.gap, `${card.name} portrait in its column at ${width}`).toBe(0);
      // The 160 × 90 picture from a 32rem list; 120 × 68 under it.
      expect
        .soft(card.size, `${card.name} picture at ${width}`)
        .toBe(width >= 512 ? '160x90' : '120x68');
    }
  }
});

test('a pickup picture far below the screen is not asked for until its card comes near (63.4)', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  // Up to 171 pictures of about 1 MB each: only the cards near the screen may load theirs.
  const ids = Array.from({ length: 30 }, (_, index) => 60 + index);
  const url = (id: number) => `/e2e-made-up/pickup-lazy-${id}.svg`;
  await serve(page, {
    records: ids.map((id) =>
      record(banner(id, `학생${id}`, { event: null, pickupPictureUrl: url(id) })),
    ),
  });
  const asked = new Set<string>();
  await page.route('**/e2e-made-up/pickup-lazy-*.svg', (route) => {
    asked.add(new URL(route.request().url()).pathname);
    return route.fulfill({ contentType: 'image/svg+xml', body: pickSvg(1280, 720) });
  });
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/me/recruitment');
  const last = page.locator(`#record-${ids[ids.length - 1]}`);
  await expect(last.locator('img.rr-pickpic')).toHaveCount(1);
  await page.waitForLoadState('networkidle');
  expect(asked.has(url(ids[ids.length - 1])), 'the far card has not asked').toBe(false);
  expect(asked.size, 'the near cards have').toBeGreaterThan(0);
  await last.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      last
        .locator('img.rr-pickpic')
        .evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0),
    )
    .toBe(true);
  expect(asked.has(url(ids[ids.length - 1]))).toBe(true);
});

test('the list is tabbed in the order it is read: stacks, then the records with the settings strip', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page);
  await page.goto('/me/recruitment');
  const main = page.getByRole('main');
  await expect(main.getByRole('group', { name: '천장 결과 자동 계산' })).toBeVisible();
  const PARTS = ['.rr-stacks', '.rr-records', '.rr-stats'];
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await main.getByRole('heading', { level: 1 }).focus();
    const seen: number[] = [];
    let strip = 0;
    for (let press = 0; press < 30; press++) {
      await page.keyboard.press('Tab');
      const part = await page.evaluate(
        (parts) => parts.findIndex((part) => document.activeElement?.closest(part)),
        PARTS,
      );
      if (await page.evaluate(() => document.activeElement?.closest('.rr-strip') != null)) strip++;
      if (part >= 0) seen.push(part);
      // Past the last part: the focus has left the main content.
      else if (seen.length > 0) break;
    }
    expect.soft(seen, `tab order at ${width}`).toEqual([...seen].sort((a, b) => a - b));
    // The stacks hold the 모집 스택 "?" (85.4).
    expect.soft(new Set(seen), `the stacks and the records at ${width}`).toEqual(new Set([0, 1]));
    // Two "?" and four segments in the strip (63.7a).
    expect.soft(strip, `the strip at ${width}`).toBe(6);
  }
});

// ---- 나온 ★3 rebuilt (direction.md 72) ----

/** The longest real student names (하나에(크리스마스), 스미레(아르바이트)) and one syllable more. */
const LONGEST = '스미레가(아르바이트)';

/** Made-up ★3 students, the names as long as real ones get. */
const MORE = Array.from({ length: 30 }, (_, i) =>
  student(
    80_001 + i,
    i % 3 === 0 ? `세리나${i}(크리스마스)` : i % 3 === 1 ? `학생${i}` : `미카${i}(수영복)`,
  ),
);

/**
 * The New corner is a 44px press area at every width (rules: every control; design ruling on PR
 * 403), while the drawn sticker stays where it was: 7px left of and 10px above the tile (PR 400 QA).
 */
async function expectNewCorner(page: Page, width: number) {
  const corner = page.getByRole('main').getByRole('button', { name: `${MORE[0].name} New 표시` });
  const hit = await corner.boundingBox();
  expect
    .soft(Math.round(hit?.width ?? 0), `New corner width at ${width}`)
    .toBeGreaterThanOrEqual(44);
  expect
    .soft(Math.round(hit?.height ?? 0), `New corner height at ${width}`)
    .toBeGreaterThanOrEqual(44);
  // The whole box presses it: nothing covers its middle or its four corners (taken at the
  // rounding's centre, as the rounded-off tips take no press).
  await corner.scrollIntoViewIfNeeded();
  const covered = await corner.evaluate((button) => {
    const box = button.getBoundingClientRect();
    const r = Number.parseFloat(getComputedStyle(button).borderTopLeftRadius) || 1;
    const points = [
      [box.left + box.width / 2, box.top + box.height / 2],
      [box.left + r, box.top + r],
      [box.right - r, box.top + r],
      [box.left + r, box.bottom - r],
      [box.right - r, box.bottom - r],
    ];
    return points
      .filter(([x, y]) => !button.contains(document.elementFromPoint(x, y)))
      .map(([x, y]) => `${Math.round(x - box.left)},${Math.round(y - box.top)}`);
  });
  expect.soft(covered, `New corner hit area at ${width}`).toEqual([]);
  const sticker = await corner.evaluate((button) => {
    const tile = ((button as HTMLElement).offsetParent as HTMLElement).getBoundingClientRect();
    const drawn = button.querySelector('.pickup-new')?.getBoundingClientRect();
    return drawn ? [Math.round(drawn.x - tile.x), Math.round(drawn.y - tile.y)] : null;
  });
  expect.soft(sticker, `New sticker at ${width}`).toEqual([-7, -10]);
}

/** Ancestors that clip [element]'s 2px focus ring at 2px offset, by side (94.5 "no cut ring"). */
async function ringCut(page: Page, selector: string, index: number): Promise<string[]> {
  return page
    .locator(selector)
    .nth(index)
    .evaluate((tile) => {
      const style = getComputedStyle(tile);
      const ring = Number.parseFloat(style.outlineWidth) + Number.parseFloat(style.outlineOffset);
      const box = tile.getBoundingClientRect();
      const cut: string[] = [];
      for (let up = tile.parentElement; up && up !== document.body; up = up.parentElement) {
        const clip = getComputedStyle(up);
        if (clip.overflowX === 'visible' && clip.overflowY === 'visible') continue;
        const outer = up.getBoundingClientRect();
        const left = outer.left + up.clientLeft;
        const top = outer.top + up.clientTop;
        if (box.left - ring < left - 0.5) cut.push(`left of ${up.className}`);
        if (box.right + ring > left + up.clientWidth + 0.5) cut.push(`right of ${up.className}`);
        if (box.top - ring < top - 0.5) cut.push(`top of ${up.className}`);
      }
      return cut;
    });
}

/** How far a control's words sit from its middle, up and down, in px (94.5 "text really centred"). */
async function offCentre(page: Page, selector: string): Promise<number> {
  return page
    .locator(selector)
    .first()
    .evaluate((control) => {
      const range = document.createRange();
      range.selectNodeContents(control);
      const words = [...range.getClientRects()].filter((rect) => rect.width > 0);
      const box = control.getBoundingClientRect();
      const top = Math.min(...words.map((rect) => rect.top));
      const bottom = Math.max(...words.map((rect) => rect.bottom));
      return Math.abs((top + bottom) / 2 - (box.top + box.bottom) / 2);
    });
}

for (const scheme of ['light', 'dark'] as const) {
  test(`모집 학생 목록 is entered from the keys alone and fits from 320 to 1920 (94.1, ${scheme})`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    // Dark is the site's own setting, not the OS's (direction.md 2.6).
    if (scheme === 'dark') await applyDarkTheme(page);
    await signUp(page, MEMBER_SUBJECT, '모집회원');
    await serve(page, { more: MORE, owned: [MORE[1].id] });
    // The pickup goes by the longest real name and one syllable more (rules 6, 14; 36.1 "+10%").
    await page.route('**/api/v1/students', (route) =>
      route.fulfill({
        json: {
          students: [
            student(LONG.pickups[0].id, LONGEST),
            ...[PLAIN, FRESH].map((b) => student(b.pickups[0].id, b.pickups[0].name)),
            ...MORE,
          ],
          anyReleasedOn: false,
        },
      }),
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/me/recruitment/1');
    const main = page.getByRole('main');
    const part = main.getByRole('region', { name: '모집 학생 목록' });
    const box = part.getByRole('combobox', { name: '이름으로 찾기' });
    const tiles = part.getByRole('list', { name: '나온 학생' }).locator('.rr-tile');
    const status = part.locator('.rr-picks-status');
    await expect(tiles).toHaveCount(1);
    // No portrait grid, no chips, no ×n, no 내 학생 tag (94.1).
    await expect(part.getByRole('list', { name: '★3 학생' })).toHaveCount(0);
    await expect(part.getByRole('group', { name: '학생 보기' })).toHaveCount(0);
    await expect(part.locator('.rr-count-badge')).toHaveCount(0);

    // Tab from the one tile goes to the box (the New corner is the pointer's only).
    await tiles.first().focus();
    await page.keyboard.press('Tab');
    await expect(box).toBeFocused();
    // Before a name is typed the banner's pickup is the active row: Enter, Enter is two copies.
    await expect(part.getByRole('option')).toHaveText([`${LONGEST}이 배너 픽업`]);
    await expect(
      part.getByText('이 배너의 픽업 학생이에요. 다른 학생은 이름을 적어 찾아요.'),
    ).toBeVisible();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await expect(tiles).toHaveCount(3);
    await expect(status).toHaveText(`${LONGEST}를 넣었어요 · 3명`);
    // A typed name, ↓ to its second row, ↑ back, Enter; the query is selected, so typing replaces it.
    await page.keyboard.type('미카');
    const rows = part.getByRole('option');
    await expect(rows.first()).toHaveClass(/is-active/);
    await page.keyboard.press('ArrowDown');
    await expect(rows.nth(1)).toHaveClass(/is-active/);
    await page.keyboard.press('ArrowUp');
    await expect(rows.first()).toHaveClass(/is-active/);
    const first = (await rows.first().textContent()) ?? '';
    await page.keyboard.press('Enter');
    await expect(tiles).toHaveCount(4);
    await expect(status).toContainText('넣었어요 · 4명');
    expect(
      await box.evaluate(
        (input: HTMLInputElement) => (input.selectionEnd ?? 0) - (input.selectionStart ?? 0),
      ),
    ).toBe(2);
    await page.keyboard.press('Escape');
    await expect(box).toHaveValue('');
    await expect(box).toBeFocused();
    // Shift+Tab into the tiles: ← →, N, Enter takes no one out, Delete takes that copy out.
    await page.keyboard.press('Shift+Tab');
    await expect(tiles.first()).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(tiles.nth(3)).toBeFocused();
    await page.keyboard.press('n');
    await expect(status).toContainText('New를');
    await page.keyboard.press('Enter');
    await expect(tiles).toHaveCount(4);
    await page.keyboard.press('Delete');
    await expect(tiles).toHaveCount(3);
    await expect(status).toContainText('뺐어요 · 3명');
    await expect(tiles.nth(2)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(box).toBeFocused();
    expect(first.length).toBeGreaterThan(0);
    await expect(part.getByText('내 학생', { exact: true })).toHaveCount(0);
    // A student not in 내 학생 comes New: its corner is the 44px press area (expectNewCorner).
    await box.fill(MORE[0].name);
    await page.keyboard.press('Enter');
    await box.fill('');

    for (const width of [320, 390, 1280, 1440, 1920]) {
      await expectFits(page, width, `모집 학생 목록 ${scheme} ${width}`);
      await expectOneLine(page, `모집 학생 목록 ${scheme} ${width}`);
      // No cut ring at the first or last tile.
      for (const index of [0, 2]) {
        await tiles.nth(index).focus();
        expect
          .soft(await ringCut(page, '.rr-picks .rr-tile', index), `tile ${index} ring at ${width}`)
          .toEqual([]);
      }
      // The search is the common 44px.
      const field = await part.locator('.picker-search-input').boundingBox();
      expect.soft(Math.round(field?.height ?? 0), `search height at ${width}`).toBe(44);
      await box.fill('');
      // The pickup row at every width: the name on one line, the tag inside the row. Beside the
      // name the row is the common 44px with its words in the middle; on a narrow search the tag
      // goes under the name.
      const row = await part
        .getByRole('option')
        .first()
        .evaluate((option) => {
          const name = option.querySelector('.student-name') as HTMLElement;
          const tag = option.querySelector('.rr-row-pickup') as HTMLElement;
          const range = document.createRange();
          range.selectNodeContents(name);
          const tops = new Set(
            [...range.getClientRects()]
              .filter((rect) => rect.width > 0)
              .map((rect) => Math.round(rect.top)),
          );
          const box = option.getBoundingClientRect();
          const drawn = tag.getBoundingClientRect();
          return {
            nameLines: tops.size,
            tagInside: drawn.right <= box.right + 0.5 && drawn.bottom <= box.bottom + 0.5,
            under: drawn.top >= name.getBoundingClientRect().bottom - 1,
            height: Math.round(box.height),
          };
        });
      expect.soft(row.nameLines, `the pickup name lines at ${width}`).toBe(1);
      expect.soft(row.tagInside, `the pickup tag inside its row at ${width}`).toBe(true);
      if (!row.under) {
        expect.soft(row.height, `row height at ${width}`).toBe(44);
        expect
          .soft(await offCentre(page, '.rr-star3 .picker-row'), `row words at ${width}`)
          .toBeLessThanOrEqual(1);
      }
      // The tag stays beside the name from a desktop window.
      if (width >= 1280) expect.soft(row.under, `the tag beside the name at ${width}`).toBe(false);
      await expectNewCorner(page, width);
    }
  });
}

test('the 스택 "?" opens its drawn gauge when the picture is missing, and two lines from a key and a pointer, per scope (94.2)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page);
  // Not uploaded yet, or taken down: the files answer 404 and the bubble draws its own gauge.
  await serveStackHelp(page, { missing: true });
  for (const [id, scope] of [
    [1, 'regular'],
    [2, 'special'],
  ] as const) {
    await page.goto(`/me/recruitment/${id}`);
    const part = page.getByRole('main').getByRole('region', { name: '스택' });
    const help = part.getByRole('button', { name: '스택 도움말' });
    const bubble = part.getByRole('note');
    await help.focus();
    await page.keyboard.press('Enter');
    await expect(bubble).toBeVisible();
    await expect(bubble.locator(`.rr-stack-picture.is-${scope}`)).toHaveCount(1);
    await expect(
      bubble.getByRole('img', { name: '게임 모집 화면의 스택 막대: 말풍선 숫자가 스택' }),
    ).toBeVisible();
    // Our own drawing: no picture file, no student face.
    await expect(bubble.locator('img')).toHaveCount(0);
    await expect(bubble.locator('.inline-help-line')).toHaveText([
      '모집할 때마다 1씩 쌓이고, 이 배너의 픽업 학생이 나오면 0으로 돌아가요.',
      '시작 스택은 모집하기 전, 끝 스택은 모집한 뒤 게임 모집 화면의 숫자를 적어 주세요.',
    ]);
    await expect(bubble.getByRole('link')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(bubble).toBeHidden();
    await help.click();
    await expect(bubble).toBeVisible();
    for (const width of [320, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      const drawn = await bubble.boundingBox();
      expect
        .soft(
          (drawn?.x ?? -1) >= 0 && (drawn?.x ?? 0) + (drawn?.width ?? 0) <= width,
          `bubble at ${width}`,
        )
        .toBe(true);
    }
    await page.setViewportSize({ width: 1280, height: 900 });
  }
});

/** A made-up PNG of [width] × [height], one flat colour: never the real picture. */
function madeUpPng(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const head = Buffer.alloc(4);
    head.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([head, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.alloc(1 + width * 3, 0xc8);
  row[0] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const WIDE_PNG = madeUpPng(850, 222);
const NARROW_PNG = madeUpPng(630, 160);

/**
 * Answers the 스택 help pictures (spec 11.1) at the addresses the server gives, with made-up PNGs
 * of their sizes, or 404 when [missing]. Returns the file names asked for, in order.
 */
async function serveStackHelp(page: Page, { missing = false } = {}): Promise<string[]> {
  const asked: string[] = [];
  await page.route('**/images/ui/stack-help/*', (route) => {
    const name = new URL(route.request().url()).pathname.split('/').pop() ?? '';
    asked.push(name);
    if (missing) return route.fulfill({ status: 404, body: '' });
    return route.fulfill({
      contentType: 'image/png',
      body: name.includes('-narrow') ? NARROW_PNG : WIDE_PNG,
    });
  });
  return asked;
}

for (const scheme of ['light', 'dark'] as const) {
  test(`the 스택 "?" shows the wide picture from 21.5rem of bubble content and the narrow one below, never past its size, in ${scheme} (spec 11.1, 94.2)`, async ({
    page,
    browserName,
  }) => {
    test.setTimeout(180_000);
    if (scheme === 'dark') await applyDarkTheme(page);
    await signUp(page, MEMBER_SUBJECT, '모집회원');
    await serve(page);
    const asked = await serveStackHelp(page);
    for (const [id, file] of [
      [1, 'normal'],
      [2, 'limited'],
    ] as const) {
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(`/me/recruitment/${id}`);
        const part = page.getByRole('main').getByRole('region', { name: '스택' });
        const bubble = part.getByRole('note');
        asked.length = 0;
        await part.getByRole('button', { name: '스택 도움말' }).click();
        const shown = bubble.getByRole('img', {
          name: '게임 모집 화면의 스택 막대: 말풍선 숫자가 스택',
        });
        await expect(shown).toBeVisible();
        await expect
          .poll(() => shown.evaluate((img: HTMLImageElement) => img.naturalWidth))
          .toBeGreaterThan(0);
        const drawn = await bubble.evaluate((note) => {
          const style = getComputedStyle(note);
          const content =
            note.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
          const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
          const visible = [...note.querySelectorAll('img')].filter(
            (img) => getComputedStyle(img).display !== 'none',
          );
          const box = note.getBoundingClientRect();
          window.scrollTo(9999, window.scrollY);
          return {
            wide: content >= 21.5 * rem,
            visible: visible.map((img) => ({
              src: new URL(img.src).pathname,
              width: img.getBoundingClientRect().width,
              height: img.getBoundingClientRect().height,
              filter: getComputedStyle(img).filter,
            })),
            content,
            inside: box.left >= 0 && box.right <= window.innerWidth,
            sideways: window.scrollX,
          };
        });
        const where = `${file} at ${width} (${scheme}, content ${drawn.content}px)`;
        const [natural, ratio] = drawn.wide ? [425, 850 / 222] : [315, 630 / 160];
        const name = drawn.wide ? `${file}.png` : `${file}-narrow.png`;
        expect
          .soft(
            drawn.visible.map((img) => img.src),
            where,
          )
          .toEqual([`/images/ui/stack-help/${name}`]);
        const img = drawn.visible[0];
        expect
          .soft(img.width, `${where}: never past its natural width`)
          .toBeLessThanOrEqual(natural + 0.5);
        expect
          .soft(
            Math.abs(img.width - Math.min(natural, drawn.content)),
            `${where}: as wide as it may be`,
          )
          .toBeLessThanOrEqual(1);
        expect
          .soft(Math.abs(img.width / img.height - ratio), `${where}: its shape kept`)
          .toBeLessThan(0.05);
        expect.soft(img.filter, `${where}: no filter`).toBe('none');
        expect.soft(drawn.inside, `${where}: the bubble inside the window`).toBe(true);
        expect.soft(drawn.sideways, `${where}: no sideways scroll`).toBe(0);
        // The hidden picture is not fetched (lazy and display:none). Chromium only: WebKit may
        // fetch the hidden file once.
        if (browserName === 'chromium') {
          expect.soft(asked, `${where}: only the shown file fetched`).toEqual([name]);
        }
        await expect(bubble.locator('.rr-stack-picture')).toHaveCount(0);
        // The wide one only with the bubble's full 24rem: 1280 yes, the phones no.
        expect.soft(drawn.wide, `${where}: wide`).toBe(width === 1280);
      }
    }
  });
}

// The focus never falls to the page when the last copy goes (QA on PR 469: BODY once in two runs).
// Five rounds by key and five by pointer, so an intermittent miss shows.
test('the focus goes to the search box each time the last copy goes, by key and by pointer (94.1)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page);
  await page.goto('/me/recruitment/1');
  const part = page.getByRole('main').getByRole('region', { name: '모집 학생 목록' });
  const box = part.getByRole('combobox', { name: '이름으로 찾기' });
  const tiles = part.getByRole('list', { name: '나온 학생' }).locator('.rr-tile');
  await expect(tiles).toHaveCount(1);
  // Three copies, then three quick removals of the first tile (QA: the same refocus value twice
  // in a row skipped the move). Enter on the box puts this banner's pickup back.
  await box.focus();
  for (const by of ['key', 'pointer'] as const) {
    for (let round = 0; round < 5; round += 1) {
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await expect(tiles).toHaveCount(3);
      if (by === 'key') {
        await tiles.first().focus();
        for (let copy = 0; copy < 3; copy += 1) await page.keyboard.press('Delete');
      } else {
        for (let copy = 0; copy < 3; copy += 1) await tiles.first().click();
      }
      await expect(tiles).toHaveCount(0);
      await expect(box, `${by} round ${round + 1}`).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(tiles).toHaveCount(1);
      // The copy added after the last one went is the tiles' Tab stop (review R4-F1).
      await page.keyboard.press('Shift+Tab');
      await expect(tiles.first(), `${by} round ${round + 1}: Tab stop`).toBeFocused();
      await box.focus();
    }
  }
});

test('반천장 실패 is counted from the tags in manual mode; the unnamed mode keeps its stepper (94.3)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page);
  await page.goto('/me/recruitment/1');
  const main = page.getByRole('main');
  // 직접 고름 makes the record manual: the toggles, and the counted line in place of the stepper.
  await main
    .getByRole('group', { name: '천장 계산' })
    .getByRole('button', { name: '직접 고름' })
    .click();
  const box = main.locator('.rr-result-box.is-manual');
  await expect(box).toBeVisible();
  await expect(main.getByRole('button', { name: '반천장 실패 늘리기' })).toHaveCount(0);
  await expect(box.locator('.rr-counted')).toHaveText('반천장 실패0번직접 적지 않아요');
  await box
    .getByRole('group', { name: LONG_STUDENT })
    .getByRole('button', { name: '천장', exact: true })
    .click();
  await expect(box.locator('.rr-counted')).toHaveText(
    '반천장 실패1번천장 1번에서 셈 · 직접 적지 않아요',
  );
  for (const width of [320, 390, 1440]) {
    await expectFits(page, width, `counted ${width}`);
    await expectOneLine(page, `counted ${width}`);
  }
  // 학생은 적지 않기 keeps the typed count in 설정 (72.6).
  await main.getByRole('switch', { name: '학생은 적지 않기' }).click();
  await expect(main.getByRole('button', { name: '반천장 실패 늘리기' })).toBeVisible();
});

test('이 기록 삭제 is the page’s last thing: under 메모 from 64rem, after 저장할 내용 under it (94.4)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  const sent = await serve(page);
  // A new record has none.
  await page.goto('/me/recruitment/3');
  await expect(page.getByRole('main').getByRole('textbox', { name: '모집' })).toBeVisible();
  await expect(page.getByRole('button', { name: '이 기록 삭제' })).toHaveCount(0);
  await page.goto('/me/recruitment/1');
  const main = page.getByRole('main');
  const opener = main.getByRole('button', { name: '이 기록 삭제' });
  await expect(main.locator('.rr-summary .rr-actions > *')).toHaveText(['취소', '저장']);
  for (const width of [320, 390, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const memo = await main.getByRole('region', { name: '메모' }).boundingBox();
    const summary = await main.locator('.rr-summary').boundingBox();
    const place = await opener.boundingBox();
    if (!memo || !summary || !place) throw new Error('the parts are not drawn');
    expect.soft(place.y, `below 메모 at ${width}`).toBeGreaterThan(memo.y + memo.height);
    if (width < 1024) {
      expect
        .soft(place.y, `after 저장할 내용 at ${width}`)
        .toBeGreaterThan(summary.y + summary.height);
    } else {
      // In the form column, not beside 저장.
      expect
        .soft(Math.round(place.x), `in the form column at ${width}`)
        .toBeLessThan(Math.round(summary.x));
    }
    expect.soft(Math.round(place.height), `delete height at ${width}`).toBe(44);
    expect
      .soft(await offCentre(page, '.rr-delete .text-action'), `delete words at ${width}`)
      .toBeLessThanOrEqual(1);
    await expectFits(page, width, `delete ${width}`);
  }
  await opener.click();
  const dialog = page.getByRole('dialog', { name: '기록 삭제' });
  await expect(dialog.getByRole('button', { name: '취소' })).toBeFocused();
  await dialog.getByRole('button', { name: '삭제' }).click();
  await expect(page).toHaveURL(/\/me\/recruitment$/);
  expect(sent.map((each) => each.method)).toEqual(['DELETE']);
});

test('the New 학생을 내 학생에 help opens on screen at 390 and Esc closes it (72.5)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/me/recruitment/1');
  // The last line of 모집 학생 목록 from 2026-12-28 (72.6).
  const settings = page.getByRole('main').getByRole('region', { name: '모집 학생 목록' });
  const help = settings.getByRole('button', { name: 'New 학생을 내 학생에 도움말' });
  const bubble = settings.getByRole('note');
  // Hover opens nothing, as the page help (user 2026-12-23).
  await help.hover();
  await page.waitForTimeout(400);
  await expect(bubble).toHaveCount(0);
  await help.click();
  await expect(bubble).toBeVisible();
  const box = await bubble.boundingBox();
  expect(box && box.x >= 0 && box.x + box.width <= 390, 'inside the window').toBe(true);
  await page.keyboard.press('Escape');
  await expect(bubble).toBeHidden();
});

test('바로 추가 brings the added notice and 되돌리기 as an action toast (72.7, 65.5)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  const sent = await serve(page);
  await page.route('**/api/v1/me/students/*', (route) => {
    const request = route.request();
    sent.push({ method: request.method(), url: request.url(), body: null });
    return route.fulfill({ status: 204 });
  });
  // The form hands the list what the save added, as after a save with 바로 추가.
  await page.goto('/me/recruitment');
  await page.evaluate(() => {
    window.history.replaceState(
      {
        usr: {
          added: [
            { studentId: 90001, name: '세리나(크리스마스)', updatedAt: '2026-12-01T00:00:00Z' },
          ],
        },
        key: 'x',
        idx: 0,
      },
      '',
    );
  });
  await page.reload();
  const notice = page.locator('.toast', { hasText: '내 학생에 추가했어요.' });
  await expect(notice).toBeVisible();
  // The toast's action keeps its 44px press box at every width (65.4).
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const height =
      (await notice.getByRole('button', { name: '되돌리기' }).boundingBox())?.height ?? 0;
    expect.soft(Math.round(height), `되돌리기 at ${width}`).toBe(44);
  }
});

// 63.5 on a wide window: the picker's tools row stretched the search to the dropdown's height
// with its label (about 70px) and let it run the whole row. The search keeps its 44px, ends on the
// dropdown's foot and stops at 28rem; on a phone it keeps its 44px too.
test('the picker search is 44px, on the dropdown foot and at most 28rem wide', async ({ page }) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page);
  await page.goto('/me/recruitment/new');
  await expect(page.getByRole('main').getByRole('radio')).toHaveCount(3);
  for (const width of [1920, 1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const search = await page.locator('.rr-picker-tools .rr-search').boundingBox();
    const box = await page.locator('.rr-picker-tools .dropdown-box').boundingBox();
    if (!search || !box) throw new Error('the picker tools are not drawn');
    expect(Math.abs(search.height - 44), `search height at ${width}`).toBeLessThanOrEqual(1);
    if (width === 390) continue;
    expect(Math.abs(search.y + search.height - (box.y + box.height))).toBeLessThanOrEqual(1);
    expect(search.width).toBeLessThanOrEqual(28 * 16 + 0.5);
  }
});

// The list after the 2026-12-23 review (direction.md 85): the rule between the two rules, old-rule
// cards without their empty tags, each ★3 copy as its own portrait, the stack help bubble and the
// total only on a card, in both themes.
const RULE = '2026년 11월 10일 모집 규칙 변경';
const STACK_HELP =
  '모집할 때마다 1씩 쌓이고, 이 배너의 픽업 학생이 나오면 0으로 돌아가요.' +
  '게임의 숫자와 다르면 다음 기록의 시작 스택에 게임 숫자를 적어 주세요.';
const CARD_STARS = Array.from({ length: 16 }, (_, index) =>
  student(81_001 + index, index % 2 ? `학생${index + 1}(아르바이트)` : `학생${index + 1}`),
);
const OCTOBER = { periodId: 20, startsAt: '2026-10-27T02:00:00Z', endsAt: '2026-11-10T02:00:00Z' };
const OLD = banner(4, '학생옛날', { ...OCTOBER, stackScope: 'none', event: null });
const OLD_MISS = banner(5, '학생옛둘', { ...OCTOBER, stackScope: 'none', event: null });
const NO_SCOPE = banner(6, '학생새것', { stackScope: 'none', event: null });
const natural = (b: ReturnType<typeof banner>) => ({
  studentId: b.pickups[0].id,
  kind: 'pickup',
  pityTag: 'natural',
  tagSource: 'auto',
  isNew: false,
});

for (const scheme of ['light', 'dark'] as const) {
  test(`the list shows the rule, bare old-rule cards, every ★3 copy and the stack help, 320 to 1920 (${scheme})`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    // Dark is the site's own setting, not the OS's (direction.md 2.6).
    if (scheme === 'dark') await applyDarkTheme(page);
    await signUp(page, MEMBER_SUBJECT, '모집회원');
    const pickupId = LONG.pickups[0].id;
    // Twenty copies in the order entered: the pickup three times, every copy carrying its New.
    const order = [
      81_001,
      pickupId,
      81_002,
      pickupId,
      ...CARD_STARS.slice(2).map((each) => each.id),
      pickupId,
      81_003,
    ];
    const copies = order.map((studentId) => ({
      studentId,
      kind: studentId === pickupId ? 'pickup' : 'other',
      pityTag: studentId === pickupId ? 'natural' : null,
      tagSource: 'auto',
      isNew: studentId === pickupId || studentId === 81_001,
    }));
    await serve(page, {
      gacha: true,
      more: [
        ...CARD_STARS,
        ...[OLD, OLD_MISS, NO_SCOPE].map((b) => student(b.pickups[0].id, b.pickups[0].name)),
      ],
      records: [
        record(LONG, { star3Count: copies.length, students: copies }),
        record(PLAIN, { students: [], star3Count: 0, startStack: 7, endStack: 77 }),
        record(NO_SCOPE, { students: [natural(NO_SCOPE)], memo: null }),
      ],
      older: [
        {
          id: 20,
          startsAt: OCTOBER.startsAt,
          endsAt: OCTOBER.endsAt,
          pulls: 140,
          mileageTickets: null,
          exchanges: {
            points: 140,
            students: [],
            pointsLeft: 140,
            canExchange: false,
            warnings: [],
            checkNeeded: false,
            pickups: [OLD.pickups[0], OLD_MISS.pickups[0]],
          },
          records: [
            record(OLD, { students: [natural(OLD)], startStack: null, endStack: null, memo: null }),
            record(OLD_MISS, {
              students: [],
              star3Count: 0,
              startStack: null,
              endStack: null,
              memo: null,
            }),
          ],
        },
      ],
    });
    await page.goto('/me/recruitment');
    const main = page.getByRole('main');

    // 85.1: the rule between the period from 2026-11-10 and the one before it.
    await expect(main.getByRole('separator', { name: RULE })).toHaveText(RULE);
    expect(
      await main
        .locator('.rr-period, [role="separator"]')
        .evaluateAll((all) => all.map((each) => (each.matches('.rr-period') ? 'period' : 'rule'))),
    ).toEqual(['period', 'rule', 'period']);

    // 85.2: an old-rule card says no 스택 없음, 그냥 나옴 or 11월 10일 이전 배너; a new-rule one keeps both.
    const old = main.getByRole('article', { name: '학생옛날' });
    for (const word of ['스택 없음', '그냥 나옴', '11월 10일 이전 배너']) {
      await expect(old).not.toContainText(word);
    }
    await expect(old.locator('.rr-result')).toHaveCount(0);
    await expect(main.getByRole('article', { name: '학생옛둘' }).locator('.rr-result')).toHaveText(
      '픽업 못 얻음',
    );
    const fresh = main.getByRole('article', { name: '학생새것' });
    await expect(fresh.getByText('스택 없음')).toBeVisible();
    await expect(fresh.getByText('그냥 나옴')).toBeVisible();

    // 85.5: every card shows the total only.
    expect(
      await main.locator('.rr-card .rr-pulls').evaluateAll((all) => all.map((e) => e.textContent)),
    ).toEqual(Array(5).fill('70회'));

    // 85.3: each copy its own portrait in the saved order, New on a student's first copy only.
    const card = main.getByRole('article', { name: LONG_STUDENT });
    const stars = card.getByRole('list', { name: '★3 20명' });
    const names = new Map(
      [...CARD_STARS, student(pickupId, LONG_STUDENT)].map((each) => [each.id, each.name]),
    );
    expect(
      await stars
        .locator('.portrait-name')
        .evaluateAll((all) => all.map((name) => name.getAttribute('title'))),
    ).toEqual(order.map((id) => names.get(id)));
    const marks = await stars.getByRole('listitem').evaluateAll((items) =>
      items.map((item) => ({
        isNew: item.querySelector('.pickup-new') !== null,
        pickup: item.querySelector('.rr-pu') !== null,
      })),
    );
    const at = (key: 'isNew' | 'pickup') =>
      marks.flatMap((mark, index) => (mark[key] ? [index] : []));
    expect(at('isNew')).toEqual([0, 1]);
    expect(at('pickup')).toEqual([1, 3, 18]);
    await expect(card.locator('.rr-count-badge')).toHaveCount(0);

    // 85.4: the "?" after 모집 스택 opens on a key press, two sentences and no link; Esc closes it.
    const stacks = main.locator('.rr-stacks');
    await expect(stacks.locator('.hint')).toHaveCount(0);
    const help = stacks.getByRole('button', { name: '모집 스택 도움말' });
    await help.focus();
    await page.keyboard.press('Enter');
    const note = stacks.getByRole('note');
    await expect(note).toHaveText(STACK_HELP);
    await expect(note.getByRole('link')).toHaveCount(0);

    for (const width of [320, 390, 1440, 1920]) {
      // No sideways scroll, and no serious axe finding with the bubble open.
      await expectFits(page, width, `85 ${scheme} ${width}`);
      await expectOneLine(page, `85 ${scheme} ${width}`);
      const sideways = await page.evaluate(() => {
        window.scrollTo(9999, window.scrollY);
        const x = window.scrollX;
        window.scrollTo(0, window.scrollY);
        return x;
      });
      expect.soft(sideways, `85 ${scheme} ${width}: no sideways scroll`).toBe(0);
      const inside = await page.evaluate(() => {
        const bubble = document.querySelector('.rr-stacks [role="note"]')?.getBoundingClientRect();
        const room = document.documentElement.getBoundingClientRect().width;
        return bubble ? bubble.left >= 0 && bubble.right <= room : false;
      });
      expect.soft(inside, `85 ${scheme} ${width}: the bubble inside the window`).toBe(true);
      // The long ★3 list wraps inside its card; every Pick Up! stays in it.
      const kept = await card.evaluate((article) => {
        const own = article.getBoundingClientRect();
        return [...article.querySelectorAll('.rr-stars .portrait, .rr-stars .rr-pu')].every(
          (each) => {
            const box = each.getBoundingClientRect();
            return box.left >= own.left - 0.5 && box.right <= own.right + 0.5;
          },
        );
      });
      expect.soft(kept, `85 ${scheme} ${width}: the ★3 list inside the card`).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(note).toHaveCount(0);
    await expect(help).toBeFocused();
    // A pointer opens it too, and a press outside closes it.
    await help.click();
    await expect(note).toHaveText(STACK_HELP);
    await main.getByRole('heading', { level: 1 }).click();
    await expect(note).toHaveCount(0);

    // A search that leaves one side shows no rule.
    await main.getByRole('textbox', { name: '학생·이벤트 이름 찾기' }).fill('학생둘');
    await expect(main.getByRole('article')).toHaveCount(1);
    await expect(main.getByRole('separator', { name: RULE })).toHaveCount(0);

    // 85.5: the split and the amount stay on the record's own page. From 2026-11-10 that is the
    // total with 다른 티켓 and 무료 (72.1), and the period's 청휘석: three 70/10/10 records make 210
    // pulls, 4 mileage tickets and 30 + 30 more, so 110 paid × 120.
    if (scheme === 'light') {
      await main.getByRole('textbox', { name: '학생·이벤트 이름 찾기' }).fill('');
      await page.getByRole('link', { name: `${LONG_STUDENT} 기록 편집` }).click();
      for (const [name, value] of [
        ['모집', '70'],
        ['다른 티켓', '10'],
        ['무료', '10'],
      ]) {
        await expect(main.getByRole('textbox', { name, exact: true })).toHaveValue(value);
      }
      await expect(main.locator('.rr-sum')).toContainText('이번 기간 쓴 청휘석 13,200개');
    }
  });
}

test('the 다른 티켓 error keeps 무료 level, and the fold toggle is as wide as its words (72.1)', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page);
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/me/recruitment/1');
    const main = page.getByRole('main');
    // The record's 10 다른 티켓 and 10 무료 open the fold; 5 pulls is fewer than both (plan 5.7 P5).
    await main.getByRole('textbox', { name: '모집' }).fill('5');
    await main.getByRole('button', { name: '저장' }).click();
    await expect(main.getByText('다른 티켓과 무료는 모집 횟수보다 많을 수 없어요.')).toBeVisible();
    const top = async (name: string) =>
      (await main.getByRole('textbox', { name, exact: true }).boundingBox())?.y ?? -1;
    const drop = Math.abs((await top('다른 티켓')) - (await top('무료')));
    expect.soft(drop, `다른 티켓 and 무료 tops at ${width}`).toBeLessThanOrEqual(1);
    const fold = main.getByRole('button', { name: '티켓·무료 나눠 적기' });
    const box = await fold.boundingBox();
    const part = await main.getByRole('region', { name: '모집 횟수' }).boundingBox();
    expect.soft(box?.height ?? 0, `fold toggle height at ${width}`).toBeGreaterThanOrEqual(44);
    expect
      .soft(box?.width ?? 0, `fold toggle width at ${width}`)
      .toBeLessThan((part?.width ?? 0) / 2);
  }
});

// The old rule's period block (direction.md 78.1, plan 12.1): portraits, and the button up to the cap.
const MISAKI = student(95_001, '쇼쿠호 미사키');
const OLD_PERIOD = { id: 20, startsAt: '2026-10-27T02:00:00Z', endsAt: '2026-11-10T02:00:00Z' };
const OLD_BANNER = banner(4, LONG_STUDENT, {
  periodId: 20,
  startsAt: OLD_PERIOD.startsAt,
  endsAt: OLD_PERIOD.endsAt,
  stackScope: 'none',
  event: null,
  pickups: [LONG.pickups[0]],
});

/**
 * Serves a period before 2026-11-10 with [points] and the exchanges a PUT leaves, in place of the
 * list; a student is New on its first exchange unless the PUT turns it off. [state.answer] gives the
 * save's newStudents from the students it added.
 */
async function serveOldPeriod(page: Page, start: { points: number; students: number[] }) {
  type NewStudents = { offered: number[]; added: { studentId: number; updatedAt: string }[] };
  const state = {
    ...start,
    offNew: new Set<number>(),
    answer: (_added: number[]): NewStudents => ({ offered: [], added: [] }),
  };
  // Each with its banner's kind, as the server gives it (78.1, 94.1).
  const pickups = [
    { ...LONG.pickups[0], bannerType: 'pickup' },
    { id: MISAKI.id, name: MISAKI.name, collectionUrl: ART, bannerType: 'special_pickup' },
  ];
  const block = () => {
    const allowed = Math.floor(state.points / 200);
    const n = state.students.length;
    return {
      points: state.points,
      students: state.students.map((id, index) => ({
        ...(pickups.find((each) => each.id === id) as (typeof pickups)[number]),
        isNew: state.students.indexOf(id) === index && !state.offNew.has(id),
        // 미사키 as a 한정 banner's pickup, for the rim (78.1, 2026-12-28).
        bannerType: id === MISAKI.id ? 'special_pickup' : 'pickup',
      })),
      pointsLeft: Math.max(0, state.points - 200 * n),
      canExchange: n < allowed,
      warnings: n > allowed ? [{ code: 'exchangesBeyondPoints', value: allowed }] : [],
      checkNeeded: false,
      pickups,
    };
  };
  await page.route('**/api/v1/me/recruitment', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.periods.push({
      ...OLD_PERIOD,
      pulls: state.points,
      mileageTickets: null,
      exchanges: block(),
      records: [],
    });
    await route.fulfill({ response, json: body });
  });
  await page.route('**/api/v1/me/recruitment/periods/20/exchanges', (route) => {
    const sent = (
      route.request().postDataJSON() as { students: { studentId: number; isNew?: boolean }[] }
    ).students;
    const before = new Set(state.students);
    state.students = sent.map((each) => each.studentId);
    for (const each of sent) {
      if (each.isNew === false) state.offNew.add(each.studentId);
      if (each.isNew === true) state.offNew.delete(each.studentId);
    }
    const added = [...new Set(state.students)].filter((id) => !before.has(id));
    return route.fulfill({ json: { ...block(), newStudents: state.answer(added) } });
  });
  return state;
}

/** At each width: nothing sideways, the label and button on one line and whole (78.3). */
async function expectExchangeRowFits(page: Page, what: string) {
  // Then the widest window whose rr container is under 40rem, where the list's gap narrows to 7px.
  const container = async (width: number) => {
    await page.setViewportSize({ width, height: 900 });
    return page.locator('.rr-page').evaluate((element) => element.clientWidth);
  };
  let [narrow, wide] = [390, 1280];
  while (wide - narrow > 1) {
    const middle = Math.floor((narrow + wide) / 2);
    if ((await container(middle)) < 640) narrow = middle;
    else wide = middle;
  }
  for (const width of [320, 390, 1280, 1440, 1920, narrow]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => document.fonts.ready);
    const sideways = await page.evaluate(() => {
      window.scrollTo(9999, window.scrollY);
      const x = window.scrollX;
      window.scrollTo(0, window.scrollY);
      return x;
    });
    expect.soft(sideways, `${what} ${width}: no sideways scroll`).toBe(0);
    await expectFits(page, width, `${what} ${width}`);
    const names = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('.rr-exchange-label, .rr-exchanges .ig-sub')]
        .filter((element) => {
          // The words' own line boxes: a 44px button is taller than its one line of text.
          const range = document.createRange();
          range.selectNodeContents(element);
          const rects = [...range.getClientRects()].filter((r) => r.width > 0);
          const tops = rects.map((r) => r.top);
          // Two sizes on one line differ by a few pixels; a second line is a whole line lower.
          const wrapped = Math.max(...tops) - Math.min(...tops) > 10;
          // Cut: the words reach past the box (scrollWidth also counts the off plate's dashed outline).
          const box = element.getBoundingClientRect();
          const cut = rects.some((r) => r.left < box.left - 0.5 || r.right > box.right + 0.5);
          return wrapped || cut;
        })
        .map((element) => element.textContent),
    );
    expect.soft(names, `${what} ${width}: one line, not cut`).toEqual([]);
    // Each × stays inside the window and does not cover the next portrait.
    const loose = await page.evaluate(
      () =>
        [...document.querySelectorAll('.rr-exchange-list .portrait')].filter((item, index, all) => {
          const remove = item.querySelector('.rr-exchange-remove')?.getBoundingClientRect();
          const next = all[index + 1]?.getBoundingClientRect();
          if (!remove) return true;
          const sameRow = next && Math.abs(next.top - item.getBoundingClientRect().top) < 1;
          return remove.right > window.innerWidth || (sameRow && remove.right > next.left);
        }).length,
    );
    expect.soft(loose, `${what} ${width}: × in place`).toBe(0);
    // 초회 clear of the next portrait's New (PR 609 review).
    const beside = await firstMarkClearance(page, '.rr-exchange-list');
    console.log(`clearance exchange ${what} ${width}: ${JSON.stringify(beside)}`);
    for (const gap of beside.gaps) {
      expect.soft(gap, `${what} ${width}: 초회 clear of the next New`).toBeGreaterThan(0);
    }
  }
}

for (const scheme of ['light', 'dark'] as const) {
  test(`the old-rule period block of a period with no record left shows portraits in their kind rims, with New and ×, 320 to 1920 (${scheme})`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    if (scheme === 'dark') await applyDarkTheme(page);
    await signUp(page, MEMBER_SUBJECT, '모집회원');
    await serve(page, { more: [MISAKI], gacha: true });
    // A period with no record left keeps its × and New (78.1, 2026-12-28); with a record the row
    // only shows them, and the exchanges are set in the form (94.1).
    const state = await serveOldPeriod(page, {
      points: 650,
      students: [LONG.pickups[0].id, MISAKI.id, LONG.pickups[0].id],
    });
    await page.goto('/me/recruitment');
    const block = page.locator('.rr-period:has(.is-points)');
    // Points do not carry over: the heading gives only the recorded pulls (user, 2026-12-27).
    await expect(block.locator('.rr-period-head')).toContainText('기록한 모집 650회');
    await expect(block.locator('.rr-period-head')).not.toContainText('모집 포인트');
    const row = block.getByRole('group', { name: /천장 교환/ });
    const add = block.getByRole('button', { name: '천장 교환' });
    const portraits = row.locator('.rr-exchange-list > .portrait');
    await expect(portraits).toHaveCount(3);
    await expect(row.locator('.rr-exchange-label')).toHaveText('천장 교환 3명');
    // 초회 and New once per student: on the first two portraits, not the repeat.
    expect(
      await portraits.evaluateAll((items) =>
        items.map((item) => [
          item.querySelector('.first-mark') !== null,
          item.querySelector('.rr-new-corner')?.getAttribute('aria-pressed') ?? null,
        ]),
      ),
    ).toEqual([
      [true, 'true'],
      [true, 'true'],
      [false, null],
    ]);
    await expect(add).toHaveCount(0);
    await expect(block.getByText('모집 200회마다 1명')).toHaveCount(0);
    // The kind rim: 미사키's 한정 banner, the others 통상.
    expect(
      await portraits.evaluateAll((items) =>
        items.map((item) => (item.className.match(/is-rim-(\w+)/) ?? [])[1] ?? null),
      ),
    ).toEqual(['regular', 'limited', 'regular']);
    await expectExchangeRowFits(page, `three exchanges ${scheme}`);

    // New's hover rings the sticker only; the 50 × 44 press area paints nothing.
    const corner = row.getByRole('button', { name: `${MISAKI.name} New 표시` });
    await corner.hover();
    expect(
      await corner.evaluate((button) => [
        getComputedStyle(button).backgroundColor,
        getComputedStyle(button.querySelector('.pickup-new') as HTMLElement).outlineStyle,
      ]),
    ).toEqual(['rgba(0, 0, 0, 0)', 'solid']);
    // The ×: the error edge at rest, the error ground on hover.
    const remove = row.getByRole('button', { name: `${MISAKI.name} 교환 지우기` });
    const ground = () => remove.evaluate((button) => getComputedStyle(button).backgroundColor);
    const rest = await ground();
    await remove.hover();
    await expect.poll(ground).not.toBe(rest);

    // New turned off on the portrait stays off.
    await row.getByRole('button', { name: `${MISAKI.name} New 표시` }).click();
    await expect(row.getByRole('button', { name: `${MISAKI.name} New 표시` })).toHaveAttribute(
      'aria-pressed',
      'false',
    );

    // × takes one out at once; with no record there is no button.
    await remove.click();
    await expect(portraits).toHaveCount(2);
    await expect(add).toHaveCount(0);
    expect(state.students).toEqual([LONG.pickups[0].id, LONG.pickups[0].id]);

    // Records corrected under 200 after two exchanges: both stay removable, no button, no warning.
    state.points = 199;
    await page.reload();
    await expect(portraits).toHaveCount(2);
    await expect(add).toHaveCount(0);
    await expect(block.getByText('모집 200회마다 1명')).toHaveCount(0);
    await expect(block.locator('.rr-warning')).toHaveCount(0);
    await expectExchangeRowFits(page, `past the cap ${scheme}`);
  });
}

test('New turned on for an exchange asks to add it to 내 학생 for the period, and with 바로 추가 says it was added (72.7)', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page, { more: [MISAKI], gacha: true });
  // A period with no record left: its row keeps New (78.1); 미사키 starts with New off.
  const state = await serveOldPeriod(page, {
    points: 600,
    students: [LONG.pickups[0].id, MISAKI.id],
  });
  state.offNew.add(MISAKI.id);
  state.answer = () => ({ offered: [MISAKI.id], added: [] });
  await page.goto('/me/recruitment');
  const block = page.locator('.rr-period:has(.is-points)');
  const corner = block.getByRole('button', { name: `${MISAKI.name} New 표시` });
  await corner.click();
  const ask = block.getByRole('group', { name: /New 학생 1명을 내 학생에도 추가할까요/ });
  await expect(ask).toContainText(MISAKI.name);
  await expect(ask).toContainText('건너뛰면 이 기간에서는 다시 묻지 않아요.');
  await expectFits(page, 390, 'exchange question 390');
  // At 1280 the box keeps the form's 40rem, and 추가 and 건너뛰기 sit inside it (rule 21).
  await page.setViewportSize({ width: 1280, height: 900 });
  const fit = await ask.evaluate((box) => {
    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    const outer = box.getBoundingClientRect();
    const buttons = [...box.querySelectorAll('.rr-ask-actions button')].map((each) =>
      each.getBoundingClientRect(),
    );
    return {
      // The drawn box, border and padding included.
      width: outer.width <= 40 * rem + 0.5,
      inside: buttons.length === 2 && buttons.every((each) => each.right <= outer.right + 0.5),
    };
  });
  expect(fit).toEqual({ width: true, inside: true });
  await ask.getByRole('button', { name: '건너뛰기' }).click();
  await expect(ask).toHaveCount(0);
  // No button in a period with no record: the focus goes to the period heading.
  await expect(block.locator('.rr-period-head')).toBeFocused();

  // Off and on again, now with 바로 추가: offered, and added at once.
  state.answer = () => ({ offered: [], added: [] });
  await corner.click();
  await expect(corner).toHaveAttribute('aria-pressed', 'false');
  state.answer = () => ({
    offered: [MISAKI.id],
    added: [{ studentId: MISAKI.id, updatedAt: '2026-12-26T00:00:00Z' }],
  });
  await corner.click();
  const notice = page.locator('.toast', { hasText: '내 학생에 추가했어요.' });
  await expect(notice).toBeVisible();
  await expect(ask).toHaveCount(0);
  await notice.getByRole('button', { name: '되돌리기' }).click();
  await expect(notice).toHaveCount(0);
});

test('the form of an old banner shows the period’s exchanges in 천장 교환, at the cap with no search (94.1)', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page, { more: [MISAKI], gacha: true });
  await serveOldPeriod(page, {
    points: 600,
    students: [LONG.pickups[0].id, MISAKI.id, LONG.pickups[0].id],
  });
  await page.route('**/api/v1/me/recruitment/records/4', (route) =>
    route.fulfill({
      json: {
        banner: OLD_BANNER,
        record: record(OLD_BANNER, {
          students: [],
          star3Count: 0,
          startStack: null,
          endStack: null,
        }),
        prefill: { value: null },
      },
    }),
  );
  await page.goto('/me/recruitment/4');
  await expect(page.getByRole('region', { name: '설정' })).toHaveCount(0);
  const part = page.getByRole('region', { name: '천장 교환' });
  const list = part.getByRole('list', { name: '교환한 학생' });
  await expect(list.getByRole('listitem')).toHaveCount(3);
  await expect(part.locator('.rr-tally')).toHaveText('3 / 3명');
  await expect(part.getByRole('combobox')).toHaveCount(0);
  expect(
    await list
      .getByRole('listitem')
      .evaluateAll((items) =>
        items.map((item) => [
          item.querySelector('.first-mark') !== null,
          item.querySelector('.rr-new-corner')?.getAttribute('aria-pressed') ?? null,
          (item.querySelector('.rr-tile')?.className.match(/is-rim-(\w+)/) ?? [])[1] ?? null,
        ]),
      ),
  ).toEqual([
    [true, 'true', 'regular'],
    [true, 'true', 'limited'],
    [false, null, 'regular'],
  ]);
  for (const width of [390, 1280]) await expectFits(page, width, `form exchanges ${width}`);
});

/**
 * The period heading line (78.2 C, design 2026-12-24): no part split over two rows, and
 * 「직접 고치기」 on the row of the part before it, never alone.
 */
async function expectHeadingUnits(page: Page, what: string): Promise<void> {
  const found = await page
    .locator('.rr-period-head')
    .first()
    .evaluate((head) => {
      const rows = (element: Element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return [...range.getClientRects()].filter((rect) => rect.width > 0);
      };
      const middle = (rect: DOMRect) => rect.top + rect.height / 2;
      const split = [...head.querySelectorAll('.rr-period-days, .rr-nowrap, .rr-quiet')]
        .filter((part) => !part.querySelector('.rr-period-fix'))
        .filter((part) => new Set(rows(part).map((rect) => Math.round(middle(rect)))).size > 1)
        .map((part) => part.textContent);
      const fix = head.querySelector('.rr-period-fix') as HTMLElement;
      // Measured from the action's words, not its box: the box hangs 6px back over the part before
      // it (its 12px padding less the 6px gap), so a part on the same row ends inside the box.
      const words = rows(fix)[0];
      const before = rows(fix.parentElement as HTMLElement).filter(
        (rect) => rect.right <= words.left + 1,
      );
      return {
        split,
        gap: before.length > 0 ? Math.abs(middle(before.at(-1) as DOMRect) - middle(words)) : -1,
      };
    });
  expect.soft(found.split, `${what}: no part split`).toEqual([]);
  expect.soft(found.gap, `${what}: 직접 고치기 on its part's row`).toBeGreaterThanOrEqual(0);
  expect.soft(found.gap, `${what}: 직접 고치기 on its part's row`).toBeLessThanOrEqual(4);
}

/**
 * 「직접 고치기」 with the focus back (design, after PR 461): the 44px press area paints nothing; the
 * ring (2px, 2px out) hugs the word and touches no other words of the heading.
 */
async function expectFixRing(page: Page, what: string): Promise<void> {
  const found = await page
    .locator('.rr-period-head')
    .first()
    .evaluate((head) => {
      const fix = head.querySelector('.rr-period-fix') as HTMLElement;
      const word = fix.querySelector('.rr-period-fix-word') as HTMLElement;
      const own = getComputedStyle(fix);
      const ring = getComputedStyle(word);
      const out = Number.parseFloat(ring.outlineWidth) + Number.parseFloat(ring.outlineOffset);
      const w = word.getBoundingClientRect();
      const box = {
        left: w.left - out,
        right: w.right + out,
        top: w.top - out,
        bottom: w.bottom + out,
      };
      const walker = document.createTreeWalker(head, NodeFilter.SHOW_TEXT);
      const hits: string[] = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (fix.contains(node) || !node.textContent?.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const rect of range.getClientRects()) {
          const overlap =
            Math.min(rect.right, box.right) - Math.max(rect.left, box.left) > 1 &&
            Math.min(rect.bottom, box.bottom) - Math.max(rect.top, box.top) > 1;
          if (rect.width > 0 && overlap) hits.push(node.textContent.trim());
        }
      }
      return {
        visible: fix.matches(':focus-visible'),
        press: [
          own.backgroundColor,
          own.outlineStyle,
          getComputedStyle(fix, '::before').backgroundColor,
        ],
        ring: [ring.outlineStyle, ring.outlineWidth, ring.outlineOffset],
        hits,
      };
    });
  expect.soft(found.visible, `${what}: the focus shows`).toBe(true);
  expect
    .soft(found.press, `${what}: the press area paints nothing`)
    .toEqual(['rgba(0, 0, 0, 0)', 'none', 'rgba(0, 0, 0, 0)']);
  expect.soft(found.ring, `${what}: the ring on the word`).toEqual(['solid', '2px', '2px']);
  expect.soft(found.hits, `${what}: no words under the ring`).toEqual([]);
}

/**
 * The 직접 고치기 footer (design, 2026-12-24): wide, 되돌리기, 취소 and 저장 on one row; narrow, the
 * action on its own row above, 취소 and 저장 on one row below in equal halves.
 */
async function expectFooter(page: Page, what: string, wide: boolean): Promise<void> {
  const boxes = await page
    .locator('.rr-split-dialog .dialog-actions > button')
    .evaluateAll((buttons) =>
      buttons.map((button) => {
        const rect = button.getBoundingClientRect();
        return { middle: rect.top + rect.height / 2, width: rect.width, height: rect.height };
      }),
    );
  const sizes = JSON.stringify(boxes);
  expect.soft(boxes.length, `${what}: three buttons ${sizes}`).toBe(3);
  const [reset, cancel, save] = boxes;
  expect
    .soft(Math.abs(cancel.middle - save.middle), `${what}: 취소 and 저장 on one row ${sizes}`)
    .toBeLessThanOrEqual(1);
  expect
    .soft(Math.abs(cancel.height - save.height), `${what}: one height ${sizes}`)
    .toBeLessThanOrEqual(1);
  if (wide) {
    expect
      .soft(Math.abs(reset.middle - save.middle), `${what}: one row ${sizes}`)
      .toBeLessThanOrEqual(1);
  } else {
    expect
      .soft(reset.middle, `${what}: the action above ${sizes}`)
      .toBeLessThan(cancel.middle - cancel.height / 2);
    expect
      .soft(Math.abs(cancel.width - save.width), `${what}: halves ${sizes}`)
      .toBeLessThanOrEqual(1);
  }
}

for (const scheme of ['light', 'dark'] as const) {
  test(`직접 고치기 opens the period's dialog, saves, clears and brings the focus back, 320 to 1920 (${scheme})`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    if (scheme === 'dark') await applyDarkTheme(page);
    await signUp(page, MEMBER_SUBJECT, '모집회원');
    await serve(page);
    await page.goto('/me/recruitment');
    const main = page.getByRole('main');
    const fix = main.getByRole('button', { name: '직접 고치기' });
    await expect(fix).toBeVisible();
    // The list as served, then the split's writes answered with it changed (78.2).
    const list = await page.evaluate(() =>
      fetch('/api/v1/me/recruitment').then((answer) => answer.json()),
    );
    const computed = list.periods[0].gems;
    const writes: Sent[] = [];
    await page.route('**/api/v1/me/recruitment/periods/10/split', (route) => {
      const request = route.request();
      const body = request.method() === 'PUT' ? request.postDataJSON() : null;
      writes.push({ method: request.method(), url: request.url(), body });
      list.periods[0].gems = body
        ? {
            ...computed,
            gems: body.gemPulls * 120,
            paidPulls: body.gemPulls,
            override: body,
            overrideMismatch: body.gemPulls + body.ticketPulls + body.freePulls !== 140,
            leftTickets: 1,
          }
        : computed;
      return route.fulfill({ json: list });
    });

    const line = main.locator('.rr-period-mileage');
    for (const width of [320, 390, 1440, 1920]) {
      await expectFits(page, width, `heading ${width}`);
      const box = await fix.evaluate((button) => {
        const range = document.createRange();
        range.selectNodeContents(button);
        const words = range.getBoundingClientRect();
        const own = button.getBoundingClientRect();
        const middle = (rect: DOMRect) => rect.top + rect.height / 2;
        return { height: own.height, off: middle(own) - middle(words) };
      });
      // The shared 44px press area, no taller, with its words in the middle.
      expect.soft(box.height, `${width}: 44px`).toBe(44);
      expect.soft(Math.abs(box.off), `${width}: centred`).toBeLessThanOrEqual(1);
      await expectHeadingUnits(page, `computed ${width} ${scheme}`);
      if (width >= 1440) {
        // The heading line ends on the record cards' right edge: the card under it in one column,
        // the whole record grid in two (design, after PR 715).
        const ends = await main
          .locator('.rr-period')
          .first()
          .evaluate((period) => {
            const right = (element: Element) => element.getBoundingClientRect().right;
            const head = period.querySelector('.rr-period-head') as Element;
            const grid = period.querySelector('.rr-cards') as Element;
            const two = getComputedStyle(grid).gridTemplateColumns.split(' ').length > 1;
            const edge = two
              ? right(grid)
              : Math.max(...[...period.querySelectorAll('.rr-card')].map(right));
            return right(head) - edge;
          });
        expect
          .soft(Math.abs(ends), `${width}: heading ends with the record cards`)
          .toBeLessThanOrEqual(1);
      }
    }

    // At 390 the dialog takes the shared Dialog's narrow size: under 32rem, at least 16px inside
    // each screen edge. The shared Dialog sizes against the viewport less the stable scrollbar
    // gutter, under the browser's modal cap (100% − 6px − 2em), so not exactly clientWidth − 32.
    await page.setViewportSize({ width: 390, height: 800 });
    await fix.click();
    const dialog = page.getByRole('dialog', { name: '2026.12.08 ~ 12.22 청휘석 고치기' });
    await expect(dialog).toBeVisible();
    const narrow = await dialog.evaluate((box) => {
      const rect = box.getBoundingClientRect();
      const { innerWidth } = window;
      const { clientWidth } = document.documentElement;
      return { left: rect.left, right: rect.right, width: rect.width, innerWidth, clientWidth };
    });
    const sizes = JSON.stringify(narrow);
    expect.soft(narrow.width, `390: under 32rem ${sizes}`).toBeLessThan(32 * 16);
    expect.soft(narrow.left, `390: 16px from the left ${sizes}`).toBeGreaterThanOrEqual(16);
    expect
      .soft(narrow.right, `390: 16px from the right ${sizes}`)
      .toBeLessThanOrEqual(narrow.clientWidth - 16);
    await expect(
      dialog.getByText('자동 계산과 다를 때만 적어요. 비우면 계산값으로 돌아가요.'),
    ).toBeVisible();
    const gem = dialog.getByLabel('청휘석 모집');
    await expect(gem).toBeFocused();
    await expect(gem).toHaveValue('80');
    await expect(dialog.getByLabel('티켓 모집')).toHaveValue('40');
    await expect(dialog.getByLabel('무료 모집')).toHaveValue('20');
    await expect(dialog.locator('.rr-warning')).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: '계산값으로 되돌리기' })).toHaveCount(0);
    await expectFits(page, 390, `dialog 390 ${scheme}`);

    // Escape closes without saving.
    await gem.fill('90');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(fix).toBeFocused();
    await expectFixRing(page, `plain 390 ${scheme}`);
    expect(writes).toEqual([]);

    // A mismatch warns and still saves; the heading shows the typed values, the focus is back.
    await fix.click();
    await gem.fill('90');
    await expect(dialog.locator('.rr-warning')).toHaveText(
      '!세 값을 더하면 150회예요. 기록한 모집은 140회예요.',
    );
    await dialog.getByRole('button', { name: '저장' }).click();
    await expect(dialog).toHaveCount(0);
    expect(writes.map((each) => [each.method, each.body])).toEqual([
      ['PUT', { gemPulls: 90, ticketPulls: 40, freePulls: 20 }],
    ]);
    // The 청휘석 part is in the text, hidden under a 40rem list.
    await expect(line).toHaveText(
      '기록한 모집 140회 · 청휘석 10,800개 직접 입력한 값 · 남은 티켓 1장직접 고치기',
    );
    await expect(fix).toBeFocused();
    // Back by the keyboard, so the focus shows: the ring clears 「1장」 (typed state).
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(fix).toBeFocused();
    await expectFixRing(page, `typed 390 ${scheme}`);
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await expectHeadingUnits(page, `typed ${width} ${scheme}`);
    }

    // At 390 and 320 되돌리기 is on its own row above 취소 and 저장 (design, 2026-12-24).
    await page.setViewportSize({ width: 390, height: 800 });
    await fix.click();
    await expectFooter(page, `390 ${scheme}`, false);
    await page.setViewportSize({ width: 320, height: 800 });
    await expectFooter(page, `320 ${scheme}`, false);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    // Tab goes in the visual order: the fields, 되돌리기, 취소, 저장.
    await page.setViewportSize({ width: 1440, height: 800 });
    await fix.click();
    expect(Math.abs(((await dialog.boundingBox())?.width ?? 0) - 32 * 16)).toBeLessThanOrEqual(1);
    await expect(gem).toHaveValue('90');
    for (const next of ['티켓 모집', '무료 모집']) {
      await page.keyboard.press('Tab');
      await expect(dialog.getByLabel(next)).toBeFocused();
    }
    for (const name of ['계산값으로 되돌리기', '취소', '저장']) {
      await page.keyboard.press('Tab');
      await expect(dialog.getByRole('button', { name })).toBeFocused();
    }
    await expectFits(page, 1440, `dialog 1440 ${scheme}`);
    await expectFooter(page, `1440 ${scheme}`, true);

    // 계산값으로 되돌리기 clears at once, with no second question.
    await dialog.getByRole('button', { name: '계산값으로 되돌리기' }).click();
    await expect(dialog).toHaveCount(0);
    expect(writes.at(-1)?.method).toBe('DELETE');
    await expect(line).toHaveText('기록한 모집 140회 · 청휘석 9,600개직접 고치기');
    await expect(fix).toBeFocused();
  });
}
