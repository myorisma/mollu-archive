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
              target: { kind: 'student', studentId: 10001 },
            },
            { type: 'custom', id: 'd', label: '직접 블록' },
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

test('a block with a target is one 68px plate, and the card being edited keeps a pale one', async ({
  page,
  context,
}) => {
  await open(page, context);

  const plate = await item(page, 'a').evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      edge: style.borderTopWidth,
      round: style.borderTopLeftRadius,
      padding: style.padding,
      height: element.getBoundingClientRect().height,
    };
  });
  const { height, ...look } = plate;
  expect(look).toEqual({ edge: '2px', round: '10px', padding: '10px 8px 10px 6px' });
  expect(height).toBeCloseTo(68, 1);
  // No names under the faces.
  await expect(page.locator('.edit-steps .block .student-name')).toHaveCount(0);

  // Without a target, in the card being edited: the same plate in --line, round the face and "+".
  const pale = item(page, 'b');
  await expect(pale).toHaveClass(/\bis-pale\b/);
  expect((await box(pale)).height).toBeCloseTo(68, 1);
  const colours = await page.evaluate(() => {
    const probe = document.createElement('span');
    document.body.append(probe);
    probe.style.color = 'var(--line)';
    const line = getComputedStyle(probe).color;
    probe.style.color = 'var(--line-strong)';
    const strong = getComputedStyle(probe).color;
    probe.remove();
    return { line, strong };
  });
  expect(await pale.evaluate((element) => getComputedStyle(element).borderTopColor)).toBe(
    colours.line,
  );
  expect(await item(page, 'a').evaluate((e) => getComputedStyle(e).borderTopColor)).toBe(
    colours.strong,
  );
  const add = page.getByRole('button', { name: 'EX 학생10001 대상 고르기' });
  expect(await box(add)).toMatchObject({ width: 32, height: 32 });
  await expect(add).toHaveAttribute('aria-haspopup', 'dialog');

  // A closed card: a block without a target is the bare face, with no "+".
  const closed = page.locator('#card-s2 .block-list > li.block');
  const bare = closed.nth(0);
  expect(await bare.evaluate((element) => getComputedStyle(element).borderTopWidth)).toBe('0px');
  await expect(page.locator('#card-s2 .target-add')).toHaveCount(0);
  await expect(closed.nth(1)).toHaveClass(/\bis-framed\b/);
});

test('hover lifts the plate and shows the red × and the target "−"', async ({ page, context }) => {
  await open(page, context);
  const plate = item(page, 'a');
  const before = await box(plate);
  const remove = page.getByRole('button', { name: 'EX 학생10001 블록 삭제' }).first();
  await expect(remove).toBeHidden();

  await page.locator('[data-focus="block-a"]').hover();
  await expect(remove).toBeVisible();
  await expect.poll(async () => (await box(plate)).y).toBeCloseTo(before.y - 3, 0);
  const lifted = await box(plate);
  const x = await box(remove);
  expect([x.width, x.height]).toEqual([24, 24]);
  // On the frame's top right, 14px above it and 12px past its right.
  expect(x.y - lifted.y).toBeCloseTo(-14, 0);
  expect(x.x + x.width - (lifted.x + lifted.width)).toBeCloseTo(12, 0);
  const minus = page.getByRole('button', { name: 'EX 학생10001 대상 보스 빼기' });
  await expect(minus).toBeVisible();
  const m = await box(minus);
  const chip = await box(plate.locator('.target-name'));
  expect([m.width, m.height]).toEqual([18, 18]);
  expect([m.x - chip.x, m.y - chip.y]).toEqual([-8, -8]);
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
  expect((await box(plate)).height).toBe(height);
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
  expect([e.width, e.height]).toEqual([24, 24]);
  // The first block's ‹ stays inside its card; the list has 18px above and 16px at the sides.
  expect(e.x).toBeGreaterThanOrEqual(card.x);
  const padding = await page
    .locator('#card-s1 .block-list')
    .evaluate((element) => getComputedStyle(element).padding);
  expect(padding).toBe('18px 16px 0px');
  const x = await box(page.getByRole('button', { name: 'EX 학생10001 블록 삭제' }).first());
  expect(x.y).toBeGreaterThanOrEqual(list.y);

  await later.click();
  await expect(later).toBeFocused();
  await expect(page.locator('#card-s1 .block-press').nth(1)).toHaveAttribute(
    'data-focus',
    'block-a',
  );
});
