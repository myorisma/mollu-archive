import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { applyDarkTheme } from './theme-attribute';

// The 업데이트 kind tag of 몰루 아카이브 소식 (direction.md 69; user 2026-12-24 "업데이트로 따로"):
// info soft s with the up glyph, on one line beside the date, on /news and on the home line, at 390
// and 1280, light and dark, in Chromium and WebKit; no contrast problem, and in forced colors the
// word still shows. The bundled 2026-12-24 entry is the update; 공지 stays muted.

const WIDTHS = [390, 1280];

/** The word's lines (one text node range) and whether the date shares its row. */
async function tagRow(page: Page, row: string) {
  return page
    .locator(row)
    .first()
    .evaluate((element) => {
      const tag = element.querySelector('.plate-tag');
      const word = tag?.querySelector('.plate-tag-word');
      const date = element.querySelector('time');
      if (!tag || !word || !date) throw new Error('no tag, word or date in the row');
      const range = document.createRange();
      range.selectNodeContents(word);
      const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
      const middle = (box: DOMRect) => box.top + box.height / 2;
      return {
        className: tag.className,
        text: word.textContent,
        lines,
        sameRow: Math.abs(
          middle(tag.getBoundingClientRect()) - middle(date.getBoundingClientRect()),
        ),
        hasIcon: tag.querySelector('.plate-tag-icon svg') !== null,
      };
    });
}

for (const theme of ['light', 'dark'] as const) {
  for (const width of WIDTHS) {
    test(`the 업데이트 tag at ${width}, ${theme}: one line beside the date, readable`, async ({
      page,
    }) => {
      if (theme === 'dark') await applyDarkTheme(page);
      await page.setViewportSize({ width, height: 900 });

      const places = [
        {
          url: '/news',
          update: true,
          row: '.news-entry:has(h2[id="2026-12-24-update"]) .news-meta',
        },
        // The first home line tagged 업데이트, whichever post it is (none: nothing to check there).
        { url: '/', update: true, row: '.home-news-lines li:has(.plate-tag.is-info)' },
        {
          url: '/news',
          update: false,
          row: '.news-entry:has(h2[id="2026-12-23-guide"]) .news-meta',
        },
      ];
      for (const place of places) {
        await page.goto(place.url);
        const { update } = place;
        const what = `${place.url} ${update ? '업데이트' : '공지'}`;
        if (place.url === '/') {
          // The list itself must have rendered, so an empty page cannot skip silently.
          await expect(page.locator('.home-news-lines li').first()).toBeVisible();
          if ((await page.locator(place.row).count()) === 0) continue;
        }
        await expect(page.locator(place.row).first(), what).toBeVisible();

        const row = await tagRow(page, place.row);
        expect(row.text, what).toBe(update ? '업데이트' : '공지');
        expect(row.className, what).toContain(update ? 'is-info' : 'is-muted');
        expect(row.className, what).toContain('is-soft is-s');
        expect(row.hasIcon, `${what}: the up glyph`).toBe(update);
        expect(row.lines, `${what}: the word on one line`).toBe(1);
        expect(row.sameRow, `${what}: beside the date`).toBeLessThan(4);

        const contrast = await new AxeBuilder({ page })
          .include(place.row)
          .withRules(['color-contrast'])
          .analyze();
        expect(
          contrast.violations.flatMap((rule) => rule.nodes.map((node) => node.target.join(' '))),
          `${what}: contrast`,
        ).toEqual([]);

        // In forced colors the system draws the colours; the word still shows.
        await page.emulateMedia({ forcedColors: 'active' });
        const word = page.locator(`${place.row} .plate-tag-word`).first();
        await expect(word, `${what}: the word in forced colors`).toBeVisible();
        await expect(word).toHaveText(update ? '업데이트' : '공지');
        expect(
          await word.evaluate((element) => getComputedStyle(element).visibility),
          `${what}: not hidden in forced colors`,
        ).toBe('visible');
        await page.emulateMedia({ forcedColors: 'none' });
      }
    });
  }
}

// The home line cuts a long title with "…": an update's title fits in 145px at a 390 window.
test('each 업데이트 title on the home line is at most 145px wide at 390', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/');
  await expect(page.locator('.home-news-lines li').first()).toBeVisible();
  const titles = await page.locator('.home-news-lines li:has(.plate-tag.is-info) a').all();
  expect(titles.length).toBeGreaterThan(0);
  for (const title of titles) {
    const measured = await title.evaluate(async (link) => {
      await document.fonts.ready;
      const range = document.createRange();
      range.selectNodeContents(link);
      return {
        text: link.textContent,
        width: range.getBoundingClientRect().width,
        room: link.clientWidth,
      };
    });
    expect(measured.width, `${measured.text}`).toBeLessThanOrEqual(Math.min(145, measured.room));
  }
});
