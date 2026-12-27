import { expect, type Locator, type Page, test } from '@playwright/test';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { expectFits } from './editor';
import { applyDarkTheme } from './theme-attribute';

// 내 학생 in the browser (direction.md 67; spec Step 11l): a member adds a grey card, writes its
// values in the edit dialog and the 표 view, and the filters move with the width of the main
// column: the side panel, the sidebar's collapse that stores nothing, the dropdown, the sheet.
// The member's rows go with the test account (on delete cascade).

test.beforeEach(async () => {
  await resetAccounts();
  await setSignupOpen(true);
});

test.afterEach(async () => {
  await setSignupOpen(false);
  await resetAccounts();
});

const STUDENT = '학생10001';
/** A card's name: Chromium puts a space after the name block before the hidden words. */
const card = (rest: string) => new RegExp(`^${STUDENT} ?${rest}$`);
const main = (page: Page) => page.getByRole('main');

/** Opens the popup's 「레벨·스킬·장비 더 보기」 when it is shut (84.5; remembered per device). */
async function openMore(dialog: Locator): Promise<void> {
  const more = dialog.getByRole('button', { name: /더 보기|접기/ });
  if ((await more.getAttribute('aria-expanded')) === 'false') await more.click();
}
const sidePanel = (page: Page) => page.getByRole('region', { name: '필터 및 정렬' });
const filterButton = (page: Page) => main(page).getByRole('button', { name: /^필터 및 정렬/ });

/** The card grid's columns as laid out now. */
const gridColumns = (page: Page) =>
  page
    .locator('.mys-grid')
    .evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(' ').length);

/**
 * The filter's shared controls in [place]: each 44px high, every word whole on one line inside its
 * part, the one-row plates and the search field from edge to edge alike, and the types on one row
 * of five where a plate has 20rem (67.1a); 역할 is a dropdown from 84.2.
 */
async function expectControls(place: Locator, where: string, types = '5'): Promise<void> {
  const found = await place.evaluate((root) => {
    // The rows joined into one plate have no box of their own.
    const plates = [...root.querySelectorAll('.segments.is-plate, .ig-field')].filter(
      (plate) => getComputedStyle(plate).display !== 'contents',
    );
    const cut = [...root.querySelectorAll<HTMLElement>('.segment')].filter((part) => {
      // The words on screen: the hidden ones (스트라이커) have no place of their own.
      const texts: Node[] = [];
      const walk = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
      while (walk.nextNode())
        if (
          walk.currentNode.textContent?.trim() &&
          !walk.currentNode.parentElement?.closest('.visually-hidden')
        )
          texts.push(walk.currentNode);
      const words = document.createRange();
      const box = part.getBoundingClientRect();
      return texts.some((node) => {
        words.selectNodeContents(node);
        const inner = words.getBoundingClientRect();
        return inner.left < box.left || inner.right > box.right || inner.height > 28;
      });
    });
    return {
      heights: [
        ...new Set(
          [...root.querySelectorAll('.segment, .ig-field')].map(
            (e) => e.getBoundingClientRect().height,
          ),
        ),
      ],
      cut: cut.map((part) => part.textContent),
      widths: new Set(
        plates
          .filter((plate) => !plate.closest('.mys-top') || plate.closest('.mys-dropdown'))
          .map((plate) => Math.round(plate.getBoundingClientRect().width)),
      ).size,
      rows: Object.fromEntries(
        [...root.querySelectorAll('fieldset')]
          .map((group) => {
            const rows = new Map<number, number>();
            for (const part of group.querySelectorAll('.segment')) {
              const top = Math.round(part.getBoundingClientRect().top);
              rows.set(top, (rows.get(top) ?? 0) + 1);
            }
            return [group.querySelector('legend')?.textContent, [...rows.values()].join('+')];
          })
          .filter(([, rows]) => /^(5|.*[+].*)$/.test(rows as string)),
      ),
    };
  });
  expect(found, `filter controls ${where}`).toEqual({
    heights: [44],
    cut: [],
    widths: 1,
    rows: { '모집 유형': '5', '공격 타입': types, '방어 타입': types },
  });
}

test('a member adds a student, writes its values, and the table saves a row', async ({ page }) => {
  test.setTimeout(120_000);
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/me/students');
  await expect(page.getByRole('heading', { level: 1, name: '내 학생' })).toBeVisible();
  await expect(
    main(page).getByText('아직 보유한 학생이 없습니다.', { exact: false }),
  ).toBeVisible();

  await test.step('a grey card adds the student and opens its popup', async () => {
    await main(page)
      .getByRole('button', { name: card(', 미보유, 눌러서 보유로 추가') })
      .click();
    const dialog = page.getByRole('dialog', { name: STUDENT });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('보유로 추가했습니다')).toBeVisible();
    await expect(dialog.getByRole('button', { name: '내 학생에서 빼기' })).toBeVisible();
    await openMore(dialog);
    // Added today (KST): the date field holds it.
    await expect(dialog.getByRole('textbox', { name: '모집한 날' })).toHaveValue(
      /^\d{4}-\d{2}-\d{2}$/,
    );
    await dialog.getByRole('radio', { name: '5성' }).click();
    await dialog.getByRole('textbox', { name: '레벨', exact: true }).fill('90');
    await dialog.getByRole('textbox', { name: '모집한 날' }).fill('2025-03-01');
    await dialog.getByRole('button', { name: '저장' }).click();
    await expect(dialog).toBeHidden();
    await expect(main(page).getByRole('button', { name: card(', ★5') })).toBeVisible();
  });

  await test.step('the table saves a changed row once focus leaves it', async () => {
    await sidePanel(page).getByRole('button', { name: '자세히' }).click();
    const level = main(page).getByRole('textbox', { name: `${STUDENT} 레벨` });
    await expect(level).toHaveValue('90');
    await level.fill('85');
    // Focus leaves the row: the filter button is outside the table.
    await filterButton(page).focus();
    await expect(page.locator('.toast-text', { hasText: '저장했습니다.' })).toBeVisible();
    await page.reload();
    await expect(main(page).getByRole('textbox', { name: `${STUDENT} 레벨` })).toHaveValue('85');
    await expect(
      main(page).getByRole('textbox', { name: `${STUDENT} 모집한 날 YYYY-MM-DD` }),
    ).toHaveValue('2025-03-01');
  });
});

test('a 전무 star pressed at ★3 fills 성급 and is saved', async ({ page }) => {
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/me/students');
  await main(page)
    .getByRole('button', { name: card(', 미보유, 눌러서 보유로 추가') })
    .click();
  const dialog = page.getByRole('dialog', { name: STUDENT });
  const stars = dialog.getByRole('radiogroup', { name: '성급' });
  const weapon = dialog.getByRole('radiogroup', { name: '전무' });
  await stars.getByRole('radio', { name: '3성' }).click();
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(dialog).toBeHidden();

  await main(page)
    .getByRole('button', { name: card(', ★3') })
    .click();
  // Under ★5 the blue stars are not off, and without the 전무 레벨 box the popup is shorter (84.5).
  await expect(weapon).toBeVisible();
  await expect(
    dialog.locator('.mys-pop-weapon[aria-disabled], .mys-pop-weapon [aria-disabled]'),
  ).toHaveCount(0);
  const height = async () => Math.round((await dialog.boundingBox())?.height ?? 0);
  await expect.poll(height, { message: 'sheet height at 390' }).toBe(373);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect.poll(height, { message: 'popup height at 1280' }).toBe(321);
  await weapon.getByRole('radio', { name: '전무 2' }).click();
  await expect(stars.getByRole('radio', { name: '5성' })).toHaveAttribute('aria-checked', 'true');
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(dialog).toBeHidden();

  await page.reload();
  await main(page)
    .getByRole('button', { name: card(', 전무 ★2') })
    .click();
  await expect(stars.getByRole('radio', { name: '5성' })).toHaveAttribute('aria-checked', 'true');
  await expect(weapon.getByRole('radio', { name: '전무 2' })).toHaveAttribute(
    'aria-checked',
    'true',
  );
});

test('the filters follow the main column at each width', async ({ page }) => {
  test.setTimeout(120_000);
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  await page.goto('/me/students');
  await expect(page.getByRole('heading', { level: 1, name: '내 학생' })).toBeVisible();
  const frame = page.locator('.site-frame');

  await test.step('wide: the side panel beside the grid, 12 cards a row at most', async () => {
    for (const [width, columns] of [
      [1920, 12],
      [1440, 8],
      [1280, 6],
    ] as const) {
      await expectFits(page, width, '내 학생');
      await expect(sidePanel(page)).toBeVisible();
      await expectControls(sidePanel(page), `at ${width}`);
      await expect(frame).not.toHaveAttribute('data-rail', /.*/);
      expect(await gridColumns(page), `cards a row at ${width}`).toBe(columns);
    }
  });

  await test.step('step 1: the sidebar collapses and nothing is stored', async () => {
    await page.setViewportSize({ width: 1100, height: 800 });
    await expect(frame).toHaveAttribute('data-rail', 'true');
    await expect(sidePanel(page)).toBeVisible();
    expect(await gridColumns(page)).toBeGreaterThanOrEqual(5);
    expect(await page.evaluate(() => localStorage.getItem('mollu-archive.nav-collapsed'))).toBe(
      null,
    );
    await page.setViewportSize({ width: 1440, height: 800 });
    await expect(frame).not.toHaveAttribute('data-rail', /.*/);
  });

  await test.step('step 2: 보기 방식 and the dropdown', async () => {
    await expectFits(page, 800, '내 학생');
    await expect(sidePanel(page)).toHaveCount(0);
    const button = filterButton(page);
    await button.click();
    await expectControls(page.locator('.mys-top'), 'at 800');
    expect((await button.boundingBox())?.height).toBe(44);
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    await main(page).getByRole('button', { name: 'STRIKER 스트라이커' }).click();
    await expect(button).toHaveAccessibleName(/필터 1/);
    await page.keyboard.press('Escape');
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await expect(button).toBeFocused();
  });

  await test.step('초기화 stands after the button, and leaves the dropdown as it is', async () => {
    const button = filterButton(page);
    const reset = main(page).getByRole('button', { name: '초기화' });
    const place = await page.locator('.mys-dropdown-box').evaluate((box) => {
      const [opener, action] = [...box.children].map((each) => each.getBoundingClientRect());
      return { gap: action.left - opener.right, height: action.height };
    });
    expect(place).toEqual({ gap: 8, height: 44 });
    await button.click();
    await reset.click();
    await expect(reset).toHaveCount(0);
    await expect(button).toBeFocused();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    // Nothing but the groups in it: 16px of padding and the 1px edge over the first.
    expect(
      await page
        .locator('.mys-dropdown')
        .evaluate(
          (e) =>
            (e.firstElementChild as Element).getBoundingClientRect().top -
            e.getBoundingClientRect().top,
        ),
    ).toBe(17);
    await page.keyboard.press('Escape');
  });

  await test.step('beside the table only where both fit whole, by the sidebar as it is', async () => {
    const choose = (view: string) =>
      main(page).getByRole('button', { name: view, exact: true }).click();
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(sidePanel(page)).toBeVisible();
    await choose('자세히');
    await expect(sidePanel(page)).toHaveCount(0);
    await expect(filterButton(page)).toBeVisible();
    await expect(frame).not.toHaveAttribute('data-rail', /.*/);
    // The scroll bar's room, which each engine has its own width for, is part of the window.
    const bar = await page.evaluate(
      () => window.innerWidth - document.documentElement.getBoundingClientRect().width,
    );
    for (const [inside, collapse] of [
      [1808, false],
      [1640, true],
    ] as const) {
      const edge = inside + bar;
      if (collapse) await page.locator('.frame-collapse').click();
      await page.setViewportSize({ width: edge - 1, height: 900 });
      await expect(sidePanel(page), `at ${edge - 1}`).toHaveCount(0);
      await page.setViewportSize({ width: edge, height: 900 });
      await expect(sidePanel(page), `at ${edge}`).toBeVisible();
    }
    await page.locator('.frame-collapse').click();
    await page.evaluate(() => localStorage.removeItem('mollu-archive.nav-collapsed'));
    await page.reload();
    await choose('간략히');
  });

  await test.step('phone: the floating button and the sheet', async () => {
    for (const [width, columns] of [
      [390, 4],
      [320, 3],
    ] as const) {
      // WebKit may measure before the page has answered the new width: the panel goes first.
      await page.setViewportSize({ width, height: 800 });
      await expect(sidePanel(page)).toHaveCount(0);
      await expectFits(page, width, '내 학생');
      expect(await gridColumns(page), `cards a row at ${width}`).toBe(columns);
      await filterButton(page).click();
      const sheet = page.getByRole('dialog', { name: '필터 및 정렬' });
      await expect(sheet).toBeVisible();
      await expectFits(page, width, '내 학생 sheet');
      await expectControls(sheet, `at ${width}`, width < 360 ? '3+2' : '5');
      await sheet.getByRole('button', { name: '초기화' }).click();
      await sheet.getByRole('button', { name: /명 보기$/ }).click();
      await expect(sheet).toBeHidden();
    }
  });
});

test('the floating 필터 및 정렬 button leaves the footer whole at the page end (67.1b)', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    for (const path of ['/me/students', '/students']) {
      await page.goto(path);
      const button = filterButton(page);
      await expect(button).toBeVisible();
      // The list loads after the button: its full length first, then the page end.
      await expect(main(page).locator('.mys-card').first()).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      // The footer's last line ends above the button, at the page's furthest scroll.
      const gap = await button.evaluate((float) => {
        const last = document.querySelector('.site-footer')?.lastElementChild;
        if (!last) throw new Error('no footer');
        return float.getBoundingClientRect().top - last.getBoundingClientRect().bottom;
      });
      expect(gap, `footer under the button on ${path} at ${width}`).toBeGreaterThanOrEqual(0);
    }
  }
});

test('with the selection bar up, the footer still ends above the bar and the button (84.4)', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  await serveSelect(page);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/me/students');
    await expect(main(page).locator('.mys-card')).toHaveCount(12);
    await main(page).locator('.mys-select').click();
    await main(page).locator('.mys-card-button').first().click();
    const bar = main(page).getByRole('region', { name: '선택한 학생' });
    await expect(bar).toBeVisible();
    // The bar's height reaches the page after a layout pass: scroll to the end and measure again
    // until it settles. The footer's last line ends above the bar and above the risen button.
    const clear = () =>
      bar.evaluate((root) => {
        window.scrollTo(0, document.documentElement.scrollHeight);
        const last = document.querySelector('.site-footer')?.lastElementChild;
        const float = document.querySelector('.mys-float');
        if (!last || !float) throw new Error('no footer or button');
        const bottom = last.getBoundingClientRect().bottom;
        return (
          root.getBoundingClientRect().top >= bottom && float.getBoundingClientRect().top >= bottom
        );
      });
    await expect.poll(clear, `footer under the bar or the button at ${width}`).toBe(true);
  }
});

/** The longest real names (direction.md 43.5, 32.11): whole names and costumes. */
const LONG_NAMES = [
  '미사카 미코토',
  '쇼쿠호 미사키',
  '시로코*테러',
  '하나에(크리스마스)',
  '세리나(크리스마스)',
  '사쿠라코(아이돌)',
  '주리(아르바이트)',
];

/** 40 owned students, the longest names first, with values in every column. */
async function serveLongNames(page: Page): Promise<void> {
  const students = Array.from({ length: 40 }, (_, i) => ({
    id: 91_000 + i,
    name: LONG_NAMES[i] ?? `학생${i}`,
    aliases: [],
    attackType: 'explosion',
    defenseType: 'light',
    exTags: [],
    hasUniqueItem: true,
    releasedGlobal: true,
    releasedJp: true,
    role: 'striker',
    tacticRole: 'dealer',
    // One face that draws and one that fails to load; the others have none.
    imageUrl: { 7: '/images/e2e-face.svg', 8: '/images/e2e-no-face.svg' }[i],
  }));
  await page.route('**/images/e2e-face.svg', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28"><rect width="28" height="28" fill="#4a90d9"/></svg>',
    }),
  );
  await page.route('**/api/v1/students', (route) =>
    route.fulfill({ json: { students, anyReleasedOn: false } }),
  );
  await page.route('**/api/v1/me/students', (route) =>
    route.fulfill({
      json: {
        students: students.map(({ id }) => ({
          studentId: id,
          spec: { star: 5, weaponStar: 3, level: 90 },
          recruitedOn: '2025-03-01',
          updatedAt: '2026-12-20T00:00:00Z',
        })),
      },
    }),
  );
}

/** The lines among [lines] that are cut, wrapped or wider than their place. */
const cutLines = (lines: Locator) =>
  lines.evaluateAll((all) =>
    all
      .filter((e) => {
        const range = document.createRange();
        range.selectNodeContents(e);
        const cell = (e.closest('th') ?? e.parentElement ?? e).getBoundingClientRect();
        const text = range.getBoundingClientRect();
        return (
          range.getClientRects().length > 1 ||
          e.scrollWidth > e.clientWidth + 1 ||
          text.left < cell.left - 0.5 ||
          text.right > cell.right + 0.5
        );
      })
      .map((e) => e.textContent),
  );

/** Whether a press at the middle of [target] reaches it: in the window and under nothing. */
const reachable = (target: Locator) =>
  target.evaluate((e) => {
    const box = e.getBoundingClientRect();
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return box.top >= 0 && box.bottom <= window.innerHeight && e.contains(hit);
  });

/** The plate parts in [place], at rest and pressed, whose word is under 4.5:1 on its ground. */
const lowContrast = (place: Locator) =>
  place.evaluate((root) => {
    const canvas = document.createElement('canvas').getContext('2d') as CanvasRenderingContext2D;
    const light = (color: string) => {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = color;
      canvas.fillRect(0, 0, 1, 1);
      const [r, g, b] = [...canvas.getImageData(0, 0, 1, 1).data].map((each) => {
        const part = each / 255;
        return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    /** The fill drawn behind [part]: its own when pressed, else the plate's around it. */
    const ground = (part: Element) => {
      for (let at: Element | null = part; at && at !== root; at = at.parentElement) {
        const { content, backgroundColor } = getComputedStyle(at, '::before');
        if (content !== 'none' && backgroundColor !== 'rgba(0, 0, 0, 0)') return backgroundColor;
      }
      return 'no plate';
    };
    const faint: string[] = [];
    for (const part of root.querySelectorAll('.segments.is-plate .segment')) {
      const pressed = part.classList.contains('is-on');
      for (const on of [false, true]) {
        part.classList.toggle('is-on', on);
        const fill = ground(part);
        const pair = [light(getComputedStyle(part).color), light(fill)];
        const ratio = (Math.max(...pair) + 0.05) / (Math.min(...pair) + 0.05);
        if (fill === 'no plate' || ratio < 4.5)
          faint.push(
            `${part.textContent} ${on ? 'pressed' : 'at rest'}: ${ratio.toFixed(2)}, ${fill}`,
          );
      }
      part.classList.toggle('is-on', pressed);
    }
    return faint;
  });

test('a 미보유 card greys its drawn shape like its picture; an owned one keeps its colour', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  const student = (id: number, name: string) => ({
    id,
    name,
    aliases: [],
    attackType: 'explosion',
    defenseType: 'light',
    exTags: [],
    hasUniqueItem: true,
    releasedGlobal: true,
    releasedJp: true,
    role: 'striker',
    tacticRole: 'dealer',
  });
  await page.route('**/api/v1/students', (route) =>
    route.fulfill({
      json: {
        students: [student(92_001, '보유학생'), student(92_002, '미보유학생')],
        anyReleasedOn: false,
      },
    }),
  );
  await page.route('**/api/v1/me/students', (route) =>
    route.fulfill({
      json: {
        students: [
          {
            studentId: 92_001,
            spec: { star: 3 },
            recruitedOn: '2025-03-01',
            updatedAt: '2026-12-20T00:00:00Z',
          },
        ],
      },
    }),
  );
  await page.goto('/me/students');
  const shapes = main(page).locator('.mys-card .portrait-shape');
  await expect(shapes).toHaveCount(2);
  const filters = await shapes.evaluateAll((all) =>
    all.map((shape) => [
      shape.closest('.mys-card')?.classList.contains('is-missing') ? 'missing' : 'owned',
      getComputedStyle(shape).filter,
    ]),
  );
  expect(filters).toEqual([
    ['owned', 'none'],
    ['missing', 'grayscale(1) contrast(0.85)'],
  ]);
});

test('names are whole, and panels, sheet and dialog keep their ends in view', async ({ page }) => {
  test.setTimeout(180_000);
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  await serveLongNames(page);

  await test.step('names on the cards and in the table', async () => {
    for (const width of [1920, 1440, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => localStorage.removeItem('mollu-archive.my-students-view'));
      await page.goto('/me/students');
      await expect(main(page).locator('.mys-card')).toHaveCount(40);
      await page.evaluate(() => document.fonts.ready);
      const lines = main(page).locator('.mys-card :is(.portrait-base, .portrait-costume)');
      expect(await cutLines(lines), `cut card names at ${width}`).toEqual([]);
      await page.evaluate(() => localStorage.setItem('mollu-archive.my-students-view', 'table'));
      await page.reload();
      const names = main(page).locator('.mys-table-name');
      await expect(names).toHaveCount(40);
      await page.evaluate(() => document.fonts.ready);
      expect(await cutLines(names), `cut table names at ${width}`).toEqual([]);
      const over = await main(page)
        .locator('.mys-table tbody tr')
        .evaluateAll(
          (rows) =>
            rows.filter((row) => {
              const [who, stars] = [...row.children].map((cell) => cell.getBoundingClientRect());
              return who.right > stars.left + 0.5;
            }).length,
        );
      expect(over, `names over the stars at ${width}`).toBe(0);
    }
    await page.evaluate(() => localStorage.removeItem('mollu-archive.my-students-view'));
  });

  await test.step('the table shows on which sides columns are hidden', async () => {
    await page.evaluate(() => localStorage.setItem('mollu-archive.my-students-view', 'table'));
    const box = main(page).locator('.growth-scroll');
    /** The marks drawn: their distance from the names' and the box's edges, their widths and lines. */
    const cues = () =>
      main(page)
        .locator('.table-cue')
        .evaluate((frame) => {
          const names = frame.querySelector('.growth-who') as HTMLElement;
          const drawn = (which: string) => {
            const style = getComputedStyle(frame, which);
            return style.content === 'none' || style.display === 'none' ? null : style;
          };
          const [start, end] = [drawn('::before'), drawn('::after')];
          return {
            // + 0 turns a -0 (a distance just under 0, rounded) into 0, which toEqual tells apart.
            start: start && [
              Math.round(
                frame.getBoundingClientRect().left +
                  Number.parseFloat(start.left) -
                  names.getBoundingClientRect().right,
              ) + 0,
              start.width,
            ],
            end: end && [end.right, end.width, end.borderRightWidth],
            lines: [...frame.querySelectorAll('.growth-who')].every(
              (who) =>
                getComputedStyle(who).borderRightWidth === '2px' &&
                getComputedStyle(who.nextElementSibling as Element).borderLeftWidth === '0px',
            ),
          };
        });
    const [START, END] = [
      [0, '12px'],
      ['0px', '16px', '2px'],
    ];
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/me/students');
      await expect(main(page).locator('.mys-table-name')).toHaveCount(40);
      await page.evaluate(() => document.fonts.ready);
      await expect
        .poll(cues, `at the start, ${width}`)
        .toEqual({ start: null, end: END, lines: true });
      await box.evaluate((e) => e.scrollTo(150, 0));
      await expect
        .poll(cues, `in the middle, ${width}`)
        .toEqual({ start: START, end: END, lines: true });
      await box.evaluate((e) => e.scrollTo(e.scrollWidth, 0));
      await expect
        .poll(cues, `at the end, ${width}`)
        .toEqual({ start: START, end: null, lines: true });
    }
    // Forced colors keep the end line and drop both shades.
    const shades = () =>
      main(page)
        .locator('.table-cue')
        .evaluate((frame) => {
          const [start, end] = ['::before', '::after'].map((which) =>
            getComputedStyle(frame, which),
          );
          return [start.backgroundImage, end.backgroundImage, end.borderRightWidth];
        });
    await box.evaluate((e) => e.scrollTo(150, 0));
    await expect.poll(cues, 'both sides').toEqual({ start: START, end: END, lines: true });
    expect((await shades()).slice(0, 2).every((shade) => shade.includes('gradient'))).toBe(true);
    await page.emulateMedia({ forcedColors: 'active' });
    await expect.poll(shades, 'forced colors').toEqual(['none', 'none', '2px']);
    await page.emulateMedia({ forcedColors: null });
    // Cut at 1280 beside the open sidebar, whole from 1440 (the filter in the dropdown).
    await box.evaluate((e) => e.scrollTo(0, 0));
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect.poll(cues, 'at 1280').toEqual({ start: null, end: END, lines: true });
    for (const width of [1440, 1920]) {
      await page.setViewportSize({ width, height: 1080 });
      // The 40 long names make the table 25px wider than the 1121px column at 1440 (98.1: the
      // one-line stars cost width); 1920 still fits whole.
      await expect
        .poll(cues, `a table with long names, ${width}`)
        .toEqual({ start: null, end: width === 1440 ? END : null, lines: true });
      expect((await box.evaluate((e) => e.scrollWidth - e.clientWidth)) > 0).toBe(width === 1440);
      // 1136 at 1440, less the 15px of a classic scroll bar when the page has one.
      const main = await page.locator('.mys-main').evaluate((e) => e.clientWidth);
      if (width === 1440) expect([1121, 1136]).toContain(main);
      else expect(main).toBe(1152);
    }
    const column = () =>
      page.locator('.mys-body').evaluate((body) => {
        const [main, side] = [...body.children].map((each) => each.getBoundingClientRect());
        return { width: main.width, gap: side.left - main.right };
      });
    expect(await column(), 'the column of the table').toEqual({ width: 1152, gap: 24 });
    await sidePanel(page).getByRole('button', { name: '간략히' }).click();
    await expect(main(page).locator('.mys-card-button').first()).toBeVisible();
    expect(await column(), 'the column of the cards').toEqual({ width: 1026, gap: 24 });
    await page.evaluate(() => localStorage.removeItem('mollu-archive.my-students-view'));
  });

  await test.step('the side panel ends inside the window, its last group in reach', async () => {
    for (const [width, height] of [
      [1440, 900],
      [1280, 720],
      // Under 64rem the top bar is over the page.
      [960, 800],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto('/me/students');
      // The groups scroll under the fixed head row (84.2, 82.2).
      const last = sidePanel(page).getByRole('combobox', { name: '무기 종류' });
      const inPanel = async () => {
        const groups = sidePanel(page).locator('.mys-groups');
        await groups.evaluate((e) => e.scrollTo(0, e.scrollHeight));
        return reachable(last);
      };
      await expect(last).toBeAttached();
      expect(await inPanel(), `last group at ${width}, page at its top`).toBe(true);
      await page.evaluate(() => window.scrollTo(0, 400));
      expect(await inPanel(), `last group at ${width}, page scrolled`).toBe(true);
      // The import link under the panel stays in the column, inside the window (67.1a, 84.2).
      const link = page.locator('.mys-side').getByRole('button', { name: '몰루로그에서 가져오기' });
      for (const scrolled of [0, 400]) {
        await page.evaluate((y) => window.scrollTo(0, y), scrolled);
        expect(
          await reachable(link),
          `import link at ${width}×${height}, page at ${scrolled}`,
        ).toBe(true);
      }
      await link.click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toBeHidden();
    }
  });

  await test.step('the edit dialog scrolls its values, not its actions', async () => {
    for (const [width, height] of [
      [1440, 900],
      [1280, 720],
      [390, 844],
      [320, 568],
    ] as const) {
      await page.setViewportSize({ width, height });
      await page.goto('/me/students');
      await main(page).locator('.mys-card-button').first().click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      for (const name of ['내 학생에서 빼기', '취소', '저장'])
        expect(
          await reachable(dialog.getByRole('button', { name, exact: true })),
          `${name} at ${width}`,
        ).toBe(true);
      await openMore(dialog);
      const date = dialog.getByRole('textbox', { name: '모집한 날' });
      await date.scrollIntoViewIfNeeded();
      expect(await reachable(date), `모집한 날 at ${width}`).toBe(true);
      await expectFits(page, width, '내 학생 edit dialog');
    }
  });

  await test.step('on a phone the popup fills its width, errors under their row', async () => {
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/me/students');
      await main(page).locator('.mys-card-button').first().click();
      const dialog = page.getByRole('dialog');
      await openMore(dialog);
      await dialog.getByRole('textbox', { name: 'EX EX 스킬' }).fill('x');
      await dialog.getByRole('textbox', { name: '서브 서브 스킬' }).fill('11');
      await dialog.getByRole('textbox', { name: '인연 인연 랭크' }).fill('100');
      await dialog.getByRole('button', { name: '저장', exact: true }).click();
      const found = await dialog.evaluate((root) => {
        const body = root.querySelector('.mys-dialog-body') as HTMLElement;
        const style = getComputedStyle(body);
        const left = body.getBoundingClientRect().left + Number.parseFloat(style.paddingLeft);
        const right = left + body.clientWidth - 2 * Number.parseFloat(style.paddingLeft);
        const edge = (x: number, end: number) => Math.abs(x - end) <= 1;
        const boxes = (place: Element, what: string) =>
          [...place.querySelectorAll(what)].map((each) => each.getBoundingClientRect());
        const rows = [...root.querySelectorAll('fieldset.mys-pop-row')];
        const halves = boxes(root, '.mys-dialog-actions > :is(.ig-sub, .ig-final)');
        return {
          // Each row's boxes on one line, after its head, out to the body's end.
          rows: rows.map((row) => {
            const fields = boxes(row, '.mys-number');
            return (
              new Set(fields.map((field) => Math.round(field.top))).size === 1 &&
              fields[0].left > left &&
              edge(fields[fields.length - 1].right, right)
            );
          }),
          cut: [...root.querySelectorAll<HTMLInputElement>('.mys-number > input')].filter(
            (input) => input.scrollWidth > input.clientWidth,
          ).length,
          names: [...root.querySelectorAll<HTMLElement>('.mys-field-name')].filter((name) => {
            const words = document.createRange();
            words.selectNode(name.firstChild as Node);
            return words.getBoundingClientRect().right > name.getBoundingClientRect().right + 1;
          }).length,
          errors: [...root.querySelectorAll('.mys-pop-row > .field-error')].map((error) => {
            const box = error.getBoundingClientRect();
            const fields = boxes(error.parentElement as Element, '.mys-number');
            return [error.textContent, box.top >= fields[0].bottom && edge(box.left, left)];
          }),
          halves:
            halves.length === 2 &&
            edge(halves[0].left, left) &&
            edge(halves[1].right, right) &&
            edge(halves[0].width, halves[1].width) &&
            edge(halves[0].top, halves[1].top),
        };
      });
      expect(found, `the popup at ${width}`).toEqual({
        rows: [true, true, true, true],
        cut: 0,
        names: 0,
        errors: [
          ['스킬 EX: 숫자만 입력해 주세요.', true],
          ['서브 스킬은 10까지입니다.', true],
        ],
        halves: true,
      });
    }
  });

  await test.step('a missing face keeps its place in the table', async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => localStorage.setItem('mollu-archive.my-students-view', 'table'));
    await page.goto('/me/students');
    // A lazy image: WebKit asks for it, and so finds it missing, only near the window.
    await main(page)
      .locator('.mys-table-name', { hasText: /^학생8$/ })
      .scrollIntoViewIfNeeded();
    await expect(main(page).locator('.mys-table img.spec-face')).toHaveCount(1);
    await expect(main(page).locator('.mys-no-face')).toHaveCount(39);
    const places = await main(page)
      .locator('.mys-table tbody .growth-who')
      .evaluateAll((cells) => [
        ...new Set(
          cells.map((cell) => {
            const face = (cell.querySelector('.spec-face') as Element).getBoundingClientRect();
            const name = (cell.querySelector('.mys-table-name') as Element).getBoundingClientRect();
            return [face.width, face.height, Math.round(name.left - face.left)].join(' ');
          }),
        ),
      ]);
    expect(places).toEqual(['28 28 36']);
    await page.evaluate(() => localStorage.removeItem('mollu-archive.my-students-view'));
  });

  await test.step('the sheet foot covers the groups under it, in both themes', async () => {
    for (const theme of ['light', 'dark']) {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto('/me/students');
      await page.locator('html').evaluate((e, value) => e.setAttribute('data-theme', value), theme);
      await filterButton(page).click();
      const sheet = page.getByRole('dialog', { name: '필터 및 정렬' });
      await sheet.getByRole('button', { name: 'STRIKER 스트라이커' }).click();
      for (const name of [/^초기화$/, /명 보기$/])
        expect(await reachable(sheet.getByRole('button', { name }))).toBe(true);
      const ground = await sheet
        .locator('.mys-sheet-foot')
        .evaluate((e) => [
          getComputedStyle(e).backgroundColor,
          getComputedStyle(e.closest('dialog') as Element).backgroundColor,
        ]);
      expect(ground[0], `the foot's ground in ${theme}`).toBe(ground[1]);
      expect(await lowContrast(sheet), `faint words in the sheet, ${theme}`).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(sheet).toBeHidden();
      await page.setViewportSize({ width: 1440, height: 900 });
      await expect(sidePanel(page)).toBeVisible();
      expect(await lowContrast(sidePanel(page)), `faint words in the panel, ${theme}`).toEqual([]);
    }
  });
});

/** Schools with short names, for the 학교 dropdown (84.2). */
const SCHOOLS = ['Abydos', 'Gehenna', 'Millennium', 'Trinity', 'Hyakkiyako', 'Shanhaijing'];

/** 30 students over [SCHOOLS], the first one owned. */
async function serveSchools(page: Page): Promise<void> {
  const students = Array.from({ length: 30 }, (_, i) => ({
    id: 93_000 + i,
    name: `학생${i}`,
    aliases: [],
    attackType: 'explosion',
    defenseType: 'light',
    exTags: [],
    hasUniqueItem: true,
    releasedGlobal: true,
    releasedJp: true,
    role: 'striker',
    tacticRole: 'dealer',
    position: 'front',
    school: SCHOOLS[i % SCHOOLS.length],
  }));
  await page.route('**/api/v1/students', (route) =>
    route.fulfill({ json: { students, anyReleasedOn: false } }),
  );
  await page.route('**/api/v1/me/students', (route) =>
    route.fulfill({
      json: {
        students: [{ studentId: 93_000, spec: { star: 3 }, updatedAt: '2026-12-20T00:00:00Z' }],
      },
    }),
  );
}

/** The groups of 84.2 after 이름 검색 (보기 방식 sits in the top row at the step 2 width). */
const GROUPS = ['정렬', '보유', '모집 유형', '클래스', '공격 타입', '방어 타입', '지형 적성'];

for (const theme of ['light', 'dark'] as const)
  test(`the 학생부 panel with 내 학생's own groups, the count line under the h1, ${theme} (84)`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    if (theme === 'dark') await applyDarkTheme(page);
    await signUp(page, MEMBER_SUBJECT, '학생회원');
    await serveSchools(page);
    for (const width of [1920, 1440, 800, 390, 320]) {
      await page.setViewportSize({ width, height: 700 });
      await page.goto('/me/students');
      await expect(main(page).locator('.mys-card')).toHaveCount(30);
      await page.evaluate(() => document.fonts.ready);
      // No lead: the h1, then (past the step 2 row) the count line (84.1).
      const top = await page.locator('.mys').evaluate((root) => ({
        lead: root.querySelector('.mys-lead') !== null,
        h1: root.querySelector('h1')?.textContent,
        after: root.querySelector('h1')?.nextElementSibling?.className,
        first: [...(root.querySelector('.mys-main')?.children ?? [])].find(
          (each) => !each.matches('.mys-top'),
        )?.className,
      }));
      expect(top, `the top at ${width}`).toEqual({
        lead: false,
        h1: '내 학생',
        after: expect.stringMatching(/^mys-body/),
        first: 'mys-count-line',
      });

      let place: Locator;
      let head: Locator | null = null;
      let scroller: Locator | null = null;
      let groups = GROUPS;
      if (width >= 1440) {
        place = sidePanel(page);
        head = place.locator('.mys-panel-head');
        scroller = place.locator('.mys-groups');
        groups = ['보기 방식', ...GROUPS];
      } else if (width >= 640) {
        await filterButton(page).click();
        place = page.locator('.mys-dropdown');
      } else {
        await filterButton(page).click();
        place = page.getByRole('dialog', { name: '필터 및 정렬', exact: true });
        head = place.locator('.dialog-title');
        scroller = place.locator('.mys-sheet-body');
        groups = ['보기 방식', ...GROUPS];
      }
      await expect(place).toBeVisible();
      await expect(place.locator('legend'), `groups at ${width}`).toHaveText(groups);
      for (const name of ['최신순', '이름순', '★순 성급순', '모집순'])
        await expect(place.getByRole('button', { name })).toBeVisible();
      const boxes = ['학교', '포지션', '역할', '무기 종류'];
      for (const name of boxes) await expect(place.getByRole('combobox', { name })).toHaveCount(1);
      // 내 학생 keeps its count line: no count beside the title (84.2).
      await expect(page.locator('.mys-total')).toHaveCount(0);

      if (head && scroller) {
        const before = (await head.boundingBox())?.y;
        await scroller.evaluate((e) => {
          e.scrollTop = e.scrollHeight;
        });
        expect(
          await scroller.evaluate((e) => e.scrollTop),
          `groups scroll at ${width}`,
        ).toBeGreaterThan(0);
        await expect(place.getByRole('combobox', { name: '무기 종류' })).toBeInViewport();
        expect((await head.boundingBox())?.y, `head row stays at ${width}`).toBe(before);
      }

      // None, one and three picks, the box on one line each time.
      const school = place.getByRole('combobox', { name: '학교' });
      await expect(school).toHaveText('전체');
      await school.click();
      await page.getByRole('option', { name: '아비도스' }).click();
      await expect(school).toHaveText('아비도스');
      await expect(main(page).locator('.mys-card')).toHaveCount(5);
      for (const name of ['게헨나', '밀레니엄']) await page.getByRole('option', { name }).click();
      await expect(school).toHaveText('아비도스 외 2');
      await expect(main(page).locator('.mys-card')).toHaveCount(15);
      await school.click();
      await expect(school).toHaveAttribute('aria-expanded', 'false');
      const wrapped = await school.locator('.dropdown-words').evaluate((e) => {
        const range = document.createRange();
        range.selectNodeContents(e);
        return range.getClientRects().length > 1 || e.scrollWidth > e.clientWidth + 1;
      });
      expect(wrapped, `school box cut at ${width}`).toBe(false);
      // No sideways scroll and no axe finding, the filter open.
      await expectFits(page, width, `내 학생 filter ${theme}`);
    }
  });

test('the selection mode registers and removes many through the server (84.4)', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/me/students');
  const entry = main(page).getByRole('button', { name: '여러 명 선택' });
  const bar = main(page).getByRole('region', { name: '선택한 학생' });
  const owned = main(page).locator('.mys-card:not(.is-missing)');

  await entry.click();
  const grey = main(page).locator('.mys-card.is-missing .mys-card-button');
  await grey.nth(0).click();
  await grey.nth(1).click();
  await expect(bar.getByText('2명 선택 · 미보유 2')).toBeVisible();
  await bar.getByRole('button', { name: '2명 등록' }).click();
  await expect(
    page.locator('.toast-text', { hasText: '2명을 보유로 등록했습니다.' }),
  ).toBeVisible();
  await expect(bar).toHaveCount(0);
  await expect(entry).toBeFocused();
  await page.reload();
  await expect(owned).toHaveCount(2);

  await entry.click();
  for (const at of [0, 1]) await owned.nth(at).locator('.mys-card-button').click();
  await bar.getByRole('button', { name: '2명 빼기' }).click();
  const confirm = page.getByRole('alertdialog', { name: '2명을 내 학생에서 뺄까요?' });
  await expect(confirm.getByRole('button', { name: '취소' })).toBeFocused();
  await confirm.getByRole('button', { name: '2명 빼기' }).click();
  await expect(
    page.locator('.toast-text', { hasText: '2명을 내 학생에서 뺐습니다.' }),
  ).toBeVisible();
  await expect(confirm).toBeHidden();
  await page.reload();
  await expect(main(page).locator('.mys-card').first()).toBeVisible();
  await expect(owned).toHaveCount(0);
});

/** 12 students, 4 owned, a costume and a long name among them; adds and removes kept in the page. */
async function serveSelect(page: Page, total = 12, owned = 4): Promise<void> {
  const names = ['이오리(수영복)', '미사카 미코토', '하나에(크리스마스)', '쇼쿠호 미사키'];
  const students = Array.from({ length: total }, (_, i) => ({
    id: 94_000 + i,
    name: names[i] ?? `학생${i}`,
    aliases: [],
    attackType: 'explosion',
    defenseType: 'light',
    exTags: [],
    hasUniqueItem: true,
    releasedGlobal: true,
    releasedJp: true,
    role: 'striker',
    tacticRole: 'dealer',
  }));
  const mine = new Map(
    Array.from({ length: owned }, (_, i) => [
      94_000 + i,
      {
        studentId: 94_000 + i,
        spec: { star: 5, weaponStar: 2, weaponLevel: 40, level: 80 },
        recruitedOn: '2025-03-01',
        updatedAt: '2026-12-20T00:00:00Z',
      },
    ]),
  );
  const list = () => ({ students: [...mine.values()] });
  await page.route('**/api/v1/students', (route) =>
    route.fulfill({ json: { students, anyReleasedOn: false } }),
  );
  await page.route('**/api/v1/me/students', (route) => route.fulfill({ json: list() }));
  await page.route('**/api/v1/me/students/add', (route) => {
    for (const id of route.request().postDataJSON().studentIds as number[])
      mine.set(id, {
        studentId: id,
        spec: { star: 1 } as never,
        recruitedOn: '2026-12-24',
        updatedAt: '2026-12-24T00:00:00Z',
      });
    return route.fulfill({ json: list() });
  });
  await page.route('**/api/v1/me/students/remove', (route) => {
    for (const id of route.request().postDataJSON().studentIds as number[]) mine.delete(id);
    return route.fulfill({ json: list() });
  });
}

/** The colour [token] resolves to on the page now. */
const tokenColour = (page: Page, token: string) =>
  page.evaluate((name) => {
    const probe = document.createElement('i');
    probe.style.color = `var(${name})`;
    document.body.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }, token);

for (const theme of ['light', 'dark'] as const)
  test(`the selection mode and the compact popup at 1440, 1024, 390 and 320, ${theme} (84.4, 84.5)`, async ({
    page,
  }) => {
    test.setTimeout(300_000);
    if (theme === 'dark') await applyDarkTheme(page);
    await signUp(page, MEMBER_SUBJECT, '학생회원');
    await serveSelect(page);
    for (const width of [1440, 1024, 390, 320]) {
      const phone = width < 640;
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/me/students');
      await expect(main(page).locator('.mys-card')).toHaveCount(12);
      // Measured in the real face, not a fallback that is still loading.
      await page.evaluate(() => document.fonts.ready);
      expect(
        await page.evaluate(() => document.fonts.check('500 16px "GyeonggiTitle"')),
        'GyeonggiTitle loaded',
      ).toBe(true);
      const bar = main(page).getByRole('region', { name: '선택한 학생' });

      await test.step(`selection mode at ${width}`, async () => {
        const entry = main(page).locator('.mys-select');
        await expect(entry).toHaveText(phone ? '선택' : '여러 명 선택');
        await entry.click();
        await expect(entry).toHaveText('선택 끝내기');
        const missing = main(page).locator('.mys-card.is-missing .mys-card-button').first();
        const ownedCard = main(page).locator('.mys-card:not(.is-missing) .mys-card-button').first();
        await missing.click();
        await ownedCard.click();
        await expect(missing).toHaveAttribute('aria-pressed', 'true');
        await expect(bar.getByText('2명 선택 · 미보유 1 · 보유 1')).toBeVisible();
        // A blue edge on the 미보유, a red one on the 보유.
        const edge = (card: Locator) => card.evaluate((e) => getComputedStyle(e).borderTopColor);
        expect(await edge(missing), `미보유 edge at ${width}`).toBe(
          await tokenColour(page, '--focus'),
        );
        expect(await edge(ownedCard), `보유 edge at ${width}`).toBe(
          await tokenColour(page, '--error'),
        );
        // The one yellow while no window is open.
        await expect(page.locator('.ig-final:visible')).toHaveCount(1);

        const place = await page.evaluate(() => {
          const box = (what: string) =>
            (document.querySelector(what) as Element).getBoundingClientRect();
          const [bar, column, picks, actions] = [
            box('.mys-bar'),
            box('.mys-main'),
            box('.mys-bar-picks'),
            box('.mys-bar-actions'),
          ];
          return {
            inColumn: bar.left >= column.left - 1 && bar.right <= column.right + 1,
            inWindow: bar.left >= 0 && bar.right <= document.documentElement.clientWidth,
            rows: actions.top >= picks.bottom - 1 ? 2 : 1,
            actionsIn: actions.left >= bar.left && actions.right <= bar.right + 1,
            // The count and select-all on one line, so the narrow form has two rows (84.4);
            // select-all may drop under the count only in a bar under 25rem.
            countLine: Math.abs(box('.mys-bar-count').top - box('.mys-bar-all').top) < 12 ? 1 : 2,
            narrow: bar.width < 25 * 16,
            // Room left between the bar's inner edge and its widest-reaching part, wrapped or not.
            spare: Math.round(
              Math.min(
                ...[...document.querySelectorAll('.mys-bar-picks > *, .mys-bar-actions > *')]
                  .map((part) => part.getBoundingClientRect())
                  .filter((part) => part.width > 0)
                  .map((part) => bar.right - 1 - 12 - part.right),
              ),
            ),
          };
        });
        expect(place, `the bar at ${width}`).toEqual({
          inColumn: !phone || place.inColumn,
          inWindow: true,
          // Wide: one row, or the two-row form where one row does not fit the column (84.4).
          rows: phone ? 2 : place.rows,
          actionsIn: true,
          countLine: place.narrow ? place.countLine : 1,
          narrow: place.narrow,
          spare: Math.max(place.spare, 0),
        });
        test
          .info()
          .annotations.push({ type: `bar spare at ${width}`, description: `${place.spare}px` });
        // The slack the flush buttons hide: the widest picks row's parts and gaps against the bar's inner width.
        const slack = await page.evaluate(() => {
          const bar = document.querySelector('.mys-bar') as HTMLElement;
          const style = getComputedStyle(bar);
          const inner =
            bar.clientWidth -
            Number.parseFloat(style.paddingLeft) -
            Number.parseFloat(style.paddingRight);
          const rows = new Map<number, number[]>();
          for (const part of document.querySelectorAll('.mys-bar-picks > *')) {
            const box = part.getBoundingClientRect();
            if (box.width === 0) continue;
            const row = Math.round(box.top / 8);
            rows.set(row, [...(rows.get(row) ?? []), box.width]);
          }
          const widest = Math.max(
            ...[...rows.values()].map(
              (widths) => widths.reduce((sum, each) => sum + each, 0) + 12 * (widths.length - 1),
            ),
          );
          return `content ${Math.round(widest)}px of inner ${Math.round(inner)}px`;
        });
        test.info().annotations.push({ type: `bar picks row at ${width}`, description: slack });
        if (phone) {
          const button = filterButton(page);
          const [over, under] = [await button.boundingBox(), await bar.boundingBox()];
          expect(
            (over?.y ?? 0) + (over?.height ?? 0),
            'filter button above the bar',
          ).toBeLessThanOrEqual(under?.y ?? 0);
          await button.click();
          const sheet = page.getByRole('dialog', { name: '필터 및 정렬' });
          await expect(sheet).toBeVisible();
          await page.keyboard.press('Escape');
          await expect(sheet).toBeHidden();
        }
        await expectFits(page, width, `selection mode ${theme}`);

        const all = bar.getByRole('button', {
          name: /^보이는 학생 모두 선택( \(12\))?$/,
        });
        await all.click();
        await expect(all).toHaveAttribute('aria-disabled', 'true');
        await expect(bar.getByText('12명 선택 · 미보유 8 · 보유 4')).toBeVisible();
        await bar.getByRole('button', { name: '4명 빼기' }).click();
        const confirm = page.getByRole('alertdialog', { name: '4명을 내 학생에서 뺄까요?' });
        await expect(confirm).toContainText(
          '미사카 미코토, 쇼쿠호 미사키, 이오리(수영복), 하나에(크리스마스)의 레벨·스킬·장비',
        );
        await expect(confirm).toContainText('선택한 미보유 8명은 함께 등록됩니다.');
        await expect(confirm.getByRole('button', { name: '취소' })).toBeFocused();
        await expectFits(page, width, `remove confirm ${theme}`);
        await page.keyboard.press('Escape');
        await expect(confirm).toBeHidden();
        await expect(bar.getByRole('button', { name: '4명 빼기' })).toBeFocused();
        // Esc again leaves the mode, the focus back on its button.
        await page.keyboard.press('Escape');
        await expect(bar).toHaveCount(0);
        await expect(entry).toBeFocused();
      });

      await test.step(`compact popup at ${width}`, async () => {
        const card = main(page).locator('.mys-card-button').nth(2);
        await card.click();
        const popup = page.getByRole('dialog', { name: '이오리(수영복)' });
        await expect(popup).toBeVisible();
        const box = await popup.boundingBox();
        if (phone) {
          // The shared sheet spans the root box: the window less any kept scrollbar room.
          const root = await page.evaluate(() =>
            Math.round(document.documentElement.getBoundingClientRect().width),
          );
          test.info().annotations.push({
            type: `sheet at ${width}`,
            description: `sheet ${box?.width}, root ${root}`,
          });
          expect(Math.round(box?.width ?? 0), `a full-width sheet (root ${root})`).toBe(root);
          expect(Math.round((box?.y ?? 0) + (box?.height ?? 0)), 'on the foot').toBe(800);
        } else {
          expect(Math.round(box?.width ?? 0), 'popup width').toBe(360);
          // Centred as the browser centres every shared modal Dialog: equal auto margins in its
          // fixed box, whether or not that box takes the page's kept scrollbar room.
          const centre = await popup.evaluate((dialog) => {
            const style = getComputedStyle(dialog);
            const edges = dialog.getBoundingClientRect();
            return {
              margins: [Number.parseFloat(style.marginLeft), Number.parseFloat(style.marginRight)],
              numbers: `inner ${window.innerWidth}, client ${document.documentElement.clientWidth}, left ${edges.left}, right ${edges.right}`,
            };
          });
          test.info().annotations.push({ type: 'popup centre', description: centre.numbers });
          expect(
            Math.abs(centre.margins[0] - centre.margins[1]),
            `popup margins (${centre.numbers})`,
          ).toBeLessThan(2);
          // 「내 학생에서 빼기」, 취소 and 저장 on one row.
          const tops = await popup
            .locator('.mys-dialog-actions > *')
            .evaluateAll((all) =>
              all
                .map((e) => e.getBoundingClientRect())
                .map((r) => Math.round((r.top + r.bottom) / 8)),
            );
          expect(new Set(tops).size, 'popup actions in one row').toBe(1);
        }
        // The name on one line in the head.
        const name = popup.locator('.mys-pop-name');
        expect(await name.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
        const stars = popup.getByRole('radiogroup', { name: '성급' });
        const weapon = popup.getByRole('radiogroup', { name: '전무' });
        await expect(stars.getByRole('radio', { name: '5성' })).toBeFocused();
        await weapon.getByRole('radio', { name: '전무 3' }).click();
        await expect(weapon.getByRole('radio', { name: '전무 3' })).toHaveAttribute(
          'aria-checked',
          'true',
        );
        // The set one pressed again lowers it by one.
        await weapon.getByRole('radio', { name: '전무 3' }).click();
        await expect(weapon.getByRole('radio', { name: '전무 2' })).toHaveAttribute(
          'aria-checked',
          'true',
        );
        await stars.getByRole('radio', { name: '5성' }).focus();
        await page.keyboard.press('ArrowLeft');
        await expect(stars.getByRole('radio', { name: '4성' })).toHaveAttribute(
          'aria-checked',
          'true',
        );
        // Under ★5 전무 is cleared but still pressable: a press fills 성급 again.
        await expect(weapon.getByRole('radio', { checked: true })).toHaveCount(0);
        await weapon.getByRole('radio', { name: '전무 1' }).click();
        await expect(stars.getByRole('radio', { name: '5성' })).toHaveAttribute(
          'aria-checked',
          'true',
        );
        await expect(popup.getByRole('textbox', { name: /전무 레벨/ })).toHaveCount(0);

        const more = popup.getByRole('button', { name: /더 보기|접기/ });
        if ((await more.getAttribute('aria-expanded')) === 'false') await more.click();
        await expect(more).toHaveText(/접기/);
        await expect(popup.getByRole('textbox', { name: '모집한 날' })).toBeVisible();
        await expectFits(page, width, `compact popup ${theme}`);
        // Nothing in a row lies over another part of it (the stars at 320).
        const overlaps = await popup.evaluate((root) =>
          [...root.querySelectorAll('.mys-pop-row')].flatMap((row) => {
            const parts = [...row.children]
              .filter((part) => !part.matches('legend, .field-error, .hint'))
              .map((part) => part.getBoundingClientRect())
              .filter((box) => box.width > 0);
            return parts.flatMap((a, i) =>
              parts
                .slice(i + 1)
                .filter(
                  (b) =>
                    a.left < b.right - 1 &&
                    b.left < a.right - 1 &&
                    a.top < b.bottom - 1 &&
                    b.top < a.bottom - 1,
                )
                .map(() => row.textContent?.slice(0, 12)),
            );
          }),
        );
        expect(overlaps, `row parts over each other at ${width}`).toEqual([]);
        // 44px stars (rules.md press areas).
        const star = await popup.locator('.mys-pop-stars .star-pick-s').first().boundingBox();
        expect([Math.round(star?.width ?? 0), Math.round(star?.height ?? 0)]).toEqual([44, 44]);
        await popup.getByRole('button', { name: '취소', exact: true }).click();
        await expect(popup).toBeHidden();
        await expect(card).toBeFocused();
        // The longest costume name stays whole in the head, before the ×, with its title.
        await main(page).locator('.mys-card-button').nth(3).click();
        const long = page.getByRole('dialog', { name: '하나에(크리스마스)' });
        await expect(long.locator('.mys-pop-name')).toHaveAttribute('title', '하나에(크리스마스)');
        const fits = await long.evaluate((root) => {
          const name = (root.querySelector('.mys-pop-name') as Element).getBoundingClientRect();
          const close = (
            root.querySelector('.dialog-head button') as Element
          ).getBoundingClientRect();
          return name.right <= close.left && name.height < 40;
        });
        expect(fits, `long name at ${width}`).toBe(true);
        await page.keyboard.press('Escape');
        await expect(long).toBeHidden();
        // Remembered on this device.
        await page.reload();
        await main(page).locator('.mys-card-button').nth(2).click();
        await expect(
          page
            .getByRole('dialog', { name: '이오리(수영복)' })
            .getByRole('button', { name: /접기/ }),
        ).toHaveAttribute('aria-expanded', 'true');
        // The last star of both rows stays inside the body's content box;
        // under 24rem the head word has its own line (my-students-scrollbar.spec.ts: a real scrollbar).
        const rows = await page.getByRole('dialog', { name: '이오리(수영복)' }).evaluate((root) => {
          const body = root.querySelector('.mys-dialog-body') as HTMLElement;
          const style = getComputedStyle(body);
          const end =
            body.getBoundingClientRect().left + body.clientWidth - parseFloat(style.paddingRight);
          return {
            sideways: body.scrollWidth - body.clientWidth,
            stars: [...body.querySelectorAll('.mys-pop-stars')].map((stars) => {
              const last = stars.querySelector('.star-pick-s:last-child') as HTMLElement;
              const head = stars.parentElement?.querySelector('.mys-pop-head') as HTMLElement;
              return {
                past: Math.max(0, Math.round(last.getBoundingClientRect().right - end)),
                stacked:
                  head.getBoundingClientRect().bottom <= stars.getBoundingClientRect().top + 1,
              };
            }),
          };
        });
        const row = { past: 0, stacked: width < 384 };
        expect.soft(rows.stars, `star rows at ${width}`).toEqual([row, row]);
        expect.soft(rows.sideways, `sideways scroll at ${width}`).toBe(0);
        await page.keyboard.press('Escape');

        // A 보유 press asks before 빼기; a 미보유 press adds and undoes at once.
        await main(page).locator('.mys-card-button').nth(0).click();
        await page
          .getByRole('dialog', { name: '미사카 미코토' })
          .getByRole('button', { name: '내 학생에서 빼기' })
          .click();
        const ask = page.getByRole('alertdialog', { name: '미사카 미코토를 내 학생에서 뺄까요?' });
        await expect(ask.getByRole('button', { name: '빼기', exact: true })).toBeVisible();
        await ask.getByRole('button', { name: '취소' }).click();
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog')).toHaveCount(0);

        await main(page)
          .getByRole('button', { name: /^학생4 ?, 미보유/ })
          .click();
        const added = page.getByRole('dialog', { name: '학생4' });
        await expect(added.getByText('보유로 추가했습니다')).toBeVisible();
        await added.getByRole('button', { name: '내 학생에서 빼기' }).click();
        await expect(added).toBeHidden();
        await expect(
          main(page).getByRole('button', { name: /^학생4 ?, 미보유, 눌러서 보유로 추가$/ }),
        ).toBeVisible();
      });
    }
  });

test('a failed register keeps the picks, and picks keep a visible edge in forced colours (84.4)', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  await serveSelect(page);
  // The later route answers first.
  await page.route('**/api/v1/me/students/add', (route) => route.fulfill({ status: 500 }));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/me/students');
  await main(page).locator('.mys-select').click();
  const missing = main(page).locator('.mys-card.is-missing .mys-card-button').first();
  await missing.click();
  const bar = main(page).getByRole('region', { name: '선택한 학생' });
  await bar.getByRole('button', { name: '1명 등록' }).click();
  await expect(
    page.locator('.toast-text', { hasText: '학생을 추가하지 못했습니다.' }),
  ).toBeVisible();
  await expect(bar.getByText('1명 선택 · 미보유 1')).toBeVisible();
  await expect(missing).toHaveAttribute('aria-pressed', 'true');

  await page.emulateMedia({ forcedColors: 'active' });
  const edge = await missing.evaluate((card) => {
    const style = getComputedStyle(card);
    const check = card.querySelector('.mys-check') as Element;
    return [style.borderTopStyle, style.borderTopWidth, getComputedStyle(check).display];
  });
  expect(edge).toEqual(['solid', '2px', 'block']);
  await expectFits(page, 1440, 'selection mode, forced colours');
  await page.emulateMedia({ forcedColors: 'none' });
});

test('the phone bar keeps each final on one line inside its edge with 2 and 3 digit counts (84.4)', async ({
  page,
}) => {
  await signUp(page, MEMBER_SUBJECT, '학생회원');
  // The measured widths, in the run's output.
  page.on('console', (message) => {
    if (message.text().startsWith('bar ')) console.log(message.text());
  });
  // The whole roster picked gives 3 digit counts on both finals (215: 110 out, 105 in).
  for (const [total, owned, width] of [
    [30, 12, 320],
    [215, 110, 320],
    // The widest pair a whole roster gives: two 3 digit counts of wide digits.
    [388, 188, 320],
    [215, 110, 390],
  ]) {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await serveSelect(page, total, owned);
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/me/students');
    await expect(main(page).locator('.mys-card')).toHaveCount(total);
    await page.evaluate(() => document.fonts.ready);
    await main(page).locator('.mys-select').click();
    await main(page).locator('.mys-card-button').first().click();
    const bar = main(page).getByRole('region', { name: '선택한 학생' });
    await bar.getByRole('button', { name: /^보이는 학생 모두 선택/ }).click();
    await expect(bar.getByRole('button', { name: `${owned}명 빼기` })).toBeVisible();
    await expect(bar.getByRole('button', { name: `${total - owned}명 등록` })).toBeVisible();
    const found = await bar.evaluate((root) => {
      const style = getComputedStyle(root);
      const right = root.getBoundingClientRect().right - Number.parseFloat(style.paddingRight);
      const widths = [...root.querySelectorAll('.mys-bar-actions > button')].map((button) => {
        const words = document.createRange();
        words.selectNodeContents(button);
        return `${button.textContent} ${Math.round(button.getBoundingClientRect().width)}/${Math.round(words.getBoundingClientRect().width)}`;
      });
      console.log(
        `bar ${Math.round(right - root.getBoundingClientRect().left)}: ${widths.join(', ')}`,
      );
      return [...root.querySelectorAll('.mys-bar-actions > button')].map((button) => {
        const words = document.createRange();
        words.selectNodeContents(button);
        const lines = new Set([...words.getClientRects()].map((line) => Math.round(line.top)));
        const own = getComputedStyle(button);
        const room =
          button.clientWidth -
          Number.parseFloat(own.paddingLeft) -
          Number.parseFloat(own.paddingRight);
        return [
          button.textContent,
          lines.size,
          button.getBoundingClientRect().right <= right + 1,
          words.getBoundingClientRect().width <= room + 0.5,
        ];
      });
    });
    expect(found, `${total} picked at ${width}`).toEqual([
      ['취소', 1, true, true],
      [`${owned}명 빼기`, 1, true, true],
      [`${total - owned}명 등록`, 1, true, true],
    ]);
    // 12px side padding everywhere, sm words (the one control height, 96).
    const looks = await bar
      .locator('.mys-bar-actions > button')
      .evaluateAll((buttons) =>
        buttons.map(
          (button) =>
            `${getComputedStyle(button).paddingLeft} ${getComputedStyle(button).fontSize}`,
        ),
      );
    // A 3 digit count steps down to xs only in the 320 bar (84.4 phone rule).
    const size = total >= 100 && width === 320 ? '14px' : '16px';
    expect(looks, `padding and size at ${width}`).toEqual(Array(3).fill(`12px ${size}`));
    await expectFits(page, width, `phone bar with ${total}`);
  }
});
