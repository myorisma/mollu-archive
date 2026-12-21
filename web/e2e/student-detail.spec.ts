import { expect, type Locator, type Page, test } from '@playwright/test';

// The student detail in the browser (spec 7 "Student"; Step 12 plan 5.2, 5.3; direction.md 68.2,
// 68.3): the profile with its pictures and their fallbacks, the 폼 swap in place, the reverse
// lookup rows ten at a time, 전체 보기, the states, Back to 학생부 at its scroll place, and the names
// whole from 320 to 1920. Every student, boss, row and picture is made up and served by the test;
// the pictures are drawn SVGs at the originals' sizes.

type Made = { id: number; name: string } & Record<string, unknown>;

const made = (id: number, name: string, changes: Record<string, unknown> = {}): Made => ({
  id,
  name,
  aliases: [],
  shortAliases: [],
  attackType: 'pierce',
  defenseType: 'heavy',
  exTags: [],
  hasUniqueItem: true,
  releasedGlobal: true,
  releasedJp: true,
  role: 'striker',
  tacticRole: 'tanker',
  position: 'front',
  releasedOn: `2024-01-${String((id % 28) + 1).padStart(2, '0')}`,
  collectionUrl: `/sd-test/upper-${id}.svg`,
  portraitUrl: `/sd-test/full-${id}.svg`,
  ...changes,
});

const ARMED_1 = made(96_001, '호시노(무장)', {
  formNo: 1,
  linkedStudentId: 96_002,
  shortAliases: ['무시노', '방시노', '임시노'],
});
const ARMED_2 = made(96_002, '호시노(무장)', {
  formNo: 2,
  linkedStudentId: 96_001,
  tacticRole: 'dealer',
  shortAliases: ['딜시노'],
});
/** The longest name, two 폼 told apart by their names, and a Japan-only one. */
const LONG = made(96_010, '세리나(크리스마스)', { shortAliases: ['크리나'] });
const SWIM_1 = made(96_011, '슌(수영복)', { linkedStudentId: 96_012 });
const SWIM_2 = made(96_012, '슈에링(수영복)', { linkedStudentId: 96_011 });
const JAPAN = made(96_013, '안나', { releasedGlobal: false, releasedOn: null });
/** No full body served yet (PR 357's apply), and one whose full body answers 403. */
const NO_FULL = made(96_020, '가나다', { portraitUrl: null });
const FULL_FAILS = made(96_021, '라마바', { portraitUrl: '/sd-test/denied.svg' });
const NO_PICTURE = made(96_022, '사아자', { portraitUrl: null, collectionUrl: null });

const DETAILS = [ARMED_1, ARMED_2, LONG, SWIM_1, SWIM_2, JAPAN, NO_FULL, FULL_FAILS, NO_PICTURE];
/** 학생부: the students above and enough others for the grid to scroll. */
const LIST = [...DETAILS, ...Array.from({ length: 60 }, (_, at) => made(96_100 + at, `학생${at}`))];

const BOSSES = [
  { key: 'sd-kaiten', name: 'KAITEN FX Mk.0' },
  { key: 'sd-binah', name: '비나' },
].map((boss) => ({
  ...boss,
  armorType: 'heavy',
  attackType: 'explosion',
  attackTypeInsane: 'pierce',
  bannerFace: { x: 50, y: 50, scale: 1 },
  insaneFace: { x: 50, y: 50, scale: 1 },
  lobbyBackgrounds: [],
  supportsGrandAssault: true,
  supportsTotalAssault: true,
  terrains: ['street', 'outdoor', 'indoor'],
}));

const DIFFICULTIES = ['torment', 'insane', 'extreme', 'hardcore'] as const;
const TERRAINS = ['street', 'outdoor', 'indoor'] as const;

/** 23 rows, newest first, every third with 조력자-only tactics; KAITEN TORMENT the newest. */
const ROWS = Array.from({ length: 23 }, (_, at) => ({
  bossKey: at % 2 ? 'sd-binah' : 'sd-kaiten',
  content: at % 2 ? 'total_assault' : 'grand_assault',
  terrain: TERRAINS[at % 3],
  armorType: at % 2 ? 'heavy' : 'elastic',
  difficulty: DIFFICULTIES[at % 4],
  tacticCount: (at % 5) + 1,
  assistOnlyCount: at % 3 === 0 ? 1 : 0,
  latestAt: new Date(Date.UTC(2026, 11, 20, 9) - at * 3_600_000).toISOString(),
}));

const statsOf = (studentId: number, rows: typeof ROWS) => ({
  studentId,
  tacticCount: rows.reduce((sum, each) => sum + each.tacticCount, 0),
  assistOnlyCount: rows.reduce((sum, each) => sum + each.assistOnlyCount, 0),
  rows,
});

const svg = (width: number, height: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="#9cc4e8"/><circle cx="${width / 2}" cy="${height / 3}" r="${Math.min(width, height) / 5}" fill="#f6d2c0"/></svg>`;

type Serve = {
  detail?: (
    id: number,
  ) => Promise<Record<string, unknown> | number> | Record<string, unknown> | number;
  stats?: (
    id: number,
  ) => Promise<Record<string, unknown> | number> | Record<string, unknown> | number;
};

async function serve(page: Page, { detail, stats }: Serve = {}): Promise<void> {
  await page.route('**/sd-test/*.svg', async (route) => {
    const name = new URL(route.request().url()).pathname.split('/').pop() ?? '';
    if (name === 'denied.svg') return route.fulfill({ status: 403, body: 'denied' });
    // The upper body is 200×226; the full bodies are 노아's 432×1280 and, for the long name,
    // 히나's wide 1400×927.
    const body = name.startsWith('upper')
      ? svg(200, 226)
      : name === `full-${LONG.id}.svg`
        ? svg(1400, 927)
        : svg(432, 1280);
    return route.fulfill({ contentType: 'image/svg+xml', body });
  });
  await page.route('**/api/v1/students', (route) =>
    route.fulfill({ json: { students: LIST, anyReleasedOn: true } }),
  );
  await page.route('**/api/v1/bosses', (route) => route.fulfill({ json: { bosses: BOSSES } }));
  await page.route('**/api/v1/students/*', async (route) => {
    const id = Number(new URL(route.request().url()).pathname.split('/').pop());
    const answer = detail ? await detail(id) : (LIST.find((each) => each.id === id) ?? 404);
    if (typeof answer === 'number') {
      return route.fulfill({
        status: answer,
        contentType: 'application/problem+json',
        body: JSON.stringify({
          status: answer,
          code: answer === 404 ? 'studentNotFound' : undefined,
        }),
      });
    }
    return route.fulfill({ json: answer });
  });
  await page.route('**/api/v1/stats/students/*', async (route) => {
    const id = Number(new URL(route.request().url()).pathname.split('/').pop());
    const answer = stats
      ? await stats(id)
      : id === ARMED_1.id
        ? statsOf(id, ROWS)
        : statsOf(id, ROWS.slice(0, 2));
    if (typeof answer === 'number') {
      return route.fulfill({ status: answer, json: { status: answer } });
    }
    return route.fulfill({ json: answer });
  });
}

const main = (page: Page) => page.getByRole('main');
const heading = (page: Page) => main(page).getByRole('heading', { level: 1 });
const lookup = (page: Page) => main(page).getByRole('region', { name: '이 학생이 쓰인 보스' });
const rows = (page: Page) => lookup(page).locator('.sd-row');
const formPlate = (page: Page) => main(page).getByRole('group', { name: '폼' });
const switchPart = (page: Page, name: string) => main(page).getByRole('radio', { name });
/** A part of the switch as a person presses it: its label (the radio inside is hidden). */
const pressSwitch = (page: Page, name: string) =>
  main(page).locator('.sd-switch label', { hasText: name }).click();
const cardOf = (page: Page, id: number) =>
  main(page).getByRole('list', { name: '학생 목록' }).locator(`a[href="/students/${id}"]`);
const upper = (page: Page) => main(page).locator('img.sd-upper');
const full = (page: Page) => main(page).locator('img.sd-full');
const bookCard = (page: Page, name: string) =>
  main(page).getByRole('list', { name: '학생 목록' }).getByRole('link', { name, exact: true });

/**
 * The parts among [lines] that take more than one line or are wider than their box: their text's
 * lines (less the hidden words) start more than half a line apart.
 */
const cutLines = (lines: Locator) =>
  lines.evaluateAll((all) =>
    all
      .filter((e) => {
        const tops: number[] = [];
        const walker = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (node.parentElement?.closest('.visually-hidden') || !node.textContent?.trim())
            continue;
          const range = document.createRange();
          range.selectNodeContents(node);
          for (const rect of range.getClientRects()) tops.push(rect.top);
        }
        const spread = tops.length ? Math.max(...tops) - Math.min(...tops) : 0;
        return spread > 8 || e.scrollWidth > e.clientWidth + 1;
      })
      .map((e) => e.textContent),
  );

/** Every <img> in the page's main that failed or has not drawn: a broken picture. */
const brokenPictures = (page: Page) =>
  main(page)
    .locator('img')
    .evaluateAll((all) =>
      (all as HTMLImageElement[])
        .filter((img) => img.complete && img.naturalWidth === 0)
        .map((img) => img.getAttribute('src')),
    );

test('the profile from 학생부: name, aliases, facts, the upper body at 200×226, then 전신', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/students');
  await cardOf(page, ARMED_1.id).click();
  await expect(page).toHaveURL(`/students/${ARMED_1.id}`);
  await expect(heading(page)).toHaveAccessibleName('호시노(무장)');
  await expect(heading(page)).toBeFocused();
  await expect(page).toHaveTitle('호시노(무장) · 학생부 · 몰루 아카이브');
  await expect(main(page).locator('.sd-aliases')).toHaveText('별칭 무시노, · 방시노, · 임시노');
  const facts = main(page).locator('.sd-facts');
  await expect(facts).toContainText('탱커');
  await expect(facts).toContainText('FRONT');
  await expect(facts.locator('.sd-badge')).toHaveText(['관통', '중장']);

  // The upper body at its original size, never scaled (68.2 item 3); no full body asked for yet.
  await expect(upper(page)).toBeVisible();
  const box = await upper(page).evaluate((img) => ({
    width: (img as HTMLImageElement).clientWidth,
    height: (img as HTMLImageElement).clientHeight,
    natural: (img as HTMLImageElement).naturalWidth,
  }));
  expect(box).toEqual({ width: 200, height: 226, natural: 200 });
  await expect(full(page)).toHaveCount(0);
  await expect(switchPart(page, '상반신')).toBeChecked();

  await pressSwitch(page, '전신');
  await expect(full(page)).toBeVisible();
  await expect(upper(page)).toHaveCount(0);
  const fullBox = await full(page).evaluate((img) => img.getBoundingClientRect().height);
  // 노아's tall 432×1280: as high as min(60vh, 36rem) (540px at 900 high) and no more.
  expect(fullBox).toBeLessThanOrEqual(540 + 0.5);
  expect(await brokenPictures(page)).toEqual([]);
});

test('the 폼 swap replaces the entry, keeps the focus and follows the new 폼', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/students');
  await cardOf(page, ARMED_1.id).click();
  await expect(heading(page)).toHaveAccessibleName('호시노(무장)');
  await pressSwitch(page, '전신');
  const parts = formPlate(page).getByRole('link');
  await expect(parts).toHaveText(['탱커', '딜러']);
  await expect(parts.first()).toHaveAttribute('aria-current', 'page');
  const length = await page.evaluate(() => history.length);

  await parts.nth(1).click();
  await expect(page).toHaveURL(`/students/${ARMED_2.id}`);
  await expect(parts.nth(1)).toHaveAttribute('aria-current', 'page');
  await expect(parts.nth(1)).toBeFocused();
  await expect(main(page).locator('.sd-aliases')).toHaveText('별칭 딜시노');
  await expect(main(page).locator('.sd-facts')).toContainText('딜러');
  // Back to 상반신 on the other 폼, and one history entry.
  await expect(switchPart(page, '상반신')).toBeChecked();
  expect(await page.evaluate(() => history.length)).toBe(length);
  await expect(rows(page)).toHaveCount(2);

  await page.goBack();
  await expect(page).toHaveURL('/students');
});

test('the boss rows: ten, 더 보기 ten more, each row and 전체 보기 a link to the list', async ({
  page,
}) => {
  await serve(page);
  // The tactic list itself is not under test here: its own answers are left out.
  await page.route('**/api/v1/tactics?*', (route) =>
    route.fulfill({ json: { items: [], totalCount: 0, page: 1, pageSize: 20 } }),
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/students/${ARMED_1.id}`);
  const total = ROWS.reduce((sum, each) => sum + each.tacticCount, 0);
  await expect(
    lookup(page).getByText(`공개 택틱 ${total}개 기준 · 최근에 올라온 순`),
  ).toBeVisible();
  await expect(rows(page)).toHaveCount(10);
  await expect(rows(page).first()).toContainText('KAITEN FX Mk.0');
  await expect(rows(page).first()).toContainText('대결전');
  await expect(rows(page).first()).toHaveAccessibleName(/조력자로만 쓰인 택틱 1개/);
  await expect(rows(page).nth(1)).not.toHaveAccessibleName(/조력자/);
  await expect(rows(page).first()).toHaveAttribute(
    'href',
    `/tactics?boss=sd-kaiten&content=grand_assault&terrain=street&armorType=elastic&difficulty=torment&include=${ARMED_1.id}`,
  );

  const more = lookup(page).getByRole('button', { name: '더 보기' });
  await more.click();
  await expect(rows(page)).toHaveCount(20);
  await expect(rows(page).nth(10)).toBeFocused();
  await more.click();
  await expect(rows(page)).toHaveCount(23);
  await expect(more).toHaveCount(0);

  const all = lookup(page).getByRole('link', {
    name: `이 학생이 나오는 택틱 전체 보기(${total}개)`,
  });
  await expect(all).toHaveAttribute('href', `/tactics?include=${ARMED_1.id}`);
  await all.click();
  await expect(page).toHaveURL(`/tactics?include=${ARMED_1.id}`);
  await page.goBack();
  await rows(page).first().click();
  await expect(page).toHaveURL(/\/tactics\?boss=sd-kaiten&.*include=96001$/);
});

test('states: loading, 404 goes home, an error offers 다시 시도, an empty lookup says so', async ({
  page,
}) => {
  let release: () => void = () => {};
  let fail = true;
  await serve(page, {
    detail: async (id) => {
      if (id === 96_999) return 404;
      if (id === ARMED_1.id && fail) {
        await new Promise<void>((done) => {
          release = done;
        });
        return 503;
      }
      return LIST.find((each) => each.id === id) ?? 404;
    },
    stats: (id) =>
      id === NO_FULL.id ? statsOf(id, []) : id === ARMED_1.id ? 500 : statsOf(id, []),
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/students/${ARMED_1.id}`);
  await expect(main(page).getByRole('status')).toHaveText('불러오는 중입니다.');
  await expect(lookup(page).getByRole('heading', { name: '이 학생이 쓰인 보스' })).toBeVisible();
  await expect.poll(() => typeof release).toBe('function');
  release();
  const alert = main(page).getByRole('alert');
  await expect(alert).toContainText('학생 정보를 불러오지 못했습니다.');
  await expect(main(page).getByRole('link', { name: '학생부' })).toBeVisible();
  fail = false;
  await alert.getByRole('button', { name: '다시 시도' }).click();
  await expect(heading(page)).toHaveAccessibleName('호시노(무장)');
  // The lookup failed alone; the profile stays.
  await expect(lookup(page).getByRole('alert')).toContainText(
    '이 학생이 쓰인 보스를 불러오지 못했습니다.',
  );

  await page.goto(`/students/${NO_FULL.id}`);
  await expect(lookup(page).getByText('아직 이 학생이 나오는 공개 택틱이 없습니다.')).toBeVisible();
  await expect(lookup(page).getByRole('link')).toHaveCount(0);

  await page.goto('/students/96999');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText('없는 주소라 홈으로 왔어요')).toBeVisible();
});

test('the full body falls back cleanly: none served, or its request refused', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  // No full body (PR 357 not applied): the upper body alone, no switch.
  await page.goto(`/students/${NO_FULL.id}`);
  await expect(heading(page)).toHaveAccessibleName('가나다');
  await expect(upper(page)).toBeVisible();
  await expect(main(page).getByRole('radiogroup', { name: '학생 그림' })).toHaveCount(0);

  // The full body answers 403: chosen, it goes, the view is 상반신 again and the switch goes.
  await page.goto(`/students/${FULL_FAILS.id}`);
  await expect(heading(page)).toHaveAccessibleName('라마바');
  await pressSwitch(page, '전신');
  await expect(main(page).getByRole('radiogroup', { name: '학생 그림' })).toHaveCount(0);
  await expect(full(page)).toHaveCount(0);
  await expect(upper(page)).toBeVisible();
  await expect(heading(page)).toBeFocused();
  expect(await brokenPictures(page)).toEqual([]);

  // No picture at all: the name and facts only.
  await page.goto(`/students/${NO_PICTURE.id}`);
  await expect(heading(page)).toHaveAccessibleName('사아자');
  await expect(main(page).locator('img')).toHaveCount(0);
  await expect(main(page).locator('.sd-facts')).toBeVisible();
});

test('Back and ‹ 학생부 return to 학생부 at its scroll place and filter', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/students?sort=name');
  const card = bookCard(page, '학생50');
  await card.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, 200));
  const place = await page.evaluate(() => window.scrollY);
  expect(place).toBeGreaterThan(300);
  await card.click();
  await expect(heading(page)).toHaveAccessibleName('학생50');

  await page.goBack();
  await expect(page).toHaveURL('/students?sort=name');
  await expect(card).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(place);

  await card.click();
  await expect(heading(page)).toHaveAccessibleName('학생50');
  await main(page).getByRole('link', { name: '학생부' }).click();
  await expect(page).toHaveURL('/students?sort=name');
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(place);
});

test('names are whole and nothing goes past the window, 320 to 1920', async ({ page }) => {
  await serve(page);
  for (const width of [1920, 1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    for (const student of [LONG, SWIM_1, JAPAN, ARMED_1]) {
      await page.goto(`/students/${student.id}`);
      await expect(heading(page)).toBeVisible();
      await expect(rows(page)).not.toHaveCount(0);
      await page.evaluate(() => document.fonts.ready);
      const lines = main(page).locator(
        ':is(.sd-base, .sd-variant, .sd-jp, .sd-form-plate .segment, .sd-switch .segment, .sd-count-n b, .sd-assist, .ig-boss-name, .ig-where)',
      );
      expect(await cutLines(lines), `cut at ${width}, ${student.name}`).toEqual([]);
      const over = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(over, `sideways overflow at ${width}, ${student.name}`).toBeLessThanOrEqual(0);
      // A row's words stay clear of its count.
      const clash = await rows(page).evaluateAll(
        (all) =>
          all.filter((row) => {
            const count = row.querySelector('.sd-count')?.getBoundingClientRect();
            const words = [...row.querySelectorAll('.ig-boss-name, .ig-diff, .ig-where')].map((e) =>
              e.getBoundingClientRect(),
            );
            return count !== undefined && words.some((rect) => rect.right > count.left + 26);
          }).length,
      );
      expect(clash, `row words under the count at ${width}`).toBe(0);
    }
    await page.goto(`/students/${SWIM_1.id}`);
    await expect(formPlate(page).getByRole('link')).toHaveText(['슌(수영복)', '슈에링(수영복)']);
  }
});
