import { expect, type Locator, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { createTactic, openEditor, SMALL_DOCUMENT } from './editor';

// The steps box (direction.md 29.8): its own scroll beside the palette at 48rem and wider, the
// page's scroll with a sticky header on a phone and a short screen, the keys 1–6 and the undo.

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
});

test.afterEach(async () => {
  await setSignupOpen(false);
});

test.afterAll(async () => {
  await resetAccounts();
});

/** Twenty cards with one block each: more than one screen. Card n has the cost n / 2. */
const LONG_DOCUMENT = {
  schemaVersion: 2,
  parties: [
    {
      ...SMALL_DOCUMENT.parties[0],
      steps: Array.from({ length: 20 }, (_, at) => ({
        kind: 'card',
        id: `s${at + 1}`,
        // Costs 0.5 to 10, the range a cost may take.
        timing: { type: 'cost', value: (at + 1) / 2 },
        blocks: [{ type: 'custom', id: `b${at + 1}`, label: `블록 ${at + 1}` }],
      })),
    },
  ],
};

async function open(page: Page, context: Parameters<typeof createTactic>[0]) {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, { document: LONG_DOCUMENT });
  await openEditor(page, publicId);
}

const box = (page: Page) => page.locator('.party-panel:not([hidden]) .steps-box');
const head = (page: Page) => box(page).locator('.steps-head');
const scroller = (page: Page) => box(page).locator('.steps-scroll');
const status = (page: Page) => head(page).locator('.steps-status');
const card = (page: Page, n: number) =>
  box(page).getByRole('button', { name: `코스트 ${n / 2}`, exact: true });

/** Whether [element] scrolls on its own: overflow auto and more content than room. */
const scrollsOnItsOwn = (element: Locator) =>
  element.evaluate(
    (node) => getComputedStyle(node).overflowY === 'auto' && node.scrollHeight > node.clientHeight,
  );

test('scrolls the steps in their own box under a fixed header, and puts an EX with a key', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, context);

  // As tall as the screen less 6.5rem (104px), and the list scrolls inside it.
  expect((await box(page).boundingBox())?.height).toBeCloseTo(800 - 104, 0);
  expect(await scrollsOnItsOwn(scroller(page))).toBe(true);
  await expect(head(page).getByRole('heading', { level: 3 })).toContainText('택틱 수정');
  await expect(head(page).getByRole('heading', { level: 3 })).toContainText('20/300');

  // The box brought into place: the header stays where it is while the list scrolls.
  await box(page).evaluate((node) => node.scrollIntoView({ block: 'start' }));
  const before = (await head(page).boundingBox())?.y;
  await scroller(page).evaluate((node) => node.scrollTo(0, node.scrollHeight));
  expect((await head(page).boundingBox())?.y).toBe(before);

  // The last card, then the key 1: striker 1's EX at its end, ringed for a moment, in sight.
  await card(page, 20).click();
  // A click alone: the editor puts the focus on the pressed card, also where WebKit does not.
  await page.keyboard.press('1');
  const blocks = page.locator('#card-s20 .block-list > li.block');
  await expect(blocks).toHaveCount(2);
  await expect(blocks.last()).toHaveAttribute('data-flash', '');
  await expect(blocks.last()).toBeInViewport();
  await expect(status(page)).toContainText('10 카드 끝에 추가했습니다.');
  await expect(blocks.last()).not.toHaveAttribute('data-flash', '', { timeout: 3000 });

  // The key 3: the slot is empty, and nothing is added.
  await page.keyboard.press('3');
  await expect(status(page)).toHaveText('스트라이커 3번 자리가 비어 있습니다.');
  await expect(blocks).toHaveCount(2);

  // Ctrl+Z takes it back, Ctrl+Shift+Z does it again.
  await page.keyboard.press('Control+z');
  await expect(blocks).toHaveCount(1);
  await expect(status(page)).toContainText('실행 취소: EX');
  await expect(head(page).getByRole('button', { name: '실행 취소' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await page.keyboard.press('Control+Shift+z');
  await expect(blocks).toHaveCount(2);
});

test('lets the page scroll on a short screen, with the header stuck under the bar', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  await open(page, context);

  expect(await scrollsOnItsOwn(scroller(page))).toBe(false);
  await card(page, 15).scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 400));
  const bar = await page.locator('.editor-bar').boundingBox();
  const stuck = await head(page).boundingBox();
  expect(stuck?.y).toBeCloseTo((bar?.y ?? 0) + (bar?.height ?? 0), -1);
});

test('lets the page scroll on a phone, with the header at the top and icon-only history buttons', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, context);

  expect(await scrollsOnItsOwn(scroller(page))).toBe(false);
  await card(page, 15).scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 400));
  expect((await head(page).boundingBox())?.y).toBeCloseTo(0, 0);

  for (const name of ['실행 취소', '다시 실행']) {
    const button = head(page).getByRole('button', { name });
    const size = await button.boundingBox();
    expect(size?.width).toBeCloseTo(44, 0);
    expect(size?.height).toBeGreaterThanOrEqual(44);
  }
  // The four buttons on one row.
  const tops = await head(page)
    .getByRole('button')
    .evaluateAll((buttons) => buttons.map((each) => each.getBoundingClientRect().top));
  expect(new Set(tops).size).toBe(1);
});

test('heads the steps with 시작 체력, locked, its lock in the drag handles column (H3, Q20, Q28)', async ({
  page,
  context,
}) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    if (width === 1280) await open(page, context);
    const hp = scroller(page).getByRole('group', { name: '시작 체력' });
    await expect(hp).toBeVisible();
    // The first row of the steps' scroll, above the first card; nothing to drag or delete.
    const first = box(page).locator('.edit-steps > li').first();
    expect(
      ((await hp.boundingBox())?.y ?? 0) + ((await hp.boundingBox())?.height ?? 0),
    ).toBeLessThanOrEqual((await first.boundingBox())?.y ?? 0);
    await expect(hp.getByRole('button')).toHaveCount(0);
    // One left column: the lock where the handles are.
    const lock = await hp.locator('.fixed-divider-lock').boundingBox();
    const handle = await first.locator('.drag-handle').boundingBox();
    // A card's handle sits inside its 1px border; a divider's does not.
    expect(Math.abs((lock?.x ?? 0) - (handle?.x ?? -9))).toBeLessThanOrEqual(1);
    expect(lock?.width).toBeCloseTo(handle?.width ?? -1, 0);
  }

  // Underline-only cells: 2px sky on focus; red with a faint fill once a required cell is empty.
  const bars = scroller(page).getByRole('textbox', { name: '줄' });
  const line = (name: string) =>
    bars.evaluate((node, which) => getComputedStyle(node).getPropertyValue(which), name);
  expect(await line('border-top-width')).toBe('0px');
  await bars.focus();
  expect(await line('border-bottom-width')).toBe('2px');
  expect(await line('border-bottom-color')).toBe('rgb(91, 187, 255)');
  await bars.fill('');
  await page.keyboard.press('Tab');
  expect(await line('border-bottom-color')).not.toBe('rgb(91, 187, 255)');
  await expect(bars).toHaveClass(/is-wanted/);
  expect(await line('background-color')).not.toBe('rgba(0, 0, 0, 0)');
});

test('adds at the dotted slot after the last step; the header has no adders (T1 가)', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, context);
  await expect(head(page).getByRole('button', { name: /추가/ })).toHaveCount(0);
  const slot = scroller(page).locator('.steps-add-slot');
  await expect(slot).toHaveCSS('border-top-style', 'dashed');
  const last = box(page).locator('.edit-steps > li').last();
  expect((await slot.boundingBox())?.y ?? 0).toBeGreaterThan(
    ((await last.boundingBox())?.y ?? 0) + ((await last.boundingBox())?.height ?? 0),
  );
  // Lined up with the cards.
  expect((await slot.boundingBox())?.x).toBeCloseTo((await last.boundingBox())?.x ?? -1, 0);

  await slot.getByRole('button', { name: '구분선 추가', exact: true }).click();
  await expect(box(page).locator('.edit-steps > li').last()).toHaveClass(/step-divider-edit/);
  await expect(head(page).getByRole('heading', { level: 3 })).toContainText('21/300');
});

test('closes the steps with the score and the clear time, locked and centred (38.5)', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, {
    document: LONG_DOCUMENT,
    score: '39528000',
    clearTime: '03:12.345',
  });
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    if (width === 1280) await openEditor(page, publicId);
    const closing = scroller(page).locator('.steps-closing');
    await expect(closing.locator('.closing-piece')).toHaveText([
      '점수 39,528,000',
      '클리어 타임 03:12.345',
    ]);
    // Last: after the slot. Its lock in the handles' column; nothing to press.
    const slot = await scroller(page).locator('.steps-add-slot').boundingBox();
    const own = await closing.boundingBox();
    expect(own?.y ?? 0).toBeGreaterThan((slot?.y ?? 0) + (slot?.height ?? 0) - 1);
    const lock = await closing.locator('.fixed-divider-lock').boundingBox();
    const handle = await box(page).locator('.drag-handle').first().boundingBox();
    // A card's handle sits inside its 1px border; a divider's does not.
    expect(Math.abs((lock?.x ?? 0) - (handle?.x ?? -9))).toBeLessThanOrEqual(1);
    await expect(closing.getByRole('button')).toHaveCount(0);
    // Centred between the rules.
    const label = await closing.locator('.step-divider-label').boundingBox();
    const line = await closing.locator('.read-clear-time').boundingBox();
    expect(
      Math.abs(
        (label?.x ?? 0) + (label?.width ?? 0) / 2 - ((line?.x ?? 0) + (line?.width ?? 0) / 2),
      ),
    ).toBeLessThanOrEqual(1);
    // On a phone the two pieces stack.
    const [score, time] = await closing.locator('.closing-piece').all();
    const stacked = ((await time.boundingBox())?.y ?? 0) > ((await score.boundingBox())?.y ?? 0);
    expect(stacked).toBe(width === 390);
  }
});

test('an empty party shows faded examples, gone with the first card (T10)', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, { document: SMALL_DOCUMENT });
  await page.setViewportSize({ width: 1280, height: 800 });
  await openEditor(page, publicId);
  const example = scroller(page).locator('.steps-example');
  await expect(example).toBeVisible();
  await expect(example).toHaveCSS('opacity', '0.5');
  await expect(example.locator('.step-divider-label')).toHaveText(['딜컷 2,000만', '2페이즈 전환']);
  // Out of the tab order: Tab from 만 goes straight to the slot's "+ 카드".
  await scroller(page).getByRole('textbox', { name: '만' }).focus();
  await page.keyboard.press('Tab');
  await expect(
    scroller(page).getByRole('button', { name: '카드 추가', exact: true }),
  ).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(example).toHaveCount(0);
  await expect(box(page).locator('.edit-steps > li')).toHaveCount(1);
});

test("centres a divider's label between equal 6px sides, clear of its corner tools (T12, T6)", async ({
  page,
  context,
}) => {
  const long = '보스가 두 번째 형태로 바뀐 뒤 모든 학생이 EX를 다시 모으는 아주 긴 구간';
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, {
    document: {
      schemaVersion: 2,
      parties: [
        {
          ...SMALL_DOCUMENT.parties[0],
          steps: [
            { kind: 'divider', id: 's1', label: '2페이즈' },
            { kind: 'divider', id: 's2', label: long },
          ],
        },
      ],
    },
  });
  const rect = async (element: Locator) => {
    const found = await element.boundingBox();
    if (!found) throw new Error('no box');
    return found;
  };
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    if (width === 1280) await openEditor(page, publicId);
    for (const at of [0, 1]) {
      const divider = box(page).locator('.edit-steps > li.step-divider-edit').nth(at);
      const toggle = divider.locator('.divider-toggle');
      for (const open of [false, true]) {
        if ((await toggle.getAttribute('aria-pressed')) !== String(open)) await toggle.click();
        await expect(toggle).toHaveAttribute('aria-pressed', String(open));
        const where = `${width}px, divider ${at + 1}, ${open ? 'open' : 'closed'}`;
        const row = await rect(divider);
        const label = await rect(toggle);
        const corner = await rect(divider.locator('.card-move'));
        // A short label's centre on the row's, the row 6px in on both sides. A long one that does
        // not fit centred gives way to the corner (the next test).
        if (at === 0) {
          expect(
            Math.abs(label.x + label.width / 2 - (row.x + row.width / 2)),
            where,
          ).toBeLessThanOrEqual(1);
        }
        const sides = await divider
          .locator('.step-divider')
          .evaluate((node) => [
            getComputedStyle(node).paddingLeft,
            getComputedStyle(node).paddingRight,
          ]);
        expect(sides, where).toEqual(['6px', '6px']);
        // A long label wraps short of the trash (and ↑ ↓) instead of running under it.
        expect(label.x + label.width, where).toBeLessThanOrEqual(corner.x);
      }
    }
  }
});

// Main's pick (2026-12-12, AI): a long label never becomes a column of one word per line. The
// dotted rules give way to a small minimum and the label takes the room between the grip column
// and the corner tools, wrapping on spaces; ↑ ↓ stay where they are.
test("gives a long open divider's label the room up to its corner tools at 390", async ({
  page,
  context,
}) => {
  const long = '보스가 두 번째 형태로 바뀐 뒤 모든 학생이 EX를 다시 모으는 아주 긴 구간';
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, {
    document: {
      schemaVersion: 2,
      parties: [
        { ...SMALL_DOCUMENT.parties[0], steps: [{ kind: 'divider', id: 's1', label: long }] },
      ],
    },
  });
  await page.setViewportSize({ width: 390, height: 800 });
  await openEditor(page, publicId);
  const divider = box(page).locator('.edit-steps > li.step-divider-edit');
  const toggle = divider.locator('.divider-toggle');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  const [row, label, corner] = await Promise.all(
    [divider, toggle, divider.locator('.card-move')].map(async (each) => {
      const found = await each.boundingBox();
      if (!found) throw new Error('no box');
      return found;
    }),
  );
  // The room: from the row's start (the grip sits outside it) to the corner's paper ground.
  expect(label.width).toBeGreaterThanOrEqual(0.6 * (corner.x - row.x));
  expect(label.x + label.width).toBeLessThanOrEqual(corner.x);
});
