import { expect, type Locator, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { createTactic, openEditor, SMALL_DOCUMENT } from './editor';

// direction.md 56.1 (from 2026-12-28): in the card being edited a block without a target takes only
// its bare face (or a 퇴각 box only its word) at rest; hover, focus and the chosen block open its
// "+" plate over the gap and the next block, so nothing in the line moves.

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

/** Twelve EXs without a target (more than a line at 1440) after one with, and two 퇴각 boxes. */
const IDS = ['b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm'];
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
          blocks: [
            { type: 'ex', id: 'a', studentId: 10001, target: { kind: 'boss' } },
            ...IDS.map((id) => ({ type: 'ex', id, studentId: 10001 })),
            { type: 'gimmick', id: 'r', gimmickId: 9 },
            { type: 'gimmick', id: 'p', gimmickId: 8 },
          ],
        },
      ],
    },
  ],
};

const item = (page: Page, id: string) =>
  page.locator(`.block-list > li.block:has([data-focus="block-${id}"])`);

const box = async (target: Locator) => {
  const found = await target.boundingBox();
  if (found === null) throw new Error('not drawn');
  return found;
};

/** The ids in the block list, in order, after [id]; undefined at the end. */
const nextOf = (id: string) => [...IDS, 'r', 'p'][[...IDS, 'r', 'p'].indexOf(id) + 1];

/** Whether the block's "+" plate is open: its slot drawn and the float shadow on the plate. */
const isOpen = (block: Locator) =>
  block.evaluate((element) => {
    const slot = element.querySelector(':scope > .block-target.is-empty');
    return slot !== null && getComputedStyle(slot).opacity === '1';
  });

/** Every box in the list, by id: the line must not move when a plate opens. */
const lineBoxes = (page: Page) =>
  page.locator('#card-s1 .block-list > li.block').evaluateAll((items) =>
    items.map((element) => {
      const r = element.getBoundingClientRect();
      return `${Math.round(r.x)},${Math.round(r.y)}`;
    }),
  );

async function expectNoSidewaysScroll(page: Page) {
  const x = await page.evaluate(() => {
    window.scrollTo(9999, window.scrollY);
    const scrolled = window.scrollX;
    window.scrollTo(0, window.scrollY);
    return scrolled;
  });
  expect(x, 'no sideways scroll').toBe(0);
  const steps = await page
    .locator('.steps-scroll')
    .evaluate((element) => element.scrollWidth - element.clientWidth);
  expect(steps, 'the steps box has no sideways scroll').toBeLessThanOrEqual(0);
}

async function open(page: Page, context: Parameters<typeof createTactic>[0], width: number) {
  await page.setViewportSize({ width, height: 900 });
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, { document: DOCUMENT });
  await openEditor(page, publicId);
  await page.locator('#card-s1 .card-toggle').click();
  await expect(item(page, 'b')).toBeVisible();
  await page.mouse.move(1, 1);
}

for (const width of [1440, 390]) {
  test(`at rest a block without a target is its 44px face, and opening it moves nothing, at ${width}`, async ({
    page,
    context,
  }) => {
    await open(page, context, width);
    for (const id of IDS) {
      expect((await box(item(page, id))).width, id).toBeCloseTo(44, 0);
      expect(await isOpen(item(page, id)), id).toBe(false);
    }
    const rest = await lineBoxes(page);

    // The first, a middle and the last block of the first line, and the last of the list.
    const top = (await box(item(page, 'b'))).y;
    const firstLine: string[] = [];
    for (const id of IDS) if (Math.abs((await box(item(page, id))).y - top) < 1) firstLine.push(id);
    const picks = [
      firstLine[0],
      firstLine[Math.floor(firstLine.length / 2)],
      firstLine[firstLine.length - 1],
      IDS[IDS.length - 1],
    ];
    const card = await box(page.locator('#card-s1'));
    for (const id of picks) {
      const block = item(page, id);
      await block.locator('.block-press').hover();
      await expect.poll(() => isOpen(block), `${id} hovered`).toBe(true);
      // The plate lies over the gap and the next block: 53px past the face, above it.
      expect((await box(block)).width, id).toBeCloseTo(97, 0);
      expect(await lineBoxes(page), `${id} hovered`).toEqual(rest);
      const look = await block.evaluate((element) => {
        const style = getComputedStyle(element);
        return { z: style.zIndex, shadow: style.boxShadow };
      });
      expect(look.z).toBe('5');
      // Its line, then the float shadow: it reads as lying on top.
      expect(look.shadow).toMatch(/inset, /);
      const next = nextOf(id);
      if (next) {
        // The "+" is pressable over the neighbour: it is what the pointer meets there.
        const plus = await box(block.locator('.target-add'));
        const hit = await page.evaluate(
          ({ x, y }) => document.elementFromPoint(x, y)?.closest('.target-add') !== null,
          { x: plus.x + plus.width / 2, y: plus.y + plus.height / 2 },
        );
        expect(hit, `${id}'s "+" is on top`).toBe(true);
      }

      // Chosen: it stays open with the pointer away, and its › stays inside the card.
      await block.locator('.block-press').click();
      await page.mouse.move(1, 1);
      await expect(block).toHaveClass(/\bis-chosen\b/);
      expect(await isOpen(block), `${id} chosen`).toBe(true);
      expect(await lineBoxes(page), `${id} chosen`).toEqual(rest);
      const later = await box(block.locator('.block-move.is-later'));
      expect(later.x + later.width, `${id}'s › inside the card`).toBeLessThanOrEqual(
        card.x + card.width,
      );
      await expectNoSidewaysScroll(page);
    }
  });
}

test('the "+" is reached by Tab and opens the plate as it takes the focus', async ({
  page,
  context,
}) => {
  await open(page, context, 1440);
  const block = item(page, 'c');
  const rest = await lineBoxes(page);
  await page.locator('[data-focus="block-c"]').focus();
  expect(await isOpen(block)).toBe(true);
  await page.keyboard.press('Tab');
  await expect(block.getByRole('button', { name: 'EX 학생10001 대상 고르기' })).toBeFocused();
  expect(await isOpen(block)).toBe(true);
  expect(await lineBoxes(page)).toEqual(rest);
  // Out of the block, it closes.
  await page.keyboard.press('Tab');
  await expect.poll(() => isOpen(block)).toBe(false);
});

test('no plate opens on the carried block or under the pointer while a block is dragged', async ({
  page,
  context,
}) => {
  await open(page, context, 1440);
  const source = item(page, 'b').locator('.block-press');
  const from = await box(source);
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 8, from.y + from.height / 2 + 8, { steps: 4 });
  await expect(item(page, 'b')).toHaveAttribute('data-drag-source', /.*/);
  const over = await box(item(page, 'e').locator('.block-press'));
  await page.mouse.move(over.x + over.width / 2, over.y + over.height / 2, { steps: 12 });
  for (const id of IDS) expect(await isOpen(item(page, id)), id).toBe(false);
  await page.keyboard.press('Escape');
  await page.mouse.up();
});

test('a tap chooses a block and opens its plate', async ({ browser, browserName }) => {
  test.skip(browserName === 'firefox', 'Firefox has no touch emulation');
  const context = await browser.newContext({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 900 },
  });
  const page = await context.newPage();
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, { document: DOCUMENT });
  await openEditor(page, publicId);
  await page.locator('#card-s1 .card-toggle').tap();
  const block = item(page, 'c');
  await expect(block).toBeVisible();
  const rest = await lineBoxes(page);
  expect(await isOpen(block)).toBe(false);
  await block.locator('.block-press').tap();
  await expect(block).toHaveClass(/\bis-chosen\b/);
  expect(await isOpen(block)).toBe(true);
  expect(await lineBoxes(page)).toEqual(rest);
  await context.close();
});

test('a 퇴각 box without a target is its word at rest and opens its "+" over its neighbour', async ({
  page,
  context,
}) => {
  await open(page, context, 1440);
  const retreat = item(page, 'r');
  const rest = await lineBoxes(page);
  const word = (await box(retreat)).width;
  expect(await isOpen(retreat)).toBe(false);
  await retreat.locator('.block-press').hover();
  await expect.poll(() => isOpen(retreat)).toBe(true);
  // 4px, the 7px chevron, 4px, the 32px "+".
  expect((await box(retreat)).width - word).toBeCloseTo(47, 0);
  expect(await lineBoxes(page)).toEqual(rest);
  await retreat.getByRole('button', { name: '퇴각 대상 고르기' }).click();
  await expect(page.getByRole('dialog', { name: '대상 선택' })).toBeVisible();
});
