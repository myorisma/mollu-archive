import { expect, type Locator, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { createTactic, openEditor, SMALL_DOCUMENT, seriousViolations } from './editor';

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

/** Whether the block's "+" plate is open: its slot drawn. */
const isOpen = (block: Locator) =>
  block.evaluate((element) => {
    const slot = element.querySelector(':scope > .block-target.is-empty');
    return slot !== null && getComputedStyle(slot).opacity === '1';
  });

/**
 * Every box in the list, by id, from the card's corner: the line must not move when a plate opens
 * (a hover that scrolls the page moves the card with it, not the line inside it).
 */
const lineBoxes = (page: Page) =>
  page.locator('#card-s1 .block-list > li.block').evaluateAll((items) => {
    const card = document.querySelector('#card-s1')?.getBoundingClientRect();
    return items.map((element) => {
      const r = element.getBoundingClientRect();
      return `${Math.round(r.x - (card?.x ?? 0))},${Math.round(r.y - (card?.y ?? 0))}`;
    });
  });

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
    // Up to four picks, each with an axe run (about 1.5 s in WebKit): about 11 s at 1440 on a PC,
    // past 30 s as the first test of a cold CI shard.
    test.setTimeout(60_000);
    await open(page, context, width);
    for (const id of IDS) expect(await isOpen(item(page, id)), id).toBe(false);
    // In the line each takes its 44px face and the 20px gap; the target part lies past it.
    for (const [id, next] of IDS.slice(0, -1).map((each, at) => [each, IDS[at + 1]])) {
      const a = await box(item(page, id));
      const b = await box(item(page, next));
      if (Math.abs(a.y - b.y) < 1) expect(b.x - a.x, `${id} to ${next}`).toBeCloseTo(64, 0);
    }
    const rest = await lineBoxes(page);
    // The gap after a face is not the block's: the pointer there opens nothing.
    const face = await box(item(page, 'c').locator('.block-press'));
    await page.mouse.move(face.x + face.width + 10, face.y + face.height / 2);
    expect(await isOpen(item(page, 'c')), 'the gap').toBe(false);
    await page.mouse.move(1, 1);

    // The first, a middle and the last block of the first line, and the last of the list.
    const top = (await box(item(page, 'b'))).y;
    const firstLine: string[] = [];
    for (const id of IDS) if (Math.abs((await box(item(page, id))).y - top) < 1) firstLine.push(id);
    const picks = [
      ...new Set([
        firstLine[0],
        firstLine[Math.floor(firstLine.length / 2)],
        firstLine[firstLine.length - 1],
        IDS[IDS.length - 1],
      ]),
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
        return { z: Number(style.zIndex), shadow: style.boxShadow };
      });
      expect(look.z).toBeGreaterThanOrEqual(5);
      // The 29.5 plate's 1.5px line, no float shadow.
      expect(look.shadow).toMatch(/^\S.* 0px 0px 0px 1.5px inset$/);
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

      // Chosen: it stays open with the pointer away, its × inside the card.
      await block.locator('.block-press').click();
      await page.mouse.move(1, 1);
      await expect(block).toHaveClass(/\bis-chosen\b/);
      expect(await isOpen(block), `${id} chosen`).toBe(true);
      expect(await lineBoxes(page), `${id} chosen`).toEqual(rest);
      const remove = await box(block.locator('.block-delete'));
      const face = await box(block.locator('.block-press'));
      expect(
        remove.x + remove.width - (face.x + face.width),
        `${id}'s × past its face`,
      ).toBeCloseTo(71.5, 0);
      expect(remove.x + remove.width, `${id}'s × inside the card`).toBeLessThanOrEqual(
        card.x + card.width,
      );
      await expectNoSidewaysScroll(page);
      expect(await seriousViolations(page), `${id} chosen: axe`).toEqual([]);
      // A press on it again lets it go and closes it, the focus taken off it.
      await block.locator('.block-press').click();
      await page.mouse.move(1, 1);
      await expect.poll(() => isOpen(block), `${id} let go`).toBe(false);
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
  // Then its ×; out of the block, it closes.
  await page.keyboard.press('Tab');
  await expect(block.locator('.block-delete')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect.poll(() => isOpen(block)).toBe(false);
});

/** Whether the chosen block shows nothing of its open state: no plate, no ×, no outline. */
const isShut = (block: Locator) =>
  block.evaluate((element) => {
    const slot = element.querySelector(':scope > .block-target.is-empty');
    const remove = element.querySelector('.block-delete');
    return {
      plate: slot !== null && getComputedStyle(slot).opacity === '1',
      remove: remove !== null && getComputedStyle(remove).display !== 'none',
      outline: getComputedStyle(element).outlineStyle !== 'none',
    };
  });
const SHUT = { plate: false, remove: false, outline: false };

test('no plate opens on the carried block, its copy or under the pointer while a block is dragged', async ({
  page,
  context,
}) => {
  await open(page, context, 1440);
  // A chosen block closes while another is carried.
  await page.locator('[data-focus="block-g"]').click();
  expect(await isOpen(item(page, 'g'))).toBe(true);
  const source = item(page, 'b').locator('.block-press');
  const from = await box(source);
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 8, from.y + from.height / 2 + 8, { steps: 4 });
  const carried = item(page, 'b');
  await expect(carried).toHaveAttribute('data-drag-source', /.*/);
  // Its place is its face, on --fog (direction.md 5.8).
  const place = await carried.evaluate((element) => ({
    width: element.getBoundingClientRect().width,
    background: getComputedStyle(element).backgroundColor,
  }));
  expect(place.width, 'the carried place').toBeCloseTo(44, 0);
  expect(place.background).not.toBe('rgba(0, 0, 0, 0)');
  // The copy that follows the pointer is the closed block: its face, no plate.
  const copy = page.locator('.drag-copy > li');
  await expect(copy).toBeVisible();
  expect(await copy.getAttribute('class')).not.toMatch(/\bis-pale\b/);
  expect((await box(copy)).width, 'the copy').toBeCloseTo(44, 0);
  expect(await isShut(item(page, 'g')), 'g while b is carried').toEqual(SHUT);

  const over = await box(item(page, 'e').locator('.block-press'));
  await page.mouse.move(over.x + over.width / 2, over.y + over.height / 2, { steps: 12 });
  for (const id of IDS) expect(await isOpen(item(page, id)), id).toBe(false);
  // The empty place where it would land is a face wide.
  expect((await box(page.locator('#card-s1 .block-list > li.block-slot'))).width).toBeCloseTo(
    44,
    0,
  );
  expect(await isShut(item(page, 'g')), 'g with b over e').toEqual(SHUT);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(item(page, 'g')).toHaveClass(/\bis-chosen\b/);
});

test('a chosen block closes while a palette chip is carried', async ({ page, context }) => {
  await open(page, context, 1440);
  await page.locator('[data-focus="block-g"]').click();
  expect(await isOpen(item(page, 'g'))).toBe(true);
  const chip = page
    .getByRole('complementary', { name: '블록 추가' })
    .getByRole('group', { name: 'EX 스킬' })
    .getByRole('button', { name: '학생10001' });
  await chip.scrollIntoViewIfNeeded();
  const from = await box(chip);
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 8, from.y + from.height / 2 + 8, { steps: 4 });
  const over = await box(item(page, 'e').locator('.block-press'));
  await page.mouse.move(over.x + 4, over.y + over.height / 2, { steps: 12 });
  await expect(page.locator('#card-s1 .block-list > li.block-slot')).toBeVisible();
  expect(await isShut(item(page, 'g'))).toEqual(SHUT);
  await page.keyboard.press('Escape');
  await page.mouse.up();
});

test('the "+" with the focus is above a chosen neighbour\'s open plate', async ({
  page,
  context,
}) => {
  await open(page, context, 1440);
  await page.locator('[data-focus="block-d"]').click();
  await page.mouse.move(1, 1);
  expect(await isOpen(item(page, 'd'))).toBe(true);
  // This test is about stacking; reaching the "+" by Tab is the test above.
  const plus = item(page, 'c').getByRole('button', { name: 'EX 학생10001 대상 고르기' });
  await plus.focus();
  await expect(plus).toBeFocused();
  expect(await isOpen(item(page, 'd'))).toBe(true);
  const at = await box(plus);
  const hit = await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.closest('li')?.contains(document.activeElement),
    { x: at.x + at.width - 4, y: at.y + at.height / 2 },
  );
  expect(hit, 'c\'s "+" is on top of d').toBe(true);
});

test('at 390 a chosen block stays under the steps header stuck on the page', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await signUp(page, MEMBER_SUBJECT, '작성자');
  await openEditor(page, await createTactic(context, page, { document: DOCUMENT }));
  await page.locator('#card-s1 .card-toggle').click();
  await page.locator('[data-focus="block-c"]').click();
  await page.mouse.move(1, 1);
  const head = page.locator('.steps-head');
  // Scroll the page until c is behind the header.
  const c = await box(item(page, 'c'));
  const headHeight = (await box(head)).height;
  await page.evaluate((by) => window.scrollBy(0, by), c.y + c.height / 2 - headHeight / 2);
  await expect.poll(async () => (await box(head)).y).toBeCloseTo(0, 0);
  const now = await box(item(page, 'c'));
  const hit = await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.closest('.steps-head') !== null,
    { x: now.x + now.width / 2, y: headHeight / 2 },
  );
  expect(hit, 'the header is drawn over the chosen block').toBe(true);
});

/** The middle of the neighbour's free part: the 11px of its face the open plate leaves. */
const freePart = async (page: Page, id: string) => {
  const face = await box(item(page, id).locator('.block-press'));
  return { x: face.x + face.width - 5, y: face.y + face.height / 2 };
};

test('a hovered neighbour rises above an open plate and takes the press', async ({
  page,
  context,
}) => {
  await open(page, context, 1440);
  await page.locator('[data-focus="block-c"]').click();
  expect(await isOpen(item(page, 'c'))).toBe(true);
  const free = await freePart(page, 'd');
  await page.mouse.move(free.x, free.y);
  const d = item(page, 'd');
  await expect.poll(() => d.evaluate((element) => getComputedStyle(element).zIndex)).toBe('7');
  // Now the whole of d is on top, the part under c's plate too.
  const face = await box(d.locator('.block-press'));
  const hit = await page.evaluate(
    ({ x, y }) =>
      document
        .elementFromPoint(x, y)
        ?.closest('li')
        ?.querySelector('[data-focus]')
        ?.getAttribute('data-focus'),
    { x: face.x + 6, y: face.y + face.height / 2 },
  );
  expect(hit).toBe('block-d');
  await page.mouse.click(free.x, free.y);
  await expect(d).toHaveClass(/\bis-chosen\b/);
});

test('on touch a tap chooses and opens, a second tap lets go, and the neighbour still takes a tap', async ({
  browser,
  browserName,
}) => {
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
  const c = item(page, 'c');
  await expect(c).toBeVisible();
  const rest = await lineBoxes(page);
  expect(await isOpen(c)).toBe(false);
  await c.locator('.block-press').tap();
  await expect(c).toHaveClass(/\bis-chosen\b/);
  expect(await isOpen(c)).toBe(true);
  expect(await lineBoxes(page)).toEqual(rest);

  // A tap on the neighbour's free part chooses it, c's plate open over the rest of it.
  let free = await freePart(page, 'd');
  await page.touchscreen.tap(free.x, free.y);
  await expect(item(page, 'd')).toHaveClass(/\bis-chosen\b/);

  // Pressing the chosen block again lets it go and closes it, and the neighbour's free part still
  // takes a tap.
  await item(page, 'd').locator('.block-press').tap();
  await expect(item(page, 'd')).not.toHaveClass(/\bis-chosen\b/);
  await expect.poll(() => isOpen(item(page, 'd')), 'd let go').toBe(false);
  free = await freePart(page, 'e');
  await page.touchscreen.tap(free.x, free.y);
  await expect(item(page, 'e')).toHaveClass(/\bis-chosen\b/);
  expect(await lineBoxes(page)).toEqual(rest);
  await context.close();
});

for (const width of [1440, 390])
  test(`a 퇴각 box without a target is its word at rest and opens its "+" over its neighbour, at ${width}`, async ({
    page,
    context,
  }) => {
    await open(page, context, width);
    const retreat = item(page, 'r');
    const rest = await lineBoxes(page);
    const word = (await box(retreat)).width;
    expect(await isOpen(retreat)).toBe(false);
    await retreat.locator('.block-press').hover();
    await expect.poll(() => isOpen(retreat)).toBe(true);
    // 4px, the 7px chevron, 4px, the 32px "+".
    expect((await box(retreat)).width - word).toBeCloseTo(47, 0);
    expect(await lineBoxes(page)).toEqual(rest);
    // Chosen, it stays open with its × inside the card.
    await retreat.locator('.block-press').click();
    await page.mouse.move(1, 1);
    await expect(retreat).toHaveClass(/\bis-chosen\b/);
    expect(await isOpen(retreat)).toBe(true);
    expect(await lineBoxes(page)).toEqual(rest);
    const remove = await box(retreat.locator('.block-delete'));
    const card = await box(page.locator('#card-s1'));
    expect(remove.x + remove.width).toBeLessThanOrEqual(card.x + card.width);
    await expectNoSidewaysScroll(page);
    expect(await seriousViolations(page)).toEqual([]);
    await retreat.getByRole('button', { name: '퇴각 대상 고르기' }).click();
    await expect(page.getByRole('dialog', { name: '대상 선택' })).toBeVisible();
  });
