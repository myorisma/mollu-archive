import { expect, type Page, test } from '@playwright/test';

// 메인 스토리 /stories/main in the browser (direction.md 91, 91.1), with made-up chapters served in
// place of GET /stories/main. Open to everyone in beta since the past chapters are in (plan
// 2026-12-28 6.1).

const day = (offset: number) => new Date(Date.UTC(2024, 0, 10 + offset * 9, 2)).toISOString();

type Chapter = Record<string, unknown> & { chapter: number };

/**
 * 1부 of six volumes and 2부 of a prologue and four volumes, five chapters each; the last volume only
 * in Japan, two of its Japanese dates unofficial (the last one, so its span has the tag too). 1부's
 * first volume has a banner and one chapter a picture (a file the app serves, standing in).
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
        // Real data has no forecast next to an unofficial Japanese date: those show 「한국 미정」.
        krForecast: japanOnly && c !== 0 && c !== 4 ? { startsAt: day(n + 60) } : null,
        jpDateUnofficial: japanOnly && (c === 0 || c === 4),
        pictureUrl: pictures && c === 2 ? '/favicon-32.png' : null,
        events:
          c === 1
            ? [{ eventId: 9001 + n, name: '아주 길게 지은 가짜 이벤트 이름 ~부제까지 붙은 이름~' }]
            : [],
      };
    }),
  });
  return {
    parts: [
      { part: 1, volumes: Array.from({ length: 6 }, (_, i) => volume(i, false, i === 0)) },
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
          ...Array.from({ length: 4 }, (_, i) => volume(i, i === 3)),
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

for (const viewer of ['guest', 'member'] as const)
  test(`a ${viewer} gets the page, its menu item tagged beta`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await serve(page, viewer);
    await page.goto('/stories/main');
    await expect(
      page.getByRole('button', { name: viewer === 'guest' ? '로그인' : '로그아웃' }).first(),
    ).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: '메인 스토리' })).toBeVisible();
    await expect(page.locator('.ms-row')).toHaveCount(51);
    await expect(page.getByText('이 화면은 준비 중입니다.')).toHaveCount(0);
    // "{이름}, beta" (direction.md 86.3); Chromium reads a space before the hidden comma.
    const item = page.locator('.frame-side').getByRole('link', { name: /^메인 스토리 ?, beta$/ });
    await expect(item).toHaveAttribute('aria-current', 'page');
    await expect(item.locator('.frame-beta')).toBeVisible();
  });

for (const width of [390, 1440])
  test(`at ${width} each jump lands clear of the header with the mark, and nothing scrolls sideways`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await serve(page, 'admin');
    await page.goto('/stories/main');
    const jumps = page.getByRole('navigation', { name: '바로 가기' });
    await expect(jumps.getByRole('link')).toHaveText(['1부', '2부', '최신 장으로']);
    await expect(page.locator('.ms-row')).toHaveCount(51);

    // No sideways scroll (scrollTo then scrollX, as Chromium hides up to 15px otherwise).
    expect(
      await page.evaluate(() => {
        window.scrollTo(9999, window.scrollY);
        return window.scrollX;
      }),
    ).toBe(0);

    /** The top of [selector] is under the top bar (when there is one) and on the screen. */
    const landedClear = async (selector: string) => {
      const target = page.locator(selector);
      await expect(target).toHaveAttribute('data-landed', '');
      await expect(page.locator('[data-landed]')).toHaveCount(1);
      // Let the scroll settle.
      await expect
        .poll(async () => (await target.boundingBox())?.y, { timeout: 3000 })
        .toBeGreaterThanOrEqual(0);
      const bar = await page.locator('.frame-bar').boundingBox();
      const top = (await target.boundingBox())?.y ?? -1;
      expect(top).toBeGreaterThanOrEqual(bar && bar.height > 0 ? bar.y + bar.height : 0);
      expect(top).toBeLessThan(900);
      // The focus is on the landed item, and taking it scrolled nothing again.
      expect(await page.evaluate(() => document.activeElement?.id)).toBe(
        await target.getAttribute('id'),
      );
      const settled = await page.evaluate(() => window.scrollY);
      await page.waitForTimeout(300);
      expect(await page.evaluate(() => window.scrollY)).toBe(settled);
    };

    // 「최신 장으로」: 2부 Vol.3 5장, the latest Korean date; the Japan-only volume after it came out
    // in Japan earlier, so it is not the latest though it stands last.
    await jumps.getByRole('link', { name: '최신 장으로' }).click();
    await landedClear('#p2-Vol\\.3-시험-편-c5');

    await page.evaluate(() => window.scrollTo(0, 0));
    await jumps.getByRole('link', { name: '2부' }).click();
    await landedClear('#p2');

    // The dates line up on every row from 40rem: with and without a picture, a forecast line, 예정
    // or 「비공식」; each date line, the tag included, fits its 10.5rem column on one line (91.2).
    if (width === 1440) {
      await expect(page.locator('.ms-row .ms-art img')).toHaveCount(1);
      await expect(page.locator('.ms-banner img')).toHaveCount(1);
      const dates = await page
        .locator('.ms-dates')
        .evaluateAll((all) => all.map((each) => Math.round(each.getBoundingClientRect().left)));
      expect(new Set(dates).size).toBe(1);
      const lines = await page.locator('.ms-dates li').evaluateAll((all) =>
        all.map((li) => {
          const range = document.createRange();
          range.selectNodeContents(li);
          return {
            text: li.textContent,
            width: range.getBoundingClientRect().width,
            column: (li.parentElement as HTMLElement).getBoundingClientRect().width,
            height: Math.round(li.getBoundingClientRect().height),
          };
        }),
      );
      const tagged = lines.filter((line) => line.text?.includes('비공식'));
      expect(tagged).toHaveLength(2);
      for (const line of lines) {
        expect(line.width, line.text ?? '').toBeLessThanOrEqual(line.column);
      }
      // One line each: a tagged line is as tall as a plain one.
      expect(new Set(lines.map((line) => line.height)).size).toBe(1);
      const widest = Math.max(...tagged.map((line) => line.width));
      test.info().annotations.push({
        type: 'measure',
        description: `widest tagged date line ${widest.toFixed(1)}px of a ${tagged[0].column.toFixed(1)}px column`,
      });
      console.log(
        `MEASURE widest tagged date line ${widest.toFixed(1)}px of ${tagged[0].column.toFixed(1)}px`,
      );
    }

    // The event link stays on one line with "…".
    const link = page.locator('.ms-events a').first();
    const box = await link.boundingBox();
    expect(box?.height).toBe(44);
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
  expect(
    await page.evaluate(() => {
      window.scrollTo(9999, window.scrollY);
      return window.scrollX;
    }),
  ).toBe(0);
});

// 91.3: a volume with no linked banner draws no plate; the rows stand level with its h3 from 60rem.
for (const width of [320, 390, 1280, 1920])
  test(`at ${width} a volume with no banner has no plate, its h3 first`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await serve(page, 'admin');
    await page.goto('/stories/main');
    await expect(page.locator('.ms-row')).toHaveCount(51);
    // Only 1부's first volume has a banner.
    await expect(page.locator('.ms-banner')).toHaveCount(1);
    const bare = page.locator('.ms-volume').nth(1);
    await expect(bare.locator('.ms-volume-head > :first-child')).toHaveJSProperty('tagName', 'H3');
    if (width >= 960) {
      const h3 = await bare.locator('h3').boundingBox();
      const rows = await bare.locator('.ms-rows').boundingBox();
      expect(Math.abs((h3?.y ?? 0) - (rows?.y ?? -9))).toBeLessThanOrEqual(1);
    }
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
  await page.goto('/stories/main');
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

test('both prologue rows read 「프롤로그」, and a home link lands on one with the mark', async ({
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
  await expect(page.locator('.ms-row .ms-name')).toHaveText(['프롤로그', '프롤로그']);
  await expect(page.locator('.ms-row .ms-title')).toHaveCount(0);
  await expect(page.locator('[id="p2-프롤로그-c0"]')).toHaveAttribute('data-landed', '');
});
