import { expect, test } from '@playwright/test';
import { READ_EDITOR_BASICS_ID, readPath } from './tactics';
import { applyDarkTheme } from './theme-attribute';

// Temporary: screenshots of a card with targeted blocks, light and dark at 1280 and 390. Untracked.
const OUT = 'D:/workspace/scratch/mollu-archive/frame-shots';

for (const width of [1280, 390]) {
  for (const theme of ['light', 'dark']) {
    test(`framed plate ${theme} ${width}`, async ({ page, browserName }) => {
      await page.setViewportSize({ width, height: 900 });
      if (theme === 'dark') await applyDarkTheme(page);
      await page.goto(readPath(READ_EDITOR_BASICS_ID));
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      const card = page
        .locator('li.tactic-card')
        .filter({ has: page.locator('.is-framed') })
        .first();
      await card.scrollIntoViewIfNeeded();
      await card.screenshot({ path: `${OUT}/${browserName}-${theme}-${width}.png` });
    });
  }
}
