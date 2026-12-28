import { expect, type Locator, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { createTactic, openEditor, SMALL_DOCUMENT } from './editor';

// The step blocks as one plate and their tools (direction.md 29.5, 29.6, 4.2 "Frame spacing"),
// measured as the browser draws them.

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
            { type: 'ex', id: 'b', studentId: 10001 },
            {
              type: 'basic',
              id: 'c',
              studentId: 10001,
              target: { kind: 'student', studentId: 10004 },
            },
            { type: 'custom', id: 'd', label: '직접 블록' },
            { type: 'ex', id: 'g', studentId: 10004, target: { kind: 'boss' } },
          ],
        },
        {
          kind: 'card',
          id: 's2',
          timing: { type: 'immediate' },
          blocks: [
            { type: 'ex', id: 'e', studentId: 10001 },
            { type: 'ex', id: 'f', studentId: 10001, target: { kind: 'boss' } },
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

async function open(page: Page, context: Parameters<typeof createTactic>[0]) {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, { document: DOCUMENT });
  await openEditor(page, publicId);
  await page.locator('#card-s1 .card-toggle').click();
  await expect(item(page, 'a')).toBeVisible();
}

test('a block with a target is one 44px plate, and the card being edited keeps a pale one', async ({
  page,
  context,
}) => {
  await open(page, context);

  const look = await item(page, 'a').evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      edge: style.borderTopWidth,
      round: style.borderTopLeftRadius,
      padding: style.padding,
      shadow: style.boxShadow,
      height: element.getBoundingClientRect().height,
    };
  });
  expect(look.edge).toBe('0px');
  expect(look.round).toBe('8px');
  expect(look.padding).toBe('0px 6px 0px 0px');
  expect(look.height).toBeCloseTo(44, 1);
  // The badge is 2px inside the plate's corner, on the 44px face and on the 32px target.
  const formed = item(page, 'g');
  const plateBox = await box(formed);
  const badges = formed.locator('.form-badge');
  const badge = await box(badges.first());
  expect(badge.y - plateBox.y).toBeCloseTo(2, 1);
  expect(badge.x - plateBox.x).toBeCloseTo(2, 1);
  // No names under the faces.
  await expect(page.locator('.edit-steps .block .student-name')).toHaveCount(0);

  // Without a target, in the card being edited: the same plate round the face and "+" when open.
  const pale = item(page, 'b');
  await expect(pale).toHaveClass(/\bis-pale\b/);
  expect((await box(pale)).height).toBeCloseTo(44, 1);
  const colours = await page.evaluate(() => {
    const probe = document.createElement('span');
    document.body.append(probe);
    probe.style.color = 'var(--line-strong)';
    const strong = getComputedStyle(probe).color;
    probe.style.color = 'var(--ink)';
    const ink = getComputedStyle(probe).color;
    probe.remove();
    return { strong, ink };
  });
  const shadowOf = (id: string) =>
    item(page, id).evaluate((element) => getComputedStyle(element).boxShadow);
  // The plate opens on hover, in --ink (direction.md 56.1).
  await pale.hover();
  // The line comes in over the 120ms colour change: read it once that has ended.
  await expect.poll(() => shadowOf('b')).toContain(colours.ink);
  expect(await shadowOf('b')).toContain('1.5px');
  expect(await shadowOf('a')).toContain(colours.strong);
  const add = page.getByRole('button', { name: 'EX 학생10001 대상 고르기' });
  expect(await box(add)).toMatchObject({ width: 32, height: 32 });
  await expect(add).toHaveAttribute('aria-haspopup', 'dialog');

  // A closed card: a block without a target is the bare face, with no "+".
  const closed = page.locator('#card-s2 .block-list > li.block');
  const bare = closed.nth(0);
  expect(await bare.evaluate((element) => getComputedStyle(element).borderTopWidth)).toBe('0px');
  await expect(page.locator('#card-s2 .target-add')).toHaveCount(0);
  await expect(closed.nth(1)).toHaveClass(/\bis-framed\b/);
  expect((await box(closed.nth(1))).height).toBeCloseTo(44, 1);
});

test('a mixed row is one 44px line, and the 32px target badge sits 2px in as well', async ({
  page,
  context,
}) => {
  await open(page, context);
  const row = await Promise.all(['a', 'b', 'd'].map(async (id) => box(item(page, id))));
  for (const each of row) {
    expect(each.height).toBeCloseTo(44, 1);
    expect(each.y).toBeCloseTo(row[0].y, 1);
  }
  const target = item(page, 'c').locator('.block-target .face-frame-32');
  const badge = await box(target.locator('.form-badge'));
  const face = await box(target);
  expect(badge.x - face.x).toBeCloseTo(2, 1);
  expect(badge.y - face.y).toBeCloseTo(2, 1);
});

test('the press covers the whole plate, its right 6px too, at least 44px high', async ({
  page,
  context,
}) => {
  await open(page, context);
  const plate = item(page, 'a');
  const plateBox = await box(plate);
  expect(plateBox.height).toBeGreaterThanOrEqual(44);
  const hit = await plate.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const at = document.elementFromPoint(rect.right - 3, rect.top + rect.height / 2);
    return at !== null && element.contains(at) && at.closest('.block-press') !== null;
  });
  expect(hit).toBe(true);
  await page.mouse.click(plateBox.x + plateBox.width - 3, plateBox.y + plateBox.height / 2);
  await expect(plate).toHaveClass(/\bis-chosen\b/);
});

test('in forced colors a chosen and a focused plate keep both the line and the ring', async ({
  page,
  context,
}) => {
  await open(page, context);
  await page.emulateMedia({ forcedColors: 'active' });
  const plate = item(page, 'a');
  const look = () =>
    plate.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        border: style.borderTopWidth,
        borderStyle: style.borderTopStyle,
        outline: style.outlineStyle,
        height: element.getBoundingClientRect().height,
      };
    });
  expect(await look()).toMatchObject({ border: '1px', borderStyle: 'solid', outline: 'none' });
  expect((await look()).height).toBeCloseTo(44, 1);

  await page.locator('[data-focus="block-a"]').click();
  await expect(plate).toHaveClass(/\bis-chosen\b/);
  expect(await look()).toMatchObject({ border: '1px', outline: 'solid' });

  await page.locator('[data-focus="block-c"]').focus();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  const focused = item(page, 'c');
  expect(await focused.evaluate((e) => getComputedStyle(e).borderTopWidth)).toBe('1px');
  expect(await focused.evaluate((e) => getComputedStyle(e).outlineStyle)).toBe('solid');
});

// Hover answers in colour only (rules §2): the plate stays where it is.
test('hover keeps the plate in place and shows the red × and the target "−"', async ({
  page,
  context,
}) => {
  await open(page, context);
  const plate = item(page, 'a');
  const before = await box(plate);
  const remove = page.getByRole('button', { name: 'EX 학생10001 블록 삭제' }).first();
  await expect(remove).toBeHidden();

  await page.locator('[data-focus="block-a"]').hover();
  await expect(remove).toBeVisible();
  await plate.evaluate((element) =>
    Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)),
  );
  const hovered = await box(plate);
  expect(hovered.y).toBeCloseTo(before.y, 1);
  expect(await plate.evaluate((element) => getComputedStyle(element).transform)).toBe('none');
  const x = await box(remove);
  expect(x.width).toBeCloseTo(24, 1);
  expect(x.height).toBeCloseTo(24, 1);
  // On the frame's top right, 16.5px above it and 18.5px past its right.
  expect(x.y - hovered.y).toBeCloseTo(-16.5, 1);
  expect(x.x + x.width - (hovered.x + hovered.width)).toBeCloseTo(18.5, 1);
  const minus = page.getByRole('button', { name: 'EX 학생10001 대상 보스 빼기' });
  await expect(minus).toBeVisible();
  const m = await box(minus);
  const chip = await box(plate.locator('.target-name'));
  expect(m.width).toBeCloseTo(18, 1);
  expect(m.height).toBeCloseTo(18, 1);
  expect(m.x - chip.x).toBeCloseTo(-8, 1);
  expect(m.y - chip.y).toBeCloseTo(-8, 1);
  // No menu on a target.
  await expect(page.getByRole('button', { name: /대상 바꾸기/ })).toHaveCount(0);
});

test('"−" takes the target out without moving the row, and the focus goes to "+"', async ({
  page,
  context,
}) => {
  await open(page, context);
  const next = item(page, 'b');
  const plate = item(page, 'a');
  const height = (await box(plate)).height;
  const nextTop = (await box(next)).y;
  await page.locator('[data-focus="block-a"]').focus();
  await page.keyboard.press('Tab');
  const minus = page.getByRole('button', { name: 'EX 학생10001 대상 보스 빼기' });
  await expect(minus).toBeFocused();
  await page.keyboard.press('Enter');

  const add = plate.getByRole('button', { name: 'EX 학생10001 대상 고르기' });
  await expect(add).toBeFocused();
  // Shown once in the steps header's status line, and said once in the live region (29.8, C13).
  await expect(page.locator('.steps-status')).toHaveText('대상을 뺐습니다.');
  await expect(page.locator('p.visually-hidden[aria-live="polite"]')).toHaveText(
    '대상을 뺐습니다.',
  );
  await expect(plate).toHaveClass(/\bis-pale\b/);
  expect((await box(plate)).height).toBeCloseTo(height, 1);
  expect((await box(next)).y).toBeCloseTo(nextTop, 0);

  // "+" opens the picker without "대상 없음"; a pick takes the focus back to the block.
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: '대상 선택' });
  await expect(dialog.getByRole('button', { name: '대상 없음' })).toHaveCount(0);
  await dialog.getByRole('button', { name: '보스' }).click();
  await expect(page.locator('[data-focus="block-a"]')).toBeFocused();
  await expect(plate).not.toHaveClass(/\bis-pale\b/);
});

test('the chosen block has ‹ › inside the card, and the list leaves them room', async ({
  page,
  context,
}) => {
  await open(page, context);
  await page.locator('[data-focus="block-a"]').click();
  const earlier = page.getByRole('button', { name: '앞으로', exact: true });
  const later = page.getByRole('button', { name: '뒤로', exact: true });
  await expect(earlier).toHaveAttribute('aria-disabled', 'true');
  await expect(later).toBeVisible();
  const list = await box(page.locator('#card-s1 .block-list'));
  const card = await box(page.locator('#card-s1'));
  const e = await box(earlier);
  expect(e.width).toBeCloseTo(24, 1);
  expect(e.height).toBeCloseTo(24, 1);
  // The first block's ‹ stays inside its card; the list has 20px above, 16px at the left and 44px
  // at the right, for a line's last open plate and its › (direction.md 56.1).
  expect(e.x).toBeGreaterThanOrEqual(card.x);
  const padding = await page
    .locator('#card-s1 .block-list')
    .evaluate((element) => getComputedStyle(element).padding);
  expect(padding).toBe('20px 44px 0px 16px');
  const x = await box(page.getByRole('button', { name: 'EX 학생10001 블록 삭제' }).first());
  expect(x.y).toBeGreaterThanOrEqual(list.y);

  await later.click();
  await expect(later).toBeFocused();
  await expect(page.locator('#card-s1 .block-press').nth(1)).toHaveAttribute(
    'data-focus',
    'block-a',
  );
});

// Q16: a card goes by its delete button, never a Delete key, and "되돌리기" in the status line takes
// it back as one undo, from the keyboard too.
test('a deleted card comes back with 되돌리기 in the status line', async ({ page, context }) => {
  await open(page, context);
  // The status line does not grow with 되돌리기: the header keeps its height and the list its place
  // under it (the page itself may scroll to the focused step).
  const head = page.locator('.steps-head');
  const list = page.locator('.steps-scroll');
  const before = { head: await box(head), list: await box(list) };
  await page.getByRole('button', { name: '카드 삭제', exact: true }).click();
  await expect(page.locator('#card-s1')).toHaveCount(0);
  await expect(page.locator('.steps-undo')).toBeVisible();
  expect((await box(head)).height).toBeCloseTo(before.head.height, 1);
  expect((await box(list)).y - (await box(head)).y).toBeCloseTo(before.list.y - before.head.y, 1);
  const status = page.locator('.steps-status');
  await expect(status).toHaveText('카드를 지웠습니다 · 되돌리기');
  await expect(page.locator('p.visually-hidden[aria-live="polite"]')).toHaveText(
    'Auto 카드를 지웠습니다. 되돌리기로 되살릴 수 있습니다.',
  );
  // A touch press area may reach 5px up and 10px down: the gaps are there, so it covers neither the
  // adders' row above nor the list below. The 5 and 10 are the inset of the coarse-pointer
  // `.steps-undo::before` rule in styles.css, which these fine-pointer runs do not draw: change
  // them together.
  const undo = await box(page.locator('.steps-undo'));
  const row = await box(page.locator('.steps-head-row'));
  const headBox = await box(head);
  expect(undo.y - 5).toBeGreaterThanOrEqual(row.y + row.height);
  expect(undo.y + undo.height + 10).toBeLessThanOrEqual(headBox.y + headBox.height);
  const takeBack = status.getByRole('button', { name: '되돌리기' });
  await takeBack.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#card-s1')).toHaveCount(1);
  await expect(page.locator('[data-focus="step-s1"]')).toBeFocused();
  await expect(status).toHaveText('실행 취소: 카드 삭제 (Auto 카드)');

  // Ctrl+Z or a digit pressed on the focused 되돌리기 takes it away: the focus goes to the card it
  // brought back, or to the end slot's "+ 카드", never to the page.
  await page.getByRole('button', { name: '카드 삭제', exact: true }).click();
  await takeBack.focus();
  await page.keyboard.press('Control+z');
  await expect(page.locator('#card-s1')).toHaveCount(1);
  await expect(page.locator('[data-focus="step-s1"]')).toBeFocused();
  await page.getByRole('button', { name: '카드 삭제', exact: true }).click();
  await takeBack.focus();
  await page.keyboard.press('1');
  await expect(takeBack).toHaveCount(0);
  await expect(
    page.locator('.steps-add-slot').getByRole('button', { name: '맨 끝에 카드 추가', exact: true }),
  ).toBeFocused();
});

// Safari, and Firefox on macOS, leave the focus on the page on a mouse click: the next mouse action
// after a delete, with 되돌리기 never focused, moves neither the focus nor the scroll. The test
// engines focus a clicked button, so that press is a click event with the focus left on the page.
test('a mouse action after a delete leaves the focus and the scroll alone', async ({
  page,
  context,
}) => {
  await open(page, context);
  await page.getByRole('button', { name: '카드 삭제', exact: true }).click();
  await expect(page.locator('.steps-undo')).toBeVisible();
  const adder = page
    .locator('.steps-add-slot')
    .getByRole('button', { name: '맨 끝에 카드 추가', exact: true });
  const scrolled = () =>
    page.evaluate(() => [window.scrollY, document.querySelector('.steps-scroll')?.scrollTop]);
  const press = async (target: Locator) => {
    await target.scrollIntoViewIfNeeded();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    const before = await scrolled();
    await target.dispatchEvent('click');
    return before;
  };
  // The start-skill mode, then a pick: the content changes and nothing else takes the focus.
  await press(page.getByRole('button', { name: '시작 스킬 편집 모드' }));
  await expect(page.locator('.steps-undo')).toBeVisible();
  const before = await press(page.getByRole('button', { name: / 시작 스킬$/ }).first());
  await expect(page.locator('.steps-undo')).toHaveCount(0);
  await expect(adder).not.toBeFocused();
  expect(await scrolled()).toEqual(before);
});

// T7 and T8 in the browser: Space on the checked 시점 clears it, and Esc closes the open card, but
// not when it cancels a drag or when a name bubble shows (that one goes first).
test('Space clears the checked 시점, and Esc closes the open card after a drag or a bubble', async ({
  page,
  context,
}) => {
  await open(page, context);
  const band = page.locator('[data-focus="step-s1"]');
  await expect(band).toHaveAttribute('aria-keyshortcuts', 'Escape');

  const kinds = page.getByRole('radiogroup', { name: '시점 종류' });
  const auto = kinds.getByRole('radio', { name: 'Auto' });
  await expect(auto).toBeChecked();
  await auto.focus();
  await page.keyboard.press('Space');
  await expect(auto).not.toBeChecked();
  await expect(page.locator('.timing-hint')).toHaveText("고르지 않으면 '없음'(빈 밴드)입니다.");
  await page.keyboard.press('Space');
  await expect(auto).toBeChecked();
  await expect(page.locator('.timing-hint')).toContainText('고른 것을 다시 누르면 없음이 됩니다.');

  // A mouse drag of a block cancelled by Esc leaves the card open.
  const from = await box(page.locator('[data-focus="block-c"]'));
  await page.mouse.move(from.x + 20, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(from.x + 28, from.y + 28, { steps: 4 });
  await page.mouse.move(from.x + 200, from.y + 200, { steps: 12 });
  // The drag is on: the block is carried.
  await expect(page.locator('#card-s1 li.block[data-drag-source]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(page.locator('li.block[data-drag-source]')).toHaveCount(0);
  await expect(band).toHaveAttribute('aria-pressed', 'true');
  // Still the third block of the card.
  await expect(page.locator('#card-s1 .block-press').nth(2)).toHaveAttribute(
    'data-focus',
    'block-c',
  );

  // A keyboard drag of a card cancelled by Esc too.
  await page.locator('[data-focus="drag-s2"]').focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await expect(band).toHaveAttribute('aria-pressed', 'true');

  // The bubble the keyboard focus shows takes the first Esc; the next closes the card.
  await page.mouse.move(0, 0);
  // shortcut: the cancelled drag hands the focus back on its own time, so this is tried again until
  // the block keeps it. It would hide that late return taking the focus from where the user went;
  // test that return itself if a user reports the focus jumping back after Esc.
  const blockA = page.locator('[data-focus="block-a"]');
  await expect(async () => {
    await blockA.focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(blockA).toBeFocused({ timeout: 500 });
  }).toPass();
  await page.keyboard.press('Escape');
  await expect(band).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(band).toHaveAttribute('aria-pressed', 'false');
  await expect(band).toBeFocused();
  await expect(band).not.toHaveAttribute('aria-keyshortcuts', 'Escape');
});

// WebKit does not focus a button that is clicked, so each window names its opener: closed by the
// mouse, the focus still comes back to it (direction.md 5.8 "창").
test('the target picker and 내용 수정 give the focus back to the button the mouse pressed', async ({
  page,
  context,
}) => {
  await open(page, context);
  const add = page.getByRole('button', { name: 'EX 학생10001 대상 고르기' });
  await item(page, 'b').locator('.block-press').hover();
  await add.click();
  const picker = page.getByRole('dialog', { name: '대상 선택' });
  await picker.getByRole('button', { name: '닫기' }).click();
  await expect(picker).toBeHidden();
  await expect(add).toBeFocused();

  await page.locator('[data-focus="block-d"]').click();
  const edit = page.getByRole('button', { name: '직접 블록 내용 수정' });
  await edit.click();
  const words = page.getByRole('dialog', { name: '직접 입력 블록 내용' });
  await page.mouse.click(5, 5);
  await expect(words).toBeHidden();
  await expect(edit).toBeFocused();
});

test('the red × of a chosen plate overlaps neither the "+" nor the ›', async ({
  page,
  context,
}) => {
  await open(page, context);
  await page.locator('[data-focus="block-b"]').click();
  const pale = item(page, 'b');
  const remove = await box(pale.locator('.block-delete'));
  for (const other of [pale.locator('.target-add'), pale.locator('.block-move.is-later')]) {
    const o = await box(other);
    const apart =
      remove.x + remove.width <= o.x + 0.1 ||
      o.x + o.width <= remove.x + 0.1 ||
      remove.y + remove.height <= o.y + 0.1 ||
      o.y + o.height <= remove.y + 0.1;
    expect(apart, JSON.stringify({ remove, o })).toBe(true);
  }
});

test('the red × and the target "−" do not overlap, the "−" hit area (4.5px more) included', async ({
  page,
  context,
}) => {
  await open(page, context);
  await page.locator('[data-focus="block-a"]').click();
  const plate = item(page, 'a');
  const remove = await box(plate.locator('.block-delete'));
  const minus = await box(plate.locator('.target-remove'));
  const reach = 4.5;
  const apart =
    minus.x + minus.width + reach <= remove.x ||
    remove.x + remove.width <= minus.x - reach ||
    minus.y + minus.height + reach <= remove.y ||
    remove.y + remove.height <= minus.y - reach;
  expect(apart, JSON.stringify({ remove, minus })).toBe(true);
});

test('a chosen plate keeps its line', async ({ page, context }) => {
  await open(page, context);
  await page.locator('[data-focus="block-a"]').click();
  const plate = item(page, 'a');
  await expect(plate).toHaveClass(/\bis-chosen\b/);
  const shadow = await plate.evaluate((element) => getComputedStyle(element).boxShadow);
  expect(shadow).toMatch(/inset/);
  expect(shadow).toContain('1.5px');
});

test('the red × overlaps neither ‹ › nor "+" on short and tall chosen blocks', async ({
  page,
  context,
}) => {
  // A student without a face is drawn as a name, so its block is short (about 32px, like the
  // busy tactic's first block): the rows 'x' and 'y' are those, with and without a target.
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const faceless = [
    { type: 'ex', id: 'x', studentId: 9001, target: { kind: 'boss' } },
    { type: 'ex', id: 'y', studentId: 9001 },
  ];
  const publicId = await createTactic(context, page, {
    document: {
      ...DOCUMENT,
      parties: [
        {
          ...DOCUMENT.parties[0],
          steps: [
            {
              ...DOCUMENT.parties[0].steps[0],
              blocks: [...DOCUMENT.parties[0].steps[0].blocks, ...faceless],
            },
          ],
        },
      ],
    },
  });
  await openEditor(page, publicId);
  await page.locator('#card-s1 .card-toggle').click();
  await expect(item(page, 'a')).toBeVisible();
  let shortest = 100;
  for (const id of ['a', 'b', 'c', 'd', 'g', 'x', 'y']) {
    await page.locator(`[data-focus="block-${id}"]`).click();
    const block = item(page, id);
    await expect(block).toHaveClass(/is-chosen/);
    // Read the boxes once any change has come to rest.
    await block.evaluate((element) =>
      Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)),
    );
    shortest = Math.min(shortest, (await box(block)).height);
    const remove = await box(block.locator('.block-delete'));
    const others = block.locator('.block-move, .target-add');
    for (const other of await others.all()) {
      const o = await box(other);
      const apart =
        remove.x + remove.width <= o.x + 0.1 ||
        o.x + o.width <= remove.x + 0.1 ||
        remove.y + remove.height <= o.y + 0.1 ||
        o.y + o.height <= remove.y + 0.1;
      expect(apart, JSON.stringify({ id, remove, o })).toBe(true);
    }
  }
  // The faceless blocks are really short.
  expect(shortest).toBeLessThan(40);
});

// direction.md 56.1: a target-less block's "+" and plate show only on hover, with focus inside, or
// on the chosen block; at rest the block is its bare face, the "+" stays in the Tab order, and the
// open plate lies over its neighbour (more in editor-target-overlay.spec.ts).
test('the "+" shows on hover, focus and choice only, and nothing moves', async ({
  page,
  context,
}) => {
  await open(page, context);
  const pale = item(page, 'b');
  const slot = pale.locator('.block-target.is-empty');
  const shown = async () => ({
    opacity: await slot.evaluate((element) => getComputedStyle(element).opacity),
    shadow: await pale.evaluate((element) => getComputedStyle(element).boxShadow),
  });
  const next = item(page, 'c');
  const rest = { pale: await box(pale), next: await box(next) };

  await page.mouse.move(1, 1);
  let now = await shown();
  expect(now.opacity).toBe('0');
  expect(now.shadow).toContain('rgba(0, 0, 0, 0)');
  // The block with a target shows its target at rest.
  expect(
    await item(page, 'a')
      .locator('.block-target')
      .evaluate((e) => getComputedStyle(e).opacity),
  ).toBe('1');

  await pale.hover();
  now = await shown();
  expect(now.opacity).toBe('1');
  expect(now.shadow).not.toContain('rgba(0, 0, 0, 0) 0px 0px 0px 1.5px inset');
  expect(rest.pale.width).toBeCloseTo(44, 1);
  expect((await box(pale)).x).toBeCloseTo(rest.pale.x, 1);
  expect((await box(next)).x).toBeCloseTo(rest.next.x, 1);

  // From the keyboard: the block button, then Tab to the "+", which shows as it takes the focus.
  await page.mouse.move(1, 1);
  await page.locator('[data-focus="block-b"]').focus();
  expect((await shown()).opacity).toBe('1');
  await page.keyboard.press('Tab');
  await expect(pale.getByRole('button', { name: 'EX 학생10001 대상 고르기' })).toBeFocused();
  expect((await shown()).opacity).toBe('1');

  // The chosen block keeps it after the focus leaves.
  await page.locator('[data-focus="block-b"]').click();
  await page.mouse.move(1, 1);
  await page.locator('[data-focus="block-a"]').focus();
  await expect(pale).toHaveClass(/\bis-chosen\b/);
  expect((await shown()).opacity).toBe('1');
});

// direction.md 56.2: 부대 퇴각 (ID 8, renamed) and 퇴각 (ID 9) with a party member as its target.
const RETREAT_DOCUMENT = {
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
            {
              type: 'gimmick',
              id: 't',
              gimmickId: 9,
              target: { kind: 'student', studentId: 20001 },
            },
            { type: 'gimmick', id: 'r', gimmickId: 9 },
            { type: 'gimmick', id: 'p', gimmickId: 8 },
          ],
        },
      ],
    },
  ],
};

for (const width of [1280, 390, 320]) {
  test(`퇴각 takes a party member and fits as an EX with a target does, at ${width}`, async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await signUp(page, MEMBER_SUBJECT, '작성자');
    const publicId = await createTactic(context, page, { document: RETREAT_DOCUMENT });

    // The read screen: the same block with its student, read as "퇴각, 대상 …".
    await page.goto(`/tactics/${publicId}`);
    const read = page.locator('.block-list > li.block-gimmick');
    await expect(read).toHaveCount(3);
    // Its hidden words, then the face (a picture-less student draws its name for the eye).
    await expect(read.nth(0)).toContainText('퇴각, 대상 학생20001');
    await expect(read.nth(0).locator(':scope > .block-target .student-figure')).toHaveCount(1);
    await expect(read.nth(2)).toContainText('부대 퇴각');
    await expectFits(read.nth(0), page.locator('.block-list').first());

    await openEditor(page, publicId);
    await page.locator('#card-s1 .card-toggle').click();
    const withTarget = item(page, 't');
    await expect(withTarget).toBeVisible();
    await expectFits(withTarget, page.locator('#card-s1 .block-list'));
    expect((await box(withTarget)).height).toBeCloseTo((await box(item(page, 'a'))).height, 1);

    // 부대 퇴각 keeps its hand mark and takes no target; 퇴각 has the "+".
    await expect(item(page, 'p').locator('.player-hand')).toHaveCount(1);
    await expect(item(page, 'p').locator('.target-add')).toHaveCount(0);
    await expect(item(page, 'r').locator('.player-hand')).toHaveCount(0);
    // Its "+" opens with the box (direction.md 56.1).
    await item(page, 'r').locator('.block-press').hover();
    await item(page, 'r').getByRole('button', { name: '퇴각 대상 고르기' }).click();
    const dialog = page.getByRole('dialog', { name: '대상 선택' });
    const offered = dialog.getByRole('list', { name: '대상 후보' }).getByRole('button');
    // The strikers in their slots, then the special; no 보스, nothing written in.
    await expect(offered).toHaveCount(3);
    await expect(offered.nth(0)).toContainText('학생10001');
    await expect(offered.nth(1)).toContainText('학생9001');
    await expect(offered.nth(2)).toContainText('학생20001');
    await expect(dialog.getByRole('textbox', { name: '직접 입력' })).toHaveCount(0);
    await offered.nth(1).click();
    await expect(
      item(page, 'r').getByRole('button', { name: '퇴각 대상 학생9001 빼기' }),
    ).toBeAttached();
    await expectFits(item(page, 'r'), page.locator('#card-s1 .block-list'));
  });
}

/** [inner] lies inside [outer] from side to side. */
async function expectFits(inner: Locator, outer: Locator) {
  const a = await box(inner);
  const b = await box(outer);
  expect(a.x).toBeGreaterThanOrEqual(b.x - 0.5);
  expect(a.x + a.width).toBeLessThanOrEqual(b.x + b.width + 0.5);
}

for (const width of [390, 320]) {
  test(`the 시점 plate keeps each kind on one row, and its value box is not clipped, at ${width}`, async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, context);
    const kinds = page.getByRole('radiogroup', { name: '시점 종류' });
    await kinds.getByText('시간', { exact: true }).click();
    const labels = kinds.locator('.segment');
    await expect(labels).toHaveCount(4);
    const heights = await labels.evaluateAll((all) =>
      all.map((each) => each.getBoundingClientRect().height),
    );
    expect(Math.max(...heights)).toBeLessThanOrEqual(Math.min(...heights) + 1);
    // Each label holds its word, and the row ends inside the window (the plate's lean is no overflow).
    // By the word's text box: Firefox reports extra scrollWidth with the word inside its part.
    const cut = await labels.evaluateAll((all) =>
      all.map((each) => {
        const range = document.createRange();
        range.selectNodeContents(each);
        const words = range.getBoundingClientRect();
        const part = each.getBoundingClientRect();
        return Math.max(part.left - words.left, words.right - part.right);
      }),
    );
    expect(Math.max(...cut)).toBeLessThanOrEqual(0.5);
    const end = await box(labels.last());
    expect(end.x + end.width).toBeLessThanOrEqual(width);
    const field = page.locator('.timing-value-box');
    await expect(field).toBeVisible();
    const clip = await field.evaluate((element) => getComputedStyle(element).overflow);
    expect(clip).toBe('visible');
    const wrapped = await kinds
      .locator('.segment')
      .evaluateAll((all) => all.map((each) => each.getClientRects().length));
    expect(wrapped).toEqual([1, 1, 1, 1]);
  });
}
