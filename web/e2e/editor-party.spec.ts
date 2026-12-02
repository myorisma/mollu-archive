import { expect, type Page, type TestInfo, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { createTactic, openEditor, SMALL_DOCUMENT, seriousViolations } from './editor';
import { READ_EDITOR_BASICS_ID, READ_STUDENTS, readPath } from './tactics';

// The party board's formation cards (plan 3.2b, 3.4b; direction.md 5.8 "편성 카드"): a card pressed
// leaves and comes back, the start-skill mode picks, the "선택된 스킬 카드" row reorders, and the
// read screen draws the same cards and row. axe on the editor with the mode off and on, and on the
// read screen.
//
// With MOLLU_SCREENSHOTS=1 the editor (mode off and on) and the read screen are also taken at 1280
// and 390 px in both themes, for the review by eye, into this test's folder under test-results/.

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

const SHOTS = Boolean(process.env.MOLLU_SCREENSHOTS);

const name = (id: number) => {
  const found = READ_STUDENTS.find((each) => each.id === id);
  if (!found) throw new Error(`no read student ${id}`);
  return found.name;
};

const board = (page: Page) => page.locator('.party-panel:not([hidden]) .party-setup');
const status = (page: Page) => board(page).locator('.party-status');
const skillNames = (page: Page) => board(page).locator('.skill-row .skill-card');

/** SMALL_DOCUMENT with no start skill yet. */
const NO_START = {
  ...SMALL_DOCUMENT,
  parties: SMALL_DOCUMENT.parties.map((party) => ({ ...party, startSkills: [] })),
};

async function shoot(page: Page, testInfo: TestInfo, what: string) {
  if (!SHOTS) return;
  for (const theme of ['light', 'dark'] as const) {
    // Set on the page as it is: a reload would lose what the test has done on it.
    await page.evaluate((dark) => {
      if (dark) document.documentElement.setAttribute('data-theme', 'dark');
      else document.documentElement.removeAttribute('data-theme');
    }, theme === 'dark');
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(async () => {
        await document.fonts.ready;
      });
      await page.screenshot({
        path: testInfo.outputPath(`${testInfo.project.name}-${theme}-${what}-${width}.png`),
        fullPage: true,
        animations: 'disabled',
      });
    }
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
  await page.setViewportSize({ width: 1280, height: 800 });
}

/**
 * Drags the [from]th card of the row onto the place of the [to]th with the mouse, past the 6px a
 * press may move, and lets go once its empty place is there.
 */
async function drag(page: Page, from: number, to: number) {
  const items = board(page).locator('.skill-row > li.skill-item');
  await items.nth(from).scrollIntoViewIfNeeded();
  const start = await items.nth(from).boundingBox();
  const end = await items.nth(to).boundingBox();
  if (!start || !end) throw new Error('not drawn');
  const y = start.y + start.height / 2;
  const x = start.x + start.width / 2;
  // Where the cards are before the drag: once it starts, the dragged one is also its empty place.
  const centers = await items.evaluateAll((all) =>
    all.map((each) => {
      const box = each.getBoundingClientRect();
      return box.x + box.width / 2;
    }),
  );
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 8, y + 8, { steps: 4 });
  const placeAt = () =>
    items.evaluateAll((all) =>
      all
        .filter((each) => !each.hasAttribute('data-dnd-dragging'))
        .findIndex((each) => each.hasAttribute('data-dnd-placeholder')),
    );
  // A place at a time: the pointer goes over the next card, and wiggles there until that card
  // has made room (each move is measured against where the cards are then).
  const way = Math.sign(to - from);
  for (let at = from + way; at !== to + way; at += way) {
    const x = centers[at] + way * (end.width / 4);
    let wiggle = 0;
    await expect
      .poll(async () => {
        wiggle = 2 - wiggle;
        await page.mouse.move(x + wiggle, y, { steps: 3 });
        // A browser may make room for two at once.
        return (await placeAt()) * way >= at * way;
      })
      .toBe(true);
  }
  await expect.poll(placeAt).toBe(to);
  await page.mouse.up();
}

test('a pressed card leaves with its start skill and comes back', async ({ page, context }) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page);
  await openEditor(page, publicId);

  await expect(skillNames(page)).toHaveCount(2);
  await page.getByRole('button', { name: `${name(10001)} 빼기` }).click();
  await expect(status(page)).toHaveText(`${name(10001)}을 뺐습니다. 되돌리기`);
  await expect(
    page.getByRole('button', { name: 'EMPTY, 스트라이커 1번 빈 자리 고르기' }),
  ).toBeFocused();
  await expect(skillNames(page)).toHaveCount(1);

  await page.getByRole('button', { name: '되돌리기' }).click();
  await expect(page.getByRole('button', { name: `${name(10001)} 빼기` })).toBeFocused();
  await expect(skillNames(page).first()).toHaveAccessibleName(`시작 스킬 1번 ${name(10001)}`);
  await expect(skillNames(page)).toHaveCount(2);
});

test('the mode picks three, and the row reorders by drag and by keys', async ({
  page,
  context,
}, testInfo) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, { document: NO_START });
  await openEditor(page, publicId);
  expect(await seriousViolations(page), 'the editor, the mode off').toEqual([]);
  await shoot(page, testInfo, 'party-board-mode-off');

  const toggle = page.getByRole('button', { name: '시작 스킬 고르기' });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  for (const id of [10001, 9001, 20001]) {
    await page.getByRole('button', { name: `${name(id)} 시작 스킬` }).click();
  }
  await expect(status(page)).toHaveText(`${name(20001)}: 시작 스킬 3번.`);
  await expect(page.getByText('시작 스킬 고르는 중 · 3/5')).toBeVisible();
  const first = page.getByRole('button', { name: `${name(10001)} 시작 스킬` });
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(first).toHaveAccessibleDescription(/1번째, 시작할 때 손에/);
  expect(await seriousViolations(page), 'the editor, the mode on').toEqual([]);
  await shoot(page, testInfo, 'party-board-mode-on');

  // Esc ends the mode.
  await first.focus();
  await page.keyboard.press('Escape');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');

  const order = () =>
    skillNames(page).evaluateAll((cards) => cards.map((card) => card.getAttribute('aria-label')));
  expect(await order()).toEqual([
    `시작 스킬 1번 ${name(10001)}`,
    `시작 스킬 2번 ${name(9001)}`,
    `시작 스킬 3번 ${name(20001)}`,
  ]);
  // A drag of the first onto the third.
  await drag(page, 0, 2);
  await expect
    .poll(order)
    .toEqual([
      `시작 스킬 1번 ${name(9001)}`,
      `시작 스킬 2번 ${name(20001)}`,
      `시작 스킬 3번 ${name(10001)}`,
    ]);
  // ← on the last moves it one place to the front, and the focus stays on it.
  await skillNames(page).nth(2).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('button', { name: `시작 스킬 2번 ${name(10001)}` })).toBeFocused();
  await expect(status(page)).toHaveText(`${name(10001)}을 2번으로 옮겼습니다.`);
});

test('the read screen draws the cards, the form mark and the selected skill row', async ({
  page,
}, testInfo) => {
  await page.goto(readPath(READ_EDITOR_BASICS_ID));
  const panel = page.locator('.party-panel:not([hidden])');
  const strikers = panel.getByRole('list', { name: '스트라이커' });
  await expect(strikers.locator('.form-mark .form-no')).toHaveText(['1번', '2번']);
  await expect(strikers.locator('button')).toHaveCount(0);
  await expect(strikers.locator('.fcard-face').first()).toBeVisible();
  await expect(
    panel.getByRole('list', { name: /^선택된 스킬 카드 · 5\/5$/ }).getByRole('listitem'),
  ).toHaveCount(5);
  expect(await seriousViolations(page), 'the read screen').toEqual([]);
  await shoot(page, testInfo, 'read-party');
});
