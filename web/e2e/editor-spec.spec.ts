import { expect, type Page, type TestInfo, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import {
  createTactic,
  openEditor,
  openPreview,
  pageWidth,
  SMALL_DOCUMENT,
  titleBox,
} from './editor';
import { cueOf, forcedCueOf, scrollBox } from './table-cue';
import { READ_BOSS, readPath } from './tactics';
import { applyDarkTheme } from './theme-attribute';

// A member's spec, against the built JAR (plan 3.3, 3.4 and 4.1; direction.md 27): written in the
// party's "학생 상세 스펙" table, "퍼펙트 적용" included, saved, and shown in the preview window and on
// the read screen. All three browsers.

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

const table = (page: Page) => page.getByRole('group', { name: '학생 상세 스펙' });
const perfect = (page: Page, who: string) =>
  table(page).getByRole('switch', { name: `${who} 퍼펙트 적용` });
const cell = (page: Page, name: string) => table(page).getByRole('textbox', { name });
/** The star cell on a wide screen: 1성–5성 over 전무 1–4 (direction.md 27 "성급 star picker"). */
const star = (page: Page, who: string) =>
  table(page).getByRole('radiogroup', { name: `${who} 성급` });
const starRadio = (page: Page, who: string, name: string) =>
  star(page, who).getByRole('radio', { name, exact: true });
/** The star the cell holds, by its radio's name; none checked when empty. */
async function expectStar(page: Page, who: string, name: string | null) {
  const checked = star(page, who).getByRole('radio', { checked: true });
  if (name === null) await expect(checked).toHaveCount(0);
  else await expect(checked).toHaveAccessibleName(name);
}
/** The star cell on a phone: a chip named for the student and the value. */
const starChip = (page: Page, who: string) =>
  table(page).getByRole('button', { name: new RegExp(`^${who} 성급`) });
const save = (page: Page) => page.getByRole('button', { name: '저장', exact: true });

/** The stars of the party shown's cards, as each card says them. */
const chipLines = (page: Page) =>
  page.locator('.party-panel:not([hidden]) .fcard-label > .visually-hidden');
const tableRows = (page: Page) => page.locator('.party-panel:not([hidden]) .spec-table tbody tr');

async function open(page: Page, context: Parameters<typeof createTactic>[0]) {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const publicId = await createTactic(context, page, { document: SMALL_DOCUMENT });
  await openEditor(page, publicId);
  return publicId;
}

test('퍼펙트 적용 fills and shuts a row, is saved, and is shown in the preview and on the read screen', async ({
  page,
  context,
}, testInfo) => {
  const publicId = await open(page, context);
  const preview = await openPreview(page);
  await expect(preview.getByRole('tabpanel')).toContainText('학생10001');
  await expect(preview.getByText('학생 상세 스펙')).toHaveCount(0);

  await expect(table(page).getByRole('rowheader')).toHaveCount(3);
  await expect(perfect(page, '학생10001')).toHaveAttribute('aria-checked', 'false');
  await perfect(page, '학생10001').click();
  await expect(perfect(page, '학생10001')).toHaveAttribute('aria-checked', 'true');
  await expect(perfect(page, '학생10001')).toHaveText('ON');
  await expectStar(page, '학생10001', '전무 4');
  await expect(star(page, '학생10001')).toHaveAttribute('aria-disabled', 'true');
  await expect(star(page, '학생10001')).toHaveAccessibleDescription(
    '퍼펙트 적용 중입니다. 끄면 수정할 수 있습니다.',
  );
  // The shut star cell takes the focus but does not change: a press and the keys that pick or
  // empty do nothing in each engine.
  const shutStar = starRadio(page, '학생10001', '3성');
  // force: Playwright counts an aria-disabled control as off and would not press it.
  await shutStar.click({ force: true });
  await shutStar.focus();
  for (const key of ['ArrowLeft', 'Space', 'Enter', 'Home', 'Delete', 'Backspace']) {
    await page.keyboard.press(key);
  }
  await expectStar(page, '학생10001', '전무 4');
  await expect(shutStar).toBeFocused();
  if (process.env.MOLLU_SCREENSHOTS) {
    // The shut row and the 시작 체력 fields, for the review by eye.
    const growth = page.locator('.party-panel:not([hidden]) .growth');
    const hpField = page.locator(
      '.party-panel:not([hidden]) .fixed-divider:not(.clear-time-divider)',
    );
    await page.getByLabel('줄', { exact: true }).fill('111');
    await page.getByLabel('만', { exact: true }).fill('1000');
    await shutStar.focus();
    for (const dark of [false, true]) {
      await page.evaluate((on) => {
        if (on) document.documentElement.setAttribute('data-theme', 'dark');
        else document.documentElement.removeAttribute('data-theme');
      }, dark);
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 900 });
        const name = `${testInfo.project.name}-${dark ? 'dark' : 'light'}`;
        await growth.screenshot({ path: testInfo.outputPath(`${name}-growth-shut-${width}.png`) });
        await hpField.screenshot({ path: testInfo.outputPath(`${name}-start-hp-${width}.png`) });
      }
    }
    await page.evaluate(() => document.documentElement.removeAttribute('data-theme'));
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.getByLabel('줄', { exact: true }).fill('');
    await page.getByLabel('만', { exact: true }).fill('');
  }
  await expect(cell(page, '학생10001 레벨 1~90')).toHaveValue('90');
  await expect(cell(page, '학생10001 레벨 1~90')).toHaveAttribute('aria-disabled', 'true');
  await expect(cell(page, '학생10001 애용품 티어 1~2')).toHaveValue('2');
  // The bond and the potential are left to type.
  await cell(page, '학생10001 인연 랭크 1~100').fill('50');
  await cell(page, '학생10001 능력 개방 치유력 0~25').fill('0');

  // A value out of range says why at its cell, and "수정할 곳" goes back to it.
  const hp = cell(page, '학생10001 능력 개방 체력 0~25');
  await hp.fill('26');
  await expect(hp).toHaveAttribute('aria-invalid', 'true');
  await expect(hp).toHaveAccessibleDescription(/25까지입니다/);
  await page.getByRole('button', { name: '수정할 곳 1곳' }).click();
  await expect(hp).toBeFocused();
  await hp.fill('');
  await expect(page.locator('.editor-state .problems')).toHaveCount(0);

  // The preview draws the edits before the save.
  await expect(preview.locator('.fcard-label > .visually-hidden')).toHaveText([', 5성, 전무 4성']);
  await preview.locator('.spec-details > summary').click();
  await expect(preview.locator('.spec-table tbody tr').first()).toContainText('Lv60');
  await preview.close();

  await save(page).click();
  await expect(page.locator('.toasts').getByText('저장했습니다.', { exact: true })).toBeVisible();

  // The editor opens with what was saved.
  await page.reload();
  await expect(titleBox(page)).toBeVisible();
  await expectStar(page, '학생10001', '전무 4');
  await expect(cell(page, '학생10001 장비 3칸 티어 1~10')).toHaveValue('10');
  await expect(cell(page, '학생10001 능력 개방 치유력 0~25')).toHaveValue('0');
  await expect(perfect(page, '학생10001')).toHaveAttribute('aria-checked', 'true');
  await expect(cell(page, '학생10001 EX 스킬 1~5')).toHaveAttribute('aria-disabled', 'true');

  await page.goto(readPath(publicId));
  await expect(chipLines(page)).toHaveText([', 5성, 전무 4성']);
  const details = page.locator('.party-panel:not([hidden]) .spec-details');
  await expect(details).not.toHaveAttribute('open');
  await details.getByText('학생 상세 스펙').click();
  await expect(details.locator('thead th')).toHaveText([
    '학생',
    'Lv',
    '성급',
    '전무 레벨',
    '스킬 EX/기본/강화/서브',
    '장비',
    '애용품',
    '인연',
    '능력 개방 체력/공격/치유',
  ]);
  await expect(tableRows(page)).toHaveCount(3);
  // 퍼펙트 적용 is the tag "퍼펙트" after the name (direction.md 27).
  await expect(tableRows(page).first().locator('th .plate-tag')).toHaveText('퍼펙트');
  await expect(tableRows(page).nth(1).locator('.plate-tag')).toHaveCount(0);
  if (testInfo.project.name === 'chromium') {
    const shoot = shooter(page, testInfo);
    for (const theme of ['light', 'dark']) {
      await page.evaluate((dark) => {
        if (dark) document.documentElement.setAttribute('data-theme', 'dark');
        else document.documentElement.removeAttribute('data-theme');
      }, theme === 'dark');
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 900 });
        await details.scrollIntoViewIfNeeded();
        await shoot(`read-spec-${theme}-${width}`);
      }
    }
  }
  await expect(tableRows(page).first().locator('td')).toHaveText([
    '90',
    /5성, 전무 4성$/,
    'Lv60',
    '5/10/10/10',
    'T10 T10 T10',
    '2단계',
    '50',
    '—/—/0',
  ]);
});

// The star cell (direction.md 27 "성급 star picker"): stars to press, no slot for none. All three
// browsers.
test('the star cell takes a press, a 전무 star at any star, a press again or Delete to empty, and the keys', async ({
  page,
  context,
}) => {
  await open(page, context);
  const who = '학생10001';
  const weaponLevel = cell(page, `${who} 전무 레벨 1~60`);
  await expectStar(page, who, null);
  // No value: Tab from the switch lands on 1성.
  await perfect(page, who).focus();
  await page.keyboard.press('Tab');
  await expect(starRadio(page, who, '1성')).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expectStar(page, who, '3성');
  await expect(starRadio(page, who, '3성')).toBeFocused();
  await expect(weaponLevel).toHaveAttribute('aria-disabled', 'true');

  // The hover lights up to the pointer at half, and nothing changes until the press.
  await starRadio(page, who, '전무 2').hover();
  await expect(star(page, who).locator('.is-preview')).toHaveCount(4);
  await expectStar(page, who, '3성');
  // 전무 2 on a 3성 row is 5성 and 전무 2, and opens the cells that need 5성.
  await starRadio(page, who, '전무 2').click();
  await expectStar(page, who, '전무 2');
  await expect(star(page, who).locator('.is-on')).toHaveCount(7);
  await expect(weaponLevel).not.toHaveAttribute('aria-disabled');
  // Pressed again, the lit last star empties the cell.
  await starRadio(page, who, '전무 2').click();
  await expectStar(page, who, null);
  await expect(star(page, who).locator('.is-on')).toHaveCount(0);

  // End, Home, and Delete and Backspace, the focus staying on its star.
  await starRadio(page, who, '4성').click();
  await starRadio(page, who, '4성').focus();
  await page.keyboard.press('End');
  await expectStar(page, who, '전무 4');
  await expect(starRadio(page, who, '전무 4')).toBeFocused();
  await page.keyboard.press('Home');
  await expectStar(page, who, '1성');
  await page.keyboard.press('Delete');
  await expectStar(page, who, null);
  await expect(starRadio(page, who, '1성')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expectStar(page, who, '전무 4');
  await page.keyboard.press('Backspace');
  await expectStar(page, who, null);
  await expect(starRadio(page, who, '전무 4')).toBeFocused();
  // One tab stop: out and back in lands on 1성 again.
  await page.keyboard.press('Shift+Tab');
  await expect(perfect(page, who)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(starRadio(page, who, '1성')).toBeFocused();

  await starRadio(page, who, '전무 3').click();
  await save(page).click();
  await expect(page.locator('.toasts').getByText('저장했습니다.', { exact: true })).toBeVisible();
  await page.reload();
  await expect(titleBox(page)).toBeVisible();
  await expectStar(page, who, '전무 3');
});

test('on a phone the star cell is a chip that opens the same stars in a popover', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, context);
  const who = '학생10001';
  await expect(star(page, who)).toHaveCount(0);
  const chip = starChip(page, who);
  // The digits drawn on it; its name is hidden text beside them.
  const drawn = chip.locator('.star-chip-value, .star-chip-none');
  await expect(drawn).toHaveText('–');
  await expect(chip).toHaveAccessibleName(`${who} 성급`);
  await chip.scrollIntoViewIfNeeded();

  await chip.click();
  const pop = page.locator('.star-pop:popover-open');
  await expect(pop).toBeVisible();
  const group = pop.getByRole('radiogroup', { name: `${who} 성급` });
  const radio = (name: string) => group.getByRole('radio', { name, exact: true });
  await expect(group.getByRole('radio')).toHaveCount(9);
  await expect(radio('1성')).toBeFocused();
  // Under the chip, inside the screen, out of the table scroller's clip.
  const chipBox = await chip.boundingBox();
  const popBox = await pop.boundingBox();
  if (!chipBox || !popBox) throw new Error('no chip or popover');
  expect(popBox.x).toBeGreaterThanOrEqual(0);
  expect(popBox.x + popBox.width).toBeLessThanOrEqual(await pageWidth(page));
  expect(popBox.y).toBeGreaterThanOrEqual(chipBox.y + chipBox.height);

  await radio('전무 2').click();
  await expect(pop).toHaveCount(0);
  await expect(chip).toHaveAccessibleName(`${who} 성급 5성, 전무 2`);
  await expect(drawn).toHaveText('52');
  await expect(chip).toBeFocused();

  // The keys: open, the arrows pick and keep it open, Escape closes it back to the chip.
  await page.keyboard.press('Enter');
  await expect(pop).toBeVisible();
  await expect(radio('전무 2')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(pop).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(pop).toHaveCount(0);
  await expect(chip).toHaveAccessibleName(`${who} 성급 5성, 전무 1`);
  await expect(chip).toBeFocused();

  // A press outside closes it; pressed again, the lit last star empties.
  await chip.click();
  await expect(pop).toBeVisible();
  await page.locator('.party-panel:not([hidden]) .growth-hint').click();
  await expect(pop).toHaveCount(0);
  await chip.click();
  await radio('전무 1').click();
  await expect(drawn).toHaveText('–');

  // 퍼펙트 적용 shuts the chip: it shows 5 and 4 and opens nothing.
  await perfect(page, who).click();
  await expect(chip).toHaveAttribute('aria-disabled', 'true');
  await expect(chip).toHaveAccessibleName(`${who} 성급 5성, 전무 4`);
  await expect(chip).not.toHaveAttribute('aria-controls');
  await chip.click({ force: true });
  await expect(page.locator('.star-pop:popover-open')).toHaveCount(0);
});

// The student and 퍼펙트 적용 columns are sticky, so the scroller has a scroll padding of their
// width: a cell the focus goes to stops right of them instead of under them.
test('a focused cell or star stops right of the sticky columns', async ({ page, context }) => {
  test.setTimeout(90_000);
  await open(page, context);
  const who = '학생10001';
  const box = page.locator('.party-panel:not([hidden]) .growth-scroll');
  const pushRight = () =>
    box.evaluate((element) => {
      element.scrollLeft = element.scrollWidth;
    });
  const clear = async (what: string) => {
    // WebKit scrolls after the key, and the table answers that scroll.
    await page.waitForTimeout(150);
    const [sticky, focused, under] = await page.evaluate(() => {
      const cell = document.activeElement as HTMLElement;
      const scroller = cell.closest('.growth-scroll') as HTMLElement;
      const columns = scroller.querySelector('tbody .growth-perfect-cell') as HTMLElement;
      const more = scroller.scrollWidth - scroller.clientWidth - scroller.scrollLeft > 1;
      // How far a number cell goes past the end of the box.
      const end = scroller.getBoundingClientRect().right;
      return [
        columns.getBoundingClientRect().right,
        cell.getBoundingClientRect().left,
        more && cell.matches('.growth-input') ? cell.getBoundingClientRect().right - end : 0,
      ];
    });
    expect(under, `${what}: past the box's end`).toBeLessThanOrEqual(0);
    expect(
      focused,
      `${what}: left edge against the sticky columns' right edge`,
    ).toBeGreaterThanOrEqual(sticky);
  };

  // Wide: the star radios, by Tab and by the arrows.
  await page.setViewportSize({ width: 700, height: 900 });
  await expect.poll(() => box.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeGreaterThan(200);
  await pushRight();
  await perfect(page, who).focus();
  await page.keyboard.press('Tab');
  await expect(starRadio(page, who, '1성')).toBeFocused();
  await clear('700, Tab to 1성');
  await pushRight();
  await page.keyboard.press('ArrowRight');
  await expect(starRadio(page, who, '2성')).toBeFocused();
  await clear('700, arrow to 2성');

  // A phone: the chip and the number cells, by Tab and Shift+Tab. Where the room right of the
  // columns is narrower than the chip, its start edge still stops at them; the screen cuts its tail.
  for (const width of [390, 375, 360, 320]) {
    await page.setViewportSize({ width, height: 844 });
    // The cell turns into the chip on the media query's change event, which WebKit can send after
    // the resize has returned: a Tab before it lands on a radio that the swap then takes away.
    await expect(starChip(page, who)).toBeVisible();
    await pushRight();
    await perfect(page, who).focus();
    await page.keyboard.press('Tab');
    await expect(starChip(page, who)).toBeFocused();
    await clear(`${width}, Tab to the chip`);
    await page.keyboard.press('Tab');
    const level = cell(page, `${who} 레벨 1~90`);
    await expect(level).toBeFocused();
    await clear(`${width}, Tab to Lv`);
    await page.keyboard.press('Tab');
    await pushRight();
    await page.keyboard.press('Shift+Tab');
    await expect(level).toBeFocused();
    await clear(`${width}, Shift+Tab to Lv`);
    await pushRight();
    await page.keyboard.press('Shift+Tab');
    await expect(starChip(page, who)).toBeFocused();
    await clear(`${width}, Shift+Tab to the chip`);
  }
});

// direction.md 51.1 (docs PR 329): on a phone the 학생 상세 스펙 fold and its table both reach the
// 편성 surface's inner edges, one full-width band whose hairlines end where the table does.
test('on a phone the fold and its table bleed to the inner edges of the 편성 surface together', async ({
  page,
  context,
}) => {
  await open(page, context);
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const scroller = page.locator('.party-panel:not([hidden]) .growth-scroll');
    await expect(scroller).toBeVisible();
    const edges = await scroller.evaluate((element) => {
      const fold = element.closest('.growth')?.getBoundingClientRect();
      const surface = element.closest('.party-setup');
      const outer = surface?.getBoundingClientRect();
      const left = (outer?.left ?? Number.NaN) + (surface?.clientLeft ?? Number.NaN);
      const right = left + (surface?.clientWidth ?? Number.NaN);
      const table = element.getBoundingClientRect();
      return {
        fold: [fold?.left, fold?.right],
        table: [table.left, table.right],
        surface: [left, right],
        sideways:
          document.documentElement.scrollWidth -
          document.documentElement.getBoundingClientRect().width,
      };
    });
    for (const [name, [left, right]] of [
      ['fold', edges.fold],
      ['table', edges.table],
    ] as const) {
      expect(
        Math.abs((left ?? Number.NaN) - edges.surface[0]),
        `${width}: ${name} left`,
      ).toBeLessThanOrEqual(0.5);
      expect(
        Math.abs((right ?? Number.NaN) - edges.surface[1]),
        `${width}: ${name} right`,
      ).toBeLessThanOrEqual(0.5);
    }
    expect(edges.sideways, `${width}: no sideways scroll`).toBeLessThanOrEqual(0);
  }
});

test('the table scrolls alone on a phone, the student and 퍼펙트 적용 columns staying', async ({
  page,
  context,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, context);
  const box = page.locator('.party-panel:not([hidden]) .growth-scroll');
  await expect(box).toBeVisible();
  const spare = () => box.evaluate((element) => element.scrollWidth - element.clientWidth);
  await expect.poll(spare).toBeGreaterThan(0);
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.getBoundingClientRect().width,
    ),
  ).toBeLessThanOrEqual(0);
  const head = box.getByRole('rowheader').first();
  const toggle = perfect(page, '학생10001');
  const level = cell(page, '학생10001 레벨 1~90');
  const shoot = shooter(page, testInfo);
  await shoot('growth-390');
  const before = [await head.boundingBox(), await toggle.boundingBox(), await level.boundingBox()];
  await box.evaluate((element) => {
    element.scrollLeft = 400;
  });
  await expect.poll(() => box.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  const after = [await head.boundingBox(), await toggle.boundingBox(), await level.boundingBox()];
  // Both fixed columns stay; the cells behind them move.
  expect(after[0]?.x).toBe(before[0]?.x);
  expect(after[1]?.x).toBe(before[1]?.x);
  expect(after[2]?.x).toBeLessThan(before[2]?.x ?? 0);
  // The switch is never under the student column.
  expect((after[1]?.x ?? 0) >= (after[0]?.x ?? 0) + (after[0]?.width ?? 0)).toBe(true);
  await shoot('growth-390-scrolled');
});

/** For the review by eye (MOLLU_SCREENSHOTS=1, as e2e/screens.spec.ts). */
function shooter(page: Page, testInfo: TestInfo) {
  return async (name: string) => {
    if (!process.env.MOLLU_SCREENSHOTS) return;
    await page.screenshot({ path: testInfo.outputPath(`${testInfo.project.name}-${name}.png`) });
  };
}

const run = (display: string, startsAt: string, endsAt: string) => ({ display, startsAt, endsAt });

/** Seasons of the read boss, served in place of the server's (which has none for it). */
const SEASONS = [
  {
    id: 990083,
    global: run('83', '2026-06-29T15:00:00Z', '2026-07-07T10:59:00Z'),
    jp: run('86', '2026-03-01T02:00:00Z', '2026-03-08T10:59:00Z'),
  },
  {
    id: 990064,
    global: run('64', '2024-12-31T02:00:00Z', '2025-01-07T10:59:00Z'),
    jp: run('67', '2024-09-01T02:00:00Z', '2024-09-08T10:59:00Z'),
  },
  {
    id: 990039,
    global: run('39', '2023-05-01T02:00:00Z', '2023-05-08T10:59:00Z'),
    jp: run('39', '2022-05-01T02:00:00Z', '2022-05-08T10:59:00Z'),
  },
].map((season) => ({
  ...season,
  bossKey: READ_BOSS.key,
  content: 'total_assault',
  terrain: READ_BOSS.terrain,
  armorTypes: [],
}));

for (const theme of ['light', 'dark'] as const) {
  test(`the table folds, 시작 체력 heads the steps, and the season picker picks (${theme})`, async ({
    page,
    context,
  }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium', 'one browser for the looks');
    if (theme === 'dark') await applyDarkTheme(page);
    await page.route('**/api/v1/seasons**', (route) =>
      route.fulfill({ json: { seasons: SEASONS } }),
    );
    await open(page, context);
    const shoot = shooter(page, testInfo);
    const growth = page.locator('.party-panel:not([hidden]) .growth');

    for (const width of [1280, 1024, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      const at = `${theme}-${width}`;

      // One row on, the others off.
      if ((await perfect(page, '학생10001').getAttribute('aria-checked')) === 'false') {
        await perfect(page, '학생10001').click();
      }
      await growth.scrollIntoViewIfNeeded();
      await shoot(`spec-open-${at}`);
      await page.locator('.party-panel:not([hidden]) .growth-scroll').evaluate((element) => {
        element.scrollLeft = element.scrollWidth;
      });
      await shoot(`spec-right-${at}`);

      // 시작 체력 is the steps' locked first divider, "[ ] 줄 / [ ] 만", its lock in the drag
      // handles' column (H3, Q20 가).
      const steps = page.locator('.party-panel:not([hidden]) .steps-scroll');
      const hp = steps.getByRole('group', { name: '시작 체력' });
      const hpBox = await hp.boundingBox();
      const empty = await steps.locator('.party-empty').boundingBox();
      expect((hpBox?.y ?? 0) + (hpBox?.height ?? 0)).toBeLessThanOrEqual(empty?.y ?? 0);
      await expect(hp.getByRole('textbox', { name: '줄' })).toBeVisible();
      await expect(hp.getByRole('textbox', { name: '만' })).toBeVisible();
      await hp.scrollIntoViewIfNeeded();
      await shoot(`start-hp-${at}`);

      // The function guides sit together above the table, the 퍼펙트 line first (direction.md
      // 29.4), and nothing is written under it.
      const hintBox = await growth.locator('.growth-hint').boundingBox();
      const noteBox = await growth.locator('.growth-note').boundingBox();
      const scrollBox = await growth.locator('.growth-scroll').boundingBox();
      expect((hintBox?.y ?? 0) + (hintBox?.height ?? 0)).toBeLessThanOrEqual(noteBox?.y ?? 0);
      expect((noteBox?.y ?? 0) + (noteBox?.height ?? 0)).toBeLessThanOrEqual(scrollBox?.y ?? 0);
      await expect(growth.locator('.growth-status')).toHaveCount(0);

      // Folded, only the summary stays, its chevron turned; open again (direction.md 32.8 Q19,
      // 29.2). The summary keeps its place in the section's box.
      const summary = growth.locator('summary');
      await expect(summary).toHaveClass('fold-summary');
      const fromBox = async () => {
        const [box, top] = [await growth.boundingBox(), await summary.boundingBox()];
        return { x: (top?.x ?? 0) - (box?.x ?? 0), y: (top?.y ?? 0) - (box?.y ?? 0) };
      };
      const openPlace = await fromBox();
      await summary.click();
      await expect(table(page)).toBeHidden();
      await expect(summary).toBeVisible();
      expect(await fromBox()).toEqual(openPlace);
      await growth.scrollIntoViewIfNeeded();
      await shoot(`spec-folded-${at}`);
      await summary.click();
      await expect(table(page)).toBeVisible();
      expect(await fromBox()).toEqual(openPlace);
    }

    // The season picker (direction.md 27), in the boss picker's language.
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 1000 });
      const at = `${theme}-${width}`;
      const cover = page.locator('details.cover');
      if ((await cover.getAttribute('open')) === null) await cover.locator('summary').click();
      const box = cover.getByRole('combobox', { name: '시즌' });
      await box.scrollIntoViewIfNeeded();
      if (width === 1280) {
        // The box fills its cell, as wide as its row neighbour 점수 (direction.md 29.2): its
        // plate, as the input sits inside the plate's slant.
        const neighbour = cover
          .locator('.field', { has: page.getByLabel('점수', { exact: true }) })
          .locator('.ig-field');
        expect((await box.boundingBox())?.width).toBeCloseTo(
          (await neighbour.boundingBox())?.width ?? 0,
          0,
        );
        await expect(box).toHaveText('선택 안 함');
      }
      await box.click();
      const list = cover.getByRole('listbox', { name: '시즌' });
      await expect(list).toBeVisible();
      await expect(list.getByRole('option')).toHaveText([
        '선택 안 함',
        /^S83 시험 보스 일본 S86 · 2026.06.30 ~ 07.07$/,
        /^S64/,
        /^S39/,
      ]);
      await shoot(`season-open-${at}`);
      // Keys: to S83 and pick it.
      await box.press('Home');
      await box.press('ArrowDown');
      await box.press('Enter');
      await expect(list).toBeHidden();
      await expect(box.locator('.season-number')).toHaveText('S83');
      await expect(box.locator('.boss-row-tags')).toHaveText('일본 S86 · 2026.06.30 ~ 07.07');
      await shoot(`season-closed-${at}`);
      // The same number in both: only the days.
      await box.click();
      await list.getByRole('option', { name: /^S39/ }).click();
      await expect(box.locator('.boss-row-tags')).toHaveText('2023.05.01 ~ 05.08');
      // And none again with the keys, the pointer away from where the list opens.
      await page.mouse.move(0, 0);
      await box.press('Home');
      await box.press('Enter');
      await expect(box).toHaveText('선택 안 함');
    }
  });
}

test('an emptied equipment slot takes those behind it when it is left', async ({
  page,
  context,
}) => {
  await open(page, context);
  const one = cell(page, '학생10001 장비 1칸 티어 1~10');
  const two = cell(page, '학생10001 장비 2칸 티어 1~10');
  await expect(two).toHaveAccessibleDescription('1칸을 먼저 입력하세요.');
  await one.fill('9');
  await two.fill('8');

  // Typed over: emptied for a moment, and the second slot stays.
  await one.press('ControlOrMeta+a');
  await one.press('Backspace');
  await expect(one).toHaveValue('');
  await expect(two).toHaveValue('8');
  await one.pressSequentially('10');
  await expect(two).toHaveValue('8');
  await expect(two).not.toHaveAttribute('aria-disabled');

  await one.fill('');
  await one.press('Tab');
  await expect(two).toHaveValue('');
  await expect(two).toHaveAttribute('aria-disabled', 'true');
  // Nothing is written under the table after the action (direction.md 29.4).
  await expect(page.getByText('학생10001: 2칸도 비웠습니다.')).toHaveCount(0);
});

test('an empty cell drops its "–" while it has the focus and shows it again when left empty', async ({
  page,
  context,
}) => {
  await open(page, context);
  // The "–" is the placeholder, drawn in --ink-muted; with the focus only its color goes.
  const dash = (field: ReturnType<typeof cell>) =>
    field.evaluate((input) => getComputedStyle(input, '::placeholder').color);
  const level = table(page).getByRole('textbox', { name: /^학생10001 레벨 / });
  await expect(level).toHaveValue('');
  await expect(level).toHaveAttribute('placeholder', '–');
  const shown = await dash(level);
  expect(shown).not.toBe('rgba(0, 0, 0, 0)');

  await level.focus();
  await expect.poll(() => dash(level)).toBe('rgba(0, 0, 0, 0)');
  // Still a placeholder, so the empty cell is still an empty cell to assistive tech.
  await expect(level).toHaveAttribute('placeholder', '–');

  // Typing and clearing work as before.
  await level.pressSequentially('70');
  await expect(level).toHaveValue('70');
  await level.press('ControlOrMeta+a');
  await level.press('Backspace');
  await expect(level).toHaveValue('');
  await level.press('Tab');
  await expect(level).not.toBeFocused();
  await expect.poll(() => dash(level)).toBe(shown);

  // An off cell takes no typing, so it keeps its "–" under the focus.
  const off = cell(page, '학생10001 장비 2칸 티어 1~10');
  await expect(off).toHaveAttribute('aria-disabled', 'true');
  await off.focus();
  await expect(off).toBeFocused();
  expect(await dash(off)).not.toBe('rgba(0, 0, 0, 0)');
});

// A party's fold follows the party, not its place: through a removal, its undo and its redo.
test('each party keeps its folded table through a removal, its undo and its redo', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const [party] = SMALL_DOCUMENT.parties;
  // A student stands in one party only (the server refuses it twice), so 나 has its own three.
  const second = [10002, 10003, 20002];
  const parties = [
    { ...party, name: '가' },
    {
      ...party,
      name: '나',
      members: party.members.map((member, at) => ({ ...member, studentId: second[at] })),
      startSkills: [10002],
    },
  ];
  const publicId = await createTactic(context, page, {
    document: { ...SMALL_DOCUMENT, parties },
  });
  await openEditor(page, publicId);
  const tabs = page.locator('.party-tab');
  // By the keys: on a fine pointer the header has no undo buttons (direction.md 57.2).
  const history = (name: '실행 취소' | '다시 실행') =>
    page.keyboard.press(name === '실행 취소' ? 'Control+z' : 'Control+Shift+z');

  await page.locator('.party-panel:not([hidden]) .growth > summary').click();
  await expect(table(page)).toBeHidden();
  await page.getByRole('button', { name: '1파티 삭제' }).click();
  await page
    .getByRole('dialog', { name: '파티 삭제' })
    .getByRole('button', { name: '파티 삭제' })
    .click();
  await expect(tabs).toHaveText(['나']);
  await expect(table(page)).toBeVisible();

  await history('실행 취소');
  await expect(tabs).toHaveText(['가', '나']);
  await expect(tabs.first()).toHaveAttribute('aria-selected', 'true');
  await expect(table(page)).toBeHidden();
  await tabs.nth(1).click();
  await expect(table(page)).toBeVisible();

  await history('다시 실행');
  await expect(tabs).toHaveText(['나']);
  await expect(table(page)).toBeVisible();
  await history('실행 취소');
  await tabs.first().click();
  await expect(table(page)).toBeHidden();
});

const PERFECT_END = 'thead .growth-perfect-cell';

test('the table shows its hidden columns, the start shade after 퍼펙트 적용', async ({
  page,
  context,
}) => {
  await open(page, context);
  const box = page.locator('.party-panel:not([hidden]) .growth-scroll');
  for (const [width, corner] of [
    [1280, '8px'],
    [768, '8px'],
    [390, '0px'],
    [320, '0px'],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    const end = ['16px', '2px', corner];
    await scrollBox(box, 'start');
    await expect
      .poll(() => cueOf(box, PERFECT_END), `at the start, ${width}`)
      .toEqual({ start: null, end, line: true });
    await scrollBox(box, 'middle');
    await expect
      .poll(() => cueOf(box, PERFECT_END), `in the middle, ${width}`)
      .toEqual({ start: 2, end, line: true });
    await scrollBox(box, 'end');
    await expect
      .poll(() => cueOf(box, PERFECT_END), `at the end, ${width}`)
      .toEqual({ start: 2, end: null, line: true });
  }

  // Folded while the window changes, it is measured again as it opens: the columns are wider.
  const summary = page.locator('.party-panel:not([hidden]) .growth > summary');
  await summary.click();
  await expect(box).toBeHidden();
  await page.setViewportSize({ width: 1280, height: 900 });
  await summary.click();
  await expect(box).toBeVisible();
  await scrollBox(box, 'middle');
  await expect
    .poll(() => cueOf(box, PERFECT_END), 'opened again')
    .toEqual({ start: 2, end: ['16px', '2px', '8px'], line: true });

  // Forced colors drop the shades and the shadow line: a real line stands at each side.
  await page.emulateMedia({ forcedColors: 'active' });
  await expect
    .poll(() => forcedCueOf(box, PERFECT_END), 'forced colors')
    .toEqual({ start: ['2px', 0, 'none'], end: ['2px', 'none'] });
});

test('the read table shows its hidden columns beside the fixed names', async ({
  page,
  context,
}) => {
  await signUp(page, MEMBER_SUBJECT, '작성자');
  const [party] = SMALL_DOCUMENT.parties;
  const publicId = await createTactic(context, page, {
    document: {
      ...SMALL_DOCUMENT,
      parties: [
        {
          ...party,
          members: party.members.map((member) => ({ ...member, spec: { level: 90, star: 4 } })),
        },
      ],
    },
  });
  const shown = async (where: Page, name: string) => {
    const details = where.locator('.party-panel:not([hidden]) .spec-details');
    const box = details.locator('.spec-table-wrap');
    const cue = () => cueOf(box, 'thead th');
    const end = ['16px', '2px', '0px'];
    await details.locator('summary').click();
    for (const width of [390, 320]) {
      await where.setViewportSize({ width, height: 844 });
      await scrollBox(box, 'start');
      await expect
        .poll(cue, `${name}, at the start, ${width}`)
        .toEqual({ start: null, end, line: true });
      await scrollBox(box, 'middle');
      await expect
        .poll(cue, `${name}, in the middle, ${width}`)
        .toEqual({ start: 2, end, line: true });
      await scrollBox(box, 'end');
      await expect
        .poll(cue, `${name}, at the end, ${width}`)
        .toEqual({ start: 2, end: null, line: true });
      // Each name is whole at the box's start.
      const names = await box.evaluate((element) => {
        const left = element.getBoundingClientRect().left;
        return [...element.querySelectorAll('tr > :first-child')].map(
          (each) => Math.round(each.getBoundingClientRect().left - left) === 0,
        );
      });
      expect(names, `${name}, the names at ${width}`).toEqual([true, true, true, true]);
    }
    // The stars go under the names, their digits too.
    const over = await box.evaluate((element) => {
      const names = element.querySelector('thead th') as HTMLElement;
      return [...element.querySelectorAll('.spec-star')].map((each) => {
        each.scrollIntoView({ block: 'center', inline: 'nearest' });
        element.scrollLeft +=
          each.getBoundingClientRect().left - names.getBoundingClientRect().left - 16;
        const { left, top, width, height } = each.getBoundingClientRect();
        const seen = document.elementFromPoint(left + width / 2, top + height / 2);
        return seen?.closest('th') ? 'name' : seen?.className;
      });
    });
    expect(over, `${name}, over the stars`).toEqual(['name', 'name', 'name']);
    await scrollBox(box, 'middle');
    await where.emulateMedia({ forcedColors: 'active' });
    await expect
      .poll(() => forcedCueOf(box, 'thead th'), `${name}, forced colors`)
      .toEqual({ start: ['2px', 0, 'none'], end: ['2px', 'none'] });
    await where.emulateMedia({ forcedColors: null });
    // It fits: no cue, and no line beside the names.
    await details.locator('summary').click();
    await where.setViewportSize({ width: 1280, height: 900 });
    await details.locator('summary').click();
    await expect
      .poll(cue, `${name}, a table that fits`)
      .toEqual({ start: null, end: null, line: false });
  };
  await openEditor(page, publicId);
  const preview = await openPreview(page);
  await shown(preview, 'preview');
  await preview.close();
  await page.goto(readPath(publicId));
  await shown(page, 'read');
});
