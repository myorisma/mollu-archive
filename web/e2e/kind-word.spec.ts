import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { sampleForecast } from '../src/testing/forecastFixtures';
import { MEMBER_SUBJECT, resetAccounts, setSignupOpen, signUp } from './accounts';
import { createTactic, openEditor } from './editor';
import { serve as serveRaids } from './raids-data';
import { applyDarkTheme } from './theme-attribute';

// The 총력전·대결전 marker (direction.md 88.7; user 2026-12-24 "c"): a plain word in the kind ink,
// not a tag, on /raids, the 미래시, the home 전투 콘텐츠 slots, and the boss page and the editor's
// boss line (with its 3×16px strip piece), at 390 and 1280, light and dark, in Chromium and WebKit: one line, the
// kind's own ink, no contrast problem, and in forced colours the word (and the piece) still shows.

const WIDTHS = [390, 1280];

/** Each kind word under [scope]: its text, lines, colour against its token's, ground and tag. */
async function words(page: Page, scope: string) {
  return page.locator(`${scope} .kind-word`).evaluateAll((elements) => {
    const probe = document.createElement('i');
    document.body.append(probe);
    const colour = (css: string) => {
      probe.style.color = css;
      return getComputedStyle(probe).color;
    };
    const root = getComputedStyle(document.documentElement);
    const out = elements.map((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const style = getComputedStyle(element);
      const token = element.classList.contains('k-grand') ? '--kind-grand-ink' : '--kind-total-ink';
      return {
        text: element.textContent,
        lines: new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size,
        colour: style.color,
        expected: colour(root.getPropertyValue(token)),
        ground: style.backgroundColor,
        inTag: element.closest('.plate-tag') !== null,
        piece: element.classList.contains('has-piece')
          ? getComputedStyle(element, '::before').width
          : null,
      };
    });
    probe.remove();
    return out;
  });
}

async function check(
  page: Page,
  scope: string,
  what: string,
  piece: boolean,
  kinds = ['총력전', '대결전'],
) {
  await expect(page.locator(`${scope} .kind-word`).first(), what).toBeVisible();
  const found = await words(page, scope);
  expect(new Set(found.map((each) => each.text)), what).toEqual(new Set(kinds));
  for (const each of found) {
    const where = `${what} ${each.text}`;
    expect(each.lines, `${where}: one line`).toBe(1);
    expect(each.colour, `${where}: its kind ink`).toBe(each.expected);
    expect(each.ground, `${where}: no ground`).toBe('rgba(0, 0, 0, 0)');
    expect(each.inTag, `${where}: not a tag`).toBe(false);
    expect(each.piece, `${where}: the strip piece`).toBe(piece ? '3px' : null);
  }

  const contrast = await new AxeBuilder({ page })
    .include(`${scope} .kind-word`)
    .withRules(['color-contrast'])
    .analyze();
  expect(
    contrast.violations.flatMap((rule) => rule.nodes.map((node) => node.target.join(' '))),
    `${what}: contrast`,
  ).toEqual([]);

  // In forced colours the system draws the colours; the word and the piece still show.
  await page.emulateMedia({ forcedColors: 'active' });
  const word = page.locator(`${scope} .kind-word`).first();
  await expect(word, `${what}: the word in forced colours`).toBeVisible();
  const [drawn, canvasText] = await word.evaluate((element) => {
    const probe = document.createElement('i');
    probe.style.color = 'CanvasText';
    document.body.append(probe);
    const system = getComputedStyle(probe).color;
    probe.remove();
    return [getComputedStyle(element).color, system];
  });
  expect(drawn, `${what}: the word in CanvasText`).toBe(canvasText);
  if (piece)
    expect(
      await word.evaluate((element) => getComputedStyle(element, '::before').borderLeftWidth),
      `${what}: the piece in forced colours`,
    ).toBe('3px');
  await page.emulateMedia({ forcedColors: 'none' });
}

async function serveForecast(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-04T03:00:00Z'));
  await page.route('**/api/v1/forecast', (route) => route.fulfill({ json: sampleForecast() }));
}

for (const theme of ['light', 'dark'] as const) {
  for (const width of WIDTHS) {
    test.describe(`the kind word at ${width}, ${theme}`, () => {
      test.beforeEach(async ({ page }) => {
        if (theme === 'dark') await applyDarkTheme(page);
        await page.setViewportSize({ width, height: 900 });
      });

      test('on /raids', async ({ page }) => {
        await serveRaids(page);
        await page.goto('/raids');
        await check(page, '.raid-row .raid-kind', '/raids', false);
      });

      test('on the 미래시 and the home slots', async ({ page }) => {
        await serveForecast(page);
        await page.goto('/future');
        await check(page, '.future-row .future-kind', '/future', false);
        await page.goto('/');
        await check(page, '.home-slot .future-kind', 'home', false);
      });

      test('on the boss page, with the strip piece, 12px apart on the 콘텐츠 line', async ({
        page,
      }) => {
        await serveRaids(page);
        await page.goto('/raids/kaiten?tab=seasons');
        await check(page, '.raid-boss dd.raid-inline', 'the 콘텐츠 line', true);
        const [first, second] = await page
          .locator('.raid-boss dd.raid-inline .kind-word')
          .evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect()));
        expect(Math.round(second.left - first.right), 'the 콘텐츠 words 12px apart').toBe(12);
        await check(page, '.raid-dated-kind', 'the dated rows', true, ['대결전']);
      });

      test("on the editor's boss line, with the strip piece", async ({ page, context }) => {
        await resetAccounts();
        await setSignupOpen(true);
        try {
          await signUp(page, MEMBER_SUBJECT, '작성자');
          const total = await createTactic(context, page);
          await openEditor(page, total);
          await check(page, '.boss-line', 'the editor', true, ['총력전']);
        } finally {
          await setSignupOpen(false);
          await resetAccounts();
        }
      });
    });
  }
}
