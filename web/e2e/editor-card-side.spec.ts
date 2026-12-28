import { expect, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { createTactic, openEditor, SMALL_DOCUMENT } from './editor';

// The editor card side layout (direction.md 37.2): from a 70rem (1120px) steps list a card with a
// memo puts it in a 20rem column on the right; 시점, the hint and 카드 삭제 stay under the blocks
// and ↑↓ keep the top right. Below 70rem the card stays stacked.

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

const fullCard = (id: string) => ({
  kind: 'card',
  id,
  timing: { type: 'cost', value: id === 's1' ? 2 : 6 },
  blocks: Array.from({ length: 30 }, (_, at) => ({
    type: 'custom',
    id: `${id}b${at + 1}`,
    label: `${id} 블록 ${at + 1}`,
  })),
});

/** A card with a memo and one written-in block between two full cards: chosen, the block gets
    내용 수정. s4 is closed with a memo, s5 has none. */
const DOCUMENT = {
  schemaVersion: 2,
  parties: [
    {
      ...SMALL_DOCUMENT.parties[0],
      steps: [
        fullCard('s1'),
        {
          kind: 'card',
          id: 's2',
          timing: { type: 'cost', value: 4 },
          memo: '처음 EX를 쓰고 바로 다음 카드로 넘어갑니다.',
          blocks: [{ type: 'custom', id: 'm1', label: '메모 카드 블록' }],
        },
        fullCard('s3'),
        {
          kind: 'card',
          id: 's4',
          timing: { type: 'cost', value: 8 },
          memo: '닫힌 카드의 메모',
          blocks: [{ type: 'custom', id: 'c1', label: '닫힌 카드 블록' }],
        },
        {
          kind: 'card',
          id: 's5',
          timing: { type: 'cost', value: 9 },
          blocks: [{ type: 'custom', id: 'n1', label: '메모 없는 카드 블록' }],
        },
      ],
    },
  ],
};

async function openChosen(page: Page, context: Parameters<typeof createTactic>[0], width: number) {
  await page.setViewportSize({ width, height: 1000 });
  await signUp(page, MEMBER_SUBJECT, '작성자');
  await openEditor(page, await createTactic(context, page, { document: DOCUMENT }));
  await page.locator('#card-s2').getByRole('button', { name: '코스트 4', exact: true }).click();
  await page
    .locator('#card-s2')
    .getByRole('button', { name: /메모 카드 블록/ })
    .first()
    .click();
  await expect(page.locator('#card-s2 .block.is-chosen')).toBeVisible();
  await expect(page.locator('#card-s2').getByRole('button', { name: /내용 수정/ })).toBeVisible();
}

const box = async (page: Page, selector: string) => {
  const found = await page.locator(selector).first().boundingBox();
  if (!found) throw new Error(`no box for ${selector}`);
  return found;
};

/** The steps list's content width, the size its container query reads. */
const listWidth = (page: Page) =>
  page
    .locator('.party-panel:not([hidden]) .edit-steps')
    .evaluate((node) => Number.parseFloat(getComputedStyle(node).width));

const noOverflow = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.getBoundingClientRect().width,
  );

// With the sidebar open: 1840 puts the list just over 70rem, 1920 at the full frame, and 1780 just
// under; each test checks the width it got.
for (const width of [1840, 1920]) {
  test(`puts the memo in a right column on a list of 70rem or wider (${width}px)`, async ({
    page,
    context,
  }) => {
    await openChosen(page, context, width);
    expect(await listWidth(page)).toBeGreaterThanOrEqual(1120);

    const card = await box(page, '#card-s2');
    const blocks = await box(page, '#card-s2 .block-list');
    const memo = await box(page, '#card-s2 .memo-edit');
    const column = await box(page, '#card-s2 .card-side');
    const timing = await box(page, '#card-s2 .timing-editor');
    const move = await box(page, '#card-s2 .card-move');

    // The memo right of the blocks, in the 20rem column (its 16px padding inside), from the
    // blocks' row.
    expect(memo.x).toBeGreaterThanOrEqual(blocks.x + blocks.width);
    expect(column.width).toBeCloseTo(320, 0);
    expect(memo.y).toBeCloseTo(blocks.y, 0);
    // 시점 under the blocks, in the left column.
    expect(timing.y).toBeGreaterThanOrEqual(blocks.y + blocks.height);
    expect(timing.x + timing.width).toBeLessThanOrEqual(memo.x);
    // ↑↓, the collapse arrow and the trash at the card's top right, above the memo (T2, T6).
    expect(card.x + card.width - (move.x + move.width)).toBeLessThan(10);
    expect(move.y - card.y).toBeLessThan(10);
    expect(move.y + move.height).toBeLessThanOrEqual(memo.y);

    // A closed card with a memo: its text on the right too.
    const closedBlocks = await box(page, '#card-s4 .block-list');
    const closedMemo = await box(page, '#card-s4 .step-memo');
    expect(closedMemo.x).toBeGreaterThanOrEqual(closedBlocks.x + closedBlocks.width);
    expect(await noOverflow(page)).toBe(true);
  });
}

test('gives a card without a memo the full width, and an open one its memo column (1920px)', async ({
  page,
  context,
}) => {
  await openChosen(page, context, 1920);

  // Closed, no memo: no right column, the blocks take the card's width less its 16px sides.
  const closed = await box(page, '#card-s5');
  const closedBlocks = await box(page, '#card-s5 .block-list');
  expect(closedBlocks.width).toBeCloseTo(closed.width - 32, -1);

  // Chosen, its memo empty: the right column is still there, with the memo field in it.
  await page.locator('#card-s5').getByRole('button', { name: '코스트 9', exact: true }).click();
  const blocks = await box(page, '#card-s5 .block-list');
  const memo = await box(page, '#card-s5 .memo-edit');
  const column = await box(page, '#card-s5 .card-side');
  const field = await box(page, '#card-s5 .memo-edit textarea');
  expect(await page.locator('#card-s5 .memo-edit textarea').inputValue()).toBe('');
  expect(memo.x).toBeGreaterThanOrEqual(blocks.x + blocks.width);
  expect(field.x).toBeGreaterThanOrEqual(memo.x);
  expect(column.width).toBeCloseTo(320, 0);
  expect(await noOverflow(page)).toBe(true);
});

test('keeps the card stacked on a list under 70rem (1780px)', async ({ page, context }) => {
  await openChosen(page, context, 1780);
  expect(await listWidth(page)).toBeLessThan(1120);

  const blocks = await box(page, '#card-s2 .block-list');
  const timing = await box(page, '#card-s2 .timing-editor');
  const memo = await box(page, '#card-s2 .memo-edit');
  // The old order: blocks, 시점, the memo under them at the same left.
  expect(timing.y).toBeGreaterThanOrEqual(blocks.y + blocks.height);
  expect(memo.y).toBeGreaterThan(timing.y + timing.height);
  expect(memo.x).toBeCloseTo(timing.x, 0);
  const closedBlocks = await box(page, '#card-s4 .block-list');
  const closedMemo = await box(page, '#card-s4 .step-memo');
  expect(closedMemo.y).toBeGreaterThanOrEqual(closedBlocks.y + closedBlocks.height);
  expect(await noOverflow(page)).toBe(true);
});

test('lines the one-line memo up with the 시점 row on a stacked card (T4, Q23)', async ({
  page,
  context,
}) => {
  await openChosen(page, context, 1280);
  // 390 too: there the 시점 buttons wrap onto more rows (PR 156 review minor 3).
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.locator('#card-s2 .memo-edit').scrollIntoViewIfNeeded();
    const segments = await box(page, '#card-s2 .segments');
    const legend = await box(page, '#card-s2 .timing-editor legend');
    const label = await box(page, '#card-s2 .memo-edit label');
    const field = await box(page, '#card-s2 .memo-edit textarea');
    // The plate's edge lines up with the 시점 buttons; the words sit 8px in from its slant (51.2a).
    const plate = await box(page, '#card-s2 .memo-edit .ig-field');
    expect(field.height, `${width}px`).toBeCloseTo(36, 0);
    expect(plate.x, `${width}px`).toBeCloseTo(segments.x, 0);
    expect(label.x, `${width}px`).toBeCloseTo(legend.x, 0);
    // The label beside its field, on one row.
    expect(label.y, `${width}px`).toBeGreaterThanOrEqual(field.y);
    expect(label.y + label.height, `${width}px`).toBeLessThanOrEqual(field.y + field.height);
  }
});

// Docs PR 285 (32.8), on the ig-field plate (51.2a): one line at rest, as tall as its text while
// focused up to 4 lines (108px),
// then a scroll; back to its first line on blur. The label keeps the first line's place.
test('grows the stacked memo while focused, up to 4 lines, and shows its first line on blur', async ({
  page,
  context,
}) => {
  await openChosen(page, context, 1280);
  const field = page.locator('#card-s2 .memo-edit textarea');
  const height = async () => (await box(page, '#card-s2 .memo-edit textarea')).height;
  await field.scrollIntoViewIfNeeded();
  // In the card: the steps box may scroll to keep the caret in view as the field grows.
  const inCard = async (selector: string) =>
    (await box(page, selector)).y - (await box(page, '#card-s2')).y;
  const labelAt = await inCard('#card-s2 .memo-edit label');
  const timingAt = await inCard('#card-s2 .timing-editor');
  expect(await height()).toBeCloseTo(36, 0);

  await field.click();
  await field.fill('하나\n둘');
  // Two lines: 2 × 24 + 12.
  await expect.poll(height).toBeCloseTo(60, 0);
  // Four more lines pasted at the end in one go: the field stops at 4 lines and shows the end,
  // where the caret is. WebKit does not scroll to a caret moved by a paste on its own (QA on 156).
  await field.press('End');
  await page.keyboard.insertText('\n셋\n넷\n다섯\n여섯');
  await expect.poll(height).toBeCloseTo(108, 0);
  expect(await field.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
  await expect
    .poll(() => field.evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop))
    .toBeLessThanOrEqual(1);
  // Only the field grows: 시점 and the label stay where they were.
  expect(await inCard('#card-s2 .memo-edit label')).toBeCloseTo(labelAt, 0);
  expect(await inCard('#card-s2 .timing-editor')).toBeCloseTo(timingAt, 0);

  await field.evaluate((node) => (node as HTMLTextAreaElement).blur());
  await expect.poll(height).toBeCloseTo(36, 0);
  expect(await field.evaluate((node) => node.scrollTop)).toBe(0);
});

test('keeps the first line in view when a long memo is clicked there, the caret left at its end (review on 156)', async ({
  page,
  context,
}) => {
  await openChosen(page, context, 1280);
  const field = page.locator('#card-s2 .memo-edit textarea');
  await field.scrollIntoViewIfNeeded();
  await field.click();
  await field.fill('하나\n둘\n셋\n넷\n다섯\n여섯');
  await field.evaluate((node) => (node as HTMLTextAreaElement).blur());
  await expect.poll(() => field.evaluate((node) => node.scrollTop)).toBe(0);

  // A click on line 1 focuses the field with the old caret at the end: no jump to the end.
  await field.click({ position: { x: 12, y: 10 } });
  await field.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  expect(await field.evaluate((node) => node.scrollTop)).toBe(0);
  expect(
    await field.evaluate((node) => (node as HTMLTextAreaElement).selectionEnd),
  ).toBeLessThanOrEqual(2);
});
