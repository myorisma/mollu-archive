import { expect, type Page, test } from '@playwright/test';
import { expectNamesOneLine, seriousViolations } from './editor';
import { applyDarkTheme } from './theme-attribute';

// 이벤트 스토리 in the browser (spec 7; direction.md 90.1–90.3, checks 90.7): the list's sections,
// grid and lone hero card, the event page's bonus lists, and an unknown event, at 320 to 1920 in
// both themes with no sideways scroll, no axe finding and no name wrapped. The events and students
// are made up and served by the test; the clock is 2026-12-10 (KST).

const THEMES = ['light', 'dark'] as const;
const WIDTHS = [320, 390, 1280, 1440, 1920] as const;

const span = (startsAt: string, endsAt: string | null = null) => ({ startsAt, endsAt });

/** A 16:9 picture drawn by the test, standing in for a key art or a banner. */
const PICTURE = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#7fb8e8"/></svg>`;

const RUNNING = {
  eventId: 801,
  name: '가짜 오컬트 연구회의 아주 긴 이름 ~학원의 불가사의와 고대 주문의 비밀~',
  runs: [{ runType: 'rerun', global: span('2026-12-03T02:00:00Z', '2026-12-17T02:00:00Z') }],
  keyArtUrl: '/images/events/key-art/801.svg',
};

const EVENTS = [
  RUNNING,
  {
    eventId: 802,
    name: '가짜 원정',
    runs: [{ runType: 'first', global: null, jp: span('2026-10-01T02:00:00Z') }],
  },
  ...Array.from({ length: 6 }, (_, index) => ({
    eventId: 700 + index,
    name:
      index === 0
        ? 'Code: BOX 가짜 그림자 ~아주 긴 부제가 이어지는 이벤트 이름~'
        : `지난 가짜 이벤트 ${index}`,
    runs: [
      {
        runType: 'first',
        global: span(`2025-0${index + 1}-01T02:00:00Z`, `2025-0${index + 1}-14T02:00:00Z`),
      },
    ],
    ...(index === 1 && { bannerUrl: '/images/events/banner/701.svg' }),
  })),
];

const DETAIL = {
  ...RUNNING,
  runs: [
    { runType: 'first', global: span('2024-03-05T02:00:00Z', '2024-03-19T02:00:00Z') },
    RUNNING.runs[0],
  ],
  currencies: [1, 2, 3].map((order) => ({
    itemId: 80100 + order,
    order,
    name: null,
    region: order === 3 ? 'global' : 'jp',
    list: 'rerun',
    students: Array.from({ length: 8 - order }, (_, index) => ({
      studentId: 10 + index,
      bonusBp: 2000 - index * 250,
    })),
  })),
};

const STUDENTS = [
  '쇼쿠호 미사키',
  '미사카 미코토',
  '스나오오카미 시로코(라이딩)',
  '하루카(수영복)',
  '가짜 학생',
  '나',
  '다',
  '라',
].map((name, index) => ({ id: 10 + index, name }));

async function serve(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-10T03:00:00Z'));
  await page.route('**/api/v1/events', (route) => route.fulfill({ json: { events: EVENTS } }));
  await page.route('**/api/v1/events/*', (route) => {
    const id = new URL(route.request().url()).pathname.split('/').at(-1);
    return id === '801'
      ? route.fulfill({ json: DETAIL })
      : route.fulfill({
          status: 404,
          contentType: 'application/problem+json',
          json: { status: 404, title: 'Not Found', code: 'eventNotFound' },
        });
  });
  await page.route('**/api/v1/forecast', (route) =>
    route.fulfill({ json: { items: [], hiddenKinds: [] } }),
  );
  await page.route('**/api/v1/students', (route) =>
    route.fulfill({ json: { anyReleasedOn: false, students: STUDENTS } }),
  );
  await page.route('**/images/events/**', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: PICTURE }),
  );
}

/** Sideways scroll as the page allows it (scrollWidth hides up to 15px in Chromium). */
async function sideways(page: Page) {
  return page.evaluate(() => {
    window.scrollTo(9999, window.scrollY);
    const x = window.scrollX;
    window.scrollTo(0, window.scrollY);
    return x;
  });
}

const main = (page: Page) => page.getByRole('main');

/** How many 20rem tracks with 16px gaps fit the width of the first grid that is not the lone hero. */
const fitting = (page: Page) =>
  page
    .locator('.ev-grid:not(.is-lone)')
    .first()
    .evaluate((grid) => {
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
      const gap = Number.parseFloat(getComputedStyle(grid).columnGap);
      return Math.floor((grid.clientWidth + gap) / (20 * rem + gap));
    });

/** The columns of the first grid that is not the lone hero. */
const columns = (page: Page) =>
  page
    .locator('.ev-grid:not(.is-lone)')
    .first()
    .evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(' ').length);

for (const theme of THEMES) {
  test(`the list fits and reads at each width (${theme})`, async ({ page }) => {
    test.setTimeout(120_000);
    await serve(page);
    if (theme === 'dark') await applyDarkTheme(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/stories/events');
    await expect(
      main(page).getByRole('heading', { level: 1, name: '이벤트 스토리' }),
    ).toBeVisible();
    // Every beta page: the soft beta tag right after the h1.
    await expect(main(page).locator('h1 + *')).toHaveText('beta');
    await expect(main(page).getByRole('heading', { level: 2 })).toHaveText([
      '진행 중',
      '예정',
      '지난 이벤트',
    ]);

    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      const what = `list ${theme} ${width}`;
      expect.soft(await sideways(page), `${what}: no sideways scroll`).toBe(0);
      expect.soft(await seriousViolations(page), `${what}: axe`).toEqual([]);
      await expectNamesOneLine(page, what);
      // Every picture box is 16:9.
      for (const box of await page.locator('.ev-art').all()) {
        const size = await box.boundingBox();
        if (size) expect.soft(Math.abs(size.width / size.height - 16 / 9), what).toBeLessThan(0.02);
      }
      if (width !== 320) {
        // 1280 is the borderline width: about 992px of content (1280 − the 240px sidebar − 2 × 24px
        // side margins), less any scrollbar gutter, and 3 tracks need exactly 3 × 320 + 2 × 16 =
        // 992px. So its count is worked out from the grid's own width (2 with a 15px gutter, 3
        // without); the others have room to spare and are fixed (90.7: 4 / 3 / 1).
        const expected = width === 1280 ? await fitting(page) : { 390: 1, 1440: 3, 1920: 4 }[width];
        expect.soft(await columns(page), `${what}: columns`).toBe(expected);
        if (width === 1280) expect.soft(expected, `${what}: columns`).toBeGreaterThanOrEqual(2);
      }
      // The lone running event: the hero card side by side from 60rem of content (1280 with the
      // sidebar), a grid card under it.
      const hero = await page
        .locator('.ev-grid.is-lone .ev-card-link')
        .evaluate((link) => getComputedStyle(link).display);
      expect.soft(hero, `${what}: hero`).toBe(width >= 1280 ? 'grid' : 'flex');
    }

    // Under 60rem (1024 with the sidebar) the lone card is one track, at most 40rem, none empty.
    await page.setViewportSize({ width: 1024, height: 900 });
    const lone = await page.locator('.ev-grid.is-lone').evaluate((grid) => {
      const tracks = getComputedStyle(grid).gridTemplateColumns.split(' ');
      const card = grid.querySelector('.ev-card')?.getBoundingClientRect().width ?? 0;
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
      return { tracks: tracks.length, card: card / rem };
    });
    expect.soft(lone.tracks, `list ${theme} 1024: one track`).toBe(1);
    expect.soft(lone.card, `list ${theme} 1024: card width in rem`).toBeLessThanOrEqual(40);
    expect.soft(lone.card, `list ${theme} 1024: card width in rem`).toBeGreaterThan(30);
  });

  test(`the event page fits and reads at each width (${theme})`, async ({ page }) => {
    test.setTimeout(120_000);
    await serve(page);
    if (theme === 'dark') await applyDarkTheme(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/stories/events');
    await main(page)
      .getByRole('link', { name: /가짜 오컬트 연구회/ })
      .first()
      .click();
    await expect(page).toHaveURL('/stories/events/801');
    await expect(main(page).getByRole('heading', { level: 1 })).toBeFocused();
    await expect(main(page).locator('h1 + *')).toHaveText('beta');
    // name null: the headings read 재화 1/2/3; "신규" nowhere, the rerun says 복각.
    await expect(main(page).getByRole('heading', { level: 2 })).toHaveText([
      '재화 1',
      '재화 2',
      '재화 3',
    ]);
    await expect(main(page)).not.toContainText('신규');
    await expect(main(page).locator('.ev-runs')).toContainText('복각');
    const first = main(page).getByRole('region', { name: '재화 1' });
    await expect(first.locator('.portrait')).toHaveCount(7);
    await expect(first.locator('.portrait').first()).toContainText('+20%');
    await expect(first).toContainText('SchaleDB 자료, 일본 서버 목록 기준');
    await expect(main(page).getByRole('region', { name: '재화 3' })).toContainText(
      'SchaleDB 자료, 한국 서버 기준',
    );

    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      const what = `event ${theme} ${width}`;
      expect.soft(await sideways(page), `${what}: no sideways scroll`).toBe(0);
      expect.soft(await seriousViolations(page), `${what}: axe`).toEqual([]);
      await expectNamesOneLine(page, what);
    }
  });
}

test('an unknown event goes home with the not-found notice', async ({ page }) => {
  await serve(page);
  await page.goto('/stories/events/999');
  await expect(page).toHaveURL('/');
  await expect(page.getByText('없는 주소라 홈으로 왔어요')).toBeVisible();
});
