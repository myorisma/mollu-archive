import { expect, type Locator, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { applyDarkTheme } from './theme-attribute';

// 모집 학생 목록's chosen tiles (direction.md 72.3, 94.1, 103; from 2026-12-28): Pick Up! on every
// pickup copy, New only on a student's front copy, and the tiles moved by dragging. Made-up data
// only, served in place of the API.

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
const PERIOD = { startsAt: '2026-12-08T02:00:00Z', endsAt: '2026-12-22T01:59:00Z' };
const ONE = 90_001;
const TWO = 90_003;
const OTHER = 90_002;
const NAMES: Record<number, string> = {
  [ONE]: '세리나(크리스마스)',
  [TWO]: '하루나(새해)',
  [OTHER]: '코토네',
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

const BANNER = {
  id: 1,
  periodId: 10,
  type: 'pickup',
  rerun: false,
  stackScope: 'regular',
  ...PERIOD,
  pickups: [
    { id: ONE, name: NAMES[ONE], collectionUrl: ART },
    { id: TWO, name: NAMES[TWO], collectionUrl: ART },
  ],
  recorded: true,
  event: { id: 5, name: '시험 이벤트', keyArtUrl: ART },
};

type Copy = { studentId: number; isNew: boolean };
const kindOf = (id: number) => (id === OTHER ? 'other' : 'pickup');

function recordOf(copies: readonly Copy[], star3Count: number) {
  return {
    banner: BANNER,
    createdAt: '2026-12-16T03:00:00Z',
    updatedAt: '2026-12-16T03:00:00Z',
    pulls: 70,
    gemPulls: 50,
    ticketPulls: 10,
    freePulls: 10,
    star3Count,
    studentsUnnamed: false,
    startStack: 37,
    startStackTyped: false,
    endStack: 7,
    halfFailures: 0,
    derivedHalfFailures: 0,
    pityMode: 'auto',
    manualReason: null,
    ownChoice: false,
    memo: null,
    students: copies.map((each) => ({
      studentId: each.studentId,
      kind: kindOf(each.studentId),
      pityTag: null,
      tagSource: 'auto',
      isNew: each.isNew,
    })),
    warnings: [],
  };
}

/** Serves one record of [copies]; a save keeps the copies it sends, which the form reads back. */
async function serve(page: Page, copies: Copy[], star3Count = copies.length) {
  const state = { copies, saves: [] as number[][] };
  await page.route(`**${ART}`, (route) => route.fulfill({ contentType: 'image/png', body: PIXEL }));
  await page.route('**/api/v1/students', (route) =>
    route.fulfill({
      json: { students: [student(ONE), student(TWO), student(OTHER)], anyReleasedOn: false },
    }),
  );
  // All owned: no New offer after a save.
  await page.route('**/api/v1/me/students', (route) =>
    route.fulfill({
      json: { students: [ONE, TWO, OTHER].map((studentId) => ({ studentId, star: 3 })) },
    }),
  );
  await page.route('**/api/v1/me/recruitment', (route) =>
    route.fulfill({
      json: {
        periods: [
          {
            id: 10,
            ...PERIOD,
            pulls: 70,
            mileageTickets: 0,
            records: [recordOf(state.copies, star3Count)],
          },
        ],
        pityAuto: true,
        addNewStudents: 'ask',
        stacks: { regular: { bannerId: 1, endStack: 7 }, special: null },
        stats: {
          records: 1,
          ceilings: 0,
          halfSuccesses: 0,
          halfFailures: 0,
          gemPulls: 50,
          ticketPulls: 10,
          freePulls: 10,
          gemsSpent: 6000,
          mileageTickets: 0,
          general: { pulls: 70, star3: star3Count, pickups: 2, namedPulls: 70, exchanges: 0 },
          fes: { pulls: 0, star3: 0, pickups: 0, namedPulls: 0, exchanges: 0 },
        },
      },
    }),
  );
  await page.route('**/api/v1/me/recruitment/banners*', (route) =>
    route.fulfill({
      json: { hasMore: false, periods: [{ id: 10, ...PERIOD, banners: [BANNER] }] },
    }),
  );
  await page.route('**/api/v1/me/recruitment/records/*', async (route) => {
    if (route.request().method() === 'PUT') {
      const body = route.request().postDataJSON() as { students: Copy[] };
      state.copies = body.students.map((each) => ({
        studentId: each.studentId,
        isNew: each.isNew,
      }));
      state.saves.push(state.copies.map((each) => each.studentId));
    }
    await route.fulfill({
      json: {
        banner: BANNER,
        record: recordOf(state.copies, star3Count),
        prefill: { value: 7, fromBannerId: null },
        newStudents: { offered: [], added: [] },
      },
    });
  });
  return state;
}

const tiles = (page: Page) => page.locator('.rr-picks > .rr-pick');
const order = (page: Page) =>
  tiles(page).evaluateAll((items) =>
    items.map((item) => item.querySelector('.portrait-name')?.getAttribute('title') ?? ''),
  );
const center = async (target: Locator) => {
  const box = await target.boundingBox();
  if (!box) throw new Error('not drawn');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
const sideways = (page: Page) =>
  page.evaluate(() => {
    window.scrollTo(9999, window.scrollY);
    const x = window.scrollX;
    window.scrollTo(0, window.scrollY);
    return x;
  });

for (const scheme of ['light', 'dark'] as const) {
  test(`Pick Up! on each pickup copy, New on the front copy only (72.3, 94.1, ${scheme})`, async ({
    page,
  }) => {
    if (scheme === 'dark') await applyDarkTheme(page);
    await signUp(page, MEMBER_SUBJECT, '모집회원');
    // Two copies of one pickup side by side, then another student, then the same pickup again.
    await serve(page, [
      { studentId: ONE, isNew: true },
      { studentId: ONE, isNew: true },
      { studentId: OTHER, isNew: true },
      { studentId: ONE, isNew: true },
    ]);
    for (const width of [390, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/me/recruitment/1');
      await expect(tiles(page)).toHaveCount(4);
      // No 픽업 word; Pick Up! on the three pickup copies, silent.
      await expect(page.locator('.rr-spick-tag')).toHaveCount(0);
      const marks = await tiles(page).evaluateAll((items) =>
        items.map((item) => {
          const mark = item.querySelector('.rr-pu');
          return mark === null ? null : mark.getAttribute('aria-hidden');
        }),
      );
      expect(marks, `Pick Up! at ${width}`).toEqual(['true', 'true', null, 'true']);
      // New: one corner per student, on its front copy.
      const corners = await tiles(page).evaluateAll((items) =>
        items.map((item) => item.querySelector('.rr-new-corner') !== null),
      );
      expect(corners, `New corners at ${width}`).toEqual([true, false, true, false]);
      await expect(page.getByText('끌어서 옮깁니다.')).toBeVisible();
      await expect(page.locator('.rr-keys')).toContainText('칸 이동');
      expect(await sideways(page), `no sideways scroll at ${width}`).toBe(0);
    }
  });
}

test('two 초회 among the first four at 390 stand 3 + 1 (103)', async ({ page }) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page, [
    { studentId: ONE, isNew: false },
    { studentId: TWO, isNew: false },
    { studentId: OTHER, isNew: false },
    { studentId: ONE, isNew: false },
  ]);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/me/recruitment/1');
  await expect(page.locator('.rr-pick .first-mark')).toHaveCount(2);
  const lines = await tiles(page).evaluateAll((items) =>
    items.map((item) => Math.round(item.getBoundingClientRect().top)),
  );
  expect(lines.filter((top) => top === lines[0])).toHaveLength(3);
  expect(await sideways(page)).toBe(0);
});

test('a drag moves a tile and never removes it; the order is saved and read back (94.1)', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  // The saved ★3 number differs from the tiles: a reorder keeps 「저장된 수」.
  const state = await serve(
    page,
    [
      { studentId: ONE, isNew: false },
      { studentId: TWO, isNew: false },
      { studentId: OTHER, isNew: false },
    ],
    5,
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/me/recruitment/1');
  await expect(tiles(page)).toHaveCount(3);
  await expect(page.getByText('저장된 수').first()).toBeVisible();
  const from = await center(tiles(page).nth(2));
  const to = await center(tiles(page).nth(0));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x - 10, from.y, { steps: 3 });
  await expect(page.locator('.rr-pick[data-drag-source]')).toHaveCount(1);
  const mid = await center(tiles(page).nth(1));
  await page.mouse.move(mid.x, mid.y, { steps: 8 });
  await page.waitForTimeout(100);
  await page.mouse.move(to.x - 20, to.y, { steps: 8 });
  // WebKit sorts on the frame after a move: the place must show before the release.
  await expect.poll(() => order(page)).toEqual(['코토네', '세리나(크리스마스)', '하루나(새해)']);
  await page.mouse.up();
  await expect.poll(() => order(page)).toEqual(['코토네', '세리나(크리스마스)', '하루나(새해)']);
  await expect(tiles(page)).toHaveCount(3);
  await expect(page.locator('.rr-picks-status')).toHaveText('코토네를 1번째로 옮겼어요 · 3명');
  // 초회 went with 세리나's front copy, now second.
  await expect(tiles(page).nth(1).locator('.first-mark')).toHaveCount(1);
  await expect(page.getByText('저장된 수').first()).toBeVisible();

  await page.getByRole('button', { name: '저장', exact: true }).click();
  await expect.poll(() => state.saves).toEqual([[OTHER, ONE, TWO]]);
  await page.goto('/me/recruitment/1');
  await expect.poll(() => order(page)).toEqual(['코토네', '세리나(크리스마스)', '하루나(새해)']);
  // A press without a move still takes a copy out.
  await tiles(page).nth(0).locator('.rr-tile').click();
  await expect(tiles(page)).toHaveCount(2);
});

test('a flick let go right after its last move lands where it was let go (94.1)', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page, [
    { studentId: ONE, isNew: false },
    { studentId: TWO, isNew: false },
    { studentId: OTHER, isNew: false },
  ]);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/me/recruitment/1');
  await expect(tiles(page)).toHaveCount(3);
  const from = await center(tiles(page).nth(2));
  const to = await center(tiles(page).nth(0));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x - 10, from.y, { steps: 3 });
  await expect(page.locator('.rr-pick[data-drag-source]')).toHaveCount(1);
  // One move and the release at once: the place is read where the mouse was let go.
  // Sent together, so the release comes before the frame that would handle the move.
  await Promise.all([page.mouse.move(to.x - 20, to.y), page.mouse.up()]);
  await expect.poll(() => order(page)).toEqual(['코토네', '세리나(크리스마스)', '하루나(새해)']);
  await expect(tiles(page)).toHaveCount(3);
  // The focus comes back to the moved tile.
  await expect(tiles(page).nth(0).locator('.rr-tile')).toBeFocused();
});

test('a drag forward across a wrapped row lands after the tile let go on (94.1)', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page, [
    { studentId: TWO, isNew: false },
    { studentId: OTHER, isNew: false },
    { studentId: OTHER, isNew: false },
    { studentId: ONE, isNew: false },
  ]);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/me/recruitment/1');
  await expect(tiles(page)).toHaveCount(4);
  const tops = await tiles(page).evaluateAll((items) =>
    items.map((item) => Math.round(item.getBoundingClientRect().top)),
  );
  expect(tops[3], 'the last tile is on the second row').toBeGreaterThan(tops[0]);
  const from = await center(tiles(page).nth(0));
  const to = await center(tiles(page).nth(3));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 10, from.y, { steps: 3 });
  await expect(page.locator('.rr-pick[data-drag-source]')).toHaveCount(1);
  await page.mouse.move(to.x + 20, to.y, { steps: 12 });
  await expect
    .poll(() => order(page))
    .toEqual(['코토네', '코토네', '세리나(크리스마스)', '하루나(새해)']);
  await page.mouse.up();
  await expect
    .poll(() => order(page))
    .toEqual(['코토네', '코토네', '세리나(크리스마스)', '하루나(새해)']);
  await expect(page.locator('.rr-picks-status')).toContainText('4번째로 옮겼어요 · 4명');
});

test('a quick forward flick lands at the release point, not one past it (94.1)', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page, [
    { studentId: TWO, isNew: false },
    { studentId: OTHER, isNew: false },
    { studentId: ONE, isNew: false },
    { studentId: OTHER, isNew: false },
    { studentId: ONE, isNew: false },
    { studentId: OTHER, isNew: false },
  ]);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/me/recruitment/1');
  await expect(tiles(page)).toHaveCount(6);
  const from = await center(tiles(page).nth(0));
  const box = await tiles(page).nth(4).boundingBox();
  if (!box) throw new Error('not drawn');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 10, from.y);
  // No waits: the release comes before the carried tile is drawn as its place.
  await Promise.all([
    page.mouse.move(box.x + box.width * 0.75, box.y + box.height / 2),
    page.mouse.up(),
  ]);
  await expect.poll(async () => (await order(page)).indexOf('하루나(새해)')).toBe(4);
});

test('a finger held still and let go keeps the tile, even with a late click (94.1)', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page, [
    { studentId: ONE, isNew: false },
    { studentId: TWO, isNew: false },
    { studentId: OTHER, isNew: false },
  ]);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/me/recruitment/1');
  await expect(tiles(page)).toHaveCount(3);
  const tile = tiles(page).nth(1).locator('.rr-tile');
  const { x, y } = await center(tile);
  // A finger's pointer events, held 400 ms (past the touch delay); its click comes a task later.
  const finger = { pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: x, clientY: y };
  await tile.evaluate((element, init) => {
    element.dispatchEvent(
      new PointerEvent('pointerdown', { ...init, bubbles: true, button: 0, buttons: 1 }),
    );
  }, finger);
  await expect(page.locator('.rr-pick[data-drag-source]')).toHaveCount(1);
  await page.waitForTimeout(150);
  await tile.evaluate((element, init) => {
    element.dispatchEvent(new PointerEvent('pointerup', { ...init, bubbles: true, button: 0 }));
    setTimeout(
      () => element.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })),
      30,
    );
  }, finger);
  await page.waitForTimeout(300);
  await expect(tiles(page)).toHaveCount(3);
  // The next press is a press again.
  await tile.click();
  await expect(tiles(page)).toHaveCount(2);
});

test('a finger held on a tile drags it; a tap takes it out (94.1)', async ({
  browser,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'touch input is sent through the Chromium protocol');
  const context = await browser.newContext({
    hasTouch: true,
    viewport: { width: 390, height: 900 },
  });
  const page = await context.newPage();
  await signUp(page, MEMBER_SUBJECT, '모집회원');
  await serve(page, [
    { studentId: ONE, isNew: false },
    { studentId: TWO, isNew: false },
    { studentId: OTHER, isNew: false },
  ]);
  await page.goto('/me/recruitment/1');
  await expect(tiles(page)).toHaveCount(3);
  const cdp = await context.newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: { x: number; y: number }) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] });
  const from = await center(tiles(page).nth(2));
  const to = await center(tiles(page).nth(0));
  await touch('touchStart', from);
  await expect(page.locator('.rr-pick[data-drag-source]')).toHaveCount(1);
  for (let n = 1; n <= 8; n++) {
    await touch('touchMove', { x: from.x + ((to.x - 20 - from.x) * n) / 8, y: from.y });
  }
  await touch('touchEnd');
  await expect.poll(() => order(page)).toEqual(['코토네', '세리나(크리스마스)', '하루나(새해)']);
  await expect(tiles(page)).toHaveCount(3);
  await tiles(page).nth(0).locator('.rr-tile').tap();
  await expect(tiles(page)).toHaveCount(2);
  await context.close();
});
