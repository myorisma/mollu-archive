import { expect, type Page, test } from '@playwright/test';
import { expectFits, expectNamesOneLine } from './editor';
import { applyDarkTheme } from './theme-attribute';

// 모집 추천 /pickups (direction.md 106): the group plate and its address, the runs with only their
// recommended students, the 64px pictures and the names as one link to the student's 총력전·대결전
// tab, the folded lists, the states (not stored yet, failed then again), the fifth top tile, and
// the page from 320 to 1920 in both themes with no sideways scroll, no axe finding and every name
// on one line. The answer is made up and served by the test.

const main = (page: Page) => page.getByRole('main');
const rows = (page: Page) => main(page).locator('.pk-row');

type Figures = {
  group: string;
  verdict: string;
  seasons: number;
  halfSeasons: number;
  best: unknown;
  mostlyBorrowed: boolean;
  coming: unknown;
  lastYear: unknown;
};

const GROUP_KEYS = ['top1000', 'platinum', 'lunatic', 'tormentUp'];

function groups(over: Record<string, Partial<Figures>>): Figures[] {
  return GROUP_KEYS.map((group) => ({
    group,
    verdict: 'below',
    seasons: 6,
    halfSeasons: 0,
    best: { seasonId: 1, bossKey: 'e2e-boss', armorType: null, ownClears: 12, base: 100 },
    mostlyBorrowed: false,
    coming: { ownRate: 0.08, assistRate: 0.01, seasons: 2 },
    lastYear: { ownRate: 0.05, assistRate: 0, seasons: 6 },
    ...over[group],
  }));
}

const recommended = (halfSeasons: number, own = 0.62): Partial<Figures> => ({
  verdict: 'recommended',
  halfSeasons,
  best: { seasonId: 2, bossKey: 'e2e-boss', armorType: 'heavy', ownClears: own * 100, base: 100 },
  coming: { ownRate: own, assistRate: 0.12, seasons: 2 },
  lastYear: { ownRate: own - 0.1, assistRate: 0.004, seasons: 6 },
});

function student(id: number, name: string, over: Record<string, Partial<Figures>>, first = false) {
  return {
    student: {
      id,
      name,
      kind: id % 2 ? 'limited' : 'regular',
      runType: first ? 'first' : 'rerun',
      collectionUrl: null,
      imageUrl: null,
    },
    jpStartsAt: '2026-06-01T02:00:00Z',
    jpReleasedOn: first ? '2026-11-20' : '2024-05-01',
    groups: groups(over),
  };
}

// Made-up students; the longest names are as long as real costume names get, and longer.
const ANSWER = {
  recordsUntil: '2027-01-06T19:00:00Z',
  ranges: { from: '2026-01-10', to: '2027-01-09' },
  storedGroups: ['top1000', 'platinum', 'lunatic', 'tormentUp'],
  pickups: [
    {
      kind: 'pickup',
      state: 'running',
      forecast: false,
      startsAt: '2027-01-06T02:00:00Z',
      endsAt: '2027-01-20T02:00:00Z',
      event: { eventId: 9001, name: '어느 여름날의 아주 긴 이벤트 이름 복각', runType: 'rerun' },
      students: [
        student(90001, '가나다라마바(사아자차카타)', {
          platinum: recommended(1),
          tormentUp: recommended(7),
        }),
        student(90002, '하늘이(수영복)', { platinum: recommended(3, 0.51) }, true),
        student(90003, '바다', {}),
      ],
    },
    {
      kind: 'pickup',
      state: 'coming',
      forecast: true,
      startsAt: '2027-02-03T02:00:00Z',
      endsAt: null,
      event: null,
      students: [
        student(90004, '별빛이(메이드)', { platinum: recommended(2, 0.55) }),
        student(90005, '구름', {
          platinum: { verdict: 'fewSeasons', seasons: 2, lastYear: null },
        }),
        student(90006, '노을', {
          platinum: {
            mostlyBorrowed: true,
            best: {
              seasonId: 2,
              bossKey: 'e2e-boss',
              armorType: 'heavy',
              ownClears: 20,
              base: 100,
            },
          },
        }),
      ],
    },
    {
      kind: 'recollect',
      state: 'coming',
      forecast: true,
      startsAt: '2027-03-03T02:00:00Z',
      endsAt: null,
      event: null,
      students: [student(90007, '새벽이(정월)', { platinum: recommended(4, 0.7) })],
    },
  ],
};

const BOSSES = { bosses: [{ key: 'e2e-boss', name: '시험용 보스' }] };

/** The made-up answer for a guest, on 2027-01-10 12:00 in Korea. */
async function serve(page: Page, answer: unknown = ANSWER) {
  await page.clock.setFixedTime(new Date('2027-01-10T03:00:00Z'));
  await page.route('**/api/v1/ranking-stats/pickups', (route) => route.fulfill({ json: answer }));
  await page.route('**/api/v1/bosses', (route) => route.fulfill({ json: BOSSES }));
  await page.route('**/api/v1/login-gifts', (route) => route.fulfill({ json: [] }));
}

async function openAt(page: Page, width = 1440, path = '/pickups') {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(path);
  await expect(main(page).getByRole('heading', { level: 1, name: '모집 추천' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

test('a group shows only the runs with a recommended student, each name a link to its tab', async ({
  page,
}) => {
  await serve(page);
  await openAt(page);
  await expect(page).toHaveTitle('모집 추천 · 몰루 아카이브');
  const plate = main(page).getByRole('radiogroup', { name: '그룹' });
  await expect(plate.getByRole('radio')).toHaveCount(4);
  // All four stored: 플래티넘 안 first.
  await expect(plate.getByRole('radio', { checked: true })).toHaveAccessibleName('플래티넘 안');
  await expect(main(page).locator('.pk-block h2')).toHaveText([
    '2027.01.06 ~ 01.20',
    /^2027\.02\.03/,
    /^2027\.03\.03/,
  ]);
  await expect(main(page).locator('.pk-block').nth(0)).toContainText('진행 중');
  await expect(main(page).locator('.pk-block').nth(1)).toContainText('예상');
  await expect(main(page).locator('.pk-block').nth(2)).toContainText('리콜렉트');
  await expect(rows(page)).toHaveCount(4);
  const link = main(page).getByRole('link', { name: '가나다라마바(사아자차카타)' });
  await expect(link).toHaveAttribute('href', '/students/90001?tab=raids');
  // The first run shows one share, 나온 뒤.
  await expect(rows(page).nth(1)).toContainText('나온 뒤');
  await expect(main(page).locator('.pk-count')).toContainText('추천 4명, 픽업 학생 7명 중');
  // The folds start closed; 노을 is below, lent out more than used.
  const below = main(page).locator('details').filter({ hasText: '기준에 못 미친 학생' });
  await expect(below).not.toHaveAttribute('open');
  await below.locator('summary').click();
  await expect(below).toContainText('조력자로 많이 써요');

  // Another group: the address keeps it, and only 1 stays recommended.
  // The input is drawn by its label (the plate's parts), so the label takes the press.
  await plate.locator('label').filter({ hasText: '이상' }).click();
  await expect(page).toHaveURL(/\?group=tormentUp$/);
  await expect(rows(page)).toHaveCount(1);
  await page.reload();
  await expect(plate.locator('label:has(input:checked)')).toHaveText(/^TORMENT.*이상$/);
});

test('a group the import has not written says so, and a failed load asks again', async ({
  page,
}) => {
  await serve(page, { ...ANSWER, storedGroups: ['lunatic', 'tormentUp'] });
  await openAt(page, 1440, '/pickups?group=top1000');
  await expect(main(page).locator('.list-empty')).toContainText('이 그룹은 아직 자료가 없습니다.');

  let fail = true;
  await page.unroute('**/api/v1/ranking-stats/pickups');
  await page.route('**/api/v1/ranking-stats/pickups', (route) =>
    fail ? route.fulfill({ status: 500, json: {} }) : route.fulfill({ json: ANSWER }),
  );
  await page.reload();
  await expect(main(page)).toContainText('모집 추천을 불러오지 못했습니다.');
  fail = false;
  await main(page).getByRole('button', { name: '다시 불러오기' }).click();
  await expect(main(page).getByRole('heading', { level: 1 })).toBeFocused();
  // No one passes 1,000위 안 in the made-up answer: the list says so, the folds stay.
  await expect(main(page)).toContainText('이 그룹에서 추천할 학생이 없습니다.');
});

test('the fifth top tile takes the sidebar row under 홈 and 미래시, and leads here', async ({
  page,
}) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/future');
  const side = page.getByRole('complementary', { name: '사이드 메뉴' });
  const tiles = side.locator('[data-group="top"] li');
  const box = (index: number) =>
    tiles.nth(index).evaluate((li) => {
      const { left, right, top } = li.getBoundingClientRect();
      return { left, right, top };
    });
  const [home, future, pickups, students] = await Promise.all([0, 1, 2, 3].map(box));
  // From 홈's left edge to 미래시's right edge, on its own row, 학생부 and 쿠폰 under it.
  expect(pickups).toMatchObject({ left: home.left, right: future.right });
  expect(pickups.top).toBeGreaterThan(home.top);
  expect(students.top).toBeGreaterThan(pickups.top);
  await side.getByRole('link', { name: '모집 추천' }).click();
  await expect(page).toHaveURL(/\/pickups$/);
  await expect(side.getByRole('link', { name: '모집 추천' })).toHaveAttribute(
    'aria-current',
    'page',
  );
});

for (const theme of ['light', 'dark'] as const) {
  test(`in ${theme} the page fits from 320 to 1920 and every name stays on one line`, async ({
    page,
  }) => {
    if (theme === 'dark') await applyDarkTheme(page);
    await serve(page);
    await openAt(page, 1920);
    // From 92rem of list: two columns of runs.
    expect(
      await main(page)
        .locator('.pk-blocks')
        .evaluate((element) => getComputedStyle(element).columnCount),
    ).toBe('2');
    for (const width of [320, 390, 768, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(() => {
        for (const details of document.querySelectorAll('details')) details.open = true;
      });
      // The column head from 48rem of list only.
      const head = main(page).locator('.pk-columns').first();
      if (width >= 1280) await expect(head).toBeVisible();
      if (width <= 390) await expect(head).toBeHidden();
      await expectFits(page, width, `pickups ${theme}`);
      await expectNamesOneLine(page, `pickups ${theme} at ${width}`);
      // No sideways scroll, the few pixels Chromium hides too.
      const x = await page.evaluate(() => {
        window.scrollTo(9999, 0);
        return window.scrollX;
      });
      expect(x, `${width}`).toBe(0);
    }
  });
}

// A short window (106.1, design pick 2027-01-02): the wide tile is 44px with its word on one line,
// and at 600 only the menu list scrolls, the logo, the tiles and the foot staying.
for (const theme of ['light', 'dark'] as const) {
  for (const height of [600, 466]) {
    test(`in ${theme} at 1280×${height} the wide tile is 44px${height === 600 ? ' and the sidebar stays' : ''}`, async ({
      page,
    }) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await serve(page);
      await page.setViewportSize({ width: 1280, height });
      await page.goto('/pickups');
      await page.evaluate(() => document.fonts.ready);
      const side = page.getByRole('complementary', { name: '사이드 메뉴' });
      const tile = side.getByRole('link', { name: '모집 추천' });
      expect((await tile.boundingBox())?.height).toBe(44);
      const lines = await tile.locator('.frame-word').evaluate((word) => {
        const range = document.createRange();
        range.selectNodeContents(word);
        return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
      });
      expect(lines).toBe(1);
      // At 466 the sidebar may scroll as one, as before the fifth tile (sidebar-place.spec "least").
      if (height < 600) return;
      await side.evaluate((element) => element.scrollTo(0, element.scrollHeight));
      expect(await side.evaluate((element) => element.scrollTop)).toBe(0);
      await expect(side.locator('.frame-nav-list')).toHaveCSS('overflow-y', 'auto');
    });
  }
}
