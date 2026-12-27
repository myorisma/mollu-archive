import { expect, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { expectFits } from './editor';
import { inkRows, onWholePixel, settledBox } from './ink';

// 내 학생's 표 view saves what is typed into it, and keeps a focused cell in sight (direction.md 67.2). In WebKit too: a pressed star
// takes the focus there only because it has a tabindex, and the row is saved as the focus leaves.

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
});

test.afterEach(async () => {
  await setSignupOpen(false);
  await resetAccounts();
});

const STUDENT = '학생10001';
const STOPPED = '저장하지 못한 값이 있어 로그아웃하지 않았습니다. 표에서 값을 확인해 주세요.';

/** Owned students, the longest real name among them, with every column open, in the 표 view; a save fails. */
async function serveTable(
  page: Page,
  names = ['학생0', '학생1', '세리나(크리스마스)'],
  specs: object[] = names.map(() => ({
    star: 5,
    weaponStar: 3,
    level: 90,
    equipmentTiers: [10, 10, 10],
  })),
  withoutItem: readonly string[] = [],
): Promise<void> {
  const students = names.map((name, i) => ({
    id: 91_000 + i,
    name,
    aliases: [],
    attackType: 'explosion',
    defenseType: 'light',
    exTags: [],
    hasUniqueItem: !withoutItem.includes(name),
    releasedGlobal: true,
    releasedJp: true,
    role: 'striker',
    tacticRole: 'dealer',
  }));
  const owned = students.map(({ id }, i) => ({
    studentId: id,
    spec: specs[i],
    recruitedOn: '2025-03-01',
    updatedAt: '2026-12-20T00:00:00Z',
  }));
  await page.route('**/api/v1/students', (route) =>
    route.fulfill({ json: { students, anyReleasedOn: false } }),
  );
  await page.route('**/api/v1/me/students', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: { students: owned } })
      : route.fulfill({ status: 500, contentType: 'application/problem+json', body: '{}' }),
  );
  await page.evaluate(() => localStorage.setItem('mollu-archive.my-students-view', 'table'));
}

test('a pressed star is saved once focus leaves its row, and a reload with edits waiting asks first', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/me/students');
  const panel = page.getByRole('region', { name: '필터 및 정렬' });
  await page
    .getByRole('main')
    .getByRole('button', { name: new RegExp(`^${STUDENT} ?, 미보유`) })
    .click();
  await page
    .getByRole('dialog', { name: STUDENT })
    .getByRole('button', { name: '취소', exact: true })
    .click();
  await panel.getByRole('button', { name: '자세히' }).click();
  // Outside the table, to leave a row.
  const filters = page.getByRole('main').getByRole('button', { name: /^필터 및 정렬/ });
  const star = page
    .getByRole('main')
    .getByRole('radiogroup', { name: `${STUDENT} 성급` })
    .getByRole('radio', { name: '4성' });
  await star.click();
  await filters.focus();
  await expect(page.getByText('저장했습니다.').first()).toBeVisible();

  // Three digits are whole in the table's narrow cell, in its thicker error edge too.
  const level = page.getByRole('main').getByRole('textbox', { name: `${STUDENT} 레벨` });
  const hidden = () => level.evaluate((e) => e.scrollWidth - e.clientWidth);
  await level.fill('100');
  expect(await hidden()).toBeLessThanOrEqual(0);
  await filters.focus();
  await expect(level).toHaveAttribute('aria-invalid', 'true');
  expect(await hidden()).toBeLessThanOrEqual(0);

  await level.fill('77');
  const asked = page.waitForEvent('dialog');
  const reload = page.reload().catch(() => null);
  const question = await asked;
  expect(question.type()).toBe('beforeunload');
  await question.accept();
  await reload;
  await page.goto('/me/students');
  await expect(star).toHaveAttribute('aria-checked', 'true');
});

test('a logout the wrong value stops says so in the menu drawer', async ({ page }) => {
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  await serveTable(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/me/students');
  const level = page.getByRole('main').getByRole('textbox', { name: '학생0 레벨' });
  const drawer = page.getByRole('dialog', { name: '메뉴' });
  const band = drawer.locator('.frame-alert');
  // A wrong value, then a right one whose save fails.
  for (const value of ['100', '80']) {
    await level.fill(value);
    await page.locator('.frame-bar').getByRole('button', { name: '메뉴' }).click();
    await drawer.getByRole('button', { name: '로그아웃' }).click();
    await expect(band).toHaveText(STOPPED);
    // Seen, not behind anything, and said once.
    expect(
      await band.evaluate((e) => {
        const box = e.getBoundingClientRect();
        return e.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      }),
    ).toBe(true);
    await expect(page.getByRole('alert').filter({ hasText: STOPPED })).toHaveCount(1);
    await expect(page.locator('.toast-text', { hasText: STOPPED })).toHaveCount(0);
    await drawer.getByRole('button', { name: '메뉴 닫기' }).click();
    await expect(drawer).toBeHidden();
  }
});

test('a cell focused by Tab stands clear of the names and of the shade', async ({ page }) => {
  test.setTimeout(60_000);
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  await serveTable(page);
  for (const width of [800, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/me/students');
    const main = page.getByRole('main');
    await main.getByRole('textbox', { name: '학생0 레벨' }).focus();
    const top = await page.evaluate(() => window.scrollY);
    const covered: string[] = [];
    for (const key of ['Tab', 'Shift+Tab']) {
      for (let at = 0; at < 14; at++) {
        await page.keyboard.press(key);
        // WebKit scrolls after the key, and the table answers that scroll.
        await page.waitForTimeout(150);
        const found = await page.evaluate(() => {
          const cell = document.activeElement as HTMLElement;
          const scroller = cell.closest('.growth-scroll') as HTMLElement;
          const box = cell.getBoundingClientRect();
          const frame = scroller.getBoundingClientRect();
          const names = cell.closest('tr')?.querySelector('.growth-who') as HTMLElement;
          const start = names.getBoundingClientRect().right;
          const more = scroller.scrollWidth - scroller.clientWidth - scroller.scrollLeft > 1;
          const end = frame.right - (more ? 16 : 1);
          // 모집한 날 is wider than the room at 320 beside the longest name: only its start is clear.
          const fits = box.width <= end - start;
          const clear = box.left >= start - 0.5 && (!fits || box.right <= end + 0.5);
          return clear ? null : `${cell.ariaLabel}: ${box.left - start}, ${end - box.right}`;
        });
        if (found) covered.push(`${key} ${found}`);
        if (key === 'Tab' && at === 13)
          await expect(main.getByRole('textbox', { name: '학생0 모집한 날' })).toBeFocused();
      }
    }
    expect(covered, `cells covered at ${width}`).toEqual([]);
    expect(await page.evaluate(() => window.scrollY), `the page at ${width}`).toBe(top);
  }
});

test('the cells are the 32px upright plate in the 44px row, text centred, at every width and theme', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  // Open cells, a ★4 row (5성부터 off, equipment from the front) and a student with no 애용품.
  await serveTable(
    page,
    ['학생0', '학생1', '세리나(크리스마스)'],
    [
      { star: 5, weaponStar: 3, level: 90, equipmentTiers: [10, 10, 10] },
      { star: 4, level: 80, equipmentTiers: [10] },
      { star: 5, level: 90 },
    ],
    ['세리나(크리스마스)'],
  );
  for (const width of [1920, 1440, 390, 320]) {
    for (const theme of ['light', 'dark']) {
      const what = `${width} ${theme}`;
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/me/students');
      await page.locator('html').evaluate((e, value) => e.setAttribute('data-theme', value), theme);
      const main = page.getByRole('main');
      // A marked cell (the focus leaves its row), then the focus on another.
      await main.getByRole('textbox', { name: '학생0 레벨' }).fill('100');
      await main.getByRole('group', { name: '보유 학생 성장 표' }).focus();
      await main.getByRole('textbox', { name: '학생0 EX 스킬' }).focus();
      await expect(main.getByRole('textbox', { name: '학생0 레벨' })).toHaveAttribute(
        'aria-invalid',
        'true',
      );
      const found = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('.mys-table tbody .mys-cell')].flatMap(
          (cell) => {
            const input = cell.querySelector('input') as HTMLInputElement;
            const box = cell.getBoundingClientRect();
            const field = input.getBoundingClientRect();
            const plate = getComputedStyle(cell, '::before');
            const top = Number.parseFloat(plate.top);
            const plateHeight = box.height - top - Number.parseFloat(plate.bottom);
            const style = getComputedStyle(input);
            const cellMiddle = box.top + top + plateHeight / 2;
            const off = [
              plateHeight !== 32 && `plate ${plateHeight}`,
              field.height !== 44 && `press area ${field.height}`,
              Math.abs(field.top + field.height / 2 - cellMiddle) > 0.5 && 'not centred down',
              Math.abs(field.left + field.width / 2 - (box.left + box.width / 2)) > 0.5 &&
                'not centred across',
              style.textAlign !== 'center' && `text-align ${style.textAlign}`,
              style.paddingLeft !== style.paddingRight && 'uneven padding',
            ].filter(Boolean);
            return off.length ? [`${input.ariaLabel}: ${off.join(', ')}`] : [];
          },
        ),
      );
      expect(found, what).toEqual([]);
      // The cells never make a row taller: it is as tall as its 성급 picker (one star line) or
      // the 44px cell, plus its line; a row with an error too, its sentence under the table (98).
      // The phone layout has no 성급 picker in its rows, so this check runs at the wide widths.
      const rows = main.locator('.mys-table tbody tr:has(.star-pick)');
      const measured = await rows.count();
      if (width >= 1440) expect(measured, `measured rows ${what}`).toBeGreaterThan(0);
      else expect(measured, `no table 성급 picker at ${what}`).toBe(0);
      const grown = await rows.evaluateAll((trs) =>
        trs.flatMap((tr) => {
          const pick = tr.querySelector('.star-pick') as HTMLElement;
          const { marginTop, marginBottom } = getComputedStyle(pick);
          const star =
            pick.offsetHeight + Number.parseFloat(marginTop) + Number.parseFloat(marginBottom);
          const height = tr.getBoundingClientRect().height;
          return height > Math.max(star, 44) + 1.5 ? [`${height} for ${star}`] : [];
        }),
      );
      expect(grown, `rows ${what}`).toEqual([]);
      await expectFits(page, width, `내 학생 자세히 ${theme}`);
    }
  }
});

test('the stars sit on one line in 45px rows, the table alone scrolls, and an error is a sentence under it (98)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  await serveTable(page);
  const main = page.getByRole('main');
  const scroller = main.locator('.growth-scroll');
  /** Each row's height, and how many lines its stars take. */
  const rows = () =>
    main.locator('.mys-table tbody tr').evaluateAll((trs) =>
      trs.map((tr) => ({
        height: tr.getBoundingClientRect().height,
        lines: new Set(
          [...tr.querySelectorAll('.star-pick-s')].map((s) =>
            Math.round(s.getBoundingClientRect().top),
          ),
        ).size,
      })),
    );
  for (const width of [1920, 1440, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/me/students');
    await expect(main.locator('.mys-table tbody tr')).toHaveCount(3);
    await page.evaluate(() => document.fonts.ready);
    for (const row of await rows()) {
      expect(row.height, `row at ${width}`).toBeLessThanOrEqual(45);
      expect(row.lines, `star lines at ${width}`).toBe(1);
    }
    const head = main.getByRole('columnheader', { name: '전무 레벨', exact: true });
    await expect(head).toHaveCount(1);
    // On two lines, so the column is the 44px of its cells.
    const lines = await head.evaluate(
      (th) =>
        new Set(
          [...th.querySelectorAll('.mys-head-line')].map((e) =>
            Math.round(e.getBoundingClientRect().top),
          ),
        ).size,
    );
    expect(lines, `전무 레벨 lines at ${width}`).toBe(2);
    expect((await head.boundingBox())?.width, `전무 레벨 at ${width}`).toBeLessThanOrEqual(44.5);
    const over = await scroller.evaluate((e) => e.scrollWidth - e.clientWidth);
    if (width === 1920) expect(over, `table scroll at ${width}`).toBeLessThanOrEqual(0);
    if (width === 1440) {
      // The longest name keeps the table 25px past its box here (the fit point moves with the
      // longest name, 98.1): the end cue shows and the names' width is kept clear on scrolling.
      expect(over, 'table scroll at 1440').toBeGreaterThan(0);
      // Waited for, as below: the cue comes after the layout.
      await expect(scroller.locator('..'), 'the end cue at 1440').toHaveClass(/has-end/);
      const cue = await scroller.evaluate((e) => {
        const who = e.querySelector('.growth-who') as HTMLElement;
        return {
          pad: Number.parseFloat(getComputedStyle(e).scrollPaddingInlineStart),
          who: who.getBoundingClientRect().width,
        };
      });
      expect(Math.abs(cue.pad - cue.who), 'scroll padding is the names column').toBeLessThanOrEqual(
        2,
      );
    }
    // The page never scrolls sideways; only the table does.
    const scrolledX = await page.evaluate(() => {
      window.scrollTo(9999, window.scrollY);
      const x = window.scrollX;
      window.scrollTo(0, window.scrollY);
      return x;
    });
    expect(scrolledX, `page scrollX at ${width}`).toBe(0);
  }

  // At 1280, scrolled to the end, Shift+Tab back to a 성급 star: clear of the sticky names (98.4).
  await scroller.evaluate((e) => e.scrollTo(e.scrollWidth, 0));
  await main.getByRole('textbox', { name: '학생1 모집한 날 YYYY-MM-DD' }).focus();
  for (let at = 0; at < 20; at++) {
    if (await page.evaluate(() => document.activeElement?.getAttribute('role') === 'radio')) break;
    await page.keyboard.press('Shift+Tab');
    await page.waitForTimeout(100);
  }
  const clear = await page.evaluate(() => {
    const star = document.activeElement as HTMLElement;
    const names = star.closest('tr')?.querySelector('.growth-who') as HTMLElement;
    return {
      radio: star.getAttribute('role'),
      gap: star.getBoundingClientRect().left - names.getBoundingClientRect().right,
    };
  });
  expect(clear.radio).toBe('radio');
  expect(clear.gap, 'the star clear of the names').toBeGreaterThanOrEqual(0);

  // A wrong value: the cell is marked and described by its sentence under the table.
  const level = main.getByRole('textbox', { name: '학생1 레벨' });
  await level.fill('100');
  await main.getByRole('group', { name: '보유 학생 성장 표' }).focus();
  const sentence = '학생1 Lv: 레벨은 90까지입니다.';
  const alert = main.getByRole('alert').filter({ hasText: sentence });
  await expect(alert).toBeVisible();
  await expect(level).toHaveAttribute('aria-invalid', 'true');
  await expect(level).toHaveAccessibleDescription(sentence);
  expect(
    await alert.evaluate(
      (e) =>
        e.getBoundingClientRect().top >=
        (document.querySelector('.growth-scroll') as Element).getBoundingClientRect().bottom,
    ),
  ).toBe(true);
  for (const row of await rows()) expect(row.height, 'a row with an error').toBeLessThanOrEqual(45);
  await level.fill('80');
  await expect(main.getByText(sentence)).toHaveCount(0);
  await expect(level).not.toHaveAttribute('aria-invalid', 'true');
});

test('with names that keep the 학생 column at its 136px minimum, the table fits at 1440 with no scroll (98)', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  await serveTable(page, ['아루', '히나', '노노']);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/me/students');
  const scroller = page.getByRole('main').locator('.growth-scroll');
  await expect(page.getByRole('main').locator('.mys-table tbody tr')).toHaveCount(3);
  await page.evaluate(() => document.fonts.ready);
  const size = await scroller.evaluate((e) => ({
    over: e.scrollWidth - e.clientWidth,
    who: e.querySelector('.growth-who')?.getBoundingClientRect().width,
  }));
  // 136px plus its 2px end line, and the rounding of the engines.
  expect(size.who, 'the 학생 column at its minimum').toBeLessThanOrEqual(140);
  expect(size.over, 'table scroll at 1440').toBeLessThanOrEqual(0);
  // Waited for: the cue follows the layout by a ResizeObserver and a render.
  await expect(scroller.locator('..'), 'no end cue').not.toHaveClass(/has-end/);
});

test('with short names only, the last cell focused at 320 is whole and no columns are left', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  await serveTable(page, ['아루', '히나']);
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto('/me/students');
  const main = page.getByRole('main');
  await main.getByRole('textbox', { name: '아루 능력 개방 치유력' }).focus();
  await page.keyboard.press('Tab');
  const date = main.getByRole('textbox', { name: '아루 모집한 날' });
  await expect(date).toBeFocused();
  await page.waitForTimeout(150);
  expect(
    await date.evaluate((cell) => {
      const box = cell.closest('.growth-scroll') as HTMLElement;
      return cell.getBoundingClientRect().right <= box.getBoundingClientRect().right;
    }),
    'the cell inside the box',
  ).toBe(true);
  await expect(main.locator('.growth-scroll').locator('..'), 'no end cue').not.toHaveClass(
    /has-end/,
  );
});

test('the focus stays on the filter when the pressed part goes', async ({ page }) => {
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  await serveTable(page);
  await page.evaluate(() => localStorage.removeItem('mollu-archive.my-students-view'));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/me/students');
  const main = page.getByRole('main');
  const panel = page.getByRole('region', { name: '필터 및 정렬' });
  const part = (name: string) => main.getByRole('button', { name, exact: true });
  const opener = main.getByRole('button', { name: /^필터 및 정렬/ });

  // 보기 방식 moves between the side panel and the row over the table.
  await expect(panel).toBeVisible();
  await part('STRIKER 스트라이커').click();
  await part('자세히').click();
  await expect(panel).toHaveCount(0);
  await expect(part('자세히')).toBeFocused();
  await part('간략히').press('Enter');
  await expect(panel).toBeVisible();
  await expect(part('간략히')).toBeFocused();
  await expect(part('STRIKER 스트라이커')).toHaveAttribute('aria-pressed', 'true');

  // 초기화 leaves with its press, the dropdown open or not.
  await part('자세히').click();
  for (const open of ['true', 'false']) {
    if (open === 'false') {
      await part('STRIKER 스트라이커').click();
      await page.keyboard.press('Escape');
    } else await opener.click();
    await expect(opener).toHaveAttribute('aria-expanded', open);
    await part('초기화').click();
    await expect(part('초기화')).toHaveCount(0);
    await expect(opener).toBeFocused();
    await expect(opener).toHaveAttribute('aria-expanded', open);
  }
});

test('the dropdown closes when the focus leaves it, and only then', async ({ page }) => {
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  await serveTable(page);
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.goto('/me/students');
  const main = page.getByRole('main');
  const part = (name: string) => main.getByRole('button', { name, exact: true });
  const opener = main.getByRole('button', { name: /^필터 및 정렬/ });
  const expanded = (open: boolean) => expect(opener).toHaveAttribute('aria-expanded', String(open));

  // The mouse on the parts, from the search box and from the button: it stays open.
  await opener.click();
  await main.getByRole('textbox', { name: '이름 검색' }).click();
  await part('STRIKER 스트라이커').click();
  await part('모집순').click();
  await expanded(true);
  await part('초기화').click();
  await expect(opener).toBeFocused();
  await expanded(true);
  await part('SPECIAL 스페셜').click();
  await expanded(true);
  await part('SPECIAL 스페셜').click();

  // Tab past the last part: the next stop has the focus.
  await page.locator('.mys-dropdown').locator('a, button, input').last().focus();
  await expanded(true);
  await page.keyboard.press('Tab');
  await expanded(false);
  await expect(main.getByRole('group', { name: '보유 학생 성장 표' })).toBeFocused();

  // Shift+Tab from the button: 보기 방식 has it.
  await opener.focus();
  await page.keyboard.press('Enter');
  await expanded(true);
  await page.keyboard.press('Shift+Tab');
  await expanded(false);
  await expect(part('자세히')).toBeFocused();
});

for (const deviceScaleFactor of [1, 2]) {
  test.describe(`at ${deviceScaleFactor}x`, () => {
    test.use({ deviceScaleFactor });

    test('the stars of a card sit on the middle of their band, drawn or pictures', async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await signUp(page, MEMBER_SUBJECT, '학생회원');
      // ★1 to ★5, then 전무 1 to 4.
      const specs = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) =>
        n > 5 ? { star: 5, weaponStar: n - 5 } : { star: n },
      );
      await serveTable(
        page,
        specs.map((_, i) => `학생${i}`),
        specs,
      );
      await page.evaluate(() => localStorage.removeItem('mollu-archive.my-students-view'));
      let pictures = false;
      await page.route('**/api/v1/icons', async (route) => {
        const response = await route.fetch();
        const body = await response.json();
        const star = pictures ? '/images/ui/sprite/star-0123456789ab.png' : null;
        body.spec = { star, weaponStar: star };
        await route.fulfill({ response, json: body });
      });
      await page.route('**/images/ui/sprite/star-*', (route) =>
        route.fulfill({
          contentType: 'image/svg+xml',
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22"><path d="M11 0l11 22H0z" fill="#fd3"/></svg>',
        }),
      );
      for (pictures of [false, true]) {
        await page.goto('/me/students');
        const bands = page.locator('.mys-stars');
        await expect(bands).toHaveCount(specs.length);
        await expect(page.locator('.mys-star.is-sprite')).toHaveCount(pictures ? 25 : 0);
        // The picture is a background: nothing in the page says when it is drawn.
        await page.waitForLoadState('networkidle');
        await page.addStyleTag({ content: '.no-stars > * { visibility: hidden; }' });
        for (let i = 0; i < specs.length; i++) {
          const band = bands.nth(i);
          await band.scrollIntoViewIfNeeded();
          await onWholePixel(page.locator('.mys-card:has(.mys-stars)').nth(i), band);
          const box = await settledBox(band);
          const ink = await inkRows(page, band, band, (element) =>
            element.classList.add('no-stars'),
          );
          if (!ink) throw new Error('the band drew no star');
          const what = `${pictures ? 'pictures' : 'drawn'}, ${JSON.stringify(specs[i])}`;
          // The slant cuts more off the right: the band as seen has its middle 2.8px left of its
          // box's. 0.8 as for the portrait band's word (font-metrics.spec.ts).
          const across = (ink.left + ink.right) / 2 - (box.width / 2 - 2.8);
          expect(Math.abs(across), `${what}: ${across}px right of the middle`).toBeLessThan(0.8);
          // Inside the band's slanted ends, at their closest.
          expect(ink.left, what).toBeGreaterThan(1.4);
          expect(ink.right, what).toBeLessThan(box.width - 7);
        }
      }
    });
  });
}
