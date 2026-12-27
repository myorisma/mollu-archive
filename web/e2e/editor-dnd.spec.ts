import { expect, type Locator, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { createTactic, openEditor, SMALL_DOCUMENT, titleBox } from './editor';
import { applyDarkTheme } from './theme-attribute';

// Drag and drop in the editor, against the built JAR (plan step 9, section 6, tests 10 to 12):
// cards and dividers by their handles, blocks by themselves, in all three browsers. Nothing waits
// for a fixed time: every step waits for what it shows or for a request.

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

const block = (id: string) => ({ type: 'custom', id, label: `블록 ${id}` });

/** Two cards with blocks, a divider and an empty card. */
const DOCUMENT = {
  schemaVersion: 2,
  parties: [
    {
      ...SMALL_DOCUMENT.parties[0],
      steps: [
        {
          kind: 'card',
          id: 's1',
          timing: { type: 'auto' },
          blocks: [block('a'), block('b'), block('c')],
        },
        { kind: 'card', id: 's2', timing: { type: 'immediate' }, blocks: [block('d')] },
        { kind: 'divider', id: 's3', label: '2페이즈' },
        { kind: 'card', id: 's4', timing: { type: 'none' }, blocks: [] },
      ],
    },
  ],
};

type SentStep = { id: string; blocks?: { id: string }[] };

/** The drafts the page sends: each one's steps as "s1:a,b,c". */
function watchDrafts(page: Page): string[][] {
  const sent: string[][] = [];
  page.on('request', (request) => {
    if (request.method() !== 'PUT' || !request.url().endsWith('/draft')) return;
    const { draft } = request.postDataJSON() as {
      draft: { tactic: { document: { parties: { steps: SentStep[] }[] } } };
    };
    sent.push(written(draft.tactic.document.parties[0].steps));
  });
  return sent;
}

const written = (steps: SentStep[]) =>
  steps.map((step) => `${step.id}:${(step.blocks ?? []).map((each) => each.id).join(',')}`);

const UNCHANGED = written(DOCUMENT.parties[0].steps as SentStep[]);

async function open(page: Page, context: Parameters<typeof createTactic>[0]) {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, { document: DOCUMENT });
  const drafts = watchDrafts(page);
  await openEditor(page, publicId);
  await expect(handle(page, 'Auto 카드 드래그, 1번째')).toBeVisible();
  return drafts;
}

/** The list's items, without the copy the library leaves where a carried card would land. */
const items = (page: Page) => page.locator('.edit-steps > li:not([data-dnd-placeholder])');

/** Waits for the screen to show these cards and blocks, as "s1:a,b,c". */
async function expectShown(page: Page, expected: string[]): Promise<void> {
  await expect
    .poll(() =>
      items(page).evaluateAll((list) =>
        list.map((item) => {
          const step = item.querySelector('[data-focus^="step-"]')?.getAttribute('data-focus');
          const blocks = [
            ...item.querySelectorAll(
              '.block-list > li.block:not([data-away]):not([data-dnd-placeholder])',
            ),
          ].map((each) => each.textContent?.match(/블록 ([a-z])/)?.[1]);
          return `${step?.slice('step-'.length)}:${blocks.join(',')}`;
        }),
      ),
    )
    .toEqual(expected);
}

const handle = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const blockButton = (page: Page, id: string) =>
  page.locator('.edit-steps .block-press', { hasText: `블록 ${id}` });
const palette = (page: Page) => page.getByRole('complementary', { name: '블록 추가' });
const announced = (page: Page, text: string | RegExp) => page.getByText(text, { exact: true });
/**
 * The editor's own live region (a polite hidden paragraph, not a toast's div): it holds one string,
 * so a failure prints what it held instead of only a count of 0.
 */
const liveRegion = (page: Page) => page.locator('p.visually-hidden[aria-live="polite"]');

async function center(target: Locator): Promise<{ x: number; y: number }> {
  const box = await target.boundingBox();
  if (!box) throw new Error('not drawn');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Presses the mouse on [source] and moves it to [to], still held. */
async function carry(page: Page, source: Locator, to: { x: number; y: number }): Promise<void> {
  await source.scrollIntoViewIfNeeded();
  const from = await center(source);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 8, from.y + 8, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 12 });
}

/**
 * Scrolls the page by [scroll] and waits until it has moved and come to rest: Firefox scrolls
 * smoothly, so a box read at once is where it was before, and a pointer sent there can be off the
 * window, where no release comes.
 */
async function scrollSettled(page: Page, scroll: () => Promise<void>): Promise<void> {
  const start = await page.evaluate(() => window.scrollY);
  await scroll();
  let before = start;
  await expect
    .poll(async () => {
      const now = await page.evaluate(() => window.scrollY);
      const still = now !== start && now === before;
      before = now;
      return still;
    })
    .toBe(true);
}

const card = (page: Page, id: string) => page.locator(`#card-${id}:not([data-dnd-placeholder])`);

/** [point] is above the window's bottom fifth, where dnd-kit scrolls the page under the pointer. */
function clearOfEdge(page: Page, point: { y: number }): void {
  expect(point.y).toBeLessThan((page.viewportSize()?.height ?? 0) * 0.8);
}

/** Chooses the first card, whose blocks can then be dragged. */
async function chooseFirstCard(page: Page): Promise<void> {
  await card(page, 's1').locator('.card-toggle').click();
  await expect(blockButton(page, 'a')).toBeVisible();
}

/**
 * The carried block's copy is under the pointer, in the top layer: the editor's page is a container
 * from 48rem (direction.md 5.8 "Narrow screens"), the containing block of a fixed layer, and the copy
 * must not move with it.
 */
async function expectCopyUnder(
  page: Page,
  pointer: { x: number; y: number },
  where: string,
): Promise<void> {
  const copy = page.locator('.drag-copy');
  await expect(copy).toBeVisible();
  expect(
    await copy.evaluate(
      (element) => element.closest('[popover]')?.matches(':popover-open') ?? false,
    ),
    `${where}: the copy in the top layer`,
  ).toBe(true);
  const box = await copy.boundingBox();
  if (!box) throw new Error('no drag copy');
  const near = (value: number, from: number, to: number) => value >= from - 2 && value <= to + 2;
  expect(
    near(pointer.x, box.x, box.x + box.width) && near(pointer.y, box.y, box.y + box.height),
    `${where}: the copy (${JSON.stringify(box)}) under the pointer (${JSON.stringify(pointer)})`,
  ).toBe(true);
}

/**
 * Waits for the bar of a new card between the steps [above] and [below] (null: the list's end).
 * The bar shows wherever the pointer passes on its way, so any bar is not yet the place of the
 * drop.
 */
async function expectBarBetween(above: Locator, below: Locator | null): Promise<void> {
  const page = above.page();
  await expect
    .poll(async () => {
      const bar = await page.locator('.edit-steps > li.step-new-slot').boundingBox();
      const top = await above.boundingBox();
      const bottom = below ? await below.boundingBox() : null;
      const between = bar && top && bar.y >= top.y + top.height && (!bottom || bar.y <= bottom.y);
      // A failure prints where the bar was.
      return between ? 'between' : JSON.stringify({ bar, above: top, below: bottom });
    })
    .toBe('between');
}

/** The last step of the list, not the bar of a new card. */
const lastStep = (page: Page) => page.locator('.edit-steps > li:not(.step-new-slot)').last();

/** Waits until a drop is over: the next drag can only start then (the card settles for 160ms). */
async function dropped(page: Page): Promise<void> {
  await expect(page.locator('[data-dnd-dragging], [data-dnd-placeholder], .drag-copy')).toHaveCount(
    0,
  );
}

/**
 * Waits for the draft of an edit and gives every draft sent until then. Once sent, the note says
 * 임시저장하는 중 until the server answers, which a busy machine can hold for seconds (CI: 4.7 s):
 * that wait is for the answer, as long as the test may run.
 */
async function draftKept(page: Page): Promise<void> {
  const note = page.locator('.draft-note');
  await expect(note).not.toHaveText('임시저장 전');
  // On the status bar, which is always there: a failed draft takes the note away, and the last
  // line then fails in its own time.
  await expect(page.locator('.editor-state')).not.toContainText('임시저장하는 중', { timeout: 0 });
  await expect(note).toHaveText(/^임시저장됨 \d\d:\d\d$/);
}

// A tall window: no drag has to scroll. Drops stay out of the window's bottom fifth, where dnd-kit
// scrolls the page by itself under a held pointer (clearOfEdge); a test whose drops sit lower sets
// its own height.
test.use({ viewport: { width: 1280, height: 2400 } });

test('the mouse drags a card by its handle, and one draft follows', async ({ page, context }) => {
  const drafts = await open(page, context);
  const first = await center(card(page, 's1'));

  await carry(page, handle(page, '즉시 카드 드래그, 2번째'), { x: first.x - 300, y: first.y - 20 });
  await expectShown(page, ['s2:d', 's1:a,b,c', 's3:', 's4:']);
  await page.mouse.up();

  await expect(announced(page, '즉시 카드를 1번째에 놓았습니다.')).toHaveCount(1);
  await expectShown(page, ['s2:d', 's1:a,b,c', 's3:', 's4:']);
  await expect(handle(page, '즉시 카드 드래그, 1번째')).toBeVisible();
  await draftKept(page);
  expect(drafts).toEqual([['s2:d', 's1:a,b,c', 's3:', 's4:']]);
});

test('the keyboard drags cards and a divider by the handle', async ({ page, context }) => {
  const drafts = await open(page, context);
  const moving = handle(page, 'Auto 카드 드래그, 1번째');
  await moving.focus();
  const rest = await card(page, 's1').boundingBox();
  if (!rest) throw new Error('not drawn');

  await page.keyboard.press('Space');
  await expect(announced(page, 'Auto 카드를 들었습니다. 4장 가운데 1번째입니다.')).toHaveCount(1);
  await page.keyboard.press('ArrowDown');
  await expectShown(page, ['s2:d', 's1:a,b,c', 's3:', 's4:']);
  // The carried card keeps its width and does not slide sideways.
  await expect
    .poll(async () => {
      const box = await card(page, 's1').boundingBox();
      return box && [Math.round(box.x - rest.x), Math.round(box.width - rest.width)];
    })
    .toEqual([0, 0]);
  await page.keyboard.press('ArrowDown');
  await expectShown(page, ['s2:d', 's3:', 's1:a,b,c', 's4:']);
  await page.keyboard.press('Space');

  await expect(announced(page, 'Auto 카드를 3번째에 놓았습니다.')).toHaveCount(1);
  await expectShown(page, ['s2:d', 's3:', 's1:a,b,c', 's4:']);
  await dropped(page);
  await expect(handle(page, 'Auto 카드 드래그, 3번째')).toBeFocused();

  const divider = handle(page, '2페이즈 구분선 드래그, 2번째');
  await divider.focus();
  await page.keyboard.press('Space');
  await expect(page.locator('li.step-divider-edit[data-dnd-dragging]')).toHaveCount(1);
  await page.keyboard.press('ArrowUp');
  await expectShown(page, ['s3:', 's2:d', 's1:a,b,c', 's4:']);
  await page.keyboard.press('Space');
  await dropped(page);
  await expect(handle(page, '2페이즈 구분선 드래그, 1번째')).toBeFocused();

  await draftKept(page);
  expect(drafts.at(-1)).toEqual(['s3:', 's2:d', 's1:a,b,c', 's4:']);
});

// The corner's ground is the step's own: in the dark theme a carried step turns mist, and its
// trash (and a divider's corner) must not stay paper patches on it.
test('a carried step in the dark theme has no paper patches at its corner', async ({
  page,
  context,
}) => {
  await applyDarkTheme(page);
  await open(page, context);
  const grounds = (item: Locator) =>
    item.evaluate((node) => {
      const of = (selector: string) => {
        const found = node.querySelector(selector);
        return found ? getComputedStyle(found).backgroundColor : null;
      };
      return {
        item: getComputedStyle(node).backgroundColor,
        corner: of('.card-move'),
        trash: of('.step-trash'),
      };
    });
  const clear = 'rgba(0, 0, 0, 0)';
  for (const name of ['2페이즈 구분선 드래그, 3번째', '즉시 카드 드래그, 2번째']) {
    await handle(page, name).focus();
    await page.keyboard.press('Space');
    await expect(page.locator('li[data-dnd-dragging]')).toHaveCount(1);
    const carried = page.locator('li[data-dnd-dragging]');
    const seen = await grounds(carried);
    expect(seen.item, name).not.toBe(clear);
    // Each is the carried step's own ground, or none that would hide it.
    for (const part of [seen.corner, seen.trash]) {
      expect([seen.item, clear], `${name}: ${part}`).toContain(part);
    }
    await page.keyboard.press('Escape');
    await dropped(page);
  }
});

test('the block copy stays under the pointer beside the open sidebar or the rail', async ({
  page,
  context,
}) => {
  await open(page, context);
  for (const { width, side } of [
    { width: 1024, side: 'open' },
    { width: 1280, side: 'open' },
    { width: 1024, side: 'rail' },
  ]) {
    await page.setViewportSize({ width, height: 1200 });
    await page.evaluate(
      (value) => localStorage.setItem('mollu-archive.nav-collapsed', value),
      side === 'rail' ? 'collapsed' : 'expanded',
    );
    await page.reload();
    await expect(handle(page, 'Auto 카드 드래그, 1번째')).toBeVisible();
    const aside = page.locator('.site-frame > .frame-side');
    if (side === 'open') await expect(aside).not.toHaveAttribute('data-collapsed');
    else await expect(aside).toHaveAttribute('data-collapsed');
    await chooseFirstCard(page);
    await blockButton(page, 'c').scrollIntoViewIfNeeded();
    const c = await blockButton(page, 'c').boundingBox();
    if (!c) throw new Error('not drawn');
    const pointer = { x: c.x + c.width + 10, y: c.y + c.height / 2 };
    await carry(page, blockButton(page, 'a'), pointer);
    await expectCopyUnder(page, pointer, `${width} sidebar ${side}`);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await dropped(page);
    await expectShown(page, ['s1:a,b,c', 's2:d', 's3:', 's4:']);
  }
});

test('the mouse drags a block in its card and to another card', async ({ page, context }) => {
  // The cards below sit in the bottom fifth of a 2400px window, where the library scrolls the page
  // under a still pointer: a slow release then landed past d (QA 343).
  await page.setViewportSize({ width: 1280, height: 3200 });
  const drafts = await open(page, context);
  await chooseFirstCard(page);

  // A press that hardly moves chooses the block.
  const a = await center(blockButton(page, 'a'));
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x + 3, a.y);
  await page.mouse.up();
  await expect(blockButton(page, 'a')).toHaveAttribute('aria-pressed', 'true');

  // Past the last block of the same card.
  const c = await blockButton(page, 'c').boundingBox();
  if (!c) throw new Error('not drawn');
  const pointer = { x: c.x + c.width + 10, y: c.y + c.height / 2 };
  await carry(page, blockButton(page, 'a'), pointer);
  await expectShown(page, ['s1:b,c', 's2:d', 's3:', 's4:']);
  await expectCopyUnder(page, pointer, '1280');
  await expect(page.locator('#card-s1 .block-slot')).toHaveCount(1);
  await page.mouse.up();
  await dropped(page);
  await expectShown(page, ['s1:b,c,a', 's2:d', 's3:', 's4:']);
  await expect(announced(page, '블록 a 블록을 Auto 카드의 3번째에 놓았습니다.')).toHaveCount(1);
  await expect(blockButton(page, 'a')).toHaveAttribute('aria-pressed', 'true');

  // Before the block of the card below, which is not the chosen one.
  const d = await page.locator('#card-s2 li.block').boundingBox();
  if (!d) throw new Error('not drawn');
  const beforeD = { x: d.x + 4, y: d.y + d.height / 2 };
  clearOfEdge(page, beforeD);
  await carry(page, blockButton(page, 'b'), beforeD);
  await expect(
    page.locator('#card-s2.is-drop-card .block-list > li.block-slot:first-child'),
  ).toHaveCount(1);
  await page.mouse.up();
  await dropped(page);

  await expectShown(page, ['s1:c,a', 's2:b,d', 's3:', 's4:']);
  await expect(card(page, 's2')).toHaveClass(/is-editing/);
  await expect(announced(page, '블록 b 블록을 즉시 카드의 1번째에 놓았습니다.')).toHaveCount(1);

  // Into the empty card.
  const empty = await center(card(page, 's4'));
  clearOfEdge(page, empty);
  await carry(page, blockButton(page, 'b'), empty);
  await expect(page.locator('#card-s4.is-drop-card')).toHaveCount(1);
  await page.mouse.up();
  await expectShown(page, ['s1:c,a', 's2:d', 's3:', 's4:b']);

  await draftKept(page);
  expect(drafts.at(-1)).toEqual(['s1:c,a', 's2:d', 's3:', 's4:b']);
});

// T13: a palette chip is dragged as well as pressed: into a card where it is dropped, or between
// steps as a new card of its own.
test('the mouse drags a palette chip into a card and between cards', async ({ page, context }) => {
  const drafts = await open(page, context);
  const chip = palette(page)
    .getByRole('group', { name: 'EX 스킬' })
    .getByRole('button', { name: '학생10001' });

  // Before the block of a card that is not chosen.
  const d = await page.locator('#card-s2 li.block').boundingBox();
  if (!d) throw new Error('not drawn');
  const beforeD = { x: d.x + 4, y: d.y + d.height / 2 };
  clearOfEdge(page, beforeD);
  await carry(page, chip, beforeD);
  await expect(
    page.locator('#card-s2.is-drop-card .block-list > li.block-slot:first-child'),
  ).toHaveCount(1);
  await page.mouse.up();
  await expect(page.locator('.block-slot, .step-new-slot')).toHaveCount(0);
  await expect(page.locator('#card-s2 li.block').first()).toContainText('학생10001');
  await expect(card(page, 's2')).toHaveClass(/is-editing/);
  await expect(liveRegion(page)).toHaveText(/^EX .+ 블록을 즉시 카드의 1번째에 추가했습니다.$/);
  await draftKept(page);
  expect(drafts.at(-1)?.[1]).toMatch(/^s2:[^,]+,d$/);

  // Between the second card and the divider: a new card at the third place.
  // The second card is open now, which brings the gap into the window's last fifth: there the
  // page scrolls by itself under a held pointer, and the bar moves on past the divider. The page is
  // scrolled first, so the gap is far from the edge (the palette stays on the screen).
  await scrollSettled(page, () => page.mouse.wheel(0, 600));
  const above = await card(page, 's2').boundingBox();
  const below = await page.locator('.edit-steps > li.step-divider-edit').boundingBox();
  if (!above || !below) throw new Error('not drawn');
  const gap = (above.y + above.height + below.y) / 2;
  const height = page.viewportSize()?.height ?? 0;
  expect(
    gap > height * 0.2 && gap < height * 0.8,
    `the gap (y ${gap}) away from the window's auto-scroll fifths (height ${height})`,
  ).toBe(true);
  // The divider's place on the page, not on the screen: near the window's foot the carry scrolls
  // the page a few pixels (dnd-kit's auto-scroll).
  const onPage = () =>
    page.locator('.edit-steps > li.step-divider-edit').evaluate((divider) => {
      let scrolled = 0;
      for (let box = divider.parentElement; box; box = box.parentElement) {
        scrolled += box.scrollTop;
      }
      return divider.getBoundingClientRect().top + scrolled;
    });
  const placed = await onPage();
  await carry(page, chip, { x: below.x + below.width / 2, y: gap });
  await expectBarBetween(card(page, 's2'), page.locator('.edit-steps > li.step-divider-edit'));
  // The bar takes no room: the steps under it stay where they were (to a hundredth: Firefox
  // rounds the sum of scroll offsets in its last digits).
  expect(await onPage()).toBeCloseTo(placed, 2);
  await page.mouse.up();
  await expect(page.locator('.step-new-slot')).toHaveCount(0);
  await expect(liveRegion(page)).toHaveText(/^EX .+ 블록을 새 카드에 담아 3번째에 추가했습니다.$/);
  await expect(page.locator('.edit-steps > li')).toHaveCount(5);
  await expect(page.locator('.edit-steps > li').nth(2)).toContainText('학생10001');
  await expect(page.locator('.edit-steps > li').nth(2)).toHaveClass(/is-editing/);

  // Esc while a chip is carried cancels the drag only: the open card stays open, nothing is added.
  const open3 = page.locator('.edit-steps > li').nth(2);
  const held = await card(page, 's1').boundingBox();
  if (!held) throw new Error('not drawn');
  await carry(page, chip, { x: held.x + held.width / 2, y: held.y + held.height / 2 });
  await expect(page.locator('#card-s1.is-drop-card')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.locator('.is-drop-card, .block-slot')).toHaveCount(0);
  await expect(open3).toHaveClass(/is-editing/);
  await expect(page.locator('.edit-steps > li')).toHaveCount(5);

  // Below the last step, anywhere in the box: a new card at the end.
  const last = await page.locator('.edit-steps > li').last().boundingBox();
  if (!last) throw new Error('not drawn');
  await carry(page, chip, { x: last.x + last.width / 2, y: last.y + last.height + 80 });
  await expectBarBetween(lastStep(page), null);
  await page.mouse.up();
  await expect(liveRegion(page)).toHaveText(/^EX .+ 블록을 새 카드에 담아 6번째에 추가했습니다.$/);
  await expect(page.locator('.edit-steps > li')).toHaveCount(6);
  await expect(page.locator('.edit-steps > li').last()).toContainText('학생10001');
});

// 38.5: the closing line (점수, 클리어 타임) is locked and is no place to drop. A card or a chip let
// go over it lands at the end of the steps, above the slot, and the line stays last (PR 153 review).
test('a card or a chip dropped on the closing line lands at the end, the line stays last', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, {
    document: DOCUMENT,
    score: '39528000',
    clearTime: '03:12.345',
  });
  const drafts = watchDrafts(page);
  await openEditor(page, publicId);
  const closing = page.locator('.steps-closing');
  const lastInScroll = () =>
    page
      .locator('.party-panel:not([hidden]) .steps-scroll')
      .evaluate((scroll) => scroll.lastElementChild?.classList.contains('steps-closing'));
  await expect(closing).toBeVisible();

  await carry(page, handle(page, 'Auto 카드 드래그, 1번째'), await center(closing));
  await expectShown(page, ['s2:d', 's3:', 's4:', 's1:a,b,c']);
  await page.mouse.up();
  await dropped(page);
  await expect(announced(page, 'Auto 카드를 4번째에 놓았습니다.')).toHaveCount(1);
  await expectShown(page, ['s2:d', 's3:', 's4:', 's1:a,b,c']);
  await expect.poll(lastInScroll).toBe(true);

  const chip = palette(page)
    .getByRole('group', { name: 'EX 스킬' })
    .getByRole('button', { name: '학생10001' });
  await carry(page, chip, await center(closing));
  await expectBarBetween(lastStep(page), null);
  await page.mouse.up();
  await expect(liveRegion(page)).toHaveText(/^EX .+ 블록을 새 카드에 담아 5번째에 추가했습니다.$/);
  await expect(page.locator('.edit-steps > li')).toHaveCount(5);
  await expect(page.locator('.edit-steps > li').last()).toContainText('학생10001');
  await expect.poll(lastInScroll).toBe(true);
  await draftKept(page);
  expect(drafts.at(-1)?.slice(0, 4)).toEqual(['s2:d', 's3:', 's4:', 's1:a,b,c']);
});

// QA 1208: at 390 the box's bottom padding is only 10px; the page under the box takes the drop too.
test('a palette chip dropped under the steps box at 390 makes the last card', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, context);
  await chooseFirstCard(page);
  const chip = palette(page)
    .getByRole('group', { name: 'EX 스킬' })
    .getByRole('button', { name: '학생10001' });
  await chip.scrollIntoViewIfNeeded();
  const from = await center(chip);
  await carry(page, chip, { x: from.x, y: from.y + 40 });
  await scrollSettled(page, () => page.mouse.wheel(0, 4000));
  // The last step, not the new card's bar, which the scroll may have drawn at the list's end.
  const last = await page.locator('.edit-steps > li:not(.step-new-slot)').last().boundingBox();
  const box = await page.locator('.steps-box').boundingBox();
  if (!last || !box) throw new Error('not drawn');
  // Under the box, past the slot at the list's end (T1).
  const y = box.y + box.height + 20;
  expect(y).toBeLessThan(844);
  await page.mouse.move(last.x + last.width / 2, y, { steps: 8 });
  await expectBarBetween(lastStep(page), null);
  await page.mouse.up();
  await expect(liveRegion(page)).toHaveText(/^EX .+ 블록을 새 카드에 담아 5번째에 추가했습니다.$/);
  await expect(page.locator('.edit-steps > li')).toHaveCount(5);
  await expect(page.locator('.edit-steps > li').last()).toContainText('학생10001');
});

test('a palette chip dropped in a party with no steps makes its first card', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, { document: SMALL_DOCUMENT });
  await openEditor(page, publicId);
  const empty = page.locator('.steps-scroll > .steps-examples');
  await expect(empty).toBeVisible();

  await carry(
    page,
    palette(page).getByRole('button', { name: '학생9001' }).first(),
    await center(empty),
  );
  await expect(page.locator('.steps-examples.is-drop-target')).toHaveCount(1);
  await page.mouse.up();

  await expect(page.locator('.edit-steps > li')).toHaveCount(1);
  await expect(page.locator('.edit-steps > li').first()).toContainText('학생9001');
  await expect(liveRegion(page)).toHaveText(/^EX .+ 블록을 새 카드에 담아 1번째에 추가했습니다.$/);
});

// T5 가: the open card's ↑ and ↓ move it a place, said as a drag's move, and one undo takes it back.
test('the open card moves with 카드 위로 and 카드 아래로', async ({ page, context }) => {
  const drafts = await open(page, context);
  await expect(page.getByRole('button', { name: '카드 위로' })).toHaveCount(0);
  await chooseFirstCard(page);
  const down = page.getByRole('button', { name: '카드 아래로', exact: true });
  // At the first place 위로 has nowhere to go: not drawn, its place kept, still reachable (51.4).
  const up = page.getByRole('button', { name: '카드 위로', exact: true });
  await expect(up).toHaveAttribute('aria-disabled', 'true');
  await expect(up).toHaveCSS('opacity', '0');
  await expect(down).not.toHaveAttribute('aria-disabled');
  await expect(down).toHaveAttribute('title', '카드 아래로');

  await down.click();
  await expectShown(page, ['s2:d', 's1:a,b,c', 's3:', 's4:']);
  await expect(announced(page, 'Auto 카드를 2번째에 놓았습니다.')).toHaveCount(1);
  await expect(down).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expectShown(page, ['s2:d', 's3:', 's4:', 's1:a,b,c']);
  // At the last place it keeps the focus, so it stays drawn until the focus leaves.
  await expect(down).toBeFocused();
  await expect(down).toHaveAttribute('aria-disabled', 'true');
  await expect(down).toHaveCSS('opacity', '1');
  // Drawn only while focused, it keeps the off look: a dashed --line-off edge, --ink-muted.
  await expect(down).toHaveCSS('border-top-style', 'dashed');
  const muted = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--ink-muted)';
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  await expect(down).toHaveCSS('color', muted);
  await page.keyboard.press('Shift+Tab');
  await expect(down).toHaveCSS('opacity', '0');
  await draftKept(page);

  await page.keyboard.press('Control+z');
  await expectShown(page, ['s2:d', 's3:', 's1:a,b,c', 's4:']);
  await expect.poll(() => drafts.at(-1)).toEqual(['s2:d', 's3:', 's1:a,b,c', 's4:']);
});

// Main's call on T5: an open divider moves with 구분선 위로 and 구분선 아래로, two dividers included.
test('the open divider moves with 구분선 위로 and 구분선 아래로', async ({ page, context }) => {
  await open(page, context);
  await page.locator('.divider-toggle', { hasText: '2페이즈' }).click();
  const up = page.getByRole('button', { name: '구분선 위로', exact: true });
  await expect(page.getByRole('button', { name: '구분선 아래로', exact: true })).toHaveAttribute(
    'title',
    '구분선 아래로',
  );

  await up.click();
  await expectShown(page, ['s1:a,b,c', 's3:', 's2:d', 's4:']);
  await expect(announced(page, '2페이즈 구분선을 2번째에 놓았습니다.')).toHaveCount(1);
  await expect(up).toBeFocused();
  await page.keyboard.press('Control+z');
  await expectShown(page, UNCHANGED);

  // A new divider right after the open one, then swapped with it.
  await page.locator('.divider-toggle', { hasText: '2페이즈' }).click();
  await page
    .locator('.steps-head')
    .getByRole('button', { name: '구분선 추가', exact: true })
    .click();
  // The new divider is chosen, its name a field (direction.md 58): read the field or the chip.
  const labels = () =>
    page
      .locator('.edit-steps > li.step-divider-edit')
      .evaluateAll((items) =>
        items.map(
          (item) =>
            (item.querySelector('input') as HTMLInputElement | null)?.value ||
            item.querySelector('.step-divider-label')?.textContent ||
            '구분선',
        ),
      );
  await expect.poll(labels).toEqual(['2페이즈', '구분선']);
  await up.click();
  await expect.poll(labels).toEqual(['구분선', '2페이즈']);
  await expect(up).toBeFocused();
});

// Test 12: Esc leaves the document as it was, and nothing of the drag is sent.
test('Esc leaves a card and a block where they were', async ({ page, context }) => {
  const drafts = await open(page, context);

  await handle(page, 'Auto 카드 드래그, 1번째').focus();
  await page.keyboard.press('Space');
  await expect(page.locator('li.tactic-card[data-dnd-dragging]')).toHaveCount(1);
  await page.keyboard.press('ArrowDown');
  await expectShown(page, ['s2:d', 's1:a,b,c', 's3:', 's4:']);
  await page.keyboard.press('Escape');
  await dropped(page);
  await expectShown(page, UNCHANGED);
  await expect(
    announced(page, '드래그를 취소했습니다. Auto 카드는 그대로 1번째입니다.'),
  ).toHaveCount(1);

  await chooseFirstCard(page);
  const target = await center(card(page, 's4'));
  await carry(page, blockButton(page, 'a'), target);
  await expect(page.locator('#card-s4 .block-slot')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expectShown(page, UNCHANGED);
  await expect(page.locator('.block-slot')).toHaveCount(0);

  await expect(page.getByText('저장하지 않은 편집 내용이 있습니다')).toHaveCount(0);
  // The next edit's draft is the first one sent, and holds the order of before.
  await titleBox(page).fill('끌기 뒤의 제목');
  await draftKept(page);
  expect(drafts).toEqual([UNCHANGED]);
});

test('"앞으로" and "뒤로" carry a block across cards', async ({ page, context }) => {
  await open(page, context);
  await chooseFirstCard(page);
  await blockButton(page, 'c').click();
  const later = page.getByRole('button', { name: '뒤로', exact: true });
  await expect(later).toHaveAccessibleDescription('다음 카드(즉시)의 처음으로 갑니다.');

  await later.click();

  await expectShown(page, ['s1:a,b', 's2:c,d', 's3:', 's4:']);
  await expect(announced(page, '즉시 카드의 처음으로 옮겼습니다.')).toHaveCount(1);
  await expect(later).toBeFocused();
  await expect(blockButton(page, 'c')).toHaveAttribute('aria-pressed', 'true');
});

// Test 11: a finger held on a handle or a block. Touch is made through the browser's own
// protocol, which only Chromium has.
test('a finger held on a handle or a block drags it', async ({ browser, browserName }) => {
  test.skip(browserName !== 'chromium', 'touch input is sent through the Chromium protocol');
  const context = await browser.newContext({
    hasTouch: true,
    viewport: { width: 1280, height: 2400 },
  });
  const page = await context.newPage();
  const drafts = await open(page, context);
  const cdp = await context.newCDPSession(page);
  const touch = async (
    type: 'touchStart' | 'touchMove' | 'touchEnd',
    at?: { x: number; y: number },
  ) => {
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at ? [at] : [] });
  };
  /** Holds a finger on [source] until it is carried ([carried]), then takes it to [to]. */
  const holdAndMove = async (source: Locator, carried: Locator, to: { x: number; y: number }) => {
    const from = await center(source);
    await touch('touchStart', from);
    await expect(carried).toHaveCount(1);
    for (let n = 1; n <= 8; n++) {
      await touch('touchMove', {
        x: from.x + ((to.x - from.x) * n) / 8,
        y: from.y + ((to.y - from.y) * n) / 8,
      });
    }
  };

  const first = await center(card(page, 's1'));
  const moving = handle(page, '즉시 카드 드래그, 2번째');
  await holdAndMove(moving, page.locator('li.tactic-card[data-dnd-dragging]'), {
    x: (await center(moving)).x,
    y: first.y - 20,
  });
  await expectShown(page, ['s2:d', 's1:a,b,c', 's3:', 's4:']);
  await touch('touchEnd');
  await dropped(page);
  await expectShown(page, ['s2:d', 's1:a,b,c', 's3:', 's4:']);

  await chooseFirstCard(page);
  const empty = await center(card(page, 's4'));
  await holdAndMove(blockButton(page, 'a'), page.locator('.drag-copy'), empty);
  await expect(page.locator('#card-s4 .block-slot')).toHaveCount(1);
  await touch('touchEnd');
  await expectShown(page, ['s2:d', 's1:b,c', 's3:', 's4:a']);

  await draftKept(page);
  expect(drafts.at(-1)).toEqual(['s2:d', 's1:b,c', 's3:', 's4:a']);

  // A finger held on a palette chip and let go where it was still adds its block, as a tap does.
  const chip = palette(page).getByRole('group', { name: '기본 스킬' }).getByRole('button').first();
  const at = await center(chip);
  await touch('touchStart', at);
  await expect(page.locator('.palette [data-dnd-dragging]')).toHaveCount(1);
  await touch('touchEnd');
  // The card the block was dropped in is the chosen one: the chip's block goes at its end.
  await expect(page.locator('#card-s4 li.block')).toHaveCount(2);
  await context.close();
});
