import { expect, type Page, test } from '@playwright/test';
import { expectNamesOneLine, seriousViolations } from './editor';
import { expectSoonTag, expectSoonTagForced } from './soon-tag';
import { applyDarkTheme } from './theme-attribute';

// 이벤트 스토리 in the browser (spec 7; direction.md 90.1–90.3, checks 90.7): the list's sections,
// grid and lone card, the event page's bonus lists, and an unknown event, at 320 to 1920 in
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
  bannerUrl: '/images/events/banner/801.svg',
};

const EVENTS = [
  RUNNING,
  {
    eventId: 802,
    name: '가짜 원정',
    runs: [{ runType: 'first', global: null, jp: span('2026-10-01T02:00:00Z') }],
  },
  // A past first run and a coming rerun: one card, in 예정.
  {
    eventId: 803,
    name: '가짜 다시 열림',
    runs: [
      { runType: 'first', global: span('2025-08-01T02:00:00Z', '2025-08-15T02:00:00Z') },
      { runType: 'rerun', global: span('2026-12-24T02:00:00Z', '2027-01-07T02:00:00Z') },
    ],
  },
  // Permanently open: in 지난 이벤트 with 상시 개방.
  {
    eventId: 804,
    name: '가짜 상설',
    runs: [
      { runType: 'first', global: span('2025-09-01T02:00:00Z', '2025-09-15T02:00:00Z') },
      { runType: 'permanent', global: span('2026-11-01T02:00:00Z') },
    ],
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
  pickups: [],
  olderRuns: [],
  stages: [],
  mainStoryChapters: [],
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

/** A made-up 30-character currency name, past the 390 page's 343px heading box. */
const LONG_CURRENCY = '가짜 오컬트 연구회의 아주 오래된 고대 주문서의 조각들';

async function serve(page: Page, detail: unknown = DETAIL) {
  await page.clock.setFixedTime(new Date('2026-12-10T03:00:00Z'));
  await page.route('**/api/v1/events', (route) => route.fulfill({ json: { events: EVENTS } }));
  await page.route('**/api/v1/events/*', (route) => {
    const id = new URL(route.request().url()).pathname.split('/').at(-1);
    return id === '801'
      ? route.fulfill({ json: detail })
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
    // 90.1 (2026-12-25): one card per event, newest first, no dates, at most one tag.
    const section = (name: string) => main(page).getByRole('region', { name });
    const names = (name: string) => section(name).locator('.ev-line:not(.is-sub)');
    await expect(names('예정')).toHaveText(['가짜 다시 열림', '가짜 원정']);
    await expect(names('지난 이벤트').first()).toHaveText('가짜 상설');
    await expect(main(page).getByRole('link', { name: /가짜 다시 열림/ })).toHaveCount(1);
    for (const card of await section('예정').locator('.ev-card').all())
      await expect(card.locator('.plate-tag')).toHaveText(['예정']);
    await expect(section('지난 이벤트').locator('.plate-tag')).toHaveText(['상시 개방']);
    await expect(section('진행 중').locator('.plate-tag')).toHaveCount(0);
    // The card shows the banner, though the event has key art too (90.1, 2026-12-26).
    await expect(section('진행 중').locator('.ev-art > img')).toHaveAttribute(
      'src',
      RUNNING.bannerUrl,
    );
    for (const text of await main(page).locator('.ev-card-text').allTextContents())
      expect
        .soft(text, 'no date, 복각 or 예상 on a card')
        .not.toMatch(/\d+월|\d+일|복각|예상|일본/);

    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      const what = `list ${theme} ${width}`;
      expect.soft(await sideways(page), `${what}: no sideways scroll`).toBe(0);
      expect.soft(await seriousViolations(page), `${what}: axe`).toEqual([]);
      await expectNamesOneLine(page, what);
      // Every card's picture box has the banner's shape, 612:288, all the same height.
      for (const box of await page.locator('.ev-art').all()) {
        const size = await box.boundingBox();
        if (size)
          expect.soft(Math.abs(size.width / size.height - 612 / 288), what).toBeLessThan(0.02);
      }
      const heights = await page
        .locator('.ev-grid:not(.is-lone) .ev-art')
        .evaluateAll((boxes) => boxes.map((box) => Math.round(box.getBoundingClientRect().height)));
      expect.soft(new Set(heights).size, `${what}: equal picture boxes`).toBe(1);
      if (width !== 320) {
        // 19rem (304px) tracks with 16px gaps: 3 need 944px, under the 1280 list box with the
        // sidebar and the 15px gutter; 1440 cannot hold 4 (1264); the 1600px frame at 1920 would
        // hold 5 (1584), so the track is at least a quarter of the row: 4 at most.
        const expected = { 390: 1, 1280: 3, 1440: 3, 1920: 4 }[width];
        expect.soft(await columns(page), `${what}: columns`).toBe(expected);
      }
      // The lone running event (90.1, from 2026-12-25): an ordinary card, one track, at most
      // 40rem, at every width; no hero.
      const lone = await page.locator('.ev-grid.is-lone').evaluate((grid) => {
        const tracks = getComputedStyle(grid).gridTemplateColumns.split(' ');
        const link = grid.querySelector('.ev-card-link') as HTMLElement;
        const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
        return {
          tracks: tracks.length,
          card: link.getBoundingClientRect().width / rem,
          display: getComputedStyle(link).display,
        };
      });
      expect.soft(lone.tracks, `${what}: lone, one track`).toBe(1);
      expect.soft(lone.card, `${what}: lone, width in rem`).toBeLessThanOrEqual(40);
      expect.soft(lone.display, `${what}: lone, no hero`).toBe('flex');
    }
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
    // One h2 per block (90.8); name null: the currency h3s read 재화 1/2/3; "신규" nowhere, the rerun
    // says 복각. 영상 comes from the web code's list, so it may be there.
    await expect(
      main(page)
        .getByRole('heading', { level: 2 })
        .filter({ hasNotText: /^영상$/ }),
    ).toHaveText(['보너스 학생', '스테이지']);
    await expect(
      main(page).getByRole('region', { name: '보너스 학생' }).getByRole('heading', { level: 3 }),
    ).toHaveText(['재화 1', '재화 2', '재화 3']);
    await expect(main(page)).not.toContainText('신규');
    await expect(main(page).locator('.ev-runs')).toContainText('복각');
    const first = main(page).getByRole('region', { name: '재화 1' });
    await expect(first.locator('.portrait')).toHaveCount(7);
    await expect(first.locator('.portrait').first()).toContainText('+20%');
    // No SchaleDB name on the event page (90.1).
    await expect(main(page)).not.toContainText('SchaleDB');
    // The page head keeps the key art first.
    await expect(main(page).locator('.ev-head > .ev-art > img')).toHaveAttribute(
      'src',
      RUNNING.keyArtUrl,
    );

    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      const what = `event ${theme} ${width}`;
      expect.soft(await sideways(page), `${what}: no sideways scroll`).toBe(0);
      expect.soft(await seriousViolations(page), `${what}: axe`).toEqual([]);
      await expectNamesOneLine(page, what);
      // Key art whole in a 780:440 box, at most 780px, centred on a band the head's width.
      const art = await main(page)
        .locator('.ev-head > .ev-art > img')
        .evaluate((img) => {
          const box = img.getBoundingClientRect();
          const band = (img.parentElement as HTMLElement).getBoundingClientRect();
          const head = (img.closest('.ev-head') as HTMLElement).getBoundingClientRect();
          return {
            width: box.width,
            ratio: box.width / box.height,
            offCentre: Math.abs(box.left - band.left - (band.right - box.right)),
            short: head.width - band.width,
          };
        });
      expect.soft(art.width, `${what}: key art width`).toBeLessThanOrEqual(780);
      expect.soft(Math.abs(art.ratio - 780 / 440), `${what}: key art box`).toBeLessThan(0.02);
      expect.soft(art.offCentre, `${what}: key art centred`).toBeLessThan(1);
      expect.soft(art.short, `${what}: band full width`).toBeLessThan(1);
    }
    // Never enlarged or cropped (spec 11.1).
    await expect(main(page).locator('.ev-head > .ev-art > img')).toHaveCSS(
      'object-fit',
      'scale-down',
    );
  });

  test(`without key art the head keeps one shape: banner or name card, the words under (${theme})`, async ({
    page,
  }) => {
    const { keyArtUrl: _keyArt, bannerUrl, ...bare } = DETAIL;
    if (theme === 'dark') await applyDarkTheme(page);
    for (const [detail, picture] of [
      [{ ...bare, bannerUrl }, '.ev-art > img'],
      [bare, '.ev-fallback'],
    ] as const) {
      await serve(page, detail);
      await page.goto('/stories/events/801');
      const head = main(page).locator('.ev-head');
      await expect(head.locator(picture)).toBeVisible();
      for (const width of [390, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        const what = `head ${picture} ${theme} ${width}`;
        const box = await head.locator(picture).boundingBox();
        const band = await head.locator('.ev-art').boundingBox();
        const words = await head.locator('.ev-head-text').boundingBox();
        const size = await head.boundingBox();
        if (!box || !band || !words || !size) throw new Error(what);
        expect.soft(box.width, `${what}: at most 612`).toBeLessThanOrEqual(612);
        expect
          .soft(Math.abs(box.width / box.height - 612 / 288), `${what}: shape`)
          .toBeLessThan(0.02);
        expect.soft(size.width - band.width, `${what}: band full width`).toBeLessThan(1);
        expect.soft(words.y, `${what}: words under`).toBeGreaterThanOrEqual(band.y + band.height);
      }
    }
  });

  test(`a long currency name keeps one line with "…" and its title (${theme})`, async ({
    page,
  }) => {
    expect(LONG_CURRENCY).toHaveLength(30);
    const currencies = DETAIL.currencies.map((currency) =>
      currency.order === 1 ? { ...currency, name: LONG_CURRENCY } : currency,
    );
    await serve(page, { ...DETAIL, currencies });
    if (theme === 'dark') await applyDarkTheme(page);
    await page.goto('/stories/events/801');
    const region = main(page).getByRole('region', { name: LONG_CURRENCY, exact: true });
    const heading = region.getByRole('heading', { level: 3, name: LONG_CURRENCY, exact: true });
    await expect(heading).toHaveAttribute('title', LONG_CURRENCY);

    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      const what = `long currency ${theme} ${width}`;
      await page.evaluate(() => document.fonts.ready);
      // The words only: the picture box before them (90.3) is centred on the row, with its own top.
      const tops = await heading.locator('.ev-currency-name').evaluate((words) => {
        const range = document.createRange();
        range.selectNodeContents(words);
        return new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => r.top))
          .size;
      });
      expect.soft(tops, `${what}: one line`).toBe(1);
      // An h3 since 90.8: under 40rem it steps one size down (18 to 16px) before the "…" cut.
      await expect
        .soft(heading, `${what}: size`)
        .toHaveCSS('font-size', width === 390 ? '16px' : '18px');
      expect.soft(await sideways(page), `${what}: no sideways scroll`).toBe(0);
      await expectNamesOneLine(page, what);
    }
  });
}

test('a member sees the owned first in colour, then the 미보유 break and the rest in grey', async ({
  page,
}) => {
  await serve(page);
  await page.route('**/api/v1/me', (route) =>
    route.fulfill({
      json: {
        displayName: '테스트선생',
        role: 'member',
        joinedAt: '2026-11-27T01:00:00Z',
        identities: [{ provider: 'google' }],
        namecardBackground: 'sky',
        namecardLineMode: 'official',
      },
    }),
  );
  // 재화 1 lists IDs 10–16, bonus 20% down to 5%; the member owns 12 and 15.
  await page.route('**/api/v1/me/students', (route) =>
    route.fulfill({
      json: {
        students: [12, 15].map((studentId) => ({
          studentId,
          spec: { star: 3 },
          updatedAt: '2026-12-01T00:00:00Z',
        })),
      },
    }),
  );
  await page.goto('/stories/events/801');
  const first = main(page).getByRole('region', { name: '재화 1' });
  await expect(first.locator('.portrait')).toHaveCount(7);
  // Each card as read: the whole name, the plate, and ", 미보유" last for a grey one.
  const read = await first
    .locator('.portrait')
    .evaluateAll((cards) =>
      cards.map((card) =>
        [
          card.querySelector('.portrait-name')?.getAttribute('title'),
          card.querySelector('.ev-bonus')?.textContent,
          card.lastElementChild?.matches('.visually-hidden')
            ? card.lastElementChild.textContent
            : '',
        ].join(''),
      ),
    );
  expect(read).toEqual([
    '스나오오카미 시로코(라이딩)+15%',
    '나+7.5%',
    '쇼쿠호 미사키+20%, 미보유',
    '미사카 미코토+17.5%, 미보유',
    '하루카(수영복)+12.5%, 미보유',
    '가짜 학생+10%, 미보유',
    '다+5%, 미보유',
  ]);

  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    const what = `owned ${width}`;
    const look = await first.evaluate((section) => {
      const list = section.querySelector('.portraits') as HTMLElement;
      const items = [...list.children] as HTMLElement[];
      const head = list.querySelector('.ev-missing-head') as HTMLElement;
      const style = (element: Element | null) => (element ? getComputedStyle(element) : null);
      const shape = (li: Element) => style(li.querySelector('.portrait-shape'))?.filter;
      const plate = (li: Element) => {
        const tag = li.querySelector('.ev-bonus > *');
        const s = style(tag);
        return s ? `${s.color} ${s.backgroundColor} ${s.filter} ${s.opacity}` : null;
      };
      const name = (li: Element) => style(li.querySelector('.portrait-name'))?.color;
      // --ink-muted as the page computes it (the source line that showed it is gone, 90.1).
      const probe = section.appendChild(document.createElement('span'));
      probe.style.color = 'var(--ink-muted)';
      const mutedRgb = getComputedStyle(probe).color;
      probe.remove();
      const owned = items[0] as HTMLElement;
      // +17.5%, the same rate step (90.8) as the owned +15%, so the plates can match.
      const missing = items[4] as HTMLElement;
      const headStyle = getComputedStyle(head);
      return {
        heads: list.querySelectorAll('.ev-missing-head').length,
        headIndex: items.indexOf(head),
        headHidden: head.getAttribute('aria-hidden'),
        headText: head.textContent,
        headFull: Math.abs(head.getBoundingClientRect().width - list.clientWidth) < 1,
        headRule: `${headStyle.borderTopWidth} ${headStyle.borderTopStyle}`,
        headWeight: headStyle.fontWeight,
        headSize: headStyle.fontSize,
        headColour: headStyle.color === mutedRgb,
        // The break row starts a line of its own, under the owned run.
        headBelow:
          head.getBoundingClientRect().top >= owned.getBoundingClientRect().bottom - 1 &&
          missing.getBoundingClientRect().top >= head.getBoundingClientRect().bottom,
        ownedFilter: shape(owned),
        missingFilter: shape(missing),
        ownedName: name(owned) === mutedRgb,
        missingName: name(missing) === mutedRgb,
        samePlate: plate(owned) === plate(missing),
      };
    });
    expect.soft(look, what).toEqual({
      heads: 1,
      headIndex: 2,
      headHidden: 'true',
      headText: '미보유',
      headFull: true,
      headRule: '1px solid',
      headWeight: '700',
      headSize: '14px',
      headColour: true,
      headBelow: true,
      ownedFilter: 'none',
      missingFilter: 'grayscale(1) contrast(0.85)',
      ownedName: false,
      missingName: true,
      samePlate: true,
    });
    expect.soft(await sideways(page), `${what}: no sideways scroll`).toBe(0);
    expect.soft(await seriousViolations(page), `${what}: axe`).toEqual([]);
    await expectNamesOneLine(page, what);
  }
});

test('an unknown event goes home with the not-found notice', async ({ page }) => {
  await serve(page);
  await page.goto('/stories/events/999');
  await expect(page).toHaveURL('/');
  await expect(page.getByText('없는 주소라 홈으로 왔어요')).toBeVisible();
});

for (const theme of THEMES) {
  test(`the 예정 tag is the solid ink plate on the list (${theme})`, async ({
    page,
    browserName,
  }) => {
    await serve(page);
    if (theme === 'dark') await applyDarkTheme(page);
    await page.goto('/stories/events');
    // The fixture has two coming events; the first card's tag stands for both.
    const tag = main(page)
      .getByRole('region', { name: '예정' })
      .locator('.plate-tag.is-soon')
      .first();
    for (const width of [390, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await expectSoonTag(tag, theme, `events ${theme} ${width}`);
    }
    if (browserName === 'chromium') await expectSoonTagForced(page, tag);
  });
}
