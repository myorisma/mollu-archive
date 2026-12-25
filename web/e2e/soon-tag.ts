import { expect, type Locator, type Page } from '@playwright/test';

// The 예정 tag in the browser (user 2026-12-25, "A 진한 태그", no glyph): the ink turned over, the
// word its whole name, at 9.67:1 light and 14.29:1 dark.

const LOOKS = {
  light: { plate: 'rgb(45, 70, 100)', word: 'rgb(255, 255, 255)', contrast: 9.67 },
  dark: { plate: 'rgb(229, 232, 243)', word: 'rgb(11, 26, 46)', contrast: 14.29 },
} as const;

export async function expectSoonTag(tag: Locator, theme: keyof typeof LOOKS, what: string) {
  const look = LOOKS[theme];
  await expect(tag, what).toHaveText('예정');
  await expect(tag.locator('svg'), what).toHaveCount(0);
  await expect(tag, what).toHaveCSS('background-color', look.plate);
  await expect(tag, what).toHaveCSS('color', look.word);
  const got = await tag.evaluate((element) => {
    const luminance = (color: string) => {
      const [r, g, b] = (color.match(/[\d.]+/g) ?? []).slice(0, 3).map((value) => {
        const part = Number(value) / 255;
        return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const style = getComputedStyle(element);
    const [low, high] = [style.color, style.backgroundColor].map(luminance).sort((a, b) => a - b);
    const box = element.getBoundingClientRect();
    return { contrast: (high + 0.05) / (low + 0.05), width: box.width, height: box.height };
  });
  expect(Math.abs(got.contrast - look.contrast), `${what}: contrast`).toBeLessThan(0.05);
  // Size s with no notch: 39.6 × 18.
  expect(Math.abs(got.width - 39.6), `${what}: width ${got.width}`).toBeLessThan(1);
  expect(got.height, `${what}: height`).toBe(18);
}

/** Chromium only: a 1px CanvasText border, the slant dropped, the word in the same CanvasText. */
export async function expectSoonTagForced(page: Page, tag: Locator) {
  await page.emulateMedia({ forcedColors: 'active' });
  await expect(tag).toHaveCSS('border-top-width', '1px');
  await expect(tag).toHaveCSS('border-top-style', 'solid');
  await expect(tag).toHaveCSS('clip-path', 'none');
  const word = await tag.evaluate((element) => getComputedStyle(element).color);
  await expect(tag).toHaveCSS('border-top-color', word);
  await expect(tag).toHaveText('예정');
  await page.emulateMedia({ forcedColors: 'none' });
}
