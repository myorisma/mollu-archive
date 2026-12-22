import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// The soft tag's word colour as the browser computes it (direction.md 69). A token the browser
// throws away (light-dark() with a percentage, PR 399 QA) leaves the word on the inherited colour,
// which a check of the CSS text cannot see: so this draws the tags with the site's own tokens and
// tag rules, on a page whose body colour is one no tag uses.
const css = ['tokens.css', 'tag.css']
  .map((file) => readFileSync(new URL(`../src/styles/${file}`, import.meta.url), 'utf8'))
  .join('\n');

// Each tone's colour in light and dark; muted has one per theme (direction.md 69).
const TONES: Record<string, { light: string; dark: string }> = {
  limited: { light: '#c8346f', dark: '#c8346f' },
  regular: { light: '#1a72c9', dark: '#1a72c9' },
  welfare: { light: '#127a5f', dark: '#127a5f' },
  archive: { light: '#8a4fb0', dark: '#8a4fb0' },
  good: { light: '#1b7a50', dark: '#1b7a50' },
  bad: { light: '#c0392f', dark: '#c0392f' },
  muted: { light: '#66707e', dark: '#9aa3b0' },
};

function rgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// color-mix(in srgb, colour p%, base): the channels mixed in sRGB.
function mix(hex: string, share: number, base: string): [number, number, number] {
  const a = rgb(hex);
  const b = rgb(base);
  return [0, 1, 2].map((i) => (a[i] * share + b[i] * (100 - share)) / 100) as [
    number,
    number,
    number,
  ];
}

for (const scheme of ['light', 'dark'] as const) {
  test(`a soft tag's word takes its tone's mix in ${scheme}`, async ({ page }) => {
    await page.setContent(
      `<style>${css} :root { color-scheme: ${scheme}; } body { color: rgb(1, 2, 3); }</style>
      ${Object.keys(TONES)
        .map(
          (tone) =>
            `<span class="plate-tag is-${tone} is-soft is-m is-plain" data-tone="${tone}"><span class="plate-tag-word">말</span></span>`,
        )
        .join('')}`,
    );
    for (const [tone, colour] of Object.entries(TONES)) {
      const word = await page
        .locator(`[data-tone="${tone}"]`)
        .evaluate((el) => getComputedStyle(el).color);
      expect(word, `${tone} is not the inherited colour`).not.toBe('rgb(1, 2, 3)');
      const want =
        scheme === 'light' ? mix(colour.light, 82, '#000000') : mix(colour.dark, 40, '#ffffff');
      const got =
        word
          .match(/[\d.]+/g)
          ?.slice(0, 3)
          .map(Number) ?? [];
      // color() or rgb(): compare in 0-255 either way.
      const scale = word.startsWith('color(') ? 255 : 1;
      for (const i of [0, 1, 2]) {
        expect(Math.abs(got[i] * scale - want[i]), `${tone} channel ${i}`).toBeLessThanOrEqual(1);
      }
    }
  });
}
