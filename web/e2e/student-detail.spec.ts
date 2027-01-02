import { expect, type Locator, type Page, type TestInfo, test } from '@playwright/test';
import { detailStudent } from '../src/testing/studentDetail';
import { seriousViolations } from './editor';
import { applyDarkTheme } from './theme-attribute';

// The student detail in the browser (spec 7 "Student"; Step 12 plan A2.2, A10 W5; direction.md
// 68.6–68.8, 68.16–68.21): the tabs in the address with replace, the growth state kept across tabs
// and reset by a 폼 swap, the three parts from 96rem with part 1 fixed while it fits, the full name
// on one line from 320 to 1920, the 예정 line, the stepper and 장비 in one row. Every answer is made
// up and served by the test.

const FORM_1 = detailStudent(96_001, '가나(크리스마스)', {
  formNo: 1,
  linkedStudentId: 96_002,
  shortAliases: ['크가나', '산타가나'],
  alts: [{ id: 96_003, name: '다라(크리스마스)', imageUrl: null }],
  collectionUrl: null,
  portraitUrl: null,
  imageUrl: null,
  recruitKind: 'limited',
  clubName: '가짜 동아리',
  favoriteGifts: [
    { id: 1, name: '가짜 선물 하나', grade: 'best', iconUrl: null },
    { id: 2, name: '가짜 선물 둘', grade: 'love', iconUrl: null },
    { id: 3, name: '아주 길고 긴 가짜 선물의 이름 셋', grade: 'love', iconUrl: null },
    { id: 4, name: '가짜 선물 넷', grade: 'like', iconUrl: null },
  ],
});
const FORM_2 = detailStudent(96_002, '가나(크리스마스)', {
  formNo: 2,
  linkedStudentId: 96_001,
  tacticRole: 'healer',
  collectionUrl: null,
  portraitUrl: null,
  imageUrl: null,
});

// A made-up 전신 picture, tall and narrow (500 × 1000), drawn as an SVG by the test.
const FULL_PICTURE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="500" height="1000"><rect width="500" height="1000" fill="#7aa"/><circle cx="250" cy="200" r="120" fill="#355"/></svg>';
const FULL = detailStudent(96_010, '가나(크리스마스)', {
  familyName: '가나다라',
  formNo: 1,
  linkedStudentId: 96_002,
  alts: [
    { id: 96_011, name: '다라(크리스마스)', imageUrl: null },
    { id: 96_012, name: '가나(수영복)', imageUrl: null },
    { id: 96_013, name: '다라(수영복)', imageUrl: null },
  ],
  collectionUrl: null,
  portraitUrl: '/assets/e2e-made-up/full.svg',
  imageUrl: null,
  recruitKind: 'limited',
  clubName: '가짜 동아리',
});

// The full names (68.21), made up with the lengths of the five longest, one with a mark and no
// brackets, and one with no family name.
const NAMES = [
  detailStudent(96_020, '가나다(라이딩)', { familyName: '가나다라마바', recruitKind: 'limited' }),
  detailStudent(96_021, '가나다(수영복)', { familyName: '가나다라마바', recruitKind: 'limited' }),
  detailStudent(96_022, '가나다(크리스마스)', { familyName: '가나다라', recruitKind: 'limited' }),
  detailStudent(96_023, '가나다(아르바이트)', { familyName: '가나다라', recruitKind: 'limited' }),
  detailStudent(96_024, '가나다라(아이돌)', { familyName: '가나다라', recruitKind: 'fes' }),
  detailStudent(96_025, '가나다*라마', { familyName: '가나다라마바', recruitKind: 'welfare' }),
  detailStudent(96_026, '하하', { familyName: null }),
];

const SOON = [
  detailStudent(96_040, '가나', { releasedGlobal: false, releasedOn: '2027-01-14' }),
  detailStudent(96_041, '가나', { releasedGlobal: false, releasedOn: null }),
];

// 장비 (68.18): made-up items, ten tiers each.
type Stat = [type: string, value: number];
const slot = (category: string, name: string, stats: Stat[]) => ({
  category,
  tiers: Array.from({ length: 10 }, (_, i) => ({
    tier: i + 1,
    name,
    iconUrl: null,
    maxLevel: 10 * (i + 1),
    statTypes: stats.map(([type]) => type),
    statValues: stats.map(([, value]) => [value, value]),
  })),
});
const SHOES = slot('Shoes', '가짜 슬리퍼', [
  ['AttackPower_Coefficient', 4600],
  ['MaxHP_Coefficient', 2000],
]);
const HAIRPIN = slot('Hairpin', '가짜 차단 헤어핀', [
  ['MaxHP_Base', 13_000],
  ['OppressionResist_Coefficient', 3600],
  ['CriticalPoint_Base', 150],
]);
const BADGE = slot('Badge', '가짜 아주 긴 이름의 배지', [
  ['MaxHP_Base', 13_000],
  ['DefensePower_Base', 2000],
  ['HealEffectivenessRate_Base', 1500],
]);
const CHARM = slot('Charm', '가짜 토이', [['CriticalPoint_Base', 300]]);
const HAT = slot('Hat', '가짜 모자', [['AttackPower_Coefficient', 2000]]);
const GEAR = [
  detailStudent(96_030, '가나', { equipment: [SHOES, HAIRPIN, CHARM] }),
  detailStudent(96_031, '가나', { equipment: [HAT, SHOES, HAIRPIN, CHARM] }),
  detailStudent(96_032, '가나', { equipment: [HAT, BADGE, CHARM] }),
];

// The schools of the wash check: two of ours and one unknown (ETC's colour).
const SCHOOLS = ['Gehenna', 'Trinity', 'MadeUp'].map((school, i) =>
  detailStudent(96_050 + i, '가나', {
    school,
    portraitUrl: '/assets/e2e-made-up/full.svg',
    imageUrl: null,
  }),
);

async function serve(page: Page): Promise<void> {
  const all = [FORM_1, FORM_2, FULL, ...NAMES, ...SOON, ...GEAR, ...SCHOOLS];
  for (const each of all) {
    await page.route(`**/api/v1/students/${each.id}`, (route) => route.fulfill({ json: each }));
  }
  await page.route('**/assets/e2e-made-up/full.svg', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: FULL_PICTURE }),
  );
}

const main = (page: Page) => page.getByRole('main');
const tab = (page: Page, name: string) => main(page).getByRole('tab', { name });

/** The lines among [lines] that wrap or are wider than their box. */
const cutLines = (lines: Locator) =>
  lines.evaluateAll((all) =>
    all
      .filter((e) => {
        // The drawn text only: a visually hidden word is not a line, and boxes (icons) are not text.
        const rects: DOMRect[] = [];
        const walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (node.parentElement?.closest('.visually-hidden') || !node.textContent?.trim())
            continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          rects.push(...Array.from(range.getClientRects()));
        }
        // A second line starts below the first one's bottom.
        const wraps =
          rects.length > 1 &&
          Math.max(...rects.map((rect) => rect.top)) >=
            Math.min(...rects.map((rect) => rect.bottom)) - 1;
        return wraps || e.scrollWidth > e.clientWidth + 1;
      })
      .map((e) => e.textContent),
  );

/** Whether the page runs past the window sideways (measured by scrolling, not by widths). */
const sideways = (page: Page) =>
  page.evaluate(() => {
    window.scrollTo(9999, window.scrollY);
    const x = window.scrollX;
    window.scrollTo(0, window.scrollY);
    return x;
  });

const shot = (page: Page, info: TestInfo, name: string) =>
  page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });

test('the tabs keep one growth state; a 폼 swap keeps the tab, one history entry and resets it', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/students');
  await page.goto('/students/96001');
  await expect(tab(page, '능력치')).toHaveAttribute('aria-selected', 'true');
  await main(page).getByRole('button', { name: '레벨 낮추기' }).click();
  await expect(main(page).getByRole('textbox', { name: '레벨' })).toHaveValue('89');

  await tab(page, '스킬').click();
  await expect(page).toHaveURL(/\/students\/96001\?tab=skill$/);
  await expect(main(page).getByText('Lv.89 · ★5 · 고유 무기 ★4 · 인연 50')).toBeVisible();

  await main(page).getByRole('group', { name: '폼' }).getByRole('link', { name: /폼 2/ }).click();
  await expect(page).toHaveURL(/\/students\/96002\?tab=skill$/);
  await expect(main(page).getByText('Lv.90 · ★5 · 고유 무기 ★4 · 인연 50')).toBeVisible();
  // The tabs and the swap replaced the entry: Back leaves the detail.
  await page.goBack();
  await expect(page).toHaveURL(/\/students$/);
});

// 68.17, 68.20: part 1 at y 32 after a 400px scroll, the back link inside it; a short window
// scrolls it with the page.
for (const height of [927, 820]) {
  test(`at 1920 × ${height} part 1 stays at 32px with the back link in it`, async ({
    page,
  }, info) => {
    await serve(page);
    await page.setViewportSize({ width: 1920, height });
    await page.goto('/students/96010');
    const part1 = main(page).locator('.sd-part1');
    await expect(main(page).getByRole('group', { name: /^전신 그림/ })).toBeVisible();
    await expect(part1.getByRole('link', { name: '학생부' })).toBeVisible();
    await expect(part1).toHaveClass(/is-sticky/);
    // A long part 3, so the grid does not end (and push part 1 up) within the scroll.
    await page.evaluate(() => {
      const part3 = document.querySelector<HTMLElement>('.sd-part3');
      if (part3) part3.style.minHeight = '3000px';
      window.scrollTo(0, 400);
    });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(400);
    const box = await part1.boundingBox();
    expect(Math.round(box?.y ?? 0)).toBe(32);
    expect(Math.round(box?.height ?? 0)).toBe(height - 48);
    // The 전신 frame takes what is left, at least 15rem; nothing of part 1 is cut off.
    const frame = await main(page).locator('.sd-zoom').boundingBox();
    expect(frame?.height).toBeGreaterThanOrEqual(240);
    expect(await part1.evaluate((e) => e.scrollHeight <= e.clientHeight + 1)).toBe(true);
    await shot(page, info, `sticky-1920x${height}`);
  });
}

test('a window too short for 15rem of frame scrolls part 1 with the page', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 1920, height: 560 });
  await page.goto('/students/96010');
  const part1 = main(page).locator('.sd-part1');
  await expect(main(page).getByRole('group', { name: /^전신 그림/ })).toBeVisible();
  await expect(part1).not.toHaveClass(/is-sticky/);
  await expect(part1).toHaveCSS('position', 'static');
  // Below 96rem the tabs alone, 능력치 first.
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(main(page).locator('.sd.is-wide')).toHaveCount(0);
  await expect(tab(page, '능력치')).toHaveAttribute('aria-selected', 'true');
});

for (const theme of ['light', 'dark'] as const) {
  for (const width of [1920, 1440, 390]) {
    test(`the page at ${width} in ${theme}: axe, no sideways scroll, lines whole`, async ({
      page,
    }, info) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await serve(page);
      await page.setViewportSize({ width, height: 927 });
      await page.goto('/students/96010');
      await expect(main(page).locator('.sd-zoom img')).toBeVisible();
      // The full name on one line, the tag whole; the h1 reads the full name, then the tag.
      await expect(main(page).getByRole('heading', { level: 1 })).toHaveAccessibleName(
        '가나다라 가나 크리스마스, 한정',
      );
      expect(await cutLines(main(page).locator('.sd-full, .sd-tags'))).toEqual([]);
      expect(
        await cutLines(
          main(page).locator(
            '.sd-school-text > b, .sd-club, .sd-badge, .sd-quiet, .sd-terrain-tile > *, .sd-form-plate > .segment, .sd-tab, .sd-tactic-link a',
          ),
        ),
      ).toEqual([]);
      expect(await sideways(page)).toBe(0);
      expect(await seriousViolations(page)).toEqual([]);
      await shot(page, info, `page-${theme}-${width}`);
    });
  }
}

for (const width of [1920, 1440, 390, 320]) {
  test(`the full names stay on one line at ${width}: sized by the width, then "…" with title`, async ({
    page,
  }) => {
    await serve(page);
    await page.setViewportSize({ width, height: 900 });
    for (const each of NAMES) {
      await page.goto(`/students/${each.id}`);
      const name = main(page).getByRole('heading', { level: 1 });
      await expect(name).toBeVisible();
      // The name with its costume never wraps; under 40rem the tag may go below it.
      expect(await cutLines(name.locator('.sd-full, .sd-tags'))).toEqual([]);
      expect(await name.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
      const fit = await name.getAttribute('data-fit');
      const size = await name.evaluate((e) => getComputedStyle(e).fontSize);
      // xl on the wide page; on the narrow one by the column (design 2026-12-24): lg under 24rem
      // (390: 343px), md under 20rem (320: 273px).
      if (width >= 1440) expect([fit, size]).toEqual([null, '24px']);
      else expect([fit, size]).toEqual([null, width >= 390 ? '21px' : '18px']);
      // Only a cut name carries the full name in title.
      expect(await name.getAttribute('title')).toBe(
        fit === 'cut' ? `${each.familyName} ${each.name}` : null,
      );
      expect(await sideways(page)).toBe(0);
    }
    // No family name: today's name. A mark and no brackets: no 이격 word.
    await expect(main(page).getByRole('heading', { level: 1 })).toHaveAccessibleName('하하');
    await page.goto('/students/96025');
    await expect(main(page).locator('.sd-base')).toHaveText('가나다라마바 가나다*라마');
    await expect(main(page).locator('.sd-variant')).toHaveCount(0);
  });
}

for (const theme of ['light', 'dark'] as const) {
  for (const width of [390, 320]) {
    test(`the 예정 line at ${width} in ${theme}, with and without a day, nothing cut`, async ({
      page,
    }, info) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await serve(page);
      await page.setViewportSize({ width, height: 900 });
      for (const [each, words] of [
        [SOON[0], '출시 예정 2027.01.14'],
        [SOON[1], '출시 예정'],
      ] as const) {
        await page.goto(`/students/${each.id}`);
        const line = main(page).locator('.sd-soon');
        await expect(line.locator('b')).toHaveText(words);
        // Not in the h1 any more.
        await expect(main(page).getByRole('heading', { level: 1 })).toHaveAccessibleName('가나');
        // The meaning goes whole to a second line when it does not fit (design 2026-12-27,
        // direction.md 102); it is never cut at these widths.
        const meaning = line.locator('.sd-soon-text > span[title]');
        await expect(meaning).toBeVisible();
        expect(await meaning.evaluate((each) => each.scrollWidth <= each.clientWidth)).toBe(true);
        const box = await line.boundingBox();
        // At most two lines, the second the meaning (at 320 also without a day).
        expect(box?.height).toBeLessThan(80);
        expect(await sideways(page)).toBe(0);
        expect(await seriousViolations(page)).toEqual([]);
        await shot(page, info, `soon-${theme}-${width}-${each.id}`);
      }
    });
  }
}

for (const width of [1920, 1440, 640, 390, 320]) {
  test(`the stepper at its limit and in use at ${width}`, async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/students/96001');
    const up = main(page).getByRole('button', { name: '레벨 높이기', exact: true });
    const down = main(page).getByRole('button', { name: '레벨 낮추기', exact: true });
    const disabled = (button: Locator) => button.evaluate((e) => (e as HTMLButtonElement).disabled);
    // At the maximum: muted, aria-disabled, never disabled; "최대로" too.
    await expect(up).toHaveAttribute('aria-disabled', 'true');
    expect(await disabled(up)).toBe(false);
    await expect(up).toHaveCSS('color', 'rgb(154, 169, 189)');
    await expect(main(page).getByRole('button', { name: '최대로' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    // Playwright counts aria-disabled as off: force the press, which changes nothing.
    await up.click({ force: true });
    await expect(main(page).getByRole('textbox', { name: '레벨', exact: true })).toHaveValue('90');
    await down.click();
    await expect(main(page).getByRole('textbox', { name: '레벨', exact: true })).toHaveValue('89');
    await expect(up).toHaveAttribute('aria-disabled', 'false');
    await expect(main(page).getByRole('button', { name: '최대로' })).toHaveAttribute(
      'aria-disabled',
      'false',
    );
    // One plate: the three parts side by side on one row, none taller than 44px.
    const parts = await main(page)
      .locator('.sd-growth .sd-field')
      .first()
      .locator('.stepper > *')
      .evaluateAll((all) => all.map((e) => e.getBoundingClientRect()));
    expect(new Set(parts.map((box) => Math.round(box.top))).size).toBe(1);
    // 36px at every width, 30px for 능력 개방 (and the tiers); each end a 44px press area, and
    // under 40rem − and + 44px wide (68.18, 2026-12-24).
    for (const box of parts) expect(Math.round(box.height)).toBe(36);
    const small = await main(page)
      .locator('.sd-growth-potential .stepper > *')
      .evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().height)));
    expect(small).toEqual([30, 30, 30, 30, 30, 30, 30, 30, 30]);
    const ends = await main(page)
      .locator('.stepper > button')
      .evaluateAll((all) =>
        all.map((e) => {
          const hit = e.querySelector('.stepper-hit')?.getBoundingClientRect();
          return { width: e.getBoundingClientRect().width, hit: hit?.height };
        }),
      );
    for (const end of ends) {
      expect(Math.round(end.hit ?? 0)).toBe(44);
      if (width < 640) expect(end.width).toBeGreaterThanOrEqual(44);
    }
    // Stacked under 40rem, the 능력 개방 rows are 44px apart or more: no press areas overlap.
    const tops = await main(page)
      .locator('.sd-growth-potential .stepper')
      .evaluateAll((all) => all.map((e) => e.getBoundingClientRect().top));
    for (let i = 1; i < tops.length; i++) {
      if (tops[i] !== tops[i - 1]) expect(tops[i] - tops[i - 1]).toBeGreaterThanOrEqual(44);
    }
  });
}

// WebKit counted the legend twice in a grid-item fieldset's height, so `align-items: end` lifted
// the 능력 개방 row 11px into row 1.
for (const width of [1440, 390]) {
  test(`능력 개방 sits under row 1 with its legend inside at ${width}`, async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/students/96001');
    const box = await main(page)
      .locator('.sd-growth')
      .evaluate((grid) => {
        const row = grid.querySelector(':scope > .sd-growth-potential') as Element;
        const legend = (row.querySelector('legend') as Element).getBoundingClientRect();
        const above = [...grid.children].filter((e) => e !== row);
        const own = row.getBoundingClientRect();
        return {
          above: Math.max(...above.map((e) => e.getBoundingClientRect().bottom)),
          top: own.top,
          bottom: own.bottom,
          legendTop: legend.top,
          legendBottom: legend.bottom,
        };
      });
    expect(box.top).toBeGreaterThanOrEqual(box.above);
    expect(box.legendTop).toBeGreaterThanOrEqual(box.top);
    expect(box.legendBottom).toBeLessThanOrEqual(box.bottom);
  });
}

for (const width of [1920, 1440, 390, 320]) {
  test(`장비 in one row with each tile's own bonuses at ${width}`, async ({ page }, info) => {
    await serve(page);
    await page.setViewportSize({ width, height: 900 });
    for (const each of GEAR) {
      await page.goto(`/students/${each.id}`);
      const tiles = main(page).locator('.sd-item');
      await expect(tiles).toHaveCount(each.equipment.length);
      const boxes = await tiles.evaluateAll((all) =>
        all.map((e) => {
          const box = e.getBoundingClientRect();
          return { top: Math.round(box.top), height: Math.round(box.height) };
        }),
      );
      // One row; two to a row under 40rem, one under 20rem (320); a row's tiles share the height
      // of its longest list.
      const rows = new Set(boxes.map((box) => box.top)).size;
      const perRow = width >= 640 ? boxes.length : width >= 390 ? 2 : 1;
      expect(rows).toBe(Math.ceil(boxes.length / perRow));
      for (const box of boxes) {
        const row = boxes.filter((other) => other.top === box.top);
        expect(row.map((other) => other.height)).toEqual(row.map(() => box.height));
      }
      // The name on one line ("…" with title when long), each bonus whole.
      for (const name of await main(page).locator('.sd-item-name').all()) {
        expect(await name.evaluate((e) => e.getClientRects().length)).toBe(1);
        expect(await name.getAttribute('title')).toBeTruthy();
      }
      expect(await cutLines(main(page).locator('.sd-item-stat b'))).toEqual([]);
      expect(await sideways(page)).toBe(0);
      if (each === GEAR[2]) await shot(page, info, `equipment-${width}`);
    }
  });
}

for (const width of [1920, 390, 320]) {
  test(`the terrain words sit centred under their tile at ${width}`, async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/students/96001');
    await expect(main(page).getByRole('list', { name: '지형 적성' })).toBeVisible();
    await expect(main(page).locator('.sd-terrain-tile .terrain-icon')).toHaveCount(3);
    const offsets = await main(page)
      .locator('.sd-terrain-tile')
      .evaluateAll((tiles) =>
        tiles.map((tile) => {
          const box = tile.getBoundingClientRect();
          const word = (tile.querySelector('.sd-terrain-word') as Element).getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(tile.querySelector('.sd-terrain-word') as Element);
          const text = range.getBoundingClientRect();
          return {
            word: Math.abs(text.left + text.width / 2 - (box.left + box.width / 2)),
            under:
              word.top >=
              (tile.querySelector('.sd-grade') as Element).getBoundingClientRect().bottom - 1,
            // With no face the letter stays beside the icon (68.17): the stack is for faces only.
            beside: (() => {
              const icon = (tile.querySelector('.terrain-icon') as Element).getBoundingClientRect();
              const letter = (tile.querySelector('.sd-grade') as Element).getBoundingClientRect();
              return (
                letter.left >= icon.right - 0.5 &&
                Math.abs(letter.top + letter.height / 2 - (icon.top + icon.height / 2)) <= 4
              );
            })(),
          };
        }),
      );
    expect(offsets).toHaveLength(3);
    for (const each of offsets) {
      expect(each.word).toBeLessThanOrEqual(1);
      expect(each.under).toBe(true);
      expect(each.beside).toBe(true);
    }
    // The letter-only fallback, coloured by grade (S, A and D differ).
    const colours = await main(page)
      .locator('.sd-grade')
      .evaluateAll((all) => all.map((e) => getComputedStyle(e).color));
    expect(new Set(colours).size).toBe(3);
    // In the three parts the row keeps the width its tiles need (about 328px), as before the faces.
    const row = await main(page)
      .getByRole('list', { name: '지형 적성' })
      .evaluate((e) => e.getBoundingClientRect().width);
    console.log(`terrain row without faces at ${width}: ${row}px`);
    if (width === 1920) expect(row).toBeGreaterThanOrEqual(320);
  });
}

const APT_FACE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="76" height="76"><circle cx="38" cy="38" r="36"/></svg>';

// The row stacks under what icon, face, SS and padding need on one line, with a little room:
// 376px (23.5rem) where the icon is 36px (windows from 40rem), 360px (22.5rem) below.
for (const width of [1920, 1440, 1280, 750, 740, 390, 360, 320]) {
  test(`the terrain aptitude faces (SS, S, D) at ${width}: one row when it fits, else stacked`, async ({
    page,
  }) => {
    await serve(page);
    const ss = { ...FORM_1, terrain: { street: 'ss', outdoor: 's', indoor: 'd' } };
    await page.route('**/api/v1/students/96001', (route) => route.fulfill({ json: ss }));
    await page.route('**/assets/e2e-made-up/apt.svg', (route) =>
      route.fulfill({ contentType: 'image/svg+xml', body: APT_FACE }),
    );
    await page.route('**/api/v1/icons', async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      const url = '/assets/e2e-made-up/apt.svg';
      body.terrainAptitude = { d: url, c: url, b: url, a: url, s: url, ss: url };
      await route.fulfill({ response, json: body });
    });
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/students/96001');
    await expect(main(page).locator('.sd-terrain-face')).toHaveCount(3);
    const tiles = await main(page)
      .locator('.sd-terrain-tile')
      .evaluateAll((all) =>
        all.map((tile) => {
          const box = tile.getBoundingClientRect();
          const part = (selector: string) =>
            (tile.querySelector(selector) as Element).getBoundingClientRect();
          const [icon, face, letter] = [
            part('.terrain-icon'),
            part('.sd-terrain-face'),
            part('.sd-grade'),
          ];
          const middle = (r: DOMRect) => r.top + r.height / 2;
          return {
            row: (tile.parentElement as Element).getBoundingClientRect().width,
            height: Math.round(box.height),
            inside: letter.left >= box.left - 0.5 && letter.right <= box.right + 0.5,
            iconAndFace: Math.abs(middle(icon) - middle(face)) <= 2,
            letterBelow: letter.top >= Math.max(icon.bottom, face.bottom) - 1,
            letterInRow: Math.abs(middle(letter) - middle(face)) <= 4,
          };
        }),
      );
    console.log(`terrain row at ${width}: ${tiles[0].row}px`);
    expect(new Set(tiles.map((t) => t.height)).size).toBe(1);
    const stacked = tiles[0].row < (width >= 640 ? 376 : 360);
    for (const each of tiles) {
      expect(each.inside).toBe(true);
      expect(each.iconAndFace).toBe(true);
      expect(stacked ? each.letterBelow : each.letterInRow).toBe(true);
    }
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`the frame's wash follows the school in ${theme}, and holds without a picture`, async ({
    page,
  }, info) => {
    if (theme === 'dark') await applyDarkTheme(page);
    await serve(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    const grounds: string[] = [];
    for (const each of SCHOOLS) {
      await page.goto(`/students/${each.id}`);
      const frame = main(page).locator('.sd-zoom');
      await expect(frame.locator('img')).toBeVisible();
      grounds.push(await frame.evaluate((e) => getComputedStyle(e).backgroundImage));
      expect(await seriousViolations(page)).toEqual([]);
      await shot(page, info, `wash-${theme}-${each.school}`);
    }
    expect(new Set(grounds).size).toBe(3);
    // No full-body picture: the same frame with the face's place and one line.
    const withPicture = await main(page).locator('.sd-zoom').boundingBox();
    await page.goto('/students/96001');
    const empty = main(page).locator('.sd-zoom.is-empty');
    await expect(empty).toHaveText('전신 그림이 아직 없습니다');
    const box = await empty.boundingBox();
    expect([box?.width, box?.height]).toEqual([withPicture?.width, withPicture?.height]);
    await shot(page, info, `no-picture-${theme}`);
  });
}

test('the 전신 frame zooms by button, key and Ctrl + wheel, and pans a cut picture', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/students/96010');
  const frame = main(page).getByRole('group', { name: /^전신 그림/ });
  await expect(frame).toHaveAccessibleName('전신 그림, 100%');
  const img = frame.locator('img');
  await expect(img).toBeVisible();
  // 처음 크기 and 축소 stay focusable at their limit.
  await expect(frame.getByRole('button', { name: '처음 크기' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await frame.getByRole('button', { name: '확대' }).click();
  await expect(frame).toHaveAccessibleName('전신 그림, 150%');
  await expect(frame).toHaveClass(/is-cut/);
  // Drag moves the cut picture.
  const before = await img.evaluate((e) => e.style.transform);
  const at = await frame.boundingBox();
  if (!at) throw new Error('no frame');
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  await page.mouse.move(at.x + at.width / 2 + 30, at.y + at.height / 2 + 30, { steps: 3 });
  await page.mouse.up();
  expect(await img.evaluate((e) => e.style.transform)).not.toBe(before);
  // 0 goes back; + zooms; Ctrl + wheel zooms at the pointer.
  await frame.focus();
  await page.keyboard.press('0');
  await expect(frame).toHaveAccessibleName('전신 그림, 100%');
  await page.keyboard.press('+');
  await expect(frame).toHaveAccessibleName('전신 그림, 150%');
  await page.keyboard.press('0');
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  await expect(frame).toHaveAccessibleName('전신 그림, 125%');
});

test('프로필 heads the facts with the school row; gift names stay on one line', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/students/96001?tab=profile');
  await expect(main(page).locator('.sd-school-name')).toContainText('가짜 동아리');
  for (const name of await main(page).locator('.sd-gift-name').all()) {
    expect(await name.evaluate((e) => e.getClientRects().length)).toBe(1);
  }
  await expect(main(page).locator('.sd-gift-name').nth(2)).toHaveAttribute(
    'title',
    '아주 길고 긴 가짜 선물의 이름 셋',
  );
  expect(await sideways(page)).toBe(0);
});

// With 폼 and 다른 의상 (96001) and without (96026, a short identity block).
for (const [width, id] of [
  [390, 96_001],
  [390, 96_026],
  [320, 96_026],
] as const) {
  test(`no empty band between the tactic link and the tabs at ${width} (${id})`, async ({
    page,
  }) => {
    await serve(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`/students/${id}`);
    const link = main(page).locator('.sd-tactic-link');
    await expect(link).toBeVisible();
    const gap = await main(page).evaluate((root) => {
      const linkBox = root.querySelector('.sd-tactic-link')?.getBoundingClientRect();
      const tabs = root.querySelector('.sd-tabs');
      if (!linkBox || !tabs) return null;
      // The space under the link is the tab row's own top margin and nothing more.
      return (
        tabs.getBoundingClientRect().top -
        linkBox.bottom -
        Number.parseFloat(getComputedStyle(tabs).marginTop)
      );
    });
    expect(gap).not.toBeNull();
    expect(Math.abs(gap ?? 0)).toBeLessThanOrEqual(1);
  });
}

// The tabs are 44px high with 16px words (the one control height, direction.md 96): the words on
// one line and centred, the selected 3px line flush on the tab's foot. At 390 the five run past
// the edge, as the row scrolls sideways (106.6).
for (const width of [390, 1280, 1920]) {
  test(`the detail tabs are 44px high with their words on one line at ${width}`, async ({
    page,
  }) => {
    await serve(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/students/96001');
    const tabs = main(page).getByRole('tab');
    // Five tabs below 96rem; the wide layout shows 능력치 beside them, so four.
    await expect(tabs).toHaveCount(width >= 1536 ? 4 : 5);
    const found = await tabs.evaluateAll((all) =>
      all.map((element) => {
        const box = element.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(element);
        const words = range.getClientRects();
        const style = getComputedStyle(element);
        return {
          height: box.height,
          lines: words.length,
          size: style.fontSize,
          offset: words[0] ? words[0].top + words[0].height / 2 - (box.top + box.height / 2) : 99,
          right: box.right,
          line: style.boxShadow,
          selected: element.getAttribute('aria-selected'),
        };
      }),
    );
    for (const each of found) {
      expect(each.height).toBeCloseTo(44, 1);
      expect(each.lines).toBe(1);
      expect(each.size).toBe('16px');
      expect(each.offset).toBeGreaterThanOrEqual(-0.5);
      expect(each.offset).toBeLessThanOrEqual(1);
      if (width > 390) expect(each.right).toBeLessThanOrEqual(width);
      if (each.selected === 'true') expect(each.line).toContain('0px -3px 0px 0px');
    }
    expect(await sideways(page)).toBe(0);
  });
}

// User report 2026-12-26: after a 다른 의상 the 「‹ 학생부」 went back one costume instead.
test('「‹ 학생부」 after a costume opens the list with its filters and scroll place', async ({
  page,
}) => {
  await serve(page);
  const first = detailStudent(96_060, '히히', {
    alts: [{ id: 96_061, name: '히히(수영복)', imageUrl: null }],
  });
  const second = detailStudent(96_061, '히히(수영복)', {
    alts: [{ id: 96_060, name: '히히', imageUrl: null }],
  });
  for (const each of [first, second]) {
    await page.route(`**/api/v1/students/${each.id}`, (route) => route.fulfill({ json: each }));
  }
  // Enough students before 히히 (by name) for the grid to scroll.
  const students = [
    first,
    ...Array.from({ length: 60 }, (_, i) => ({ ...first, id: 96_100 + i, name: `학생${i}` })),
  ];
  await page.route('**/api/v1/students', (route) =>
    route.fulfill({ json: { students, anyReleasedOn: true } }),
  );
  await page.setViewportSize({ width: 1440, height: 700 });
  await page.goto('/students?sort=name');
  const card = main(page).getByRole('link', { name: '히히' });
  await card.scrollIntoViewIfNeeded();
  const place = await page.evaluate(() => window.scrollY);
  expect(place).toBeGreaterThan(0);
  await card.click();
  await main(page)
    .getByRole('list', { name: '다른 의상' })
    .getByRole('link', { name: '히히(수영복)' })
    .click();
  await expect(page).toHaveURL(/\/students\/96061$/);

  await main(page).getByRole('link', { name: '학생부' }).click();
  await expect(page).toHaveURL(/\/students\?sort=name$/);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(place);
});

// User report 2026-12-26: the whole 전신 looked squeezed, head and feet against the frame (68.13).
// The stubs stand for a tall student (10067) and a short one with much empty picture above (10017).
for (const [width, height] of [
  [390, 844],
  [1280, 800],
  [1920, 927],
]) {
  test(`the 전신 opens with room over the head and under the feet at ${width}`, async ({
    page,
  }) => {
    await serve(page);
    await page.setViewportSize({ width, height });
    for (const [id, box] of [
      [10067, { x: 100, y: 40, w: 300, h: 930, centerX: 250 }],
      [10017, { x: 80, y: 420, w: 340, h: 540, centerX: 250 }],
    ] as const) {
      const student = detailStudent(id, '가나', {
        portraitUrl: '/assets/e2e-made-up/full.svg',
        portraitBox: box,
        imageUrl: null,
      });
      await page.route(`**/api/v1/students/${id}`, (route) => route.fulfill({ json: student }));
      await page.goto(`/students/${id}`);
      const img = main(page).locator('.sd-zoom img');
      await expect(img).toBeVisible();
      // The gaps between the inside of the frame's border and the drawn box (500 × 1000 picture).
      await expect
        .poll(() =>
          img.evaluate((e, { y, h }) => {
            const frame = e.parentElement as HTMLElement;
            const outer = frame.getBoundingClientRect();
            const drawn = e.getBoundingClientRect();
            const head = drawn.top + (y / 1000) * drawn.height;
            const feet = drawn.top + ((y + h) / 1000) * drawn.height;
            const top = outer.top + frame.clientTop;
            return Math.floor(Math.min(head - top, top + frame.clientHeight - feet) + 0.5);
          }, box),
        )
        .toBeGreaterThanOrEqual(24);
    }
  });
}

// User pick 2026-12-26 (68.21 "The school row"): a bigger emblem, the school over the club.
// A made-up 150 × 90 emblem file with wide empty margins, as the real ones.
const EMBLEM =
  '<svg xmlns="http://www.w3.org/2000/svg" width="150" height="90"><path d="M29 84L76 8l48 76z"/></svg>';
const RIDING = detailStudent(96_070, '시로코(라이딩)', {
  familyName: '스나오오카미',
  school: 'Hyakkiyako',
  clubName: '가짜 동아리',
  schoolEmblemUrl: '/assets/e2e-made-up/emblem.svg',
});

async function serveEmblem(page: Page): Promise<void> {
  await serve(page);
  await page.route('**/api/v1/students/96070', (route) => route.fulfill({ json: RIDING }));
  await page.route('**/assets/e2e-made-up/emblem.svg', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: EMBLEM }),
  );
}

/** The emblem's box height and width, and how its mask is scaled. */
const emblemBox = (emblem: Locator) =>
  emblem.evaluate((e) => {
    const box = e.getBoundingClientRect();
    return [Math.round(box.height), Math.round(box.width), getComputedStyle(e).maskSize];
  });

for (const [width, height, head, profile] of [
  [390, 844, 44, 56],
  [1280, 800, 52, 64],
  [1920, 927, 52, 56],
]) {
  test(`the school emblem at ${width}: ${head}px in the head, ${profile}px in 프로필`, async ({
    page,
  }, info) => {
    await serveEmblem(page);
    await page.setViewportSize({ width, height });
    await page.goto('/students/96070?tab=profile');
    const row = main(page).locator('.sd-school-line');
    const size = (h: number) => [h, Math.round(h * 1.68), 'auto 114%'];
    await expect.poll(() => emblemBox(row.locator('.school-emblem'))).toEqual(size(head));
    await expect
      .poll(() => emblemBox(main(page).locator('.sd-school .school-emblem')))
      .toEqual(size(profile));
    // The school over the club, beside the emblem.
    const mark = await row.locator('.school-emblem').boundingBox();
    const school = await row.locator('b').boundingBox();
    const club = await row.locator('.sd-club').boundingBox();
    if (!mark || !school || !club) throw new Error('no row');
    expect(school.x - (mark.x + mark.width)).toBeCloseTo(12, 0);
    expect(club.y).toBeGreaterThanOrEqual(school.y + school.height);
    const name = main(page).locator('.sd-name');
    await expect(name).not.toHaveAttribute('data-fit', 'cut');
    expect(await name.evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    expect(await sideways(page)).toBe(0);
    await shot(page, info, `emblem-${width}`);
  });
}

for (const theme of ['light', 'dark'] as const) {
  test(`the school emblem shows in forced colours, ${theme}`, async ({ page }) => {
    if (theme === 'dark') await applyDarkTheme(page);
    await serveEmblem(page);
    await page.emulateMedia({ forcedColors: 'active' });
    await page.goto('/students/96070');
    const emblem = main(page).locator('.sd-school-line .school-emblem');
    await expect(emblem).toBeVisible();
    const text = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.color = 'CanvasText';
      document.body.append(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    });
    await expect(emblem).toHaveCSS('background-color', text);
  });
}

test('a school with no emblem shows its names only', async ({ page }) => {
  await serve(page);
  await page.goto('/students/96010');
  const row = main(page).locator('.sd-school-line');
  await expect(row.locator('b')).toBeVisible();
  await expect(main(page).locator('.school-emblem')).toHaveCount(0);
});

// User 2026-12-26: "팝업 띄워서 화면 전체로 볼 수 있는 기능 필요" (68.22, "B 학교 색 바탕").
const pageFrame = (page: Page) => page.locator('.sd-pictures > .sd-zoom');
const artWindow = (page: Page) => page.getByRole('dialog', { name: '가나(크리스마스) 전신 그림' });

for (const [width, height, wide, tall] of [
  [390, 844, 358, 812],
  [1440, 900, 1392, 852],
  [1920, 1080, 1872, 1032],
]) {
  test(`크게 보기 at ${width}: ${wide} × ${tall}, by the button, a press and Enter`, async ({
    page,
  }, info) => {
    await serve(page);
    await page.setViewportSize({ width, height });
    await page.goto('/students/96010');
    const frame = pageFrame(page);
    await expect(frame.locator('img')).toBeVisible();
    const opener = frame.getByRole('button', { name: '크게 보기' });
    const dialog = artWindow(page);
    const inner = dialog.locator('.sd-zoom');

    await opener.click();
    await expect(inner).toBeFocused();
    const box = await dialog.boundingBox();
    // A classic scrollbar's gutter stays reserved (33.2), and `%` leaves it out.
    const gutter = await page.evaluate(() => {
      const probe = document.createElement('div');
      probe.style.cssText = 'position: fixed; left: 0; width: 100%';
      document.body.append(probe);
      const lost = window.innerWidth - probe.getBoundingClientRect().width;
      probe.remove();
      return lost;
    });
    expect([Math.round(box?.width ?? 0), Math.round(box?.height ?? 0)]).toEqual([
      wide - gutter,
      tall,
    ]);
    // The school's ground, the picture with 32px of room, no second opener.
    const ground = (e: Element) => getComputedStyle(e).backgroundImage;
    expect(await inner.evaluate(ground)).toBe(await frame.evaluate(ground));
    await expect(inner.locator('img')).toBeVisible();
    await expect
      .poll(() =>
        inner.locator('img').evaluate((e) => {
          const outer = (e.parentElement as HTMLElement).getBoundingClientRect();
          const drawn = e.getBoundingClientRect();
          return Math.round(Math.min(drawn.top - outer.top, outer.bottom - drawn.bottom));
        }),
      )
      .toBeGreaterThanOrEqual(32);
    await expect(dialog.getByRole('button', { name: '크게 보기' })).toHaveCount(0);
    await page.keyboard.press('Enter');
    await inner.click({ position: { x: 40, y: 40 } });
    await expect(page.getByRole('dialog')).toHaveCount(1);
    expect(await sideways(page)).toBe(0);
    expect(await seriousViolations(page)).toEqual([]);
    await shot(page, info, `art-window-${width}`);
    await dialog.getByRole('button', { name: '닫기' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();

    await frame.click({ position: { x: 60, y: 60 } });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(frame).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await page.mouse.click(4, 4);
    await expect(dialog).toHaveCount(0);
    await expect(frame).toBeFocused();

    const at = await frame.boundingBox();
    if (!at) throw new Error('no frame');
    await page.mouse.move(at.x + 60, at.y + 60);
    await page.mouse.down();
    await page.mouse.move(at.x + 90, at.y + 90, { steps: 3 });
    await page.mouse.up();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
}

test('the art window keeps its borders in forced colours', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Chromium is what emulates forced colours in full');
  await serve(page);
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('/students/96010');
  await pageFrame(page).getByRole('button', { name: '크게 보기' }).click();
  const dialog = artWindow(page);
  // The ×'s border is on its plate, the ::before.
  for (const [each, part] of [
    [dialog, ''],
    [dialog.getByRole('button', { name: '닫기' }), '::before'],
    [dialog.getByRole('button', { name: '확대' }), ''],
  ] as const) {
    const [style, color] = await each.evaluate(
      (e, part) => [
        getComputedStyle(e, part).borderTopStyle,
        getComputedStyle(e, part).borderTopColor,
      ],
      part,
    );
    expect(style).toBe('solid');
    expect(color).not.toBe('rgba(0, 0, 0, 0)');
  }
});

test('a student with no full-body picture has no 크게 보기', async ({ page }) => {
  await serve(page);
  await page.goto('/students/96001');
  await expect(pageFrame(page)).toBeVisible();
  await expect(page.getByRole('button', { name: '크게 보기' })).toHaveCount(0);
  await pageFrame(page).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

for (const width of [390, 320]) {
  test(`the skill kind line with its cost and range on one line at ${width}`, async ({
    page,
  }, info) => {
    const base = detailStudent(96_080, '가나');
    // The longest of each: a two-figure cost, a four-figure range, 강화 with its ★2 mark.
    const ranged = {
      ...base,
      skills: base.skills.map((skill) => ({
        ...skill,
        cost: skill.kind === 'ex' ? [10, 10, 10, 10, 10] : skill.cost,
        range: 1250,
      })),
    };
    await page.route('**/api/v1/students/96080', (route) => route.fulfill({ json: ranged }));
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/students/96080?tab=skill');
    const lines = main(page).locator('.sd-skill-kind');
    await expect(lines.nth(1)).toHaveText('EX 스킬코스트 10사거리 1250');
    // No fact is broken and each line is one row; at 320 only 강화's ★2 mark may go under.
    expect(await cutLines(lines.locator('span'))).toEqual([]);
    const whole = width === 320 ? lines.filter({ hasNot: page.locator('.sd-skill-plus') }) : lines;
    expect(await cutLines(whole)).toEqual([]);
    expect(await sideways(page)).toBe(0);
    await shot(page, info, `skill-range-${width}`);
  });
}
