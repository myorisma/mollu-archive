import { expect, type Locator, type Page, test } from '@playwright/test';
import { expectFits } from './editor';
import { uiIconKey } from './global-setup';
import { applyDarkTheme } from './theme-attribute';

// 학생부 in the browser (spec 7 "학생부"; Step 12 plan 5.1; direction.md 68.1): every student as a
// link card, 예정 ones (not out in Korea) first and marked 예정, the filters and the order kept in
// the address through a reload and Back, the three states, and the names whole from 320 to 1920. From
// 2026-12-23 (direction.md 82): the count beside the panel title, the head row fixed while the groups
// scroll, and 학교, 포지션, 역할, 무기 종류 as multi-pick dropdowns.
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
 * 40 students: two 예정 (the lower id with the newer Japanese day), one SPECIAL with a short
 * alias, the long names, the rest plain; the plain ones go to every school in turn.
 */
const STUDENTS: Made[] = [
  made(95_001, '가나다', { releasedGlobal: false, releasedOn: null, jpReleasedOn: '2026-12-23' }),
  made(95_002, '라마바', { releasedGlobal: false, releasedOn: null, jpReleasedOn: '2026-10-28' }),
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
/** The count beside the panel title (82.2). */
const count = (page: Page) => main(page).locator('.mys-panel-head .mys-total');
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
  await expect(count(page)).toHaveText(`${STUDENTS.length}명`);
  await expect(main(page).getByText(/학생을 누르면/)).toHaveCount(0);
  // 예정 by their first run in Japan, newest first, not by id (68.1 최신순).
  await expect(cards(page).nth(0)).toHaveAccessibleName(/^가나다 ?, 예정$/);
  await expect(cards(page).nth(1)).toHaveAccessibleName(/^라마바 ?, 예정$/);
  await expect(cards(page).nth(0)).toHaveAttribute('href', '/students/95001');
  await expect(main(page).locator('.book-card .portrait-badge')).toHaveText(['예정', '예정']);
  await expect(main(page).locator('.book-card .plate-tag')).toHaveCount(0);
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

for (const theme of ['light', 'dark'] as const)
  test(`the 예정 band sits flush on the picture's foot, on one line, at 390 and 1440, ${theme}`, async ({
    page,
  }) => {
    if (theme === 'dark') await applyDarkTheme(page);
    await serve(page);
    await page.goto('/students');
    await expect(cards(page)).toHaveCount(STUDENTS.length);
    await page.evaluate(() => document.fonts.ready);
    for (const width of [390, 1440]) {
      // The filters move to the sheet (390) or the side (1440) once React has seen the resize; a
      // look in the same task still reads the old place, the side panel 432px wide at 390.
      await page.setViewportSize({ width, height: 800 });
      await expect(main(page).locator('.mys-body')).toHaveClass(
        width < 640 ? /\bis-sheet\b/ : /\bis-side\b/,
      );
      // No sideways scroll and no axe finding.
      await expectFits(page, width, `예정 band ${theme} ${width}`);
      const bands = await main(page)
        .locator('.book-card:has(.portrait-badge)')
        .evaluateAll((all) =>
          all.map((card) => {
            const band = (
              card.querySelector('.portrait-badge') as HTMLElement
            ).getBoundingClientRect();
            const pic = (
              card.querySelector('.portrait-pic') as HTMLElement
            ).getBoundingClientRect();
            const word = document.createRange();
            word.selectNodeContents(card.querySelector('.portrait-badge > span') as HTMLElement);
            return {
              gap: Math.round((pic.bottom - band.bottom) * 10) / 10,
              inside: band.left >= pic.left - 0.5 && band.right <= pic.right + 0.5,
              lines: word.getClientRects().length,
            };
          }),
        );
      expect(bands, `bands at ${width}`).toEqual(Array(2).fill({ gap: 0, inside: true, lines: 1 }));
    }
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
  await expect(count(page)).toHaveText('1명');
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
  // The count keeps its width while loading, so 초기화 and the title do not move (82.2).
  await expect(count(page)).toHaveText('—명');
  const countWidth = () => count(page).evaluate((e) => e.getBoundingClientRect().width);
  const loadingWidth = await countWidth();
  await expect(sidePanel(page)).toBeVisible();
  await expect.poll(() => typeof release).toBe('function');
  release?.();
  const alert = main(page).getByRole('alert');
  await expect(alert).toBeVisible();
  fail = false;
  await alert.getByRole('button', { name: '다시 시도' }).click();
  await expect(cards(page)).toHaveCount(STUDENTS.length);
  await expect(count(page)).toHaveText(`${STUDENTS.length}명`);
  expect(await countWidth()).toBe(loadingWidth);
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

/** The parts among [parts] whose drawn words wrap or leave the part (the hidden name not counted). */
const cutParts = (parts: Locator) =>
  parts.evaluateAll((all) =>
    all
      .filter((part) => {
        const box = part.getBoundingClientRect();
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

/** Every school's emblem: the run's striker picture. */
async function serveEmblems(page: Page) {
  const picture = `/images/${uiIconKey('class', 'striker')}`;
  await page.route('**/api/v1/icons', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.school = Object.fromEntries(SCHOOL_CODES.map((code) => [code, picture]));
    await route.fulfill({ response, json: body });
  });
}

/** How far the page scrolls sideways (Chromium hides up to 15px from scrollWidth − clientWidth). */
const sideways = (page: Page) =>
  page.evaluate(() => {
    window.scrollTo(9999, window.scrollY);
    const x = window.scrollX;
    window.scrollTo(0, window.scrollY);
    return x;
  });

for (const width of [1920, 1280, 390, 320])
  test(`the head row stays while the groups scroll, on one line, no sideways scroll, at ${width}`, async ({
    page,
  }) => {
    await serveEmblems(page);
    await serve(page);
    await page.setViewportSize({ width, height: 700 });
    await page.goto('/students');
    await expect(cards(page)).toHaveCount(STUDENTS.length);
    await page.evaluate(() => document.fonts.ready);
    let place: Locator;
    let head: Locator;
    let scroller: Locator;
    if (width >= 1280) {
      place = sidePanel(page);
      head = place.locator('.mys-panel-head');
      scroller = place.locator('.mys-groups');
      // 초기화 shows once a filter is set.
      await place.getByRole('button', { name: '야외' }).click();
      await expect(head).toContainText('초기화');
    } else {
      await main(page)
        .getByRole('button', { name: /^필터 및 정렬/ })
        .click();
      place = page.getByRole('dialog', { name: '필터 및 정렬', exact: true });
      // The count is not part of the window's name.
      await expect(place).toHaveAccessibleName('필터 및 정렬');
      head = place.locator('.dialog-title');
      scroller = place.locator('.mys-sheet-body');
    }
    await expect(head.locator('.mys-total')).toHaveText(/^\d+명$/);
    // The count is read out as the filters change, in the sheet too (82.2).
    await expect(head.locator('.mys-total')).toHaveAttribute('aria-live', 'polite');
    await expect(head.locator('.mys-total')).not.toHaveAttribute('aria-hidden', /.*/);
    // Its width is kept while loading ("—명" to "30명"): at least its min-width, in the sheet too.
    const kept = await head.locator('.mys-total').evaluate((e) => {
      return e.getBoundingClientRect().width >= parseFloat(getComputedStyle(e).minWidth) - 0.5;
    });
    expect(kept, 'count at least its min-width').toBe(true);
    // Each word of the head row on one line, nothing past the row.
    const wrapped = await head.evaluate((row) => {
      const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      const out: string[] = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (!node.textContent?.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        if (range.getClientRects().length > 1) out.push(node.textContent);
      }
      if (row.scrollWidth > row.clientWidth + 1) out.push('row overflow');
      return out;
    });
    expect(wrapped, `head row cut at ${width}`).toEqual([]);
    const headTop = async () => (await head.boundingBox())?.y;
    const before = await headTop();
    await scroller.evaluate((e) => {
      e.scrollTop = e.scrollHeight;
    });
    expect(
      await scroller.evaluate((e) => e.scrollTop),
      `groups scroll at ${width}`,
    ).toBeGreaterThan(0);
    await expect(place.getByRole('combobox', { name: '무기 종류' })).toBeInViewport();
    expect(await headTop()).toBe(before);
    await expect(head).toBeInViewport();
    // The order of the groups (82.3), then the four dropdowns.
    await expect(place.locator('legend')).toHaveText([
      '정렬',
      '모집 유형',
      '클래스',
      '공격 타입',
      '방어 타입',
      '지형 적성',
    ]);
    // Three picks: the box stays on one line.
    const school = place.getByRole('combobox', { name: '학교' });
    await school.click();
    for (const name of ['아비도스', '게헨나', '밀레니엄'])
      await page.getByRole('option', { name }).click();
    await expect(school).toHaveText('아비도스 외 2');
    await expect(school).toHaveAttribute('aria-expanded', 'true');
    expect(await cutParts(place.getByRole('option')), `cut rows at ${width}`).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(school).toHaveAttribute('aria-expanded', 'false');
    await expect(place).toBeVisible();
    expect(await cutLines(school.locator('.dropdown-words')), `box cut at ${width}`).toEqual([]);
    expect(await sideways(page), `sideways scroll at ${width}`).toBe(0);
  });

test('the 모집 유형 parts press in the kind colours, 배포 plain', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/students');
  await expect(cards(page)).toHaveCount(STUDENTS.length);
  const group = sidePanel(page).getByRole('group', { name: '모집 유형' });
  const fill = (name: string) =>
    group
      .getByRole('button', { name })
      .evaluate((e) => getComputedStyle(e, '::before').backgroundColor);
  const token = (name: string) =>
    page.evaluate((name) => {
      const probe = document.createElement('span');
      probe.style.color = `var(${name})`;
      document.body.append(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    }, name);
  for (const name of ['통상', '한정', '페스', '배포'])
    await group.getByRole('button', { name }).click();
  expect(await fill('통상')).toBe(await token('--tag-regular'));
  expect(await fill('한정')).toBe(await token('--tag-limited'));
  expect(await fill('페스')).toBe(await token('--tag-fes'));
  const plain = await fill('배포');
  expect([
    await token('--tag-regular'),
    await token('--tag-limited'),
    await token('--tag-fes'),
  ]).not.toContain(plain);
});

test('a pressed 페스 keeps its edge and still shows the focus ring', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/students');
  await expect(cards(page)).toHaveCount(STUDENTS.length);
  const group = sidePanel(page).getByRole('group', { name: '모집 유형' });
  const fes = group.getByRole('button', { name: '페스' });
  // Playwright's WebKit on Windows does not land Tab back on the part (as in rail.spec.ts).
  test.skip(test.info().project.name === 'webkit', 'WebKit Tab quirk');
  await fes.click();
  // Back and forth by keyboard, so the focus is :focus-visible.
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(fes).toBeFocused();
  const ring = await fes.evaluate((e) => getComputedStyle(e, '::before').boxShadow);
  expect(ring).toContain('rgb(11, 111, 214)');
  const edge = await fes.evaluate((e) => getComputedStyle(e, '::before').outlineStyle);
  expect(edge).toBe('solid');
});

for (const name of ['역할', '무기 종류'])
  test(`the ${name} list opens whole in sight inside the scrolling groups, at 1440 × 900`, async ({
    page,
  }) => {
    await serve(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/students');
    await expect(cards(page)).toHaveCount(STUDENTS.length);
    const box = sidePanel(page).getByRole('combobox', { name });
    await box.click();
    const list = sidePanel(page).getByRole('listbox', { name });
    await expect(list).toBeVisible();
    // The list in the window and inside the groups' scroll area, its rows with it.
    // Less a sub-pixel of rounding.
    await expect(list).toBeInViewport({ ratio: 0.99 });
    const inside = await list.evaluate((e) => {
      const area = e.closest('.mys-groups')?.getBoundingClientRect();
      const own = e.getBoundingClientRect();
      return !!area && own.top >= area.top - 0.5 && own.bottom <= area.bottom + 0.5;
    });
    expect(inside, 'list inside the scroll area').toBe(true);
    await expect(list.getByRole('option').first()).toBeInViewport({ ratio: 1 });
    await expect(list.getByRole('option').nth(3)).toBeInViewport({ ratio: 1 });
  });

test.describe('forced colours', () => {
  test.use({ forcedColors: 'active' });
  test('a focused, pressed 페스 shows the 2px Highlight outline', async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/students');
    await expect(cards(page)).toHaveCount(STUDENTS.length);
    const fes = sidePanel(page)
      .getByRole('group', { name: '모집 유형' })
      .getByRole('button', { name: '페스' });
    test.skip(test.info().project.name === 'webkit', 'WebKit Tab quirk (rail.spec.ts)');
    await fes.click();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(fes).toBeFocused();
    const outline = await fes.evaluate((e) => {
      const style = getComputedStyle(e, '::before');
      return [style.outlineWidth, style.outlineStyle, style.outlineOffset];
    });
    expect(outline).toEqual(['2px', 'solid', '1px']);
  });
});
