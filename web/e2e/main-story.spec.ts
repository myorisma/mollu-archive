import { expect, type Page, test } from '@playwright/test';

// 메인 스토리 /stories/main in the browser (direction.md 91 to 91.4), with made-up chapters served in
// place of GET /stories/main. Open to everyone in beta since the past chapters are in (plan
// 2026-12-28 6.1).

const day = (offset: number) => new Date(Date.UTC(2024, 0, 10 + offset * 9, 2)).toISOString();

type Chapter = Record<string, unknown> & { chapter: number };

/**
 * 1부 of six volumes and 2부 of a prologue and four volumes, five chapters each; the last volume only
 * in Japan, two of them with no forecast. 1부's first volume has a banner and one chapter a picture
 * (a file the app serves, standing in). 2부's first volume splits its 1장: the 전반 with its
 * episodes and a picture, the 후반 with neither. 2부 has the newest chapter, so the page opens on it.
 */
function story() {
  let n = 0;
  const volume = (index: number, japanOnly = false, pictures = false) => ({
    volume:
      index === 0
        ? `Vol.${index + 1} 아주 길게 지은 가짜 이름의 시험 편`
        : `Vol.${index + 1} 시험 편`,
    ...(japanOnly ? { volumeOriginal: `Vol.${index + 1} 試験編` } : {}),
    bannerUrl: pictures ? '/favicon-32.png' : null,
    chapters: Array.from({ length: 5 }, (_, c): Chapter => {
      n += 1;
      return {
        chapter: c + 1,
        chapterTitle:
          c === 0
            ? '한 줄에 다 들어가지 않을 만큼 아주 길게 이어지는 가짜 장 제목'
            : `가짜 장 ${c + 1}`,
        ...(japanOnly ? { chapterTitleOriginal: `仮の章 ${c + 1}` } : {}),
        kr: japanOnly ? null : { startsAt: day(n) },
        jp: { startsAt: day(n - 30) },
        // Two show 「한국 미정」.
        krForecast: japanOnly && c !== 0 && c !== 4 ? { startsAt: day(n + 60) } : null,
        pictureUrl: pictures && c === 2 ? '/favicon-32.png' : null,
        events:
          c === 1
            ? [{ eventId: 9001 + n, name: '아주 길게 지은 가짜 이벤트 이름 ~부제까지 붙은 이름~' }]
            : [],
      };
    }),
  });
  // In story order, so the dates grow with it.
  const first = Array.from({ length: 6 }, (_, i) => volume(i, false, i === 0));
  const second = Array.from({ length: 4 }, (_, i) => volume(i, i === 3));
  const [whole, ...rest] = second[0].chapters;
  second[0].chapters = [
    {
      ...whole,
      half: 'first',
      episodes: { from: 1, to: 10 },
      pictureUrl: '/favicon-32.png',
    },
    { ...whole, half: 'second', episodes: null, kr: { startsAt: day(n + 1) } },
    ...rest,
  ];
  return {
    parts: [
      { part: 1, volumes: first },
      {
        part: 2,
        volumes: [
          {
            volume: '프롤로그',
            chapters: [
              {
                chapter: 0,
                chapterTitle: '프롤로그',
                kr: { startsAt: day(0) },
                jp: null,
                events: [],
              },
            ],
          },
          ...second,
        ],
      },
    ],
  };
}

async function serve(page: Page, viewer: 'guest' | 'member' | 'admin') {
  if (viewer !== 'guest')
    await page.route('**/api/v1/me', (route) =>
      route.fulfill({
        json: {
          displayName: '테스트선생',
          role: viewer,
          joinedAt: '2026-11-27T01:00:00Z',
          identities: [{ provider: 'google' }],
          namecardBackground: 'sky',
          namecardLineMode: 'official',
        },
      }),
    );
  await page.route('**/api/v1/stories/main', (route) => route.fulfill({ json: story() }));
}

/** No sideways scroll (scrollTo then scrollX, as Chromium hides up to 15px otherwise). */
async function sideways(page: Page) {
  return page.evaluate(() => {
    window.scrollTo(9999, window.scrollY);
    return window.scrollX;
  });
}

for (const viewer of ['guest', 'member'] as const)
  test(`a ${viewer} gets the page on the newest chapter's 부, its menu item tagged beta`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await serve(page, viewer);
    await page.goto('/stories/main');
    await expect(
      page.getByRole('button', { name: viewer === 'guest' ? '로그인' : '로그아웃' }).first(),
    ).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: '메인 스토리' })).toBeVisible();
    // 2부: the prologue, 6 rows of its split first volume, 5 each of the other three.
    await expect(page.locator('.ms-row')).toHaveCount(22);
    await expect(page).toHaveURL(/\/stories\/main\?part=2$/);
    await expect(page.getByText('이 화면은 준비 중입니다.')).toHaveCount(0);
    // "{이름}, beta" (direction.md 86.3); Chromium reads a space before the hidden comma.
    const item = page.locator('.frame-side').getByRole('link', { name: /^메인 스토리 ?, beta$/ });
    await expect(item).toHaveAttribute('aria-current', 'page');
    await expect(item.locator('.frame-beta')).toBeVisible();
  });

for (const width of [320, 390, 1280, 1440, 1920])
  test(`at ${width} the tabs switch with the arrows and keep the choice in the address, nothing scrolls sideways`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await serve(page, 'admin');
    await page.goto('/stories/main');
    const tabs = page.getByRole('radiogroup', { name: '부' });
    await expect(tabs.getByRole('radio', { name: '2부' })).toBeChecked();
    await expect(page.locator('.ms-row')).toHaveCount(22);
    expect(await sideways(page)).toBe(0);
    await expect(page.locator('.ms').getByText(/비공식/)).toHaveCount(0);
    // The two tabs are equal halves of the plate (91.4).
    const halves = await tabs
      .locator('label')
      .evaluateAll((all) => all.map((label) => label.getBoundingClientRect().width));
    expect(halves).toHaveLength(2);
    expect(Math.abs(halves[0] - halves[1])).toBeLessThan(0.5);

    // The range line stays on one line.
    const range = page.locator('.ms-half-line').first();
    await expect(range).toHaveText('전반 1~10화');
    const tall = await range.evaluate(
      (line) =>
        line.getBoundingClientRect().height <
        2 * Number.parseFloat(getComputedStyle(line).fontSize),
    );
    expect(tall).toBe(true);

    // A half with a picture shows it; a row without one has no box.
    await expect(page.locator('.ms-row.has-art .ms-art img')).toHaveCount(1);
    await expect(page.locator('.ms-row:not(.has-art) .ms-art')).toHaveCount(0);
    // 「예정」 sits on the 장's head line.
    await expect(page.locator('.ms-head .plate-tag')).toHaveCount(5);

    // From 40rem of list the two date columns sit side by side on one line, line up on every row,
    // and each date fits its column, 「한국 예상」 too; under that they stack. Measured in the
    // page's font, not the fallback drawn before it loads.
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    const dates = await page.locator('.ms-dates').evaluateAll((all) =>
      all.map((ul) => {
        const box = (li: Element | null) => {
          if (!li) return null;
          const range = document.createRange();
          range.selectNodeContents(li);
          const r = li.getBoundingClientRect();
          return {
            text: li.textContent,
            top: Math.round(r.top),
            left: Math.round(r.left),
            fits: range.getBoundingClientRect().width <= r.width + 0.5,
          };
        };
        return {
          list: (ul.closest('.ms-rows') as HTMLElement).getBoundingClientRect().width,
          kr: box(ul.querySelector('.is-kr')),
          jp: box(ul.querySelector('.is-jp')),
        };
      }),
    );
    const rem = 16;
    for (const { list, kr, jp } of dates) {
      for (const each of [kr, jp]) if (each) expect(each.fits, each.text ?? '').toBe(true);
      if (!kr || !jp) continue;
      if (list >= 40 * rem) {
        expect(kr.top, `${kr.text} ${jp.text}`).toBe(jp.top);
        expect(jp.left).toBeGreaterThan(kr.left);
      } else expect(jp.top).toBeGreaterThan(kr.top);
    }
    if (width >= 1280) {
      expect(dates.every(({ list }) => list >= 40 * rem)).toBe(true);
      for (const column of ['kr', 'jp'] as const) {
        const lefts = dates.flatMap((row) => (row[column] ? [row[column].left] : []));
        expect(new Set(lefts).size, column).toBe(1);
      }
      expect(dates.some(({ kr }) => kr?.text?.startsWith('한국 예상'))).toBe(true);
    }

    await tabs.getByRole('radio', { name: '2부' }).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(tabs.getByRole('radio', { name: '1부' })).toBeChecked();
    await expect(tabs.getByRole('radio', { name: '1부' })).toBeFocused();
    await expect(page.locator('.ms-row')).toHaveCount(30);
    await expect(page).toHaveURL(/\?part=1$/);
    expect(await sideways(page)).toBe(0);
    await page.reload();
    await expect(page.locator('.ms-row')).toHaveCount(30);
    await expect(tabs.getByRole('radio', { name: '1부' })).toBeChecked();
  });

for (const width of [390, 1440])
  test(`at ${width} a home link to a 1부 chapter opens 1부 and lands clear of the header; 「2부」 then drops the hash`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await serve(page, 'admin');
    await page.goto(`/stories/main#${encodeURIComponent('p1-Vol.6-시험-편-c5')}`);
    const target = page.locator('[id="p1-Vol.6-시험-편-c5"]');
    await expect(target).toHaveAttribute('data-landed', '');
    await expect(page.locator('[data-landed]')).toHaveCount(1);
    await expect(page).toHaveURL(/\?part=1#/);
    // Let the scroll settle, then the top is under the top bar (when there is one) and on screen.
    await expect
      .poll(async () => (await target.boundingBox())?.y, { timeout: 3000 })
      .toBeGreaterThanOrEqual(0);
    const bar = await page.locator('.frame-bar').boundingBox();
    const top = (await target.boundingBox())?.y ?? -1;
    expect(top).toBeGreaterThanOrEqual(bar && bar.height > 0 ? bar.y + bar.height : 0);
    expect(top).toBeLessThan(900);
    // The focus is on the landed 장, and taking it scrolled nothing again.
    await expect(target).toBeFocused();
    const settled = await page.evaluate(() => window.scrollY);
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.scrollY)).toBe(settled);

    await page.getByRole('radiogroup', { name: '부' }).getByText('2부').click();
    await expect(page).toHaveURL(/\/stories\/main\?part=2$/);
    await expect(page.locator('[data-landed]')).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole('radio', { name: '2부' })).toBeChecked();
    await expect(page.locator('.ms-row')).toHaveCount(22);
  });

test("?part=1 with no hash opens 1부, and ?part=3 the newest chapter's 부", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await serve(page, 'admin');
  await page.goto('/stories/main?part=1');
  await expect(page.getByRole('radio', { name: '1부' })).toBeChecked();
  await page.goto('/stories/main?part=3');
  await expect(page.getByRole('radio', { name: '2부' })).toBeChecked();
  await expect(page).toHaveURL(/\?part=2$/);
});

test('at 320 a volume name too long for its line is smaller, then ends in … on one line, whole in its title', async ({
  page,
}) => {
  const long = 'Vol.9 한 줄에 다 들어가지 않을 만큼 아주 길게 지은 가짜 이름의 시험 편';
  await page.setViewportSize({ width: 320, height: 800 });
  await serve(page, 'admin');
  await page.route('**/api/v1/stories/main', (route) =>
    route.fulfill({
      json: {
        parts: [
          {
            part: 1,
            volumes: [
              {
                volume: long,
                chapters: [{ chapter: 1, kr: { startsAt: day(1) }, jp: null, events: [] }],
              },
            ],
          },
        ],
      },
    }),
  );
  await page.goto('/stories/main');
  const head = page.getByRole('heading', { level: 3, name: long });
  await expect(head).toHaveAttribute('title', long);
  // One size smaller first (rules 6), then cut with …
  await expect(head).toHaveClass('is-long');
  const box = await head.evaluate((h3) => ({
    cut: h3.scrollWidth > h3.clientWidth,
    // One line: less than two font sizes tall.
    oneLine:
      h3.getBoundingClientRect().height < 2 * Number.parseFloat(getComputedStyle(h3).fontSize),
  }));
  expect(box).toEqual({ cut: true, oneLine: true });
  expect(await sideways(page)).toBe(0);
});

// 91.3: a volume with no linked banner draws no plate; the rows stand level with its h3 from a
// 61.5rem page box (1920). At 1280 with the side menu open (976px) the head sits over full-width rows.
for (const width of [320, 390, 1280, 1920])
  test(`at ${width} a volume with no banner has no plate, its h3 first`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await serve(page, 'admin');
    await page.goto('/stories/main?part=1');
    await expect(page.locator('.ms-row')).toHaveCount(30);
    // Only 1부's first volume has a banner.
    await expect(page.locator('.ms-banner')).toHaveCount(1);
    const bare = page.locator('.ms-volume').nth(1);
    await expect(bare.locator('.ms-volume-head > :first-child')).toHaveJSProperty('tagName', 'H3');
    const h3 = await bare.locator('h3').boundingBox();
    const rows = await bare.locator('.ms-rows').boundingBox();
    if (width === 1920) expect(Math.abs((h3?.y ?? 0) - (rows?.y ?? -9))).toBeLessThanOrEqual(1);
    else expect(rows?.y ?? 0).toBeGreaterThan((h3?.y ?? 0) + (h3?.height ?? 0) - 1);
    // From 1280 the rows keep their row form: at least 40rem wide.
    if (width >= 1280) expect(rows?.width ?? 0).toBeGreaterThanOrEqual(640);
  });

test('a linked banner shows the plate while it loads and when it fails', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await serve(page, 'admin');
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/favicon-32.png', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/stories/main?part=1');
  const banner = page.locator('.ms-banner');
  await expect(banner).toHaveClass('ms-banner is-plate');
  await expect(banner.locator('img')).toHaveCount(1);
  release();
  await expect(banner).toHaveClass('ms-banner');

  await page.unroute('**/favicon-32.png');
  await page.route('**/favicon-32.png', (route) => route.abort());
  await page.reload();
  await expect(page.locator('.ms-banner')).toHaveClass('ms-banner is-plate');
  await expect(page.locator('.ms-banner img')).toHaveCount(0);
});

// A picture above the landed half that fails after the jump keeps its room as the plate (91.3):
// the landed row stays where the jump put it.
test('a picture that fails after the jump moves no row under it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await serve(page, 'admin');
  let fail = () => {};
  const failed = new Promise<void>((resolve) => {
    fail = resolve;
  });
  await page.route('**/favicon-32.png', async (route) => {
    await failed;
    await route.abort();
  });
  await page.goto(
    `/stories/main#${encodeURIComponent('p2-Vol.1-아주-길게-지은-가짜-이름의-시험-편-c1-second')}`,
  );
  const landed = page.locator('[data-landed]');
  await expect(landed).toBeFocused();
  const top = () => landed.evaluate((row) => Math.round(row.getBoundingClientRect().top));
  const before = await top();
  fail();
  await expect(page.locator('.ms-art img')).toHaveCount(0);
  await page.evaluate(async () => {
    for (let at = 0; at < 5; at++) await new Promise(requestAnimationFrame);
  });
  expect(await top()).toBe(before);
  await expect(page.locator('.ms-art.is-plate')).toHaveCount(1);
});

test('a prologue row reads 「프롤로그」, and a home link lands on it with the mark', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await serve(page, 'admin');
  const prologue = (part: number) => ({
    part,
    volumes: [
      {
        volume: '프롤로그',
        chapters: [
          {
            chapter: 0,
            chapterTitle: '프롤로그',
            kr: { startsAt: day(part) },
            jp: null,
            events: [],
          },
        ],
      },
    ],
  });
  await page.route('**/api/v1/stories/main', (route) =>
    route.fulfill({ json: { parts: [prologue(1), prologue(2)] } }),
  );
  // The address a home row links to (mainStoryHref).
  await page.goto(`/stories/main#${encodeURIComponent('p2-프롤로그-c0')}`);
  await expect(page.locator('.ms-row .ms-name')).toHaveText(['프롤로그']);
  await expect(page.locator('.ms-row .ms-title')).toHaveCount(0);
  await expect(page.locator('[id="p2-프롤로그-c0"]')).toHaveAttribute('data-landed', '');
});
