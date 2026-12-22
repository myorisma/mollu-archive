import { expect, type Locator, type Page, test } from '@playwright/test';
import { uiIconKey } from './global-setup';
import { applyDarkTheme } from './theme-attribute';

// 학생부 in the browser (spec 7 "학생부"; Step 12 plan 5.1; direction.md 68.1): every student as a
// link card, 예정 ones (not out in Korea) first and marked 예정, the filters and the order kept in
// the address through a reload and Back, the three states, and the names whole from 320 to 1920.
// The list is made up and served by the test, so the run's own students do not matter. Chromium
// puts a space after the name block in a card's name.

const LONG_NAMES = [
  '세리나(크리스마스)',
  '미사카 미코토',
  '쇼쿠호 미사키',
  '하나에(크리스마스)',
  '사쿠라코(아이돌)',
  '주리(아르바이트)',
  '후우카(새해)',
];

type Made = { id: number; name: string } & Record<string, unknown>;

const made = (id: number, name: string, changes: Record<string, unknown> = {}): Made => ({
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
  position: 'front',
  releasedOn: `2024-01-${String((id % 28) + 1).padStart(2, '0')}`,
  ...changes,
});

/** Every school code with a short name, the long ones among them, and one for 그 외. */
const SCHOOL_CODES = [
  'Abydos',
  'Gehenna',
  'Millennium',
  'Trinity',
  'Hyakkiyako',
  'Shanhaijing',
  'RedWinter',
  'Valkyrie',
  'SRT',
  'Arius',
  'Highlander',
  'WildHunt',
  'Tokiwadai',
  'Odyssey',
  'Sakugawa',
  'ETC',
];

/**
 * 40 students: two 예정, one SPECIAL with a short alias, the long names, the rest plain; the plain
 * ones go to every school in turn.
 */
const STUDENTS: Made[] = [
  made(95_001, '가나다', { releasedGlobal: false, releasedOn: null }),
  made(95_002, '라마바', { releasedGlobal: false, releasedOn: null }),
  made(95_003, '사아자(수영복)', { role: 'special', aliases: ['수사아'], position: 'back' }),
  ...LONG_NAMES.map((name, at) => made(95_010 + at, name)),
  ...Array.from({ length: 30 }, (_, at) =>
    made(95_100 + at, `학생${at}`, { school: SCHOOL_CODES[at % SCHOOL_CODES.length] }),
  ),
];

async function serve(page: Page, answer: () => Promise<void> | void = () => {}): Promise<void> {
  await page.route('**/api/v1/students', async (route) => {
    await answer();
    await route.fulfill({ json: { students: STUDENTS, anyReleasedOn: true } });
  });
}

const main = (page: Page) => page.getByRole('main');
const grid = (page: Page) => main(page).getByRole('list', { name: '학생 목록' });
const cards = (page: Page) => grid(page).getByRole('link');
const count = (page: Page) => main(page).locator('.mys-count');
const sidePanel = (page: Page) => page.getByRole('region', { name: '필터 및 정렬' });

/** The lines among [lines] that wrap or are wider than their box. */
const cutLines = (lines: Locator) =>
  lines.evaluateAll((all) =>
    all
      .filter((e) => {
        const range = document.createRange();
        range.selectNodeContents(e);
        return range.getClientRects().length > 1 || e.scrollWidth > e.clientWidth + 1;
      })
      .map((e) => e.textContent),
  );

test('the menu opens 학생부: 예정 first, marked 예정, every card a link', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('link', { name: '학생부', exact: true }).first().click();
  await expect(page).toHaveURL(/\/students$/);
  await expect(main(page).getByRole('heading', { level: 1, name: '학생부' })).toBeFocused();
  await expect(cards(page)).toHaveCount(STUDENTS.length);
  await expect(count(page)).toHaveText(`${STUDENTS.length}명 최신순`);
  await expect(cards(page).nth(0)).toHaveAccessibleName(/^라마바 ?, 예정$/);
  await expect(cards(page).nth(1)).toHaveAccessibleName(/^가나다 ?, 예정$/);
  await expect(cards(page).nth(0)).toHaveAttribute('href', '/students/95002');
  await expect(main(page).locator('.book-card .plate-tag')).toHaveText(['예정', '예정']);
  // Hover turns the name --link-hover (68.1 "Card").
  const name = cards(page).nth(2).locator('.portrait-base');
  const rest = await name.evaluate((e) => getComputedStyle(e).color);
  await cards(page).nth(2).hover();
  const hover = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--link-hover)';
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  await expect(name).toHaveCSS('color', hover);
  expect(rest).not.toBe(hover);
  await expect(sidePanel(page)).toBeVisible();
  await expect(sidePanel(page).getByRole('button', { name: '★순' })).toHaveCount(0);
  await expect(sidePanel(page).getByText('보유', { exact: true })).toHaveCount(0);
});

test('the filters stay in the address through a reload and Back from a card', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/students');
  await expect(cards(page)).toHaveCount(STUDENTS.length);
  await sidePanel(page).getByRole('button', { name: '이름순' }).click();
  await sidePanel(page)
    .getByRole('button', { name: /^SPECIAL/ })
    .click();
  await expect(page).toHaveURL(/\/students\?sort=name&class=special$/);
  await expect(cards(page)).toHaveCount(1);

  await page.reload();
  await expect(cards(page)).toHaveCount(1);
  await expect(count(page)).toHaveText('1명 이름순');
  await expect(sidePanel(page).getByRole('button', { name: '이름순' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // Until the detail is built (W2) its address is the not-found one, which goes home in place
  // of its entry; Back comes to the same filtered grid.
  await cards(page).first().click();
  await expect(page).toHaveURL(/\/$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/students\?sort=name&class=special$/);
  await expect(cards(page)).toHaveCount(1);
});

test('the name field keeps every key typed at speed', async ({ page }) => {
  await serve(page);
  await page.goto('/students');
  await expect(cards(page)).toHaveCount(STUDENTS.length);
  const search = sidePanel(page).getByRole('textbox', { name: '이름 검색' });
  await search.pressSequentially('학생12학생');
  await expect(search).toHaveValue('학생12학생');
  await expect(page).toHaveURL(/\?q=%ED%95%99%EC%83%9D12%ED%95%99%EC%83%9D$/);
  await search.press('Backspace');
  await search.press('Backspace');
  await search.pressSequentially('abc');
  await expect(search).toHaveValue('학생12abc');
});

test('학생부 collapses the sidebar where its panel would not fit beside it, as 내 학생', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.goto('/students');
  const frame = page.locator('.site-frame');
  await expect(frame).toHaveAttribute('data-rail', 'true');
  await expect(sidePanel(page)).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('mollu-archive.nav-collapsed'))).toBe(null);
  await page.setViewportSize({ width: 1440, height: 800 });
  await expect(frame).not.toHaveAttribute('data-rail', /.*/);
});

test('a short alias finds the student, and no match offers 필터 초기화', async ({ page }) => {
  await serve(page);
  await page.goto('/students');
  const search = sidePanel(page).getByRole('textbox', { name: '이름 검색' });
  await search.fill('수사아');
  await expect(cards(page)).toHaveCount(1);
  await expect(cards(page).first()).toHaveAccessibleName('사아자(수영복)');
  await search.fill('없는학생');
  await expect(page).toHaveURL(/q=/);
  await expect(main(page).getByText('조건에 맞는 학생이 없습니다.')).toBeVisible();
  await main(page).getByRole('button', { name: '필터 초기화' }).click();
  await expect(page).toHaveURL(/\/students$/);
  await expect(cards(page)).toHaveCount(STUDENTS.length);
});

test('loading keeps the panel, a failed load offers 다시 시도', async ({ page }) => {
  let release: (() => void) | undefined;
  let fail = true;
  await page.route('**/api/v1/students', async (route) => {
    if (fail) {
      await new Promise<void>((done) => {
        release = done;
      });
      await route.fulfill({ status: 500, json: { title: 'down' } });
      return;
    }
    await route.fulfill({ json: { students: STUDENTS, anyReleasedOn: true } });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/students');
  await expect(main(page).getByRole('status')).toHaveText('불러오는 중입니다.');
  // The count line keeps its height, so what comes under it does not move when the grid comes
  // (68.1 "States").
  const countBottom = () => count(page).evaluate((e) => e.getBoundingClientRect().bottom);
  const loadingBottom = await countBottom();
  await expect(sidePanel(page)).toBeVisible();
  await expect.poll(() => typeof release).toBe('function');
  release?.();
  const alert = main(page).getByRole('alert');
  await expect(alert).toBeVisible();
  fail = false;
  await alert.getByRole('button', { name: '다시 시도' }).click();
  await expect(cards(page)).toHaveCount(STUDENTS.length);
  expect(await countBottom()).toBe(loadingBottom);
});

for (const theme of ['light', 'dark'] as const)
  test(`names are whole and nothing goes past the window, 320 to 1920, ${theme}`, async ({
    page,
  }) => {
    if (theme === 'dark') await applyDarkTheme(page);
    await serve(page);
    for (const width of [1920, 1440, 1280, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/students');
      await expect(cards(page)).toHaveCount(STUDENTS.length);
      await page.evaluate(() => document.fonts.ready);
      const lines = main(page).locator('.mys-card :is(.portrait-base, .portrait-costume)');
      expect(await cutLines(lines), `cut names at ${width} ${theme}`).toEqual([]);
      const over = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(over, `sideways overflow at ${width}`).toBeLessThanOrEqual(0);
      if (width < 640)
        await expect(main(page).getByRole('button', { name: /^필터 및 정렬/ })).toBeVisible();
      else if (width >= 1440) await expect(sidePanel(page)).toBeVisible();
    }
  });

/**
 * The 학교 chips whose words leave their part or wrap, with every emblem drawn (the run's striker
 * picture for each school): each part is measured against its own box.
 */
const cutChips = (page: Page) =>
  page
    .locator('fieldset')
    .filter({ has: page.locator('legend', { hasText: /^학교$/ }) })
    .getByRole('button')
    .evaluateAll((all) =>
      all
        .filter((part) => {
          const box = part.getBoundingClientRect();
          // What is drawn: the emblem and the words, not the name kept for screen readers.
          const drawn = [...part.querySelectorAll('*')].filter(
            (each) => !each.closest('.visually-hidden') && each.getClientRects().length > 0,
          );
          const rects = drawn
            .flatMap((each) => [...each.getClientRects()])
            .filter((rect) => rect.width > 0);
          const words = [...part.childNodes, ...drawn.flatMap((each) => [...each.childNodes])]
            .filter((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())
            .filter((node) => !node.parentElement?.closest('.visually-hidden'));
          for (const node of words) {
            const range = document.createRange();
            range.selectNodeContents(node);
            rects.push(...[...range.getClientRects()].filter((rect) => rect.width > 0));
          }
          const tops = new Set(
            words.flatMap((node) => {
              const range = document.createRange();
              range.selectNodeContents(node);
              return [...range.getClientRects()].map((rect) => Math.round(rect.top));
            }),
          );
          const left = Math.min(...rects.map((rect) => rect.left));
          const right = Math.max(...rects.map((rect) => rect.right));
          return tops.size > 1 || left < box.left - 0.5 || right > box.right + 0.5;
        })
        .map((part) => part.textContent),
    );

test('the 학교 chips keep their words whole with the emblems, in the side panel, 390 and 320', async ({
  page,
}) => {
  const picture = `/images/${uiIconKey('class', 'striker')}`;
  await page.route('**/api/v1/icons', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.school = Object.fromEntries(SCHOOL_CODES.map((code) => [code, picture]));
    await route.fulfill({ response, json: body });
  });
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/students');
  await expect(cards(page)).toHaveCount(STUDENTS.length);
  await page.evaluate(() => document.fonts.ready);
  await expect(sidePanel(page).getByRole('button', { name: '토키와다이 중학교' })).toBeVisible();
  expect(await cutChips(page), 'cut chips in the side panel').toEqual([]);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await main(page)
      .getByRole('button', { name: /^필터 및 정렬/ })
      .click();
    const sheet = page.getByRole('dialog', { name: '필터 및 정렬' });
    await expect(sheet.getByRole('button', { name: '사쿠가와 중학교' })).toBeVisible();
    expect(await cutChips(page), `cut chips at ${width}`).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
  }
});

test('a 학교 chip cuts its drawn name rather than spill when its part is narrower than the name', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto('/students');
  await expect(cards(page)).toHaveCount(STUDENTS.length);
  await main(page)
    .getByRole('button', { name: /^필터 및 정렬/ })
    .click();
  const sheet = page.getByRole('dialog', { name: '필터 및 정렬' });
  const chip = sheet.getByRole('button', { name: '토키와다이 중학교' });
  await expect(chip).toBeVisible();
  // Narrower than any phone: as a fallback font or 1px of rounding would make the name.
  await sheet.evaluate((e) => {
    (e as HTMLElement).style.maxWidth = '220px';
  });
  const chips = sheet
    .locator('fieldset')
    .filter({ has: page.locator('legend', { hasText: /^학교$/ }) })
    .getByRole('button');
  const spilled = await chips.evaluateAll((all) =>
    all
      .filter((chip) => {
        const box = chip.getBoundingClientRect();
        const row = chip.parentElement?.getBoundingClientRect();
        // The part stays in its row, and nothing is drawn past the part.
        return !row || box.right > row.right + 0.5 || chip.scrollWidth > chip.clientWidth + 1;
      })
      .map((chip) => chip.textContent),
  );
  expect(spilled).toEqual([]);
  // The long name is cut with "…", the full name still its accessible name.
  expect(
    await chip.locator('.book-school-label').evaluate((e) => e.scrollWidth > e.clientWidth),
  ).toBe(true);
  await expect(chip).toHaveAttribute('title', '토키와다이 중학교');
});
