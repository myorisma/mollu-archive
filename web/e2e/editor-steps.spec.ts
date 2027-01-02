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
// The results are toasts (direction.md 65.5): what their live region read last.
const said = (page: Page) => page.locator('.toast-live');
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
  await expect(said(page)).toContainText('10 카드 끝에 추가했습니다.');
  await expect(blocks.last()).not.toHaveAttribute('data-flash', '', { timeout: 3000 });

  // The key 3: the slot is empty, and nothing is added.
  await page.keyboard.press('3');
  await expect(said(page)).toHaveText('스트라이커 3번 자리가 비어 있습니다.');
  await expect(blocks).toHaveCount(2);

  // Ctrl+Z takes it back, Ctrl+Shift+Z does it again.
  await page.keyboard.press('Control+z');
  await expect(blocks).toHaveCount(1);
  await expect(said(page)).toContainText('실행 취소: EX');
  // On a fine pointer the icon is not drawn (direction.md 57.2), but it keeps its state.
  await expect(
    head(page).getByRole('button', { name: '실행 취소', includeHidden: true }),
  ).toHaveAttribute('aria-disabled', 'true');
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

test('lets the page scroll on a phone, with the header at the top on one row', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, context);

  expect(await scrollsOnItsOwn(scroller(page))).toBe(false);
  await card(page, 15).scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 400));
  expect((await head(page).boundingBox())?.y).toBeCloseTo(0, 0);

  for (const name of ['카드 추가', '구분선 추가']) {
    const size = await head(page).getByRole('button', { name }).boundingBox();
    expect(size?.height).toBeGreaterThanOrEqual(44);
  }
  // The adders and the key hint on one row (a fine pointer: no undo buttons, 57.2).
  const tops = await head(page)
    .locator('.steps-head-add, .steps-keys')
    .evaluateAll((all) => all.map((each) => Math.round(each.getBoundingClientRect().bottom)));
  expect(tops).toHaveLength(3);
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(12);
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

  // Underline-only cells: 2px --focus on focus; red with a faint fill once a required cell is empty.
  const bars = scroller(page).getByRole('textbox', { name: '줄' });
  const line = (name: string) =>
    bars.evaluate((node, which) => getComputedStyle(node).getPropertyValue(which), name);
  expect(await line('border-top-width')).toBe('0px');
  await bars.focus();
  expect(await line('border-bottom-width')).toBe('2px');
  // The focus colour, not sky (rules §4: sky is never a boundary).
  expect(await line('border-bottom-color')).toBe('rgb(11, 111, 214)');
  await bars.fill('');
  await page.keyboard.press('Tab');
  expect(await line('border-bottom-color')).not.toBe('rgb(11, 111, 214)');
  await expect(bars).toHaveClass(/is-wanted/);
  expect(await line('background-color')).not.toBe('rgba(0, 0, 0, 0)');
});

test('adds at the dotted slot after the last step, and the header has its own adders (T1 가, 57)', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, context);
  await expect(head(page).getByRole('button', { name: /추가/ })).toHaveCount(2);
  const slot = scroller(page).locator('.steps-add-slot');
  await expect(slot).toHaveCSS('border-top-style', 'dashed');
  const last = box(page).locator('.edit-steps > li').last();
  expect((await slot.boundingBox())?.y ?? 0).toBeGreaterThan(
    ((await last.boundingBox())?.y ?? 0) + ((await last.boundingBox())?.height ?? 0),
  );
  // Lined up with the cards.
  expect((await slot.boundingBox())?.x).toBeCloseTo((await last.boundingBox())?.x ?? -1, 0);

  await slot.getByRole('button', { name: '맨 끝에 구분선 추가', exact: true }).click();
  await expect(box(page).locator('.edit-steps > li').last()).toHaveClass(/step-divider-edit/);
  await expect(head(page).getByRole('heading', { level: 3 })).toContainText('21/300');
});

test('closes the steps with the party clear time field and the score, locked and centred (38.5)', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, {
    document: {
      ...LONG_DOCUMENT,
      parties: LONG_DOCUMENT.parties.map((party) => ({ ...party, clearTime: '03:12.345' })),
    },
    score: '39528000',
  });
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    if (width === 1280) await openEditor(page, publicId);
    const closing = scroller(page).locator('.steps-closing');
    // The last party: the score read only, then the party's own time in its field.
    await expect(closing.locator('.clear-time-score')).toHaveText('점수 39,528,000');
    const field = closing.getByRole('textbox', { name: /클리어 타임$/ });
    await expect(field).toHaveValue('03:12.345');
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
    const body = await closing.locator('.fixed-divider-body').boundingBox();
    const line = await closing.locator('.fixed-divider').boundingBox();
    expect(
      Math.abs((body?.x ?? 0) + (body?.width ?? 0) / 2 - ((line?.x ?? 0) + (line?.width ?? 0) / 2)),
    ).toBeLessThanOrEqual(1);
    // On a phone the score takes its own line above the title and the field.
    const score = await closing.locator('.clear-time-score').boundingBox();
    const stacked =
      ((await field.boundingBox())?.y ?? 0) > (score?.y ?? 0) + (score?.height ?? 0) - 1;
    expect(stacked).toBe(width === 390);
  }
});

// Review 653: a score at its limit (30 letters, no space) on the last party breaks inside the line
// instead of running out of it, at a phone and at a narrow steps column.
test('a 30-letter score keeps the closing line inside the steps box (38.5)', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, {
    document: SMALL_DOCUMENT,
    score: 'W'.repeat(30),
  });
  for (const width of [390, 1024]) {
    await page.setViewportSize({ width, height: 800 });
    if (width === 390) await openEditor(page, publicId);
    const closing = scroller(page).locator('.steps-closing');
    await expect(closing.locator('.clear-time-score')).toHaveText(`점수 ${'W'.repeat(30)}`);
    // Sideways scroll, measured by scrolling: the page and the steps box itself.
    const sideways = await page.evaluate(() => {
      window.scrollTo(9999, window.scrollY);
      const page = window.scrollX;
      window.scrollTo(0, window.scrollY);
      const box = document.querySelector(
        '.party-panel:not([hidden]) .steps-box .steps-scroll',
      ) as HTMLElement;
      box.scrollTo(9999, box.scrollTop);
      const own = box.scrollLeft;
      box.scrollTo(0, box.scrollTop);
      return { page, own };
    });
    expect(sideways, `at ${width}`).toEqual({ page: 0, own: 0 });
    const line = await closing.locator('.fixed-divider').boundingBox();
    const score = await closing.locator('.clear-time-score').boundingBox();
    expect((score?.x ?? 0) + (score?.width ?? 0), `at ${width}`).toBeLessThanOrEqual(
      (line?.x ?? 0) + (line?.width ?? 0) + 1,
    );
  }
});

// QA of PR 653: a clear time the server refused has no live rule, yet "수정할 곳" goes to it, on
// the party's own tab (38.5).
test('"수정할 곳" goes to the refused clear time of another party (38.5)', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const [party] = SMALL_DOCUMENT.parties;
  const publicId = await createTactic(context, page, {
    document: {
      schemaVersion: 2,
      parties: [
        { ...party, name: '1파티' },
        {
          name: '2파티',
          members: [{ slot: 'striker1', studentId: 10002, assist: false }],
          startSkills: [],
          startHp: { bars: 111, man: 1000 },
          steps: [],
        },
      ],
    },
  });
  // QA of PR 653 r3: WebKit left the field at the window's edge and its message below it.
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height });
    await openEditor(page, publicId);
    await page.getByRole('tab', { name: '2파티' }).click();
    const time = page.getByRole('textbox', { name: '2파티 클리어 타임' });
    await time.fill('W'.repeat(31));
    await page.getByRole('tab', { name: '1파티' }).click();
    await page.getByRole('button', { name: '저장', exact: true }).click();
    await expect(page.getByText(/^2파티 · 클리어 타임/)).toBeVisible();
    await page.getByRole('button', { name: '수정할 곳 1곳' }).click();
    await expect(page.getByRole('tab', { name: '2파티' })).toHaveAttribute('aria-selected', 'true');
    await expect(time).toBeFocused();
    await expect(time).toHaveAttribute('aria-invalid', 'true');
    const message = page.locator('.party-panel:not([hidden]) .steps-closing .field-error');
    await expect(time, `at ${width}`).toBeInViewport({ ratio: 1 });
    await expect(message, `at ${width}`).toBeInViewport({ ratio: 1 });
    // Review of PR 653 r3: a shorter time is no longer the refused one, before any save.
    await time.press('Backspace');
    await expect(page.locator('.editor-state .problems')).toHaveCount(0);
    await expect(time).not.toHaveAttribute('aria-invalid', 'true');
    // Back to the saved content, so the next round opens the editor without asking.
    await time.fill('');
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
    scroller(page).getByRole('button', { name: '맨 끝에 카드 추가', exact: true }),
  ).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(example).toHaveCount(0);
  await expect(box(page).locator('.edit-steps > li')).toHaveCount(1);
});

const MEDIUM_LABEL = '보스가 쓰러지기 직전 마지막 구간';
const LONG_LABEL = '보스가 두 번째 형태로 바뀐 뒤 모든 학생이 EX를 다시 모으는 아주 긴 구간';

/** Signs up and opens a tactic whose first party's steps are dividers with [labels]. */
async function openDividers(
  page: Page,
  context: Parameters<typeof createTactic>[0],
  labels: string[],
): Promise<void> {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, {
    document: {
      schemaVersion: 2,
      parties: [
        {
          ...SMALL_DOCUMENT.parties[0],
          steps: labels.map((label, at) => ({ kind: 'divider', id: `s${at + 1}`, label })),
        },
      ],
    },
  });
  await openEditor(page, publicId);
}

const rect = async (element: Locator) => {
  const found = await element.boundingBox();
  if (!found) throw new Error('no box');
  return found;
};

/**
 * Opens or closes [divider] and gives its row, its label (the chip, or the name field while it is
 * open: direction.md 58) and its corner.
 */
async function dividerBoxes(divider: Locator, open: boolean) {
  const toggle = divider.locator('.divider-toggle');
  const input = divider.getByRole('textbox', { name: '구분선 이름' });
  const isOpen = (await input.count()) > 0;
  if (open && !isOpen) await toggle.click();
  if (!open && isOpen) await input.press('Escape');
  await expect(open ? input : toggle).toBeVisible();
  return {
    row: await rect(divider),
    label: await rect(open ? input : toggle),
    corner: await rect(divider.locator('.card-move')),
  };
}

test("centres a divider's label that fits between equal 6px sides, its focus ring clear of the corner (T12, T6)", async ({
  page,
  context,
}) => {
  const labels = ['1', '2페이즈', '딜컷 2,000만', MEDIUM_LABEL, LONG_LABEL];
  await page.setViewportSize({ width: 1280, height: 800 });
  await openDividers(page, context, labels);
  // A label fits when both rules can take an equal share at least the right rule's minimum, the
  // corner's width (2rem closed, 6rem + 8px open), beside the row's 6px and the 0.75rem gaps. A
  // label that fits is centred; the others give way to the corner (next test).
  const fitsIn = (row: { width: number }, label: { width: number }, open: boolean) =>
    label.width + 2 * (12 + (open ? 104 : 32)) + 12 <= row.width;
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    // The labels that must fit at this width.
    const mustFit: Record<string, string[]> = {
      '1280 closed': labels.slice(0, 4),
      '1280 open': [],
      '390 closed': labels.slice(0, 3),
      '390 open': [],
    };
    for (const [at, text] of labels.entries()) {
      const divider = box(page).locator('.edit-steps > li.step-divider-edit').nth(at);
      for (const open of [false, true]) {
        const { row, label, corner } = await dividerBoxes(divider, open);
        const state = `${width} ${open ? 'open' : 'closed'}`;
        const where = `${state}, "${text}"`;
        // The open divider is its name field (direction.md 58): it keeps 8px clear of ↑ instead.
        if (open) {
          const tool = await rect(divider.locator('.card-move button').first());
          expect(tool.x - (label.x + label.width), where).toBeGreaterThanOrEqual(8);
        }
        if (!open && mustFit[state].includes(text))
          expect(fitsIn(row, label, open), where).toBe(true);
        if (!open && fitsIn(row, label, open)) {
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
        // The focus ring (2px, 2px out) stays clear of the corner's ground and inside the row.
        expect(label.x + label.width + 4, where).toBeLessThanOrEqual(corner.x);
        expect(label.x - 4, where).toBeGreaterThanOrEqual(row.x);
      }
    }
  }
  // A phone at 390: no scrollbar and no kept room, as every project here keeps one. There the
  // closed "2페이즈" fits and is centred.
  const setPhoneScrollbar = (on: boolean) =>
    page.evaluate((on) => {
      const root = document.documentElement;
      root.style.scrollbarGutter = on ? 'auto' : '';
      root.style.scrollbarWidth = on ? 'none' : '';
    }, on);
  await setPhoneScrollbar(true);
  try {
    const divider = box(page).locator('.edit-steps > li.step-divider-edit').nth(1);
    const { row, label } = await dividerBoxes(divider, false);
    expect(fitsIn(row, label, false), 'phone 390 closed, "2페이즈"').toBe(true);
    expect(
      Math.abs(label.x + label.width / 2 - (row.x + row.width / 2)),
      'phone 390 closed, "2페이즈"',
    ).toBeLessThanOrEqual(1);
  } finally {
    await setPhoneScrollbar(false);
  }
});

// direction.md 58.2: a long label takes the room between the grip column and the corner tools on
// one line, with "…" at rest and the full name in its title; ↑ ↓ stay where they are.
test("gives a long divider's label the room up to its corner tools at 390, on one line", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await openDividers(page, context, [LONG_LABEL]);
  const divider = box(page).locator('.edit-steps > li.step-divider-edit');
  for (const open of [true, false]) {
    const where = open ? 'open' : 'closed';
    const { row, label, corner } = await dividerBoxes(divider, open);
    // The room: from the row's start (the grip sits outside it) to the corner's paper ground.
    expect(label.width, where).toBeGreaterThanOrEqual(0.75 * (corner.x - row.x));
    expect(label.x + label.width + 4, where).toBeLessThanOrEqual(corner.x);
    // The left rule at its minimum: the row's 6px, the 0.75rem rule and the 0.75rem gap.
    expect(Math.abs(label.x - row.x - 30), where).toBeLessThanOrEqual(1);
    // One line: the chip cut with "…", the field scrolling inside.
    expect(label.height, where).toBeLessThan(48);
    if (!open) {
      await expect(divider.locator('.divider-toggle')).toHaveAttribute('title', LONG_LABEL);
      const cut = await divider
        .locator('.step-divider-label')
        .evaluate((node) => [
          getComputedStyle(node).textOverflow,
          node.scrollWidth,
          node.clientWidth,
          node.getBoundingClientRect().width,
        ]);
      expect(cut[0], where).toBe('ellipsis');
      expect(cut[1], where).toBeGreaterThan(cut[2] as number);
    }
  }
});

// direction.md 57.3: one header row at 320, 390 and 1280, light and dark; the key hint on a fine
// pointer, the 44px undo icons on a coarse one; the slot appends whatever is chosen.
for (const coarse of [false, true]) {
  test(`the header row fits with the ${coarse ? 'undo icons (coarse pointer)' : 'key hint (fine pointer)'}`, async ({
    browser,
    browserName,
  }) => {
    test.skip(coarse && browserName === 'firefox', 'Firefox has no touch emulation');
    const context = await browser.newContext({ hasTouch: coarse, isMobile: coarse });
    const page = await context.newPage();
    await open(page, context);
    const row = head(page).locator('.steps-head-row');
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const width of [1280, 390, 320]) {
        await page.setViewportSize({ width, height: 800 });
        const shown = await row.evaluate((element) =>
          [...element.children]
            .filter((child) => {
              const box = child.getBoundingClientRect();
              return (
                box.width > 0 && getComputedStyle(child).display !== 'none' && !child.matches('h3')
              );
            })
            .map((child) => ({
              name: child.getAttribute('aria-label') ?? child.className,
              top: child.getBoundingClientRect().top,
              bottom: child.getBoundingClientRect().bottom,
              height: child.getBoundingClientRect().height,
              right: child.getBoundingClientRect().right,
            })),
        );
        const names = shown.map((each) => each.name);
        expect(names, `${scheme} ${width}`).toEqual(
          coarse
            ? ['카드 추가', '구분선 추가', '실행 취소', '다시 실행']
            : ['카드 추가', '구분선 추가', 'steps-keys'],
        );
        // One row: every item's middle within the tallest's box.
        const top = Math.min(...shown.map((each) => each.top));
        const bottom = Math.max(...shown.map((each) => each.bottom));
        expect(bottom - top, `${scheme} ${width}`).toBeLessThanOrEqual(46);
        for (const each of shown.filter((item) => item.name !== 'steps-keys')) {
          expect(each.height, `${each.name} ${width}`).toBeGreaterThanOrEqual(44);
        }
        expect(Math.max(...shown.map((each) => each.right))).toBeLessThanOrEqual(width);
        // The hint stays on one line.
        const hint = await status(page).evaluate(
          (element) => element.getBoundingClientRect().height,
        );
        expect(hint, `hint ${width}`).toBeLessThan(30);
      }
    }
    await context.close();
  });
}

test('the header adds after the chosen step and the slot at the end; the keys still undo', async ({
  page,
  context,
}) => {
  await open(page, context);
  const items = box(page).locator('.edit-steps > li');
  const count = await items.count();
  await items.first().locator('.card-toggle').click();
  await head(page).getByRole('button', { name: '구분선 추가' }).click();
  await expect(items.nth(1)).toHaveClass(/step-divider-edit/);
  // The new divider's name field has the focus: Esc leaves it for the keys below.
  await page.keyboard.press('Escape');
  await expect(status(page)).toBeVisible();

  await items.first().locator('.card-toggle').click();
  await scroller(page)
    .locator('.steps-add-slot')
    .getByRole('button', { name: '구분선 추가' })
    .click();
  await expect(items).toHaveCount(count + 2);
  await expect(items.last()).toHaveClass(/step-divider-edit/);
  await page.keyboard.press('Escape');

  await page.keyboard.press('Control+z');
  await expect(items).toHaveCount(count + 1);
  await page.keyboard.press('Control+Shift+z');
  await expect(items).toHaveCount(count + 2);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await expect(items).toHaveCount(count);
  await page.keyboard.press('Control+y');
  await expect(items).toHaveCount(count + 1);
  // The 단축키 list still names them.
  await page.getByRole('button', { name: '단축키' }).click();
  await expect(page.locator('.keys-menu-list')).toContainText('실행 취소');
  await expect(page.locator('.keys-menu-list')).toContainText('다시 실행');
});

// direction.md 58.3: the chosen divider's name field at 320, 390 and 1280, light and dark, with a
// short name, an empty one and a long one: 44px tall, one line, 8px or more clear of ↑.
test('edits the divider name in place, clear of the tools at every width', async ({
  page,
  context,
}) => {
  const long = '3페이즈 진입 직전 코스트 세이브 구간 (보스 체력 30% 아래)';
  await page.setViewportSize({ width: 1280, height: 800 });
  await openDividers(page, context, ['2페이즈', '', long]);
  const dividers = box(page).locator('.edit-steps > li.step-divider-edit');
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const width of [1280, 390, 320]) {
      await page.setViewportSize({ width, height: 800 });
      for (const at of [0, 1, 2]) {
        const where = `${scheme} ${width} #${at}`;
        const divider = dividers.nth(at);
        await divider.locator('.divider-toggle').click();
        const input = divider.getByRole('textbox', { name: '구분선 이름' });
        await expect(input).toBeFocused();
        const caret = await input.evaluate((node: HTMLInputElement) => [
          node.selectionStart,
          node.value.length,
        ]);
        expect(caret[0], where).toBe(caret[1]);
        const field = await rect(input);
        const tool = await rect(divider.locator('.card-move button').first());
        expect(tool.x - (field.x + field.width), where).toBeGreaterThanOrEqual(8);
        // 43.99: Firefox reports a 44px field as 43.99998 (sub-pixel).
        expect(field.height, where).toBeGreaterThanOrEqual(43.99);
        expect(field.height, where).toBeLessThan(48);
        if (at === 1) await expect(input).toHaveAttribute('placeholder', '구분선 이름');
        // Esc closes and gives the focus back to the chip.
        await input.press(at === 0 ? 'Enter' : 'Escape');
        await expect(divider.locator('.divider-toggle')).toBeFocused();
      }
    }
  }
  // One visit's typing is one undo.
  await dividers.first().locator('.divider-toggle').click();
  const input = dividers.first().getByRole('textbox', { name: '구분선 이름' });
  await input.pressSequentially(' 직전');
  await expect(input).toHaveValue('2페이즈 직전');
  await input.press('Enter');
  await page.keyboard.press('Control+z');
  // The undo may open the divider again: its name is then the field's value.
  const first = dividers.first();
  await expect
    .poll(async () =>
      (await first.getByRole('textbox').count())
        ? first.getByRole('textbox').inputValue()
        : first.locator('.step-divider-label').textContent(),
    )
    .toBe('2페이즈');
  await expect(box(page).locator('.divider-editor')).toHaveCount(0);
});
