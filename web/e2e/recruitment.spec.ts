import { expect, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { expectFits } from './editor';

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
  event: { id: 5, name: LONG_EVENT, keyArtUrl: ART },
  ...over,
});

const record = (b: ReturnType<typeof banner>, over: Record<string, unknown> = {}) => ({
  banner: b,
  createdAt: '2026-12-16T03:00:00Z',
  updatedAt: '2026-12-16T03:00:00Z',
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

/** Serves the made-up API and keeps every write. */
async function serve(
  page: Page,
  { empty = false, stats = {} as Record<string, unknown> } = {},
): Promise<Sent[]> {
  const sent: Sent[] = [];
  const students = [LONG, PLAIN, FRESH].map((b) => student(b.pickups[0].id, b.pickups[0].name));
  await page.route(`**${ART}`, (route) => route.fulfill({ contentType: 'image/png', body: PIXEL }));
  await page.route('**/api/v1/students', (route) =>
    route.fulfill({ json: { students, anyReleasedOn: false } }),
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
                records: [
                  record(LONG),
                  record(PLAIN, { students: [], star3Count: 0, startStack: 7, endStack: 77 }),
                ],
              },
            ],
        pityAuto: true,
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
 * A cut event name ends in "…" (63.0): every band and line wider than its box draws the ellipsis,
 * which only a block box with nowrap, hidden overflow and text-overflow does (a flex box cuts bare).
 * Returns how many were cut, so a caller can make sure the check saw some.
 */
async function expectEllipsis(page: Page, what: string): Promise<number> {
  const cut = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.rr-band-tab, .rr-event-line')]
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
        '.rr-pick-meta, .rr-card-meta, .rr-pulls, .rr-period-head, .rr-chip',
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
        '.rr-name, .rr-pick-name, .rr-event-line, .rr-band-tab',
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

test('the list shows the stacks, 통계, the setting and the cards, names on one line from 320 to 1920', async ({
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
  await expect(main.getByText('기록한 모집 140회 · 마일리지 티켓 2장')).toBeVisible();
  const card = main.getByRole('article', { name: LONG_STUDENT });
  await expect(card.getByText('반천장 성공')).toBeVisible();
  await expect(card.getByText(`${LONG_EVENT} 픽업`)).toBeVisible();
  // An event without its picture is the text line.
  await expect(main.locator('.rr-event-line')).toHaveText('그림 없는 이벤트 픽업');

  for (const width of [320, 390, 1280, 1440, 1920]) {
    await expectFits(page, width, `list ${width}`);
    await expectOneLine(page, `list ${width}`);
    await expectNoTrailingDot(page, `list ${width}`);
    // From 64rem of content the stacks are a side column on the right (63.3).
    const side = await main.locator('.rr-stacks').boundingBox();
    const records = await main.locator('.rr-records').boundingBox();
    expect
      .soft(side && records && side.x > records.x, `list ${width}: the side column`)
      .toBe(width >= 1440);
    // One column: the stacks, the records, 통계, then the setting (63.3).
    const tops = await Promise.all(
      ['.rr-stacks', '.rr-records', '.rr-stats', '.rr-setting'].map(
        async (part) => (await main.locator(part).boundingBox())?.y ?? -1,
      ),
    );
    if (width < 1440) {
      expect.soft(tops, `list ${width}: the order`).toEqual([...tops].sort((a, b) => a - b));
    }
  }
  // Wide: the event name whole; narrow: cut with "…".
  const band = card.locator('.rr-band-tab');
  await page.setViewportSize({ width: 1920, height: 900 });
  expect(await band.evaluate((tab) => tab.scrollWidth <= tab.clientWidth)).toBe(true);
  await page.setViewportSize({ width: 390, height: 900 });
  expect(await band.evaluate((tab) => tab.scrollWidth > tab.clientWidth)).toBe(true);
  expect(await expectEllipsis(page, 'list 390')).toBeGreaterThan(0);
  await expect(card.locator('.rr-band')).toHaveAttribute('title', `${LONG_EVENT} 픽업`);

  const stats = main.getByRole('region', { name: '통계' });
  await expect(stats.getByRole('row', { name: /^일반/ })).toContainText('0.71%');
  await expect(stats.getByText('반천장 성공 1')).toBeVisible();
  // The chips start at the surface's text edge, like the table above them.
  const chipStart = (await stats.locator('.rr-stat-chips li').first().boundingBox())?.x;
  const tableStart = (await stats.locator('.rr-stat-table').boundingBox())?.x;
  expect(chipStart).toBe(tableStart);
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

test('an empty list offers 첫 기록하기', async ({ page }) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page, { empty: true });
  await page.goto('/me/recruitment');
  await expect(page.getByText('아직 모집 기록이 없어요.')).toBeVisible();
  // No 통계 with no record: from 64rem the setting follows the stacks by one gap, not two (63.3).
  await page.setViewportSize({ width: 1440, height: 900 });
  const space = await page.locator('.rr-list-columns').evaluate((grid) => ({
    gap: Number.parseFloat(getComputedStyle(grid).rowGap),
    between:
      (grid.querySelector('.rr-setting') as HTMLElement).getBoundingClientRect().top -
      (grid.querySelector('.rr-stacks') as HTMLElement).getBoundingClientRect().bottom,
  }));
  expect(Math.round(space.between)).toBe(Math.round(space.gap));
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
  await main.getByRole('textbox', { name: '청휘석' }).fill('30');
  await main.getByRole('textbox', { name: /^끝 스택/ }).fill('37');
  await main.getByRole('button', { name: '저장' }).click();
  await expect(page).toHaveURL(/\/me\/recruitment$/);
  await expect(page.getByText('기록을 저장했습니다.').first()).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0].method).toBe('PUT');
  expect(sent[0].url).toMatch(/\/records\/3$/);
  expect(sent[0].body).toMatchObject({ gemPulls: 30, startStack: 7, endStack: 37, students: [] });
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
  await expect(main.getByRole('textbox', { name: '청휘석' })).toHaveValue('50');
  for (const width of [320, 390, 1280, 1920]) {
    await expectFits(page, width, `form ${width}`);
    await expectOneLine(page, `form ${width}`);
    await expectNoTrailingDot(page, `form ${width}`);
    // The chosen row and the summary both cut the long event name at the phone widths.
    if (width < 1280) expect(await expectEllipsis(page, `form ${width}`)).toBeGreaterThanOrEqual(2);
    // 삭제, 취소 and 저장 share one row (63.5).
    const tops = await page
      .locator('.rr-actions > *')
      .evaluateAll(
        (all) => new Set(all.map((each) => Math.round(each.getBoundingClientRect().top))).size,
      );
    expect.soft(tops, `form ${width}: the actions on one row`).toBe(1);
  }
  await main.getByRole('button', { name: '삭제' }).click();
  const dialog = page.getByRole('dialog', { name: '기록 삭제' });
  await dialog.getByRole('button', { name: '삭제' }).click();
  await expect(page).toHaveURL(/\/me\/recruitment$/);
  await expect(page.getByText('기록을 삭제했습니다.').first()).toBeVisible();
  expect(sent.map((each) => each.method)).toEqual(['DELETE']);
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

/** Every match on one line: its text boxes all overlap (63.3, 63.5). */
async function linesOf(page: Page, selector: string): Promise<string[]> {
  return page.locator(selector).evaluateAll((cells) =>
    cells.map((cell) => {
      const range = document.createRange();
      range.selectNodeContents(cell);
      const rects = [...range.getClientRects()].filter((rect) => rect.width > 0);
      const oneLine =
        Math.max(...rects.map((rect) => rect.top)) < Math.min(...rects.map((rect) => rect.bottom));
      return `${cell.textContent}: ${oneLine ? 1 : 'more'}`;
    }),
  );
}

test('large counts fit on a phone: 통계 labels on one line, apart, and 9999 in each pull field', async ({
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
    await expect(stats.getByRole('row', { name: /^일반/ })).toContainText('2,840');
    const lines = await linesOf(page, '.rr-stat-table th, .rr-stat-values dt');
    expect
      .soft(
        lines.filter((line) => !line.endsWith(': 1')),
        `통계 at ${width}`,
      )
      .toEqual([]);
    // The header texts keep at least the 8px cell padding between them.
    const gaps = await page.locator('.rr-stat-table thead th').evaluateAll((cells) => {
      const boxes = cells.map((cell) => {
        const range = document.createRange();
        range.selectNodeContents(cell);
        return range.getBoundingClientRect();
      });
      return boxes.slice(1).map((box, i) => Math.round(box.left - boxes[i].right));
    });
    expect.soft(Math.min(...gaps), `header gaps at ${width}: ${gaps}`).toBeGreaterThanOrEqual(8);
    expect
      .soft(
        await page.evaluate(() => document.documentElement.scrollWidth),
        `no page overflow at ${width}`,
      )
      .toBeLessThanOrEqual(width);

    await page.goto('/me/recruitment/1');
    const main = page.getByRole('main');
    for (const name of ['청휘석', '티켓', '무료']) {
      const field = main.getByRole('textbox', { name, exact: true });
      await field.fill('9999');
      const fits = await field.evaluate(
        (input) =>
          `${input.scrollWidth} <= ${input.clientWidth}: ${input.scrollWidth <= input.clientWidth}`,
      );
      expect.soft(fits, `9999 in ${name} at ${width}`).toMatch(/true$/);
    }
    await expect(main.locator('.rr-sum')).toContainText('29997회');
    // Only the pull row hides its unit: ★3 keeps its own.
    await expect(main.locator('.rr-star-row .rr-unit')).toBeVisible();
    expect
      .soft(
        await page.evaluate(() => document.documentElement.scrollWidth),
        `no form overflow at ${width}`,
      )
      .toBeLessThanOrEqual(width);
  }
});

test('the list is tabbed in the order it is read: stacks, records, 통계, the setting', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page);
  await page.goto('/me/recruitment');
  const main = page.getByRole('main');
  await expect(main.getByRole('group', { name: '천장 결과 자동 계산' })).toBeVisible();
  const PARTS = ['.rr-stacks', '.rr-records', '.rr-stats', '.rr-setting'];
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await main.getByRole('heading', { level: 1 }).focus();
    const seen: number[] = [];
    for (let press = 0; press < 30; press++) {
      await page.keyboard.press('Tab');
      const part = await page.evaluate(
        (parts) => parts.findIndex((part) => document.activeElement?.closest(part)),
        PARTS,
      );
      if (part >= 0) seen.push(part);
      // Past the last part: the focus has left the main content.
      else if (seen.length > 0) break;
    }
    expect.soft(seen, `tab order at ${width}`).toEqual([...seen].sort((a, b) => a - b));
    expect.soft(new Set(seen), `the records and the setting at ${width}`).toEqual(new Set([1, 3]));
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
