import { expect, type Locator, type Page, test } from '@playwright/test';
import type { StudentDetail } from '../src/api';
import { detailStudent } from '../src/testing/studentDetail';

// The student detail in the browser (spec 7 "Student"; Step 12 plan A2.2, A10 W5; direction.md
// 68.6–68.8): the tabs in the address with replace, the growth state kept across tabs and reset by
// a 폼 swap that keeps the tab and one history entry, the three parts from 96rem with the student
// sticky only while it fits, and the names on one line from 320 to 1920. Every answer is made up
// and served by the test.

const FORM_1 = detailStudent(96_001, '세리나(크리스마스)', {
  formNo: 1,
  linkedStudentId: 96_002,
  shortAliases: ['크세리', '산타세리'],
  alts: [{ id: 96_003, name: '하나에(크리스마스)', imageUrl: null }],
  collectionUrl: null,
  portraitUrl: null,
  imageUrl: null,
  recruitKind: 'limited',
  favoriteGifts: [
    { id: 1, name: '가짜 선물 하나', grade: 'best', iconUrl: null },
    { id: 2, name: '가짜 선물 둘', grade: 'love', iconUrl: null },
    { id: 3, name: '가짜 선물 셋', grade: 'love', iconUrl: null },
    { id: 4, name: '가짜 선물 넷', grade: 'like', iconUrl: null },
  ],
});
const FORM_2 = detailStudent(96_002, '세리나(크리스마스)', {
  formNo: 2,
  linkedStudentId: 96_001,
  tacticRole: 'healer',
  collectionUrl: null,
  portraitUrl: null,
  imageUrl: null,
});

async function serve(page: Page): Promise<void> {
  const json = (body: unknown) => ({ json: body });
  const student = (detail: StudentDetail) => json(detail);
  await page.route('**/api/v1/students/96001', (route) => route.fulfill(student(FORM_1)));
  await page.route('**/api/v1/students/96002', (route) => route.fulfill(student(FORM_2)));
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
  await expect(main(page).getByText('Lv90·고유 무기 ★1부터 적용')).toBeVisible();

  await tab(page, '스킬').click();
  await expect(page).toHaveURL(/\/students\/96001\?tab=skill$/);
  await expect(main(page).getByText('Lv.89 · ★5 · 고유 무기 ★4 · 인연 50')).toBeVisible();
  await tab(page, '고유 무기').click();
  await expect(main(page).getByText('Lv.89 · ★5 · 고유 무기 ★4 · 인연 50')).toBeVisible();

  await main(page).getByRole('group', { name: '폼' }).getByRole('link', { name: /폼 2/ }).click();
  await expect(page).toHaveURL(/\/students\/96002\?tab=weapon$/);
  await expect(main(page).getByText('Lv.90 · ★5 · 고유 무기 ★4 · 인연 50')).toBeVisible();
  // The tabs and the swap replaced the entry: Back leaves the detail.
  await page.goBack();
  await expect(page).toHaveURL(/\/students$/);
});

test('three parts from 96rem; the student sticks only while it fits the window', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto('/students/96001');
  await expect(main(page).locator('.sd.is-wide')).toBeVisible();
  await expect(
    main(page).locator('.sd-part2').getByRole('heading', { name: '능력치' }),
  ).toBeVisible();
  await expect(tab(page, '스킬')).toHaveAttribute('aria-selected', 'true');
  const part1 = main(page).locator('.sd-part1');
  await expect(part1).toHaveCSS('position', 'sticky');
  // A window lower than the student part: it scrolls with the page.
  await page.setViewportSize({ width: 1920, height: 240 });
  await expect(part1).toHaveCSS('position', 'static');
  // Below 96rem the tabs alone, 능력치 first.
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(main(page).locator('.sd.is-wide')).toHaveCount(0);
  await expect(tab(page, '능력치')).toHaveAttribute('aria-selected', 'true');
});

for (const width of [320, 390, 768, 1440, 1920]) {
  test(`names stay on one line at ${width}`, async ({ page }) => {
    await serve(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/students/96001');
    await expect(main(page).locator('.sd-base')).toHaveText('세리나');
    expect(await cutLines(main(page).locator('.sd-base, .sd-variant'))).toEqual([]);
    expect(await cutLines(main(page).locator('.sd-badges > li'))).toEqual([]);
    expect(await cutLines(main(page).locator('.sd-tags .plate-tag, .sd-terrain > li'))).toEqual([]);
    // 장비 values stay whole beside their stat names (68.12).
    expect(await cutLines(main(page).locator('.sd-item-stat b'))).toEqual([]);
    expect(await cutLines(main(page).locator('.sd-form-plate > .segment'))).toEqual([]);
    expect(await cutLines(main(page).locator('.sd-tab'))).toEqual([]);
    expect(await cutLines(main(page).locator('.sd-tactic-link a'))).toEqual([]);
    // Nothing runs past the window sideways.
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  });
}

// A made-up 전신 picture, tall and narrow (500 × 1000), drawn as an SVG by the test.
const FULL_PICTURE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="500" height="1000"><rect width="500" height="1000" fill="#7aa"/><circle cx="250" cy="200" r="120" fill="#355"/></svg>';
const FULL = detailStudent(96_010, '세리나(크리스마스)', {
  formNo: 1,
  linkedStudentId: 96_002,
  alts: [
    { id: 96_011, name: '하나에(크리스마스)', imageUrl: null },
    { id: 96_012, name: '세리나(수영복)', imageUrl: null },
    { id: 96_013, name: '하나에(수영복)', imageUrl: null },
  ],
  collectionUrl: null,
  portraitUrl: '/assets/e2e-made-up/full-96010.svg',
  imageUrl: null,
  recruitKind: 'limited',
});
const LONG_NAMES = [
  detailStudent(96_020, '미사카 미코토', { recruitKind: 'welfare' }),
  detailStudent(96_021, '세리나(크리스마스)', { releasedGlobal: false, recruitKind: 'limited' }),
  detailStudent(96_022, '후우카(새해)', {
    recruitKind: 'limited',
    shortAliases: ['새후우카', '정후우카', '신후우카', '설후우카', '떡후우카', '복후우카'],
  }),
];

async function serveMore(page: Page): Promise<void> {
  await serve(page);
  await page.route('**/api/v1/students/96010', (route) => route.fulfill({ json: FULL }));
  for (const each of LONG_NAMES) {
    await page.route(`**/api/v1/students/${each.id}`, (route) => route.fulfill({ json: each }));
  }
  await page.route('**/assets/e2e-made-up/full-96010.svg', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: FULL_PICTURE }),
  );
}

for (const height of [1080, 900, 768]) {
  test(`at 1920 × ${height} the student part sticks while it fits, else scrolls whole`, async ({
    page,
  }) => {
    await serveMore(page);
    await page.setViewportSize({ width: 1920, height });
    await page.goto('/students/96010');
    const part1 = main(page).locator('.sd-part1');
    await expect(main(page).getByRole('group', { name: /^전신 그림/ })).toBeVisible();
    // A long part 3, so the grid does not end (and push part 1 up) within the scroll.
    await page.evaluate(() => {
      const part3 = document.querySelector<HTMLElement>('.sd-part3');
      if (part3) part3.style.minHeight = '3000px';
      window.scrollTo(0, 400);
    });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(400);
    const box = await part1.boundingBox();
    if (!box) throw new Error('no student part');
    if (box.height + 32 <= height) {
      await expect(part1).toHaveClass(/is-sticky/);
      expect(Math.round(box.y)).toBe(16);
    } else {
      // Taller than the window: it scrolls with the page, never cut off by a stuck top.
      await expect(part1).not.toHaveClass(/is-sticky/);
      expect(box.y).toBeLessThan(16);
    }
    // The 전신 frame keeps within 288–480px.
    const frame = await main(page).locator('.sd-zoom').boundingBox();
    expect(frame?.height).toBeGreaterThanOrEqual(288);
    expect(frame?.height).toBeLessThanOrEqual(480);
  });
}

test('the 전신 frame zooms by button, key and Ctrl + wheel, and pans a cut picture', async ({
  page,
}) => {
  await serveMore(page);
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

for (const each of LONG_NAMES) {
  test(`the name row of ${each.name} stays one line at 390, its tags on the name's middle`, async ({
    page,
  }) => {
    await serveMore(page);
    await page.setViewportSize({ width: 390, height: 900 });
    await page.goto(`/students/${each.id}`);
    const base = main(page).locator('.sd-base');
    await expect(base).toBeVisible();
    expect(
      await cutLines(main(page).locator('.sd-base, .sd-variant, .sd-tags .plate-tag')),
    ).toEqual([]);
    // Measured in one go, so a scroll between two reads cannot move one box and not the other.
    const offsets = await main(page).evaluate((root) => {
      const name = root.querySelector('.sd-base')?.getBoundingClientRect();
      if (!name) return [];
      return [...root.querySelectorAll('.sd-tags .plate-tag')].map((tag) => {
        const box = tag.getBoundingClientRect();
        return Math.abs(box.top + box.height / 2 - (name.top + name.height / 2));
      });
    });
    expect(offsets.length).toBeGreaterThan(0);
    // On the name's row, centred on it.
    for (const offset of offsets) expect(offset).toBeLessThanOrEqual(2);
    // Six aliases may wrap, but nothing runs past the window sideways.
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);
  });
}

// With 폼 and 다른 의상 (96001) and without (96020, a short identity block).
for (const [width, id] of [
  [390, 96_001],
  [390, 96_020],
  [320, 96_020],
] as const) {
  test(`no empty band between the tactic link and the tabs at ${width} (${id})`, async ({
    page,
  }) => {
    await serveMore(page);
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

// 장비 at 1920 (68.12): in the 34rem 능력치 part three cards side by side were about 10rem each,
// so a 3-letter slot name pushed its stepper to a second line. Three cards sit in a row only from
// 42rem of the card; under that they are one column, the picture on the left. Made-up items, ten tiers each.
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
const CHARM = slot('Charm', '가짜 토이', [['CriticalPoint_Base', 300]]);
const HAT = slot('Hat', '가짜 모자', [['AttackPower_Coefficient', 2000]]);
const GEAR = {
  3: detailStudent(96_030, '세리나(크리스마스)', { equipment: [SHOES, HAIRPIN, CHARM] }),
  4: detailStudent(96_031, '세리나(크리스마스)', { equipment: [HAT, SHOES, HAIRPIN, CHARM] }),
} as const;

/** The 장비 cards' tops and, per card, whether its slot name and stepper share a line. */
const equipmentGeometry = (page: Page) =>
  main(page)
    .locator('.sd-item')
    .evaluateAll((items) =>
      items.map((li) => {
        const box = (e: Element | null) => (e as Element).getBoundingClientRect();
        const slotBox = box(li.querySelector('.sd-item-slot'));
        const stepper = box(li.querySelector('.sd-item-head > :last-child'));
        return {
          top: Math.round(box(li).top),
          headOneLine: stepper.top < slotBox.bottom && slotBox.top < stepper.bottom,
        };
      }),
    );

test('at 1920 three 장비 cards are one column, each head on one line, no stat line cut', async ({
  page,
}) => {
  const student = GEAR[3];
  await page.route(`**/api/v1/students/${student.id}`, (route) => route.fulfill({ json: student }));
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto(`/students/${student.id}`);
  await expect(main(page).locator('.sd-item')).toHaveCount(3);
  const cards = await equipmentGeometry(page);
  expect(new Set(cards.map((card) => card.top)).size).toBe(3);
  expect(cards.map((card) => card.headOneLine)).toEqual([true, true, true]);
  expect(await cutLines(main(page).locator('.sd-item-stat'))).toEqual([]);
});

// Unchanged elsewhere: four stay 2 × 2 in the 1920 part; at 768 and 1440 three are one row, at 1440 four too.
for (const [width, n, rows] of [
  [1920, 4, 2],
  [768, 3, 1],
  [1440, 3, 1],
  [1440, 4, 1],
] as const) {
  test(`at ${width} ${n} 장비 cards keep ${rows} row(s), each head on one line`, async ({
    page,
  }) => {
    const student = GEAR[n];
    await page.route(`**/api/v1/students/${student.id}`, (route) =>
      route.fulfill({ json: student }),
    );
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(`/students/${student.id}`);
    await expect(main(page).locator('.sd-item')).toHaveCount(n);
    const cards = await equipmentGeometry(page);
    expect(new Set(cards.map((card) => card.top)).size).toBe(rows);
    expect(cards.map((card) => card.headOneLine)).toEqual(cards.map(() => true));
  });
}

// Side by side, a card with fewer stat lines keeps its spare room at the bottom: in one row the
// slot lines (신발 − T10 +) and the item names share their top edges.
for (const [width, n] of [
  [1440, 3],
  [1920, 4],
] as const) {
  test(`at ${width} ${n} 장비 cards side by side line up their slot lines and names`, async ({
    page,
  }) => {
    const student = GEAR[n];
    await page.route(`**/api/v1/students/${student.id}`, (route) =>
      route.fulfill({ json: student }),
    );
    await page.setViewportSize({ width, height: 1000 });
    await page.goto(`/students/${student.id}`);
    await expect(main(page).locator('.sd-item')).toHaveCount(n);
    const cards = await main(page)
      .locator('.sd-item')
      .evaluateAll((items) =>
        items.map((li) => {
          const top = (selector: string) =>
            Math.round((li.querySelector(selector) as Element).getBoundingClientRect().top);
          return {
            row: Math.round(li.getBoundingClientRect().top),
            head: top('.sd-item-head'),
            name: top('.sd-item-name'),
          };
        }),
      );
    for (const card of cards) {
      const row = cards.filter((other) => other.row === card.row);
      expect(row.length).toBeGreaterThan(1);
      expect(row.map((other) => other.head)).toEqual(row.map(() => card.head));
      expect(row.map((other) => other.name)).toEqual(row.map(() => card.name));
    }
  });
}
