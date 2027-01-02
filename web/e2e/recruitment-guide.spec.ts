import { expect, type Page, test } from '@playwright/test';
import { seriousViolations } from './editor';
import { applyDarkTheme } from './theme-attribute';

// The recruitment guide (docs/design/direction.md 72.8): a public page, read signed out. At 320,
// 390, 1280 and 1920 in light and dark: no sideways scroll (scrollX after scrollTo(9999), which
// also catches the few pixels Chromium hides), the contents links, the term words and the track
// labels each on one line, the labels not on each other, and axe. From a 64rem box the contents
// column (11rem) and the article (40rem) sit side by side, centred. With MOLLU_SCREENSHOTS=1 each
// width and theme is also taken for the review by eye.

const WIDTHS = [320, 390, 1280, 1440, 1920] as const;
const THEMES = ['light', 'dark'] as const;
const SHOTS = Boolean(process.env.MOLLU_SCREENSHOTS);

async function openAt(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto('/guides/recruitment');
  await expect(page.getByRole('heading', { level: 1, name: '모집 규칙 정리' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

/** Elements of [selector] whose text takes more than one line, by their line boxes. */
function wrapped(page: Page, selector: string) {
  return page.locator(selector).evaluateAll((elements) =>
    elements
      .filter((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        const tops = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
        return tops.size > 1 || element.scrollWidth > element.clientWidth + 1;
      })
      .map((element) => element.textContent),
  );
}

for (const theme of THEMES) {
  test.describe(`${theme}`, () => {
    test.beforeEach(async ({ page }) => {
      if (theme === 'dark') await applyDarkTheme(page);
    });

    for (const width of WIDTHS) {
      test(`fits at ${width}px`, async ({ page }, testInfo) => {
        await openAt(page, width);
        const sideways = await page.evaluate(() => {
          window.scrollTo(9999, 0);
          const x = window.scrollX;
          window.scrollTo(0, 0);
          return x;
        });
        expect.soft(sideways, 'no sideways scroll').toBe(0);

        expect.soft(await wrapped(page, '.guide-contents a'), 'contents on one line').toEqual([]);
        expect.soft(await wrapped(page, '.guide-terms tbody th'), 'terms on one line').toEqual([]);
        expect.soft(await wrapped(page, '.guide-track-text'), 'labels on one line').toEqual([]);
        expect.soft(await wrapped(page, '.guide-card dd'), 'card values on one line').toEqual([]);

        // The labels of a track stay inside its box, and two labels on the same row (their heights
        // overlap) are at least 8px apart (design on PR 418).
        const tracks = await page.locator('.guide-track').evaluateAll((figures) =>
          figures.map((figure) => {
            const box = figure.getBoundingClientRect();
            const labels = [...figure.querySelectorAll('.guide-track-text, .guide-track-zero')]
              .filter((label) => getComputedStyle(label).display !== 'none')
              .map((label) => label.getBoundingClientRect());
            let overlaps = 0;
            for (const [i, a] of labels.entries()) {
              for (const b of labels.slice(i + 1)) {
                if (a.bottom <= b.top || b.bottom <= a.top) continue;
                if (Math.max(b.left - a.right, a.left - b.right) < 8) overlaps++;
              }
            }
            const outside = labels.filter(
              (label) => label.left < box.left || label.right > box.right || label.top < box.top,
            ).length;
            return { overlaps, outside };
          }),
        );
        expect.soft(tracks, 'track labels apart and inside').toEqual([
          { overlaps: 0, outside: 0 },
          { overlaps: 0, outside: 0 },
        ]);

        const layout = await page.evaluate(() => {
          const contents = document.querySelector('.guide-contents')?.getBoundingClientRect();
          const body = document.querySelector('.guide-body')?.getBoundingClientRect();
          const frame = document.querySelector('.guide')?.getBoundingClientRect();
          if (!contents || !body || !frame) return null;
          return {
            contents: Math.round(contents.width),
            gap: Math.round(body.left - contents.right),
            body: Math.round(body.width),
            side: contents.right <= body.left,
            // The pair's spare room on the left and on the right.
            centre: Math.abs(contents.left - frame.left - (frame.right - body.right)),
          };
        });
        // From a 64rem box: 11rem + 24px + 40rem, centred. At 1280 the 15rem sidebar leaves about
        // 992px, under 64rem, so the contents sit above the article there.
        if (width >= 1440) {
          expect.soft(layout?.contents, 'contents column').toBe(176);
          expect.soft(layout?.gap, 'gap').toBe(24);
          expect.soft(layout?.body, 'article').toBe(640);
          expect.soft(layout?.side, 'side by side').toBe(true);
          expect.soft(layout?.centre ?? 99, 'centred').toBeLessThanOrEqual(1);
        } else {
          expect.soft(layout?.side, 'contents above').toBe(false);
          expect.soft(layout?.body ?? 999, 'article at most 40rem').toBeLessThanOrEqual(640);
        }

        expect.soft(await seriousViolations(page), 'axe').toEqual([]);
        if (SHOTS) {
          await page.screenshot({
            path: testInfo.outputPath(`guide-${width}-${theme}.png`),
            fullPage: true,
          });
        }
      });
    }
  });
}

test('the rules now come first, in the cards and in the contents', async ({ page }) => {
  await openAt(page, 390);
  await expect(page.locator('.guide-card h3')).toHaveText(['11월 10일부터', '11월 10일 전']);
  await expect(page.getByRole('navigation', { name: '목차' }).getByRole('link')).toHaveText([
    '11월 10일부터: 모집 스택',
    '모집 마일리지',
    '내 모집 기록에서는',
    '11월 10일 전',
    '공식 안내',
  ]);
});

test('the official links open in a new tab; the contents move to their section', async ({
  page,
}) => {
  await openAt(page, 1280);
  const links = page.locator('#links').getByRole('link');
  await expect(links).toHaveCount(2);
  for (const link of await links.all()) {
    await expect(link).toHaveAttribute('target', '_blank');
  }
  await expect(page.locator('#links iframe')).toHaveCount(0);
  await page
    .getByRole('navigation', { name: '목차' })
    .getByRole('link', { name: '모집 마일리지' })
    .click();
  await expect(page).toHaveURL(/#mileage$/);
  await expect(page.locator('#mileage')).toBeInViewport();
});

// A shared link with a section's # opens at that section, as a page the browser draws at once.
for (const width of [390, 1440])
  test(`at ${width} an address with a section's # opens at that section`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/guides/recruitment#record');
    await expect(page.getByRole('heading', { level: 1, name: '모집 규칙 정리' })).toBeAttached();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await expect(page.locator('#record-title')).toBeInViewport();
    // The focus too, so Tab goes on from the section.
    await expect(page.locator('#record')).toBeFocused();
  });

// Back to a place the reader scrolled past the # keeps that place, not the section.
test('Back after a contents jump and a scroll keeps the place the reader left', async ({
  page,
  browserName,
}) => {
  await openAt(page, 1280);
  await page
    .getByRole('navigation', { name: '목차' })
    .getByRole('link', { name: '모집 마일리지' })
    .click();
  await expect(page).toHaveURL(/#mileage$/);
  await page.locator('#links').scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const left = await page.evaluate(() => window.scrollY);
  await page
    .getByRole('navigation', { name: '사이트' })
    .getByRole('link', { name: '미래시' })
    .click();
  await expect(page).not.toHaveURL(/guides/);
  // The page's own jump, seen as it is made: Chromium puts this Back at the # itself.
  await page.evaluate(() => {
    const jumps: string[] = [];
    (window as unknown as { jumps: string[] }).jumps = jumps;
    const scroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element, ...rest) {
      jumps.push(this.id);
      scroll.apply(this, rest);
    };
  });
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1, name: '모집 규칙 정리' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  // A frame or two for a jump that would come after the restore.
  await page.evaluate(async () => {
    for (let at = 0; at < 10; at++) await new Promise(requestAnimationFrame);
  });
  expect(await page.evaluate(() => (window as unknown as { jumps: string[] }).jumps)).toEqual([]);
  // Chromium restores the place it saved at the # (its own choice, not the page's).
  if (browserName !== 'chromium')
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - left)).toBeLessThanOrEqual(2);
});

// A reload is the document's first POP too: it keeps the place the browser restores, not the #.
test('a reload after a scroll past the # keeps the place, not the section', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/guides/recruitment#record');
  await expect(page.locator('#record')).toBeFocused();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  // The page's own jump, seen as it is made, from the reloaded document's start.
  await page.addInitScript(() => {
    const jumps: string[] = [];
    (window as unknown as { jumps: string[] }).jumps = jumps;
    const scroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element, ...rest) {
      jumps.push(this.id);
      scroll.apply(this, rest);
    };
  });
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: '모집 규칙 정리' })).toBeVisible();
  // A frame or two for a jump that would come after the restore.
  await page.evaluate(async () => {
    for (let at = 0; at < 10; at++) await new Promise(requestAnimationFrame);
  });
  expect(await page.evaluate(() => (window as unknown as { jumps: string[] }).jumps)).toEqual([]);
});
