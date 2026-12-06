import { expect, type Page, type TestInfo, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { createTactic, openEditor, openPreview, SMALL_DOCUMENT, titleBox } from './editor';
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

const table = (page: Page) => page.getByRole('group', { name: '파티1 학생 상세 스펙' });
const perfect = (page: Page, who: string) =>
  table(page).getByRole('switch', { name: `${who} 퍼펙트 적용` });
const cell = (page: Page, name: string) => table(page).getByRole('textbox', { name });
const star = (page: Page, who: string) =>
  table(page).getByRole('combobox', { name: `${who} 성급` });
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
  await expect(page.getByText('학생10001에 퍼펙트를 적용했습니다.')).toBeVisible();
  await expect(perfect(page, '학생10001')).toHaveAttribute('aria-checked', 'true');
  await expect(perfect(page, '학생10001')).toHaveText('ON');
  await expect(star(page, '학생10001')).toHaveValue('w4');
  await expect(star(page, '학생10001')).toHaveAttribute('aria-disabled', 'true');
  // The shut star cell takes the focus but neither opens nor changes: it holds its one choice,
  // and the press and the opening keys are stopped in each engine.
  const shutStar = star(page, '학생10001');
  await expect(shutStar.locator('option')).toHaveCount(1);
  await page.evaluate(() =>
    window.addEventListener(
      'mousedown',
      (event) => {
        (window as unknown as { stopped?: boolean }).stopped = event.defaultPrevented;
      },
      { once: true },
    ),
  );
  // force: Playwright counts an aria-disabled control as off and would not press it.
  await shutStar.click({ force: true });
  expect(await page.evaluate(() => (window as unknown as { stopped?: boolean }).stopped)).toBe(
    true,
  );
  await expect(shutStar).toBeFocused();
  for (const key of ['ArrowDown', 'Space', 'Alt+ArrowDown', 'Enter', 'Home']) {
    await page.keyboard.press(key);
  }
  await expect(shutStar).toHaveValue('w4');
  await expect(shutStar).toBeFocused();
  if (process.env.MOLLU_SCREENSHOTS) {
    // The shut row and the 시작 체력 fields, for the review by eye.
    const growth = page.locator('.party-panel:not([hidden]) .growth');
    const hpField = page.locator('.party-panel:not([hidden]) .start-hp-field');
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
  await preview.getByText('학생 상세 스펙').click();
  await expect(preview.locator('.spec-table tbody tr').first()).toContainText('4성 Lv60');
  await preview.close();

  await save(page).click();
  await expect(page.getByText('저장했습니다.')).toBeVisible();

  // The editor opens with what was saved.
  await page.reload();
  await expect(titleBox(page)).toBeVisible();
  await expect(star(page, '학생10001')).toHaveValue('w4');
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
    '전용무기',
    '스킬 EX/기본/강화/서브',
    '장비',
    '애용품',
    '인연',
    '능력 개방 체력/공격/치유',
  ]);
  await expect(tableRows(page)).toHaveCount(3);
  // 퍼펙트 적용 is the tag "퍼펙트" after the name (direction.md 27).
  await expect(tableRows(page).first().locator('th .tag')).toHaveText('퍼펙트');
  await expect(tableRows(page).nth(1).locator('.tag')).toHaveCount(0);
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
    '5성',
    '4성 Lv60',
    '5/10/10/10',
    'T10 T10 T10',
    '2단계',
    '50',
    '—/—/0',
  ]);
});

// A phone opens a select's picker from the tap, before the press the browser makes from it, so
// stopping the press is not enough there. Touch input is made in Chromium only (as editor-dnd).
test('a tap on a shut star cell on a phone is stopped before it can open the picker', async ({
  browser,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'touch input is checked in Chromium');
  const context = await browser.newContext({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  await open(page, context);
  await perfect(page, '학생10001').tap();
  const shutStar = star(page, '학생10001');
  await expect(shutStar).toHaveAttribute('aria-disabled', 'true');
  await shutStar.scrollIntoViewIfNeeded();
  // On the window, so that the screen's own handlers have run when an event is seen.
  await shutStar.evaluate((element) => {
    const seen: string[] = [];
    (window as unknown as { seen?: string[] }).seen = seen;
    for (const type of ['touchend', 'mousedown', 'click']) {
      window.addEventListener(type, (event) => {
        if (event.target === element) {
          seen.push(`${type}${event.defaultPrevented ? ' stopped' : ''}`);
        }
      });
    }
  });
  // force: Playwright counts an aria-disabled control as off and would not tap it.
  await shutStar.tap({ force: true });
  // The tap's end is stopped, so no press and no click follow, and the cell takes no focus.
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { seen?: string[] }).seen))
    .toEqual(['touchend stopped']);
  await expect(shutStar).not.toBeFocused();
  await expect(shutStar).toHaveValue('w4');
  // An open star cell still takes the tap as a phone does.
  const openStar = table(page).getByRole('combobox').nth(1);
  await openStar.tap();
  await expect(openStar).toBeFocused();
  await context.close();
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
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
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
  test(`the table folds, 시작 체력 sits below it, and the season picker picks (${theme})`, async ({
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

      // 시작 체력 is right under the table: "[ ] 줄 / [ ] 만".
      const hp = page
        .locator('.party-panel:not([hidden])')
        .getByRole('group', { name: '시작 체력' });
      const tableBox = await table(page).boundingBox();
      const hpBox = await hp.boundingBox();
      expect(hpBox?.y ?? 0).toBeGreaterThan((tableBox?.y ?? 0) + (tableBox?.height ?? 0));
      await expect(hp.getByRole('textbox', { name: '줄' })).toBeVisible();
      await expect(hp.getByRole('textbox', { name: '만' })).toBeVisible();
      await hp.scrollIntoViewIfNeeded();
      await shoot(`start-hp-${at}`);

      // Folded, only the title row stays; open again. The button keeps its place in the table's
      // box whatever the hint's height (measured from the box, as the page may scroll when it
      // gets shorter). At 1024 the hint takes two lines beside the title.
      const heading = growth.getByRole('heading', { name: '파티1 학생 상세 스펙' });
      const foldButton = growth.locator('.growth-fold');
      const fromBox = async () => {
        const [box, button] = [await growth.boundingBox(), await foldButton.boundingBox()];
        return { x: (button?.x ?? 0) - (box?.x ?? 0), y: (button?.y ?? 0) - (box?.y ?? 0) };
      };
      if (width === 1024) {
        const hint = await growth.locator('.growth-hint').boundingBox();
        const title = await heading.boundingBox();
        expect(hint?.height ?? 0).toBeGreaterThan((title?.height ?? 0) * 1.5);
      }
      const openPlace = await fromBox();
      await growth.getByRole('button', { name: '접기' }).click();
      await expect(table(page)).toBeHidden();
      await expect(heading).toBeVisible();
      await expect(growth.getByRole('button', { name: '펼치기' })).toHaveAttribute(
        'aria-expanded',
        'false',
      );
      expect(await fromBox()).toEqual(openPlace);
      await growth.scrollIntoViewIfNeeded();
      await shoot(`spec-folded-${at}`);
      await growth.getByRole('button', { name: '펼치기' }).click();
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
        expect((await box.boundingBox())?.width).toBeCloseTo(384, 0);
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
  await expect(page.getByText('학생10001: 2칸도 비웠습니다.')).toBeAttached();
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
