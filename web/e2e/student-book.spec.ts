import { expect, type Locator, type Page, test } from '@playwright/test';
import { applyDarkTheme } from './theme-attribute';

// 학생부 in the browser (spec 7 "학생부"; Step 12 plan 5.1; direction.md 68.1): every student as a
// link card, Japan-only ones first and marked 일본, the filters and the order kept in the address
// through a reload and Back, the three states, and the names whole from 320 to 1920. The list is
// made up and served by the test, so the run's own students do not matter. Chromium puts a space
// after the name block in a card's name.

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

/** 40 students: two Japan-only, one SPECIAL with a short alias, the long names, the rest plain. */
const STUDENTS: Made[] = [
  made(95_001, '가나다', { releasedGlobal: false, releasedOn: null }),
  made(95_002, '라마바', { releasedGlobal: false, releasedOn: null }),
  made(95_003, '사아자(수영복)', { role: 'special', aliases: ['수사아'], position: 'back' }),
  ...LONG_NAMES.map((name, at) => made(95_010 + at, name)),
  ...Array.from({ length: 30 }, (_, at) => made(95_100 + at, `학생${at}`)),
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

test('the menu opens 학생부: Japan-only first, marked 일본, every card a link', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await page.getByRole('link', { name: '학생부', exact: true }).first().click();
  await expect(page).toHaveURL(/\/students$/);
  await expect(main(page).getByRole('heading', { level: 1, name: '학생부' })).toBeFocused();
  await expect(cards(page)).toHaveCount(STUDENTS.length);
  await expect(count(page)).toHaveText(`${STUDENTS.length}명 최신순`);
  await expect(cards(page).nth(0)).toHaveAccessibleName(/^라마바 ?, 일본$/);
  await expect(cards(page).nth(1)).toHaveAccessibleName(/^가나다 ?, 일본$/);
  await expect(cards(page).nth(0)).toHaveAttribute('href', '/students/95002');
  await expect(main(page).locator('.portrait-badge')).toHaveText(['일본', '일본']);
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

  // A card opens the student's detail (68.2); Back comes to the same filtered grid.
  await page.route('**/api/v1/students/95003', (route) =>
    route.fulfill({ json: { ...STUDENTS[2], shortAliases: [] } }),
  );
  await page.route('**/api/v1/stats/students/95003', (route) =>
    route.fulfill({ json: { studentId: 95_003, tacticCount: 0, assistOnlyCount: 0, rows: [] } }),
  );
  await cards(page).first().click();
  await expect(page).toHaveURL(/\/students\/95003$/);
  await expect(main(page).getByRole('heading', { level: 1 })).toHaveAccessibleName(
    '사아자(수영복)',
  );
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
