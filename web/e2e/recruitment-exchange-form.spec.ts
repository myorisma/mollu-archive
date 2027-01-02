import { expect, type Locator, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { applyDarkTheme } from './theme-attribute';

// 「천장 교환」 in the record form of a banner before 2026-11-10 (direction.md 94.1, 78.1; from
// 2026-12-28), saved with the record, and no 설정 part on any banner (72.6). Made-up data only,
// served in place of the API.

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
});

test.afterEach(async () => {
  await setSignupOpen(false);
  await resetAccounts();
});

const ART = '/e2e-made-up/art.png';
const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
const PERIOD = { startsAt: '2026-10-27T02:00:00Z', endsAt: '2026-11-10T02:00:00Z' };
const PICKUP = 90_001;
const OTHER = 90_002;
const LONG_A = 90_003;
const LONG_B = 90_004;
// Student names with a costume, as long as the longest.
const NAMES: Record<number, string> = {
  [PICKUP]: '세리나(크리스마스)',
  [OTHER]: '코토네',
  [LONG_A]: '카즈사(크리스마스)',
  [LONG_B]: '아이리(크리스마스)',
};

const student = (id: number) => ({
  id,
  name: NAMES[id],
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

type Event = { id: number; name: string } | null;

const banner = (id: number, recorded: boolean, event: Event = null) => ({
  id,
  periodId: 10,
  type: 'pickup',
  rerun: false,
  stackScope: 'regular',
  ...PERIOD,
  pickups: [{ id: PICKUP, name: NAMES[PICKUP], collectionUrl: ART }],
  recorded,
  event,
});

function recordOf(bannerId: number, pulls: number, event: Event = null) {
  return {
    banner: banner(bannerId, true, event),
    createdAt: '2026-10-28T03:00:00Z',
    updatedAt: '2026-10-28T03:00:00Z',
    pulls,
    gemPulls: pulls,
    ticketPulls: 0,
    freePulls: 0,
    star3Count: 0,
    studentsUnnamed: false,
    startStack: null,
    startStackTyped: false,
    endStack: null,
    halfFailures: 0,
    derivedHalfFailures: null,
    pityMode: 'auto',
    manualReason: null,
    ownChoice: false,
    memo: null,
    students: [],
    warnings: [],
  };
}

/**
 * Serves one old-rule period: banner 2 saved with [otherPulls], banner 1 saved with [ownPulls]
 * (none when null), each under its event of [events] (2 then 1), with the [exchanged] students.
 * A record save keeps what it sends.
 */
async function serve(
  page: Page,
  otherPulls: number,
  ownPulls: number | null,
  {
    events = [null, null],
    exchanged = [],
  }: {
    events?: [Event, Event];
    exchanged?: { id: number; eventId: number | null; isNew: boolean }[];
  } = {},
) {
  const state = { puts: [] as { exchanges?: unknown }[] };
  const records = () => [
    recordOf(2, otherPulls, events[0]),
    ...(ownPulls === null ? [] : [recordOf(1, ownPulls, events[1])]),
  ];
  const points = otherPulls + (ownPulls ?? 0);
  await page.route(`**${ART}`, (route) => route.fulfill({ contentType: 'image/png', body: PIXEL }));
  await page.route('**/api/v1/students', (route) =>
    route.fulfill({
      json: { students: Object.keys(NAMES).map((id) => student(Number(id))), anyReleasedOn: false },
    }),
  );
  await page.route('**/api/v1/me/students', (route) => route.fulfill({ json: { students: [] } }));
  await page.route('**/api/v1/me/recruitment', (route) =>
    route.fulfill({
      json: {
        periods: [
          {
            id: 10,
            ...PERIOD,
            pulls: points,
            mileageTickets: null,
            records: records(),
            exchanges: {
              points,
              students: exchanged.map((each) => ({
                ...each,
                name: NAMES[each.id],
                collectionUrl: ART,
                bannerType: each.id === OTHER ? 'special_pickup' : 'pickup',
              })),
              pointsLeft: points - 200 * exchanged.length,
              canExchange: exchanged.length < Math.floor(points / 200),
              warnings: [],
              checkNeeded: false,
              pickups: [
                { id: PICKUP, name: NAMES[PICKUP], collectionUrl: ART, bannerType: 'pickup' },
              ],
            },
          },
        ],
        pityAuto: true,
        addNewStudents: 'ask',
        stacks: { regular: null, special: null },
        stats: {
          records: records().length,
          ceilings: 0,
          halfSuccesses: 0,
          halfFailures: 0,
          gemPulls: points,
          ticketPulls: 0,
          freePulls: 0,
          gemsSpent: points * 120,
          mileageTickets: 0,
          general: { pulls: points, star3: 0, pickups: 0, namedPulls: points, exchanges: 0 },
          fes: { pulls: 0, star3: 0, pickups: 0, namedPulls: 0, exchanges: 0 },
        },
      },
    }),
  );
  await page.route('**/api/v1/me/recruitment/banners*', (route) =>
    route.fulfill({
      json: {
        hasMore: false,
        periods: [{ id: 10, ...PERIOD, banners: [banner(1, ownPulls !== null), banner(2, true)] }],
      },
    }),
  );
  await page.route('**/api/v1/me/recruitment/records/1*', async (route) => {
    if (route.request().method() === 'PUT') {
      state.puts.push(route.request().postDataJSON() as { exchanges?: unknown });
    }
    await route.fulfill({
      json: {
        banner: banner(1, true),
        record: ownPulls === null && route.request().method() === 'GET' ? null : recordOf(1, 60),
        prefill: { value: null, fromBannerId: null },
        newStudents: { offered: [], added: [] },
      },
    });
  });
  return state;
}

const EVENT_A = { id: 5, name: '가짜 이벤트 하나' };
const EVENT_B = { id: 6, name: '가짜 이벤트 둘' };

/** At each width, light or dark: nothing sideways, the strip's and the cards' words whole on one line. */
async function expectCardsAndStripFit(page: Page, what: string) {
  for (const width of [320, 390, 1280, 1440, 1680, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => document.fonts.ready);
    const at = `${what} ${width}`;
    expect.soft(await sideways(page), `${at}: no sideways scroll`).toBe(0);
    const found = await page.evaluate(() => {
      const lines = (element: Element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const tops = [...range.getClientRects()].filter((r) => r.width > 0).map((r) => r.top);
        return Math.max(...tops) - Math.min(...tops) > 10 ? 2 : 1;
      };
      const words = [
        ...document.querySelectorAll(
          '.rr-strip-name, .rr-strip .segment, .rr-exchange-card-title, .rr-exchange-name, .rr-exchange-card .ig-sub',
        ),
      ];
      const inside = (inner: Element, outer: Element) => {
        const a = inner.getBoundingClientRect();
        const b = outer.getBoundingClientRect();
        return (
          a.left >= b.left - 0.5 &&
          a.right <= b.right + 0.5 &&
          a.top >= b.top - 0.5 &&
          a.bottom <= b.bottom + 0.5
        );
      };
      const cards = [...document.querySelectorAll('.rr-exchange-card')];
      const strip = document.querySelector('.rr-strip') as HTMLElement;
      const top = (selector: string) =>
        [...strip.querySelectorAll(selector)].map((each) =>
          Math.round(each.getBoundingClientRect().top),
        );
      return {
        wrapped: words.filter((each) => lines(each) > 1).map((each) => each.textContent),
        outside: cards.flatMap((card) =>
          [...card.querySelectorAll('.rr-exchange-student, .pickup-new, .first-mark, .ig-sub')]
            .filter((each) => !inside(each, card))
            .map((each) => each.className),
        ),
        column: (strip.closest('.rr-records') as HTMLElement).clientWidth / 16,
        settings: top('.rr-strip-setting'),
        // From 40rem the students start on the title's line (flex 1 1 0; review of PR 715).
        studentsBeside: cards.map((card) => {
          const title = card.querySelector('.rr-exchange-card-title')?.getBoundingClientRect();
          // The list may take two rows (the card centres its items): it starts right of the
          // title, and the title's middle lies inside the list's height.
          const list = card.querySelector('.rr-exchange-card-list')?.getBoundingClientRect();
          if (!list || !title) return true;
          const middle = title.top + title.height / 2;
          return list.left >= title.right && middle >= list.top && middle <= list.bottom;
        }),
        // On a row of its own at the start of its event: the next record starts below it.
        ownRow: cards.filter((card) => {
          const next = card.nextElementSibling;
          return next && next.getBoundingClientRect().top < card.getBoundingClientRect().bottom;
        }).length,
        // Edges as on the sheets (85.3b): from two record columns flush with the grid; in one column
        // flush with the record card under it (the period's top card: from the period's start to the
        // record cards' right edge, as its records are indented under their event).
        unflush: cards.filter((card) => {
          const near = (a: number, b: number) => Math.abs(a - b) < 1;
          const box = card.getBoundingClientRect();
          const grid = card.parentElement as HTMLElement;
          const style = getComputedStyle(grid);
          const outer = grid.getBoundingClientRect();
          const left =
            outer.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
          const right =
            outer.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
          const anyCards = document.querySelector('.rr-cards');
          const two =
            !!anyCards && getComputedStyle(anyCards).gridTemplateColumns.split(' ').length > 1;
          if (two) return !(near(box.left, left) && near(box.right, right));
          const record = grid.classList.contains('rr-cards')
            ? grid.querySelector('.rr-card')
            : null;
          if (record) {
            const under = record.getBoundingClientRect();
            return !(near(box.left, under.left) && near(box.right, under.right));
          }
          const recordsEnd = Math.max(
            ...[...grid.querySelectorAll('.rr-card')].map(
              (each) => each.getBoundingClientRect().right,
            ),
          );
          return !(near(box.left, left) && near(box.right, recordsEnd));
        }).length,
        // Under 40rem the button stays on the title's line; the students go under it.
        titleAndButton: cards.map((card) => {
          const title = card.querySelector('.rr-exchange-card-title')?.getBoundingClientRect();
          const button = card.querySelector('.ig-sub')?.getBoundingClientRect();
          return button && title
            ? Math.abs(title.top + title.height / 2 - (button.top + button.height / 2)) < 4
            : true;
        }),
      };
    });
    expect.soft(found.wrapped, `${at}: one line each`).toEqual([]);
    expect.soft(found.outside, `${at}: nothing outside its card`).toEqual([]);
    expect.soft(found.titleAndButton, `${at}: the button on the title's line`).not.toContain(false);
    expect.soft(found.unflush, `${at}: the card's edges as on the sheets`).toBe(0);
    expect.soft(found.ownRow, `${at}: the card on a row of its own`).toBe(0);
    if (found.column >= 40) {
      expect
        .soft(found.studentsBeside, `${at}: the students beside the title`)
        .not.toContain(false);
    }
    // Both settings on one line from 40rem of the records column, a line each under it (63.7a).
    expect
      .soft(new Set(found.settings).size, `${at}: the strip's lines`)
      .toBe(found.column >= 40 ? 1 : 2);
  }
}

for (const scheme of ['light', 'dark'] as const) {
  test(`the 천장 교환 cards stand under their events, the button on the first; the strip fits, 320 to 1920 (85.3b, 63.7a, ${scheme})`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    if (scheme === 'dark') await applyDarkTheme(page);
    await signUp(page, MEMBER_SUBJECT, '모집회원');
    await serve(page, 300, 300, {
      events: [EVENT_A, EVENT_B],
      exchanged: [
        { id: OTHER, eventId: EVENT_B.id, isNew: true },
        { id: PICKUP, eventId: EVENT_A.id, isNew: false },
      ],
    });
    await page.goto('/me/recruitment');
    const cards = page.locator('.rr-exchange-card');
    await expect(cards).toHaveCount(2);
    // Each card is the first item of its event's cards.
    expect(
      await cards.evaluateAll((all) =>
        all.map((card) => [
          card.closest('.rr-event-group')?.querySelector('.rr-event-name')?.textContent,
          card.parentElement?.firstElementChild === card,
          card.querySelector('.rr-exchange-card-title')?.textContent,
          [...card.querySelectorAll('.rr-exchange-name')].map((name) => name.textContent),
        ]),
      ),
    ).toEqual([
      [EVENT_A.name, true, '천장 교환 1명', [NAMES[PICKUP]]],
      [EVENT_B.name, true, '천장 교환 1명', [NAMES[OTHER]]],
    ]);
    // 600 points, two exchanges: one more allowed, so the button stands on the first card only.
    await expect(page.getByRole('link', { name: '천장 교환', exact: true })).toHaveCount(1);
    await expect(cards.first().getByRole('link', { name: '천장 교환', exact: true })).toBeVisible();
    await expectCardsAndStripFit(page, `two events ${scheme}`);
  });

  test(`two New and 초회 students and the button stand beside the title from 40rem (85.3b, ${scheme})`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    if (scheme === 'dark') await applyDarkTheme(page);
    await signUp(page, MEMBER_SUBJECT, '모집회원');
    await serve(page, 500, 500, {
      events: [EVENT_A, EVENT_A],
      exchanged: [
        { id: PICKUP, eventId: EVENT_A.id, isNew: true },
        { id: OTHER, eventId: EVENT_A.id, isNew: true },
        { id: PICKUP, eventId: EVENT_A.id, isNew: false },
      ],
    });
    await page.goto('/me/recruitment');
    const card = page.locator('.rr-exchange-card');
    await expect(card).toHaveCount(1);
    await expect(card.locator('.rr-exchange-name')).toHaveCount(3);
    await expect(card.locator('.pickup-new')).toHaveCount(2);
    await expect(card.locator('.first-mark')).toHaveCount(2);
    await expect(card.getByRole('link', { name: '천장 교환', exact: true })).toBeVisible();
    await expectCardsAndStripFit(page, `three students ${scheme}`);
  });

  test(`at 320 long names with New and 초회 take a line each; "…" only on a line alone (85.3b, ${scheme})`, async ({
    page,
  }) => {
    if (scheme === 'dark') await applyDarkTheme(page);
    await signUp(page, MEMBER_SUBJECT, '모집회원');
    await serve(page, 500, 500, {
      events: [EVENT_A, EVENT_A],
      exchanged: [
        { id: PICKUP, eventId: EVENT_A.id, isNew: true },
        { id: LONG_A, eventId: EVENT_A.id, isNew: true },
        { id: LONG_B, eventId: EVENT_A.id, isNew: true },
      ],
    });
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto('/me/recruitment');
    const card = page.locator('.rr-exchange-card');
    await expect(card.locator('.rr-exchange-name')).toHaveCount(3);
    await expect(card.locator('.pickup-new')).toHaveCount(3);
    const lines = await namesAt(card);
    // Each student on a line of its own; a name ends in "…" only when the student alone is wider
    // than the card's list.
    expect(lines.map((line) => line.together)).toEqual([1, 1, 1]);
    expect(lines.map((line) => line.cut)).toEqual(lines.map((line) => line.wider));
    expect(await sideways(page)).toBe(0);
  });

  test(`the period heading, its line and the top card end on the record cards' right edge (design, ${scheme})`, async ({
    page,
  }) => {
    if (scheme === 'dark') await applyDarkTheme(page);
    await signUp(page, MEMBER_SUBJECT, '모집회원');
    // Two records under one event, and an exchange with no event: the card at the period's top.
    await serve(page, 500, 500, {
      events: [EVENT_A, EVENT_A],
      exchanged: [{ id: LONG_A, eventId: null, isNew: true }],
    });
    await page.goto('/me/recruitment');
    await expect(page.locator('.rr-period > .rr-exchange-card')).toHaveCount(1);
    for (const width of [1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => document.fonts.ready);
      const rights = await page.locator('.rr-period').evaluate((period) => {
        const right = (element: Element | null) =>
          element ? Math.round(element.getBoundingClientRect().right) : -1;
        const head = period.querySelector('.rr-period-head') as HTMLElement;
        // The dotted rule is the heading's ::after; the words after it end the line.
        const line = [...head.children].map(right);
        return {
          head: right(head),
          line: Math.max(...line),
          card: right(period.querySelector(':scope > .rr-exchange-card')),
          records: Math.max(...[...period.querySelectorAll('.rr-card')].map(right)),
        };
      });
      for (const [part, at] of Object.entries(rights)) {
        expect
          .soft(Math.abs(at - rights.records), `${width}: ${part} ends with the records`)
          .toBeLessThanOrEqual(1);
      }
    }
    await page.setViewportSize({ width: 320, height: 900 });
    expect(await sideways(page)).toBe(0);
  });

  test(`at 320 the period's top card with a long name fits, "…" only when wider (85.3b, ${scheme})`, async ({
    page,
  }) => {
    if (scheme === 'dark') await applyDarkTheme(page);
    await signUp(page, MEMBER_SUBJECT, '모집회원');
    // No event group has this exchange's event: it goes to the period's top.
    await serve(page, 500, 500, {
      events: [EVENT_A, EVENT_A],
      exchanged: [{ id: LONG_A, eventId: null, isNew: true }],
    });
    await page.setViewportSize({ width: 320, height: 900 });
    await page.goto('/me/recruitment');
    const card = page.locator('.rr-period > .rr-exchange-card');
    await expect(card.locator('.rr-exchange-name')).toHaveText(NAMES[LONG_A]);
    const lines = await namesAt(card);
    expect(lines.map((line) => line.cut)).toEqual(lines.map((line) => line.wider));
    expect(await sideways(page)).toBe(0);
  });

  test(`with no exchange and one event the button stands alone under the event head, no box (85.3b, ${scheme})`, async ({
    page,
  }) => {
    if (scheme === 'dark') await applyDarkTheme(page);
    await signUp(page, MEMBER_SUBJECT, '모집회원');
    await serve(page, 150, 250, { events: [EVENT_A, EVENT_A] });
    await page.goto('/me/recruitment');
    const alone = page.locator('.rr-exchange-alone');
    await expect(alone.getByRole('link', { name: '천장 교환', exact: true })).toBeVisible();
    await expect(page.locator('.rr-exchange-card')).toHaveCount(0);
    expect(
      await alone.evaluate((box) => [
        box.parentElement?.className,
        getComputedStyle(box).borderTopStyle,
        getComputedStyle(box).backgroundColor,
      ]),
    ).toEqual(['rr-cards', 'none', 'rgba(0, 0, 0, 0)']);
    for (const width of [320, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      expect.soft(await sideways(page), `${width}: no sideways scroll`).toBe(0);
    }
  });
}

test('a save moves nothing at 390 and 320: 「바꾸는 중」 is read out, the pressed segment shows a progress cursor (63.7a)', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page, 150, 250);
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/me/recruitment/settings', async (route) => {
    await held;
    await route.fulfill({ json: { pityAuto: false } });
  });
  await page.goto('/me/recruitment');
  const group = page.getByRole('group', { name: '천장 결과 자동 계산' });
  const below = page.locator('.rr-period').first();
  const boxes = async (width: number) => {
    await page.setViewportSize({ width, height: 900 });
    const [segments, next] = await Promise.all([group.boundingBox(), below.boundingBox()]);
    return [segments?.x, segments?.y, next?.y].map((value) => Math.round(value ?? -1));
  };
  const before = [await boxes(390), await boxes(320)];
  await group.getByRole('button', { name: '끔' }).click();
  await expect(group).toHaveAttribute('aria-busy', 'true');
  // In the live region for screen readers, not on screen.
  await expect(page.getByRole('status').filter({ hasText: '바꾸는 중' })).toHaveCount(1);
  const pressed = group.getByRole('button', { name: '끔' });
  expect(
    await pressed.evaluate((button) => [
      getComputedStyle(button).opacity,
      getComputedStyle(button).cursor,
    ]),
  ).toEqual(['1', 'progress']); // No fading (rules §4): the pressed state already moved.
  for (const [index, width] of [390, 320].entries()) {
    expect
      .soft(await boxes(width), `${width}: the segments and what is below stay`)
      .toEqual(before[index]);
    expect.soft(await sideways(page), `${width}: no sideways scroll`).toBe(0);
  }
  release();
  await expect(group).not.toHaveAttribute('aria-busy', 'true');
});

/** Each student of [card]: how many share its line, whether its name is cut, and whether it alone
 * is wider than the list (its width with the whole name). */
const namesAt = (card: Locator) =>
  card.evaluate((box) => {
    const list = box.querySelector('.rr-exchange-card-list') as HTMLElement;
    const students = [...box.querySelectorAll('.rr-exchange-student')];
    const top = (each: Element) => Math.round(each.getBoundingClientRect().top);
    return students.map((each) => {
      const name = each.querySelector('.rr-exchange-name') as HTMLElement;
      const whole = each.getBoundingClientRect().width + name.scrollWidth - name.clientWidth;
      return {
        together: students.filter((other) => top(other) === top(each)).length,
        cut: name.scrollWidth > name.clientWidth,
        wider: whole > list.clientWidth + 0.5,
      };
    });
  });

const sideways = (page: Page) =>
  page.evaluate(() => {
    window.scrollTo(9999, window.scrollY);
    const x = window.scrollX;
    window.scrollTo(0, window.scrollY);
    return x;
  });

for (const scheme of ['light', 'dark'] as const) {
  test(`a new record passing 200 gets 천장 교환, and a pick is saved with it (94.1, ${scheme})`, async ({
    page,
  }) => {
    if (scheme === 'dark') await applyDarkTheme(page);
    await signUp(page, MEMBER_SUBJECT, '모집회원');
    for (const width of [390, 1440]) {
      const state = await serve(page, 150, null);
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/me/recruitment/1');
      await expect(page.getByRole('heading', { name: '모집 학생 목록' })).toBeVisible();
      // No 설정 part, and no stack part before 2026-11-10 (72.6).
      await expect(page.getByRole('heading', { name: '설정' })).toHaveCount(0);
      await expect(page.getByRole('heading', { name: '스택' })).toHaveCount(0);
      const part = page.getByRole('region', { name: '천장 교환' });
      await page.getByRole('textbox', { name: '청휘석' }).fill('40');
      await expect(part).toHaveCount(0);
      await page.getByRole('textbox', { name: '청휘석' }).fill('60');
      await expect(part).toBeVisible();
      const box = part.getByRole('combobox', { name: '이름으로 찾기' });
      await box.fill('세리나');
      await box.press('Enter');
      await expect(part.locator('.rr-tally')).toHaveText('1 / 1명');
      await expect(part.getByRole('combobox')).toHaveCount(0);
      await expect(part.locator('.rr-pick .rr-new-corner.is-on')).toHaveCount(1);
      // The New line is the last line of 모집 학생 목록 (72.6).
      await expect(
        page
          .getByRole('region', { name: '모집 학생 목록' })
          .getByRole('group', { name: 'New 학생을 내 학생에' }),
      ).toBeVisible();
      expect(await sideways(page), `no sideways scroll at ${width}`).toBe(0);
      await page.getByRole('button', { name: '저장', exact: true }).click();
      await expect.poll(() => state.puts.length).toBe(1);
      expect(state.puts[0].exchanges).toEqual([{ studentId: PICKUP, isNew: true }]);
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
  });
}

test('the list row shows the exchanges only, and 천장 교환 lands on the form part (78.1)', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page, 150, 250);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/me/recruitment');
  const link = page.getByRole('link', { name: '천장 교환', exact: true });
  await expect(link).toHaveAttribute('href', '/me/recruitment/1#exchange');
  await link.click();
  await expect(page).toHaveURL(/\/me\/recruitment\/1#exchange$/);
  await expect(page.getByRole('heading', { name: '천장 교환' })).toBeFocused();
});

test('the old-rule pull fields hold five digits and 회 at 320 and 390 (72.1)', async ({ page }) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page, 150, null);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/me/recruitment/1');
    for (const name of ['청휘석', '티켓', '무료']) {
      const field = page.getByRole('textbox', { name, exact: true });
      await field.fill('99999');
      // The digits are not cut inside the input, and 회 stays inside the plate on the same line.
      const fit = await field.evaluate((input) => {
        const plate = input.parentElement as HTMLElement;
        const unit = plate.querySelector('.rr-unit') as HTMLElement;
        const box = plate.getBoundingClientRect();
        const end = unit.getBoundingClientRect();
        return {
          cut: input.scrollWidth - input.clientWidth,
          inside: end.right <= box.right + 0.5 && end.top >= box.top && end.bottom <= box.bottom,
        };
      });
      expect(fit.cut, `${name} digits cut at ${width}`).toBeLessThanOrEqual(0);
      expect(fit.inside, `${name} 회 outside its plate at ${width}`).toBe(true);
    }
    expect(await sideways(page), `no sideways scroll at ${width}`).toBe(0);
  }
});
