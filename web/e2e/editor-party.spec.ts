import { expect, type Page, type TestInfo, test } from '@playwright/test';
import { csrfToken, MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import {
  addPanel,
  createTactic,
  expectPreviewFacesFill,
  openEditor,
  pageWidth,
  pickerSearch,
  SMALL_DOCUMENT,
  seriousViolations,
} from './editor';
import { READ_EDITOR_BASICS_ID, READ_STUDENTS, readPath } from './tactics';

// The party board's formation cards (plan 3.2b, 3.4b; direction.md 5.8 "편성 카드"): a card pressed
// leaves and comes back, the start-skill mode picks, the "시작 스킬 순서" row reorders, and the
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

/** The board and its notice alone, at 1280 and 390, light, dark and forced colors. */
async function shootNotice(page: Page, testInfo: TestInfo, what: string) {
  await page.mouse.move(0, 0);
  for (const look of ['light', 'dark', 'forced'] as const) {
    await setTheme(page, look === 'dark');
    await page.emulateMedia({ forcedColors: look === 'forced' ? 'active' : 'none' });
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await board(page).locator('.fboard').scrollIntoViewIfNeeded();
      const [top, end] = [
        await board(page).locator('.fboard').boundingBox(),
        await status(page).boundingBox(),
      ];
      if (!top || !end) continue;
      await page.screenshot({
        path: testInfo.outputPath(`${testInfo.project.name}-${what}-${look}-${width}.png`),
        clip: { x: 0, y: top.y - 8, width, height: end.y + end.height - top.y + 16 },
        animations: 'disabled',
      });
    }
  }
  await setTheme(page, false);
  await page.emulateMedia({ forcedColors: 'none' });
}

async function setTheme(page: Page, dark: boolean) {
  await page.evaluate((on) => {
    if (on) document.documentElement.setAttribute('data-theme', 'dark');
    else document.documentElement.removeAttribute('data-theme');
  }, dark);
}

/** The box around the elements [selectors] find, in page coordinates, with a margin. */
async function clipOf(page: Page, selectors: string[]) {
  return page.evaluate((all) => {
    const boxes = all.map((each) => {
      const element = document.querySelector(each);
      if (!element) throw new Error(`no ${each}`);
      return element.getBoundingClientRect();
    });
    const x = Math.max(0, Math.min(...boxes.map((box) => box.left)) - 16);
    const y = Math.max(0, Math.min(...boxes.map((box) => box.top)) - 16);
    const right = Math.max(...boxes.map((box) => box.right)) + 16;
    const bottom = Math.max(...boxes.map((box) => box.bottom)) + 16;
    return { x: x + window.scrollX, y: y + window.scrollY, width: right - x, height: bottom - y };
  }, selectors);
}

/**
 * Drags the [from]th card of the row onto the place of the [to]th with the mouse, past the 6px a
 * press may move, and lets go once its empty place is there.
 */
async function drag(page: Page, from: number, to: number) {
  const items = board(page).locator('.skill-row > li.skill-item');
  // In the middle of the window: near an edge the library scrolls the page under the pointer.
  await items.nth(from).evaluate((item) => item.scrollIntoView({ block: 'center' }));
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

test('a pressed card leaves with its start skill and comes back', async ({
  page,
  context,
}, testInfo) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page);
  await openEditor(page, publicId);

  await expect(skillNames(page)).toHaveCount(2);
  await page.getByRole('button', { name: `${name(10001)} 빼기` }).click();
  await expect(status(page)).toHaveText(`${name(10001)}을 뺐습니다. 되돌리기`);
  await expect(
    page.getByRole('button', { name: 'EMPTY, 스트라이커 1번 빈 자리 선택' }),
  ).toBeFocused();
  await expect(skillNames(page)).toHaveCount(1);

  // The notice box (direction.md 29.4): a 4px bar, and "되돌리기" a 44px press box pinned at its
  // right end, at 1280 and at 390 where the sentence wraps on its left.
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    const look = await status(page).evaluate((box) => {
      const button = box.querySelector('button') as HTMLElement;
      const [outer, inner] = [box.getBoundingClientRect(), button.getBoundingClientRect()];
      const style = getComputedStyle(box);
      return {
        bar: style.borderLeftWidth,
        right: Math.round(outer.right - Number.parseFloat(style.paddingRight) - inner.right),
        height: Math.round(inner.height),
      };
    });
    expect(look, `${width}`).toEqual({ bar: '4px', right: 0, height: 44 });
  }
  if (SHOTS && testInfo.project.name === 'chromium')
    await shootNotice(page, testInfo, 'party-notice');
  await page.setViewportSize({ width: 1280, height: 720 });

  await page.getByRole('button', { name: '되돌리기' }).click();
  await expect(page.getByRole('button', { name: `${name(10001)} 빼기` })).toBeFocused();
  await expect(skillNames(page).first()).toHaveAccessibleName(`시작 스킬 1번 ${name(10001)}`);
  await expect(skillNames(page)).toHaveCount(2);
});

test('the mode picks three, the row reorders by drag, and a press takes one out', async ({
  page,
  context,
}, testInfo) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, { document: NO_START });
  await openEditor(page, publicId);
  expect(await seriousViolations(page), 'the editor, the mode off').toEqual([]);
  await shoot(page, testInfo, 'party-board-mode-off');

  const toggle = page.getByRole('button', { name: '시작 스킬 편집 모드' });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  for (const id of [10001, 9001, 20001]) {
    await page.getByRole('button', { name: `${name(id)} 시작 스킬` }).click();
  }
  await expect(status(page)).toHaveText(`${name(20001)}: 시작 스킬 3번.`);
  await expect(page.getByText('시작 스킬 순서 지정 중 · 3/5')).toBeVisible();
  await expect(page.getByText('← 시작 스킬 편집 모드 이탈')).toBeVisible();
  const first = page.getByRole('button', { name: `${name(10001)} 시작 스킬` });
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(first).toHaveAccessibleDescription(/1번째, 시작할 때 손에/);
  expect(await seriousViolations(page), 'the editor, the mode on').toEqual([]);
  await shoot(page, testInfo, 'party-board-mode-on');

  // Esc ends the mode.
  await first.focus();
  await page.keyboard.press('Escape');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  // After a mouse press on the toggle too: WebKit leaves the focus on the page, and Esc still ends it.
  await page.mouse.move(0, 0);
  // The raw mouse does not scroll: put the toggle in the window's middle first, clear of the
  // sticky bar and the window's bottom (the specials can wrap to a second row inside the 편성
  // surface, which moves the toggle down).
  await toggle.evaluate((element) => element.scrollIntoView({ block: 'center' }));
  const { x, y, width, height } = (await toggle.boundingBox()) ?? {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
  };
  await page.mouse.click(x + width / 2, y + height / 2);
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  // Playwright's WebKit focuses the clicked toggle; Safari leaves the focus on the page, so blur.
  await toggle.evaluate((element) => (element as HTMLElement).blur());
  await expect(page.locator('body')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText('시작 스킬 순서 · 3/5')).toBeVisible();
  // The band is as tall as the toggle (direction.md 27 "시작 스킬 band and hint").
  const band = await board(page).locator('.skill-band').boundingBox();
  const square = await toggle.boundingBox();
  expect(band?.height).toBeCloseTo(square?.height ?? 0, 0);
  // On a phone the tag and the label wrap to two lines and still fit the toggle, in both modes.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const pressed of ['false', 'true']) {
    if ((await toggle.getAttribute('aria-pressed')) !== pressed) await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', pressed);
    const phoneBand = await board(page).locator('.skill-band').boundingBox();
    const phoneSquare = await toggle.boundingBox();
    expect(phoneBand?.height).toBeCloseTo(phoneSquare?.height ?? 0, 0);
  }
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await page.setViewportSize({ width: 1280, height: 800 });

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
  await expect(status(page)).toHaveText(`${name(10001)}을 3번으로 옮겼습니다.`);
  // No lift and no ←→ (direction.md 27 "Start order row"): the arrows change nothing.
  await skillNames(page).nth(2).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(skillNames(page).nth(2)).toBeFocused();
  await expect(skillNames(page).nth(2)).not.toHaveAttribute('aria-pressed');
  await expect
    .poll(order)
    .toEqual([
      `시작 스킬 1번 ${name(9001)}`,
      `시작 스킬 2번 ${name(20001)}`,
      `시작 스킬 3번 ${name(10001)}`,
    ]);
  await expect(board(page).locator('.skill-hint')).toHaveCount(0);
  // Enter takes the focused card out; the focus goes to the one before, as none comes after.
  await page.keyboard.press('Enter');
  await expect(status(page)).toHaveText(`${name(10001)}을 시작 스킬에서 뺐습니다.`);
  await expect.poll(order).toEqual([`시작 스킬 1번 ${name(9001)}`, `시작 스킬 2번 ${name(20001)}`]);
  await expect(skillNames(page).nth(1)).toBeFocused();
  // A press takes one out too; the member stays on the board.
  await skillNames(page).first().click();
  await expect.poll(order).toEqual([`시작 스킬 1번 ${name(20001)}`]);
  await expect(page.getByRole('button', { name: `${name(9001)} 빼기` })).toBeVisible();
  await expect(page.getByRole('button', { name: '앞으로' })).toHaveCount(0);
});

test('the leaned 시작 스킬 band stays inside the column at every width, in both modes', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page);
  await openEditor(page, publicId);
  const toggle = page.getByRole('button', { name: '시작 스킬 편집 모드' });
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const pressed of ['false', 'true']) {
      if ((await toggle.getAttribute('aria-pressed')) !== pressed) await toggle.click();
      await expect(toggle).toHaveAttribute('aria-pressed', pressed);
      // The drawn (leaned) box, against the party's column and the sticky bar above it.
      const edges = await board(page).evaluate((setup) => {
        const band = setup.querySelector('.skill-band')?.getBoundingClientRect();
        const square = setup.querySelector('.skill-toggle')?.getBoundingClientRect();
        const bar = document.querySelector('.editor-bar')?.getBoundingClientRect();
        if (!band || !square || !bar) throw new Error('no band, toggle or bar');
        return {
          overColumn: band.right - setup.getBoundingClientRect().right,
          overBar: band.right - bar.right,
          intoToggle: square.right - band.left,
          scroll:
            document.documentElement.scrollWidth -
            document.documentElement.getBoundingClientRect().width,
        };
      });
      const what = `${width}px, mode ${pressed === 'true' ? 'on' : 'off'}`;
      expect.soft(edges.overColumn, `${what}: past the column`).toBeLessThanOrEqual(0.5);
      expect.soft(edges.overBar, `${what}: past the bar`).toBeLessThanOrEqual(0.5);
      expect.soft(edges.intoToggle, `${what}: onto the toggle`).toBeLessThanOrEqual(0);
      expect.soft(edges.scroll, `${what}: page overflow`).toBeLessThanOrEqual(0);
    }
  }
});

test('the leaned 시작 스킬 band of the read screen stays inside its row at both ends', async ({
  page,
}) => {
  await page.goto(readPath(READ_EDITOR_BASICS_ID));
  const band = page.locator('.party-panel:not([hidden]) .skill-band');
  await expect(band).toBeVisible();
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    // The drawn (leaned) box against its row, which spans the party's column.
    const edges = await band.evaluate((element) => {
      const drawn = element.getBoundingClientRect();
      const row = element.parentElement?.getBoundingClientRect();
      if (!row) throw new Error('no row');
      return {
        start: row.left - drawn.left,
        end: drawn.right - row.right,
        scroll:
          document.documentElement.scrollWidth -
          document.documentElement.getBoundingClientRect().width,
      };
    });
    expect.soft(edges.start, `${width}px: past the row start`).toBeLessThanOrEqual(0.5);
    expect.soft(edges.end, `${width}px: past the row end`).toBeLessThanOrEqual(0.5);
    expect.soft(edges.scroll, `${width}px: page overflow`).toBeLessThanOrEqual(0);
  }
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
    panel.getByRole('list', { name: /^시작 스킬 순서 · 5\/5$/ }).getByRole('listitem'),
  ).toHaveCount(5);
  expect(await seriousViolations(page), 'the read screen').toEqual([]);
  await shoot(page, testInfo, 'read-party');
});

// Plan 3.2c: the student add panel under the party row.
test('the add panel puts students in by keyboard, and stays under the party on a phone', async ({
  page,
  context,
}, testInfo) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, {
    document: {
      schemaVersion: 2,
      parties: [
        {
          members: [{ slot: 'special2', studentId: 20041, assist: false }],
          startSkills: [],
          startHp: { bars: 111, man: 1000 },
          steps: [],
        },
      ],
    },
  });
  await openEditor(page, publicId);

  // An empty slot by keyboard: the panel opens under the party row, the focus in its box.
  const first = board(page).getByRole('button', { name: 'EMPTY, 스트라이커 1번 빈 자리 선택' });
  await first.focus();
  await page.keyboard.press('Enter');
  const panel = addPanel(board(page));
  const box = pickerSearch(panel);
  await expect(box).toBeFocused();
  await expect(panel.locator('.add-slot .visually-hidden')).toHaveText('스트라이커 1번');
  const said = panel.getByRole('status');

  await box.fill(name(10001));
  await page.keyboard.press('Enter');
  await expect(said).toHaveText(
    `${name(10001)}을 스트라이커 1번에 편성했습니다. 다음 자리 스트라이커 2번.`,
  );
  await expect(box).toBeFocused();
  await expect(box).toHaveValue('');
  await box.fill(name(9001));
  await page.keyboard.press('Enter');
  // → with the box empty moves the target; Alt+← with words in it.
  await page.keyboard.press('ArrowRight');
  await expect(panel.locator('.add-slot .visually-hidden')).toHaveText('스트라이커 4번');
  await box.fill('폼학생');
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(panel.locator('.add-slot .visually-hidden')).toHaveText('스트라이커 3번');
  await page.keyboard.press('Shift+Enter');
  // 10004 has a form: its name in the line ends in its form number.
  await expect(said).toHaveText(
    / 스트라이커 3번에 조력자로 편성했습니다. 다음 자리 스트라이커 4번.$/,
  );
  await expect(board(page).locator('.fcard-assist')).toHaveCount(1);
  await box.fill(name(20001));
  // A special in the striker target: the list holds strikers only.
  await expect(panel.getByRole('option')).toHaveCount(0);
  await page.keyboard.press('Alt+ArrowRight');
  await expect(panel.getByRole('option').first()).toContainText(name(20001));
  await expect(board(page).locator('.fcard-empty.is-target')).toHaveCount(1);

  // From the top, so the sticky editor bar does not sit over the party row by chance of the
  // scroll (Firefox: axe target-size "partially obscured" on "× 파티 삭제").
  await page.evaluate(() => window.scrollTo(0, 0));
  expect(await seriousViolations(page), 'the open panel').toEqual([]);
  await shoot(page, testInfo, 'add-panel');
  if (SHOTS) {
    // The panel and the party row above it, up close.
    for (const dark of [false, true]) {
      await setTheme(page, dark);
      await board(page).locator('.fboard').scrollIntoViewIfNeeded();
      await page.screenshot({
        path: testInfo.outputPath(
          `${testInfo.project.name}-${dark ? 'dark' : 'light'}-add-panel-zoom-1280.png`,
        ),
        fullPage: true,
        clip: await clipOf(page, [
          '.party-panel:not([hidden]) .fboard',
          '.party-panel:not([hidden]) .add-panel',
        ]),
        animations: 'disabled',
      });
    }
    await setTheme(page, false);
  }

  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(board(page).locator('.fcard:has(.fcard-assist) .fcard-hit')).toBeFocused();

  // A phone: a bottom sheet, and the party row above it, the target in sight.
  await page.setViewportSize({ width: 390, height: 844 });
  await board(page).getByRole('button', { name: 'EMPTY, 스트라이커 4번 빈 자리 선택' }).click();
  await expect(pickerSearch(panel)).toBeFocused();
  await box.fill(name(20001));
  const sheet = await panel.boundingBox();
  const target = await board(page).locator('.fcard-empty.is-target').boundingBox();
  const row = await board(page).locator('.fboard').boundingBox();
  if (!sheet || !target || !row) throw new Error('not drawn');
  expect(sheet.y + sheet.height).toBeCloseTo(844, 0);
  expect(sheet.width).toBeCloseTo(await pageWidth(page), 0);
  expect(target.y).toBeGreaterThanOrEqual(0);
  expect(target.y + target.height).toBeLessThanOrEqual(sheet.y);
  expect(row.y).toBeGreaterThanOrEqual(0);
  expect(await seriousViolations(page), 'the open sheet').toEqual([]);
  if (SHOTS) {
    // The phone as it is seen: the sheet at the bottom, the party row above it.
    for (const dark of [false, true]) {
      await setTheme(page, dark);
      await page.screenshot({
        path: testInfo.outputPath(
          `${testInfo.project.name}-${dark ? 'dark' : 'light'}-add-sheet-390.png`,
        ),
        animations: 'disabled',
      });
    }
    await setTheme(page, false);
  }
});

/** A full party, its assist a striker with a face. */
const FULL = {
  schemaVersion: 2,
  parties: [
    {
      members: [
        { slot: 'striker1', studentId: 10001, assist: false },
        { slot: 'striker2', studentId: 9001, assist: false },
        { slot: 'striker3', studentId: 10002, assist: false },
        { slot: 'striker4', studentId: 10004, assist: true },
        { slot: 'special1', studentId: 20001, assist: false },
        { slot: 'special2', studentId: 20002, assist: false },
      ],
      startSkills: [10001, 20001],
      startHp: { bars: 111, man: 1000 },
      steps: [],
    },
  ],
};

// direction.md 47: the form plate is 24px high, about 45.6px wide with "1번" and 26px with the
// icon alone; the editor's button presses at least 44 x 44; and the real names with a form
// (호시노(무장), 슈에링(수영복)) stay on one line beside the plate, without "…", at 768 and 1280.
// Measured on the read screen's form mark, the same plate (5.8): the run's students have no linked
// form, so the editor draws no form button; one is put beside the mark to measure its press area.
test('the form plate is larger, presses at 44 x 44, and leaves the name one line', async ({
  page,
}) => {
  await page.goto(readPath(READ_EDITOR_BASICS_ID));
  const mark = page
    .locator('.party-panel:not([hidden])')
    .getByRole('list', { name: '스트라이커' })
    .locator('.form-mark')
    .first();
  await expect(mark).toBeVisible();
  for (const width of [1280, 768]) {
    await page.setViewportSize({ width, height: 900 });
    const plate = await mark.evaluate((element) => {
      const drawn = element.querySelector<HTMLElement>('.form-plate');
      if (!drawn) throw new Error('no plate');
      return { width: drawn.offsetWidth, height: drawn.offsetHeight, text: drawn.textContent };
    });
    expect(plate.text, `${width}px`).toBe('1번');
    expect(plate.height, `${width}px: plate height`).toBeCloseTo(24, 1);
    expect(plate.width, `${width}px: plate width`).toBeGreaterThanOrEqual(45);
    expect(plate.width, `${width}px: plate width`).toBeLessThanOrEqual(47);

    // The real names with a form, put in the card's label in place of the test name.
    for (const [base, variant] of [
      ['호시노', '무장'],
      ['슈에링', '수영복'],
    ]) {
      const fit = await mark.evaluate(
        (element, [name, kind]) => {
          const card = element.closest('.fcard');
          const label = card?.querySelector<HTMLElement>('.fcard-base');
          const under = card?.querySelector<HTMLElement>('.fcard-variant');
          const box = card?.querySelector('.fcard-card')?.getBoundingClientRect();
          if (!card || !label || !box) throw new Error('no card');
          label.textContent = name;
          if (under) under.textContent = kind;
          const drawn = label.getBoundingClientRect();
          const size = Number.parseFloat(getComputedStyle(label).fontSize);
          return {
            oneLine: drawn.height < size * 2,
            clipped: label.scrollWidth > label.clientWidth,
            left: box.left - drawn.left,
            right: drawn.right - box.right,
          };
        },
        [base, variant],
      );
      const what = `${width}px, ${base}(${variant})`;
      expect.soft(fit.oneLine, `${what}: one line`).toBe(true);
      expect.soft(fit.clipped, `${what}: no "…"`).toBe(false);
      expect.soft(fit.left, `${what}: past the card's left`).toBeLessThanOrEqual(0.5);
      expect.soft(fit.right, `${what}: past the card's right`).toBeLessThanOrEqual(0.5);
    }
  }

  // The editor's button with the icon alone (no form number in the data), as PartySetup and
  // FormPlate draw it.
  const alone = await mark.evaluate((element) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'form-switch';
    button.innerHTML =
      '<span class="form-plate is-icon" aria-hidden="true"><span class="form-icon"></span></span>';
    element.after(button);
    const drawn = button.querySelector<HTMLElement>('.form-plate');
    if (!drawn) throw new Error('no plate');
    const area = getComputedStyle(button, '::after');
    const box = button.getBoundingClientRect();
    const result = {
      width: drawn.offsetWidth,
      height: drawn.offsetHeight,
      pressWidth: box.width - Number.parseFloat(area.left) - Number.parseFloat(area.right),
      pressHeight: box.height - Number.parseFloat(area.top) - Number.parseFloat(area.bottom),
    };
    button.remove();
    return result;
  });
  expect(alone.height).toBeCloseTo(24, 1);
  expect(alone.width).toBeCloseTo(26, 0);
  expect(alone.pressWidth).toBeGreaterThanOrEqual(44);
  expect(alone.pressHeight).toBeGreaterThanOrEqual(44);
});

// direction.md 27: the card at 80%, the assist badge hung over its top, and the 학생 편성 panel
// that closes by itself when "되돌리기" fills the last slot.
test('the cards are at 80%, the assist badge hangs, and a full party closes the panel', async ({
  page,
  context,
}, testInfo) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, { document: FULL });
  await openEditor(page, publicId);
  await expect(addPanel(page)).toHaveCount(0);

  // 94 by 88 at 1280 (5.9rem by 5.5rem); the transform leans it, the box keeps its size.
  const size = await board(page)
    .locator('.fcard-card')
    .first()
    .evaluate((card) => [(card as HTMLElement).offsetWidth, (card as HTMLElement).offsetHeight]);
  expect(size[0]).toBeCloseTo(94.4, 0);
  expect(size[1]).toBeCloseTo(88, 0);

  // The badge pokes above the card top, and nothing on the way up to the board clips it.
  const assisted = board(page).locator('.fcard:has(.fcard-assist)');
  const badge = await assisted.locator('.fcard-assist').boundingBox();
  const card = await assisted.locator('.fcard-card').boundingBox();
  if (!badge || !card) throw new Error('not drawn');
  expect(badge.y).toBeLessThan(card.y);
  expect(badge.y).toBeGreaterThan(card.y - 4);
  const clipped = await assisted.locator('.fcard-assist').evaluate((element) => {
    const found: string[] = [];
    for (let at = element.parentElement; at && !at.matches('.party-setup'); at = at.parentElement) {
      const style = getComputedStyle(at);
      if (style.overflowX !== 'visible' || style.overflowY !== 'visible') found.push(at.className);
    }
    return found;
  });
  expect(clipped).toEqual([]);
  // The focus ring still goes round the card.
  const hit = assisted.locator('.fcard-hit');
  await hit.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(hit).toBeFocused();
  await expect(assisted.locator('.fcard-card')).toHaveCSS('outline-style', 'solid');
  if (SHOTS) {
    for (const dark of [false, true]) {
      await setTheme(page, dark);
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await board(page).locator('.fboard').scrollIntoViewIfNeeded();
        await page.screenshot({
          path: testInfo.outputPath(
            `${testInfo.project.name}-${dark ? 'dark' : 'light'}-card-assist-zoom-${width}.png`,
          ),
          fullPage: true,
          clip: await clipOf(page, ['.party-panel:not([hidden]) .fboard']),
          animations: 'disabled',
        });
      }
    }
    await setTheme(page, false);
    await page.setViewportSize({ width: 1280, height: 800 });
  }
  expect(await seriousViolations(page), 'the full party').toEqual([]);

  // Out, the panel opened on its slot, then "되돌리기": the panel closes, the focus on the card.
  await page.getByRole('button', { name: `${name(9001)} 빼기` }).click();
  await board(page).getByRole('button', { name: 'EMPTY, 스트라이커 2번 빈 자리 선택' }).click();
  await expect(addPanel(page)).toBeVisible();
  await expect(addPanel(page).locator('.add-title')).toContainText('학생 편성 · 지금 자리');
  await board(page).getByRole('button', { name: '되돌리기' }).click();
  await expect(addPanel(page)).toHaveCount(0);
  await expect(status(page)).toHaveText(`${name(9001)}을 되돌렸습니다. 여섯 자리가 다 찼습니다.`);
  await expect(page.getByRole('button', { name: `${name(9001)} 빼기` })).toBeFocused();
});

/**
 * The bar under each group's class lettering, in the page's CSS px: where its ends are against
 * the lines of the group's outer card edges (direction.md 5.8 "Group head rule length"). A card
 * leans 10° about its middle, so its left edge line runs through its slot's left side at the
 * card's middle height and leans 10°; so does the right one. The slot is used, not the card, so an
 * EMPTY cell counts as a card. offLeft and offRight are the bar's ends minus those lines at the
 * bar's middle height; corner is how far right of the first card's top left corner the bar
 * starts, and room is the space left before the next group's bar on the same line.
 */
async function groupBars(page: Page, scope: string) {
  return page.evaluate((selector) => {
    const tan = Math.tan((10 * Math.PI) / 180);
    const px = (value: string) => Number.parseFloat(value) || 0;
    const bars = [...document.querySelectorAll(`${selector} .fgroup`)]
      .filter((group) => group.getClientRects().length > 0)
      .map((group) => {
        const row = group.querySelector('.fcards') as HTMLElement;
        const box = row.getBoundingClientRect();
        const style = getComputedStyle(row);
        // The board may be zoomed: the computed lengths are before the zoom, the box after it.
        const zoom = box.width / px(style.width);
        const bar = getComputedStyle(row, '::before');
        const width = px(bar.width);
        const height = px(bar.height);
        const middleX = px(bar.left) + width / 2;
        const middleY = px(bar.top) + height / 2;
        const lean = new DOMMatrix(bar.transform);
        const at = (x: number, y: number) => ({
          x: box.left + zoom * (middleX + lean.a * x + lean.c * y + lean.e),
          y: box.top + zoom * (middleY + lean.b * x + lean.d * y + lean.f),
        });
        const left = at(-width / 2, 0);
        const right = at(width / 2, 0);
        const slots = [...row.children].map((slot) => slot.getBoundingClientRect());
        const first = slots[0];
        const last = slots[slots.length - 1];
        const card = row.querySelector('.fcard-card, .fcard-empty') as HTMLElement;
        const cardBox = card.getBoundingClientRect();
        const cardMiddle = cardBox.top + cardBox.height / 2;
        const firstCard = row.firstElementChild?.querySelector('.fcard-card');
        const firstTop = firstCard?.getBoundingClientRect();
        return {
          role: group.className,
          slots: slots.length,
          offLeft: left.x - (first.left + (cardMiddle - left.y) * tan),
          offRight: right.x - (last.right + (cardMiddle - right.y) * tan),
          corner: firstTop
            ? at(-width / 2, -height / 2).x - (firstTop.left + firstTop.height * tan)
            : null,
          gap: cardBox.top - at(0, height / 2).y,
          start: at(-width / 2, -height / 2).x,
          end: Math.max(at(width / 2, -height / 2).x, right.x),
          top: Math.round(left.y),
        };
      });
    return bars.map((bar, index) => {
      const next = bars[index + 1];
      return { ...bar, room: next && next.top === bar.top ? next.start - bar.end : null };
    });
  }, scope);
}

/**
 * The four-card row stays inside the 편성 surface's content box (direction.md 51.1), and nothing
 * scrolls sideways. Only at 320 beside a classic scrollbar, whose room the window-sized cards count,
 * may it reach into the padding, never past the surface's edge (docs PR 324). The row's own box does
 * not lean.
 */
async function expectRowInside(page: Page, where: string) {
  const row = await board(page).evaluate((setup) => {
    const rights = [...setup.querySelectorAll('.fcards')].map(
      (cards) => cards.getBoundingClientRect().right,
    );
    const box = setup.getBoundingClientRect();
    return {
      right: Math.max(...rights),
      edge: box.right,
      content:
        box.right - setup.clientLeft - Number.parseFloat(getComputedStyle(setup).paddingRight),
      narrowWithBar:
        // The root's box, not its clientWidth, which headless Chromium gives the gutter back to.
        window.innerWidth <= 320 &&
        window.innerWidth - document.documentElement.getBoundingClientRect().width > 0,
      sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });
  expect(
    row.right,
    `${where}: the card row inside the surface's ${row.narrowWithBar ? 'edge' : 'content box'}`,
  ).toBeLessThanOrEqual((row.narrowWithBar ? row.edge : row.content) + 0.5);
  expect(row.sideways, `${where}: no sideways scroll`).toBe(false);
}

async function expectBarsOnTheEdges(page: Page, scope: string, where: string) {
  const bars = await groupBars(page, scope);
  expect(bars.length, `groups in ${where}`).toBeGreaterThan(0);
  const width = await pageWidth(page);
  for (const bar of bars) {
    const name = `${where}, ${bar.role} of ${bar.slots}`;
    expect(Math.abs(bar.offLeft), `${name}: left end off the first card's edge line`).toBeLessThan(
      1,
    );
    expect(Math.abs(bar.offRight), `${name}: right end off the last card's edge line`).toBeLessThan(
      1,
    );
    // Above the cards, with a gap, so the ends sit right of the cards' top corners.
    expect(bar.gap, `${name}: gap to the cards`).toBeGreaterThan(4);
    if (bar.corner !== null) expect(bar.corner, `${name}: right of the corner`).toBeGreaterThan(0);
    if (bar.room !== null) expect(bar.room, `${name}: room to the next bar`).toBeGreaterThan(4);
    expect(bar.end, `${name}: inside the window`).toBeLessThan(width);
  }
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <=
        document.documentElement.getBoundingClientRect().width,
    ),
    `${where}: no sideways scroll`,
  ).toBe(true);
}

// direction.md 5.8 "Group head rule length": the bar spans the cards' top edge, its ends on the
// slanted outer edges of the first and last card, in the editor (an EMPTY last slot in both
// groups), on the read screen and in its popup, at both widths.
test('the group bar ends on the outer card edges, EMPTY slots counted', async ({
  page,
  context,
}) => {
  // Nine page loads: more than the usual time.
  test.slow();
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, { document: SMALL_DOCUMENT });
  for (const width of [1280, 768, 390, 360, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await openEditor(page, publicId);
    await expect(board(page).locator('.fcard-empty')).toHaveCount(3);
    await expectBarsOnTheEdges(page, '.party-panel:not([hidden]) .party-setup', `editor ${width}`);
    await expectRowInside(page, `editor ${width}`);
  }
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of [
      readPath(READ_EDITOR_BASICS_ID),
      readPath(publicId),
      `${readPath(publicId)}/popup`,
    ]) {
      await page.goto(path);
      await expect(page.locator('.party-panel:not([hidden]) .fcard-card').first()).toBeVisible();
      await expectBarsOnTheEdges(page, '.party-panel:not([hidden])', `${path} ${width}`);
    }
  }
});

/**
 * The board card's party 1 preview (direction.md 5.8, 5.9): per card, how far the bars' right ends
 * stay inside the pale plate, inside every box on the way up that clips, and clear of the like
 * mark; in the page's CSS px.
 */
async function previewRoom(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('.mine-item')].map((item) => {
      const plate = item.querySelector('.mine-party') as HTMLElement;
      const plateBox = plate.getBoundingClientRect();
      const ends = [...plate.querySelectorAll('.fcards')].map((row) => {
        const box = row.getBoundingClientRect();
        const zoom = box.width / Number.parseFloat(getComputedStyle(row).width);
        const bar = getComputedStyle(row, '::before');
        const width = Number.parseFloat(bar.width);
        const height = Number.parseFloat(bar.height);
        const lean = new DOMMatrix(bar.transform);
        const x = (dx: number, dy: number) =>
          box.left +
          zoom * (Number.parseFloat(bar.left) + width / 2 + lean.a * dx + lean.c * dy + lean.e);
        const top = box.top + zoom * Number.parseFloat(bar.top);
        return {
          right: Math.max(x(width / 2, -height / 2), x(width / 2, height / 2)),
          top,
          bottom: top + zoom * height,
        };
      });
      const right = Math.max(...ends.map((end) => end.right));
      // Every box from the plate up to the card that clips what overflows it.
      let clip = Number.POSITIVE_INFINITY;
      for (let at: Element | null = plate; at && at !== item.parentElement; at = at.parentElement) {
        const style = getComputedStyle(at);
        if (style.overflowX !== 'visible' || style.overflowY !== 'visible') {
          clip = Math.min(clip, at.getBoundingClientRect().right);
        }
      }
      const mark = (item.querySelector('.mine-likes') as HTMLElement).getBoundingClientRect();
      const touchesMark = ends.some(
        (end) => end.right > mark.left && end.top < mark.bottom && end.bottom > mark.top,
      );
      return {
        groups: ends.length,
        plate: plateBox.right - 1 - right,
        clip: clip - right,
        card: item.getBoundingClientRect().right - right,
        touchesMark,
      };
    }),
  );
}

// The same bar on the board card's party 1 preview, the list's and My tactics', at 45% and 40%: a
// full party, so the special group's bar, about 10px past its row before the zoom, is the last
// thing on the plate's right. Each face there fills its card's height too.
test('the group bar of the board card preview ends on the card edges, inside its plate', async ({
  page,
  context,
}) => {
  test.slow();
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, { document: FULL });
  const headers = { 'X-XSRF-TOKEN': await csrfToken(context, page) };
  const shared = await page.request.patch(`/api/v1/tactics/${publicId}/visibility`, {
    headers,
    data: { visibility: 'public' },
  });
  expect(shared.status(), await shared.text()).toBe(200);
  for (const [path, where] of [
    ['/tactics', 'list'],
    ['/me/tactics', 'My tactics'],
  ]) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(path);
      await expect(page.locator('.mine-item .mine-party .fcard-card')).toHaveCount(6);
      await expectBarsOnTheEdges(page, '.mine-item .mine-party', `${where} ${width}`);
      await expectPreviewFacesFill(page, `${where} ${width}`);
      const rooms = await previewRoom(page);
      expect(rooms, `${where} ${width}`).toHaveLength(1);
      for (const room of rooms) {
        expect(room.groups, `${where} ${width}: groups`).toBe(2);
        expect(room.plate, `${where} ${width}: room inside the plate`).toBeGreaterThan(0);
        expect(room.clip, `${where} ${width}: room inside what clips`).toBeGreaterThan(0);
        expect(room.card, `${where} ${width}: room inside the card`).toBeGreaterThan(0);
        expect(room.touchesMark, `${where} ${width}: the like mark`).toBe(false);
      }
    }
  }
});

// direction.md 5.8 "Narrow screens": the palette sits beside the party only while the page content
// is 49rem or more, so the sidebar's state counts. At every frame width the 편성 row stays inside
// its surface and nothing scrolls sideways.
test('the 편성 row fits beside or under the palette, the sidebar open, a rail or none', async ({
  page,
  context,
}) => {
  test.slow();
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, { document: SMALL_DOCUMENT });
  const RAIL_KEY = 'mollu-archive.nav-collapsed';
  const cases = [
    ...[768, 832, 900].map((width) => ({ width, side: 'none' as const })),
    ...[1024, 1072, 1100, 1280].map((width) => ({ width, side: 'open' as const })),
    { width: 1024, side: 'rail' as const },
    ...[320, 360, 390].map((width) => ({ width, side: 'none' as const })),
  ];
  for (const { width, side } of cases) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(
      ([key, value]) => localStorage.setItem(key, value),
      [RAIL_KEY, side === 'rail' ? 'collapsed' : 'expanded'],
    );
    await openEditor(page, publicId);
    const aside = page.locator('.site-frame > .frame-side');
    if (side === 'open') await expect(aside).not.toHaveAttribute('data-collapsed');
    if (side === 'rail') await expect(aside).toHaveAttribute('data-collapsed');
    await expect(board(page).locator('.fcard-empty')).toHaveCount(3);
    await expectRowInside(page, `editor ${width}, sidebar ${side}`);
  }
});
