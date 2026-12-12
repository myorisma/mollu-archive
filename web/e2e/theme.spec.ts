import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Locator, type Page, type TestInfo, test } from '@playwright/test';
import { READ_EXAMPLE_ID, READ_LONG_TEXT_ID, READ_TWO_PARTIES_ID, readPath } from './tactics';
import { applyDarkTheme } from './theme-attribute';

// The site's look as the browser gets it from the built JAR (docs/design/direction.md). These
// tests run in two projects (playwright.config.ts): `chromium` opens the site as everyone gets it,
// in light, and `chromium-dark` opens it with data-theme="dark" on <html>.
//
// Light is the default for everyone and dark is for the person who picks it (direction.md 2.2,
// 2.6): neither the OS setting nor a browser's forced dark mode turns the site dark. `chromium`
// checks both of those.
//
// The text font is GyeonggiTitle, Gyeonggi Province's official Medium and Bold files as they are,
// and Pretendard draws what it lacks (docs/design/direction.md 3.1). The site serves both itself:
// Vite copies the files into dist/assets with a hash in their names, and the server keeps
// everything under /assets/ for a year (SpaWebConfig). No request leaves this machine: the
// browser resolves no other name (playwright.config.ts), so a request out would only fail, and
// the test looks at the request list instead of waiting for a failure.

/**
 * The package's license file. public/licenses/fonts.txt is a byte copy of it, including the
 * upstream trailing space on line 22 ("bundled, embedded, "), so `git diff --check` flags that
 * line on purpose. Change fonts.txt by byte copy or by appending: an editor or tool that trims
 * the space breaks the word-for-word check below.
 */
const PRETENDARD_LICENSE = readFileSync(
  new URL('../node_modules/pretendard/dist/LICENSE.txt', import.meta.url),
  'utf8',
);

/** docs/design/direction.md 3.1, `--font-text`, as Chromium reports the computed value. */
const FONT_TEXT =
  'GyeonggiTitle, "Pretendard Variable", Pretendard, -apple-system, BlinkMacSystemFont, ' +
  'system-ui, "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", sans-serif';

/**
 * The notice beside the GyeonggiTitle files (plan 14.5). It records each file's SHA-256, and the
 * license text the site serves ends with it.
 */
const GYEONGGI_NOTICE = readFileSync(
  new URL('../src/fonts/gyeonggi-title/NOTICE.txt', import.meta.url),
  'utf8',
);

/** The `<sha-256>  <file name>` lines of the notice, as file name to hash. */
const GYEONGGI_HASHES = new Map(
  [...GYEONGGI_NOTICE.matchAll(/^([0-9a-f]{64}) {2}(\S+)$/gm)].map(([, hash, name]) => [
    name,
    hash,
  ]),
);

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1']);

/** data: and blob: addresses stay in the page; anything else must be this machine. */
function goesOut(address: string): boolean {
  const { protocol, hostname } = new URL(address);
  if (protocol === 'data:' || protocol === 'blob:') return false;
  return !LOCAL_HOSTS.has(hostname);
}

type Theme = 'light' | 'dark';

/** The theme the project opens the site in. Read from the project, never guessed from the page. */
function themeOf(testInfo: TestInfo): Theme {
  return testInfo.project.metadata.theme === 'dark' ? 'dark' : 'light';
}

test.beforeEach(async ({ page }, testInfo) => {
  if (themeOf(testInfo) === 'dark') await applyDarkTheme(page);
});

/** `--paper` and `--text` (direction.md 2.1, 2.2) as getComputedStyle reports them. */
const BODY_COLORS: Record<Theme, { background: string; text: string }> = {
  light: { background: 'rgb(255, 255, 255)', text: 'rgb(62, 68, 74)' },
  dark: { background: 'rgb(11, 26, 46)', text: 'rgb(211, 219, 228)' },
};

/** `color-scheme` of <html>. Chromium reads `only light` back as `light only`. */
const ROOT_COLOR_SCHEME: Record<Theme, string> = { light: 'light only', dark: 'dark' };

/**
 * <html> has data-theme="dark" in dark and no attribute in light. A test that compares colors checks
 * this first, so that a dark page without the attribute fails as that, not as a wrong color.
 */
async function expectThemeAttribute(page: Page, theme: Theme): Promise<void> {
  const attribute = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  expect(attribute, 'data-theme on <html>').toBe(theme === 'dark' ? 'dark' : null);
}

/** The page is drawn in [theme]: the attribute, the body's colors, and what <html> says. */
async function expectTheme(page: Page, theme: Theme): Promise<void> {
  await expectThemeAttribute(page, theme);

  const drawn = await page.evaluate(() => {
    const body = getComputedStyle(document.body);
    const root = getComputedStyle(document.documentElement);
    return {
      background: body.backgroundColor,
      text: body.color,
      colorScheme: root.getPropertyValue('color-scheme'),
      fontSynthesisStyle: root.getPropertyValue('font-synthesis-style'),
      fontSynthesisWeight: root.getPropertyValue('font-synthesis-weight'),
    };
  });
  expect(drawn).toEqual({
    ...BODY_COLORS[theme],
    colorScheme: ROOT_COLOR_SCHEME[theme],
    // A slant only where .slant asks for one, and never a faked bold (direction.md 3.3, 3.4).
    fontSynthesisStyle: 'none',
    fontSynthesisWeight: 'none',
  });
}

async function openHome(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('몰루 아카이브');
}

// Vite's CSS minifier (Lightning CSS) would rewrite every light-dark() into --lightningcss-*
// switches for browsers that lack it, and the tokens would freeze at :root. vite.config.ts names
// browsers that have it; this looks at what the JAR really serves.
test('the built style sheet keeps light-dark() and the fallback for browsers without it', async ({
  page,
}) => {
  await openHome(page);
  const sheets = await page
    .locator('link[rel="stylesheet"]')
    .evaluateAll((links) => links.map((link) => (link as HTMLLinkElement).href));
  expect(sheets.length).toBeGreaterThan(0);

  let css = '';
  for (const sheet of sheets) {
    const response = await page.request.get(sheet);
    expect(response.status(), sheet).toBe(200);
    css += await response.text();
  }
  expect(css).toContain('light-dark(');
  // Minified, so the spaces may be gone.
  expect(css).toMatch(/@supports\s+not\s*\(\s*color\s*:\s*light-dark\(/);
  expect(css).not.toContain('--lightningcss-');

  // The fallback arrives whole, as the browser has read it: every light-dark() token of :root is
  // in it again, and it keeps the page light. styles.test.ts checks the values in the source.
  const parsed = await page.evaluate(() => {
    const topLevel = [...document.styleSheets].flatMap((sheet) => [...sheet.cssRules]);
    const styleRules = (rules: CSSRule[]) =>
      rules.filter((rule): rule is CSSStyleRule => rule instanceof CSSStyleRule);
    const tokens = (rules: CSSStyleRule[], keep: (value: string) => boolean) =>
      rules
        .flatMap((rule) =>
          [...rule.style].filter(
            (name) => name.startsWith('--') && keep(rule.style.getPropertyValue(name)),
          ),
        )
        .sort();
    const fallback = styleRules(
      topLevel
        .filter(
          (rule): rule is CSSSupportsRule =>
            rule instanceof CSSSupportsRule && rule.conditionText.includes('light-dark('),
        )
        .flatMap((rule) => [...rule.cssRules]),
    );
    return {
      rootTokens: tokens(
        styleRules(topLevel).filter((rule) => rule.selectorText === ':root'),
        (value) => value.includes('light-dark('),
      ),
      fallbackTokens: tokens(fallback, () => true),
      // The :root rule; the block also hides the mode button (.theme-toggle).
      fallbackColorScheme: fallback
        .filter((rule) => rule.selectorText.startsWith(':root'))
        .map((rule) => rule.style.getPropertyValue('color-scheme')),
      fallbackToggle: fallback
        .filter((rule) => rule.selectorText === '.theme-toggle')
        .map((rule) => rule.style.getPropertyValue('display')),
    };
  });
  expect(parsed.rootTokens.length).toBeGreaterThan(0);
  expect(parsed.fallbackTokens).toEqual(parsed.rootTokens);
  expect(parsed.fallbackColorScheme).toEqual([ROOT_COLOR_SCHEME.light]);
  // Those browsers have no dark, so no mode button either.
  expect(parsed.fallbackToggle).toEqual(['none']);
});

test('the page is drawn in the theme the project opens it in', async ({ page }, testInfo) => {
  const theme = themeOf(testInfo);

  await openHome(page);
  // Both projects leave the OS light: in `chromium-dark` the attribute alone makes the page dark.
  expect(await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(false);
  await expectTheme(page, theme);

  // A screen reached by a link is a new document: the theme must hold there too.
  await page.getByRole('contentinfo').getByRole('link', { name: '서비스 이용 약관' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('서비스 이용 약관');
  await expectTheme(page, theme);
});

test('a dark OS setting leaves the site light', async ({ page }, testInfo) => {
  test.skip(themeOf(testInfo) === 'dark', 'This is about a visitor who did not pick dark.');

  await page.emulateMedia({ colorScheme: 'dark' });
  await openHome(page);

  // The emulation is on, so the light below is the site's choice.
  expect(await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(true);
  await expectTheme(page, 'light');
  // The page says the same before its CSS arrives.
  await expect(page.locator('meta[name="color-scheme"]')).toHaveAttribute('content', 'only light');
});

/**
 * A point in the content area's right padding, right of the text column and away from the sidebar:
 * 4px inside main's right edge, 360px down. Taken from main itself, not the window's width, as a
 * scrollbar gutter (direction.md 33.2) may sit between them and show the root's paper.
 */
async function backgroundPoint(page: Page): Promise<{ x: number; y: number }> {
  const main = await page.getByRole('main').boundingBox();
  if (!main) throw new Error('main is not drawn');
  return { x: Math.floor(main.x + main.width) - 4, y: 360 };
}

/**
 * The color the browser painted at [point], as "r,g,b", from a screenshot of that one pixel.
 * Chromium's forced dark mode can darken a color as it paints, and getComputedStyle does not show
 * that.
 */
async function paintedColor(page: Page, point: { x: number; y: number }): Promise<string> {
  const png = await page.screenshot({ clip: { ...point, width: 1, height: 1 }, scale: 'css' });
  // After an 8-byte signature, a PNG is chunks: data length (4 bytes), type (4), data, CRC (4).
  let header: Buffer | undefined;
  const data: Buffer[] = [];
  for (let at = 8; at < png.length; ) {
    const length = png.readUInt32BE(at);
    const type = png.toString('latin1', at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') header = body;
    if (type === 'IDAT') data.push(body);
    at += 12 + length;
  }
  // 8 bits a sample, red, green and blue, with or without alpha.
  if (header === undefined || header[8] !== 8 || (header[9] !== 2 && header[9] !== 6)) {
    throw new Error('The screenshot is not an 8-bit RGB or RGBA PNG');
  }
  // The row starts with its filter byte. For a one-pixel image every filter predicts 0, so the
  // bytes after it are the color itself.
  return [...inflateSync(Buffer.concat(data)).subarray(1, 4)].join(',');
}

// Chromium's forced dark mode (its "auto dark theme") turns a page dark that does not forbid it,
// in two ways: light-dark() takes its dark branch (getComputedStyle shows that), and colors are
// darkened as they are painted (only a screenshot shows that). emulateMedia() reaches neither, so
// this starts a second Chromium with it on: the same launch options as the configured browser (the
// same --host-resolver-rules), plus the switch.
test('a browser forcing pages dark leaves the site light', async ({
  playwright,
  launchOptions,
  headless,
  baseURL,
}, testInfo) => {
  test.skip(themeOf(testInfo) === 'dark', 'This is about a visitor who did not pick dark.');

  const browser = await playwright.chromium.launch({
    ...launchOptions,
    headless,
    args: [...(launchOptions.args ?? []), '--blink-settings=forceDarkModeEnabled=true'],
  });
  try {
    const context = await browser.newContext({ baseURL });
    const page = await context.newPage();

    // Without `only`, this browser draws the light tokens dark: so the switch is really on.
    await page.setContent(
      '<meta name="color-scheme" content="light">' +
        '<style>:root { color-scheme: light } body { background: light-dark(#ffffff, #0b1a2e) }</style>' +
        '<p>시험</p>',
    );
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(
      BODY_COLORS.dark.background,
    );

    await openHome(page);
    await expectTheme(page, 'light');
    // And painted light. Only the content area has a background at the point, and that is the
    // light --ground (direction.md 51.1); forced dark would have darkened it.
    const point = await backgroundPoint(page);
    const covering = await page.evaluate(
      ({ x, y }) =>
        document
          .elementsFromPoint(x, y)
          .filter((element) => element !== document.body && element !== document.documentElement)
          .filter((element) => getComputedStyle(element).backgroundColor !== 'rgba(0, 0, 0, 0)')
          .map((element) => element.localName),
      point,
    );
    expect(covering, 'elements with a background at the point').toEqual(['main']);
    expect(await paintedColor(page, point)).toBe('232,240,248');
  } finally {
    await browser.close();
  }
});

/** The frame's tokens (direction.md 2.1, 2.2) as getComputedStyle reports them. */
const FRAME_COLORS: Record<
  Theme,
  {
    band: string;
    onBand: string;
    focusOnBand: string;
    focus: string;
    fog: string;
    inkMuted: string;
    link: string;
  }
> = {
  light: {
    band: 'rgb(255, 255, 255)',
    onBand: 'rgb(45, 70, 100)',
    focusOnBand: 'rgb(11, 111, 214)',
    focus: 'rgb(11, 111, 214)',
    fog: 'rgb(243, 248, 253)',
    inkMuted: 'rgb(94, 99, 104)',
    link: 'rgb(10, 91, 181)',
  },
  // The band is the theme's paper (direction.md 2.2), and its ink and ring are the page's.
  dark: {
    band: 'rgb(11, 26, 46)',
    onBand: 'rgb(229, 232, 243)',
    focusOnBand: 'rgb(141, 208, 255)',
    focus: 'rgb(141, 208, 255)',
    fog: 'rgb(16, 36, 61)',
    inkMuted: 'rgb(169, 189, 214)',
    link: 'rgb(141, 208, 255)',
  },
};

/** The sky line under the header, in both themes (direction.md 2.1, 2.2, 5.1). */
const SKY_LINE = 'rgb(91, 187, 255)';

/** The theme button is named by the mode a press brings (direction.md 5.1). */
const THEME_BUTTON: Record<Theme, string> = { light: '다크 모드', dark: '라이트 모드' };

// The top bar below 64rem is the band (31.3): paper with a sky line under it (direction.md 5.1).
// Its menu button is band ink, and the focus ring of its two stops is --focus-on-band: the same as
// --focus while the band is paper, but its own token. From 64rem the sidebar is on the paper, so
// its items ring in --focus.
test('the top bar takes the band colors, and the focus ring its own', async ({
  page,
}, testInfo) => {
  const colors = FRAME_COLORS[themeOf(testInfo)];
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/terms');
  await expectThemeAttribute(page, themeOf(testInfo));
  await waitForScreen(page);

  const band = page.locator('.frame-bar');
  const name = band.getByRole('link', { name: '몰루 아카이브' });
  const menu = band.getByRole('button', { name: '메뉴' });
  await expect(band).toHaveCSS('background-color', colors.band);
  await expect(band).toHaveCSS('border-bottom-style', 'solid');
  await expect(band).toHaveCSS('border-bottom-width', '4px');
  await expect(band).toHaveCSS('border-bottom-color', SKY_LINE);
  // No line on the other sides: the sky is under the band only.
  await expect(band).toHaveCSS('border-top-width', '0px');
  // The logo is a drawing with no ink of its own; the menu button is band ink.
  await expect(menu).toHaveCSS('color', colors.onBand);

  // The skip link first, in sight while it has the focus, then the two stops in the bar.
  const skip = page.getByRole('link', { name: '본문으로 건너뛰기' });
  await page.keyboard.press('Tab');
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  expect(await heightOf(skip)).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Tab');
  await expect(name).toBeFocused();
  await expect(name).toHaveCSS('outline-style', 'solid');
  await expect(name).toHaveCSS('outline-color', colors.focusOnBand);
  await page.keyboard.press('Tab');
  await expect(menu).toBeFocused();
  await expect(menu).toHaveCSS('outline-style', 'solid');
  await expect(menu).toHaveCSS('outline-color', colors.focusOnBand);

  // From 64rem: the sidebar's items are on the paper and ring in --focus; a tile of look C draws
  // the ring around its plate (::before).
  await page.setViewportSize({ width: 1280, height: 800 });
  const site = page.locator('.frame-side').getByRole('navigation', { name: '사이트' });
  for (const label of TOP_ITEMS) {
    const item = site.getByRole('link', { name: label, exact: true });
    await item.focus();
    expect(await ringOf(item), label).toEqual({ style: 'solid', color: colors.focus });
  }
});

/** The focus ring of [target]: its own outline, or its plate's (::before) when it has none. */
function ringOf(target: Locator): Promise<{ style: string; color: string }> {
  return target.evaluate((element) => {
    for (const pseudo of [null, '::before']) {
      const style = getComputedStyle(element, pseudo);
      if (style.outlineStyle !== 'none')
        return { style: style.outlineStyle, color: style.outlineColor };
    }
    return { style: 'none', color: '' };
  });
}

/** The links of the sidebar's menu a visitor sees, its groups open (31.1). */
const TOP_ITEMS = [
  '홈',
  '미래시',
  '시즌·보스 정보',
  '택틱',
  '학생부',
  '메인 스토리',
  '이벤트 스토리',
  '쿠폰',
];

/** The logo each theme shows in the header (direction.md 5.1): its own colors on its own paper. */
const LOGO_FILES: Record<Theme, { shown: string; hidden: string }> = {
  light: { shown: 'paper', hidden: 'night' },
  dark: { shown: 'night', hidden: 'paper' },
};

// The home link is the small logo S4 (direction.md 5.1): read as "몰루 아카이브" by its label, drawn
// with the theme's file, at 160×61 at the sidebar's top and 105×40 in the top bar, which is 60px
// high with the sky line (31.3). The logo is a hashed build file, so the server keeps it for a year.
test('the home link is the logo of the theme, in the sidebar and the top bar', async ({
  page,
}, testInfo) => {
  const theme = themeOf(testInfo);
  await page.setViewportSize({ width: 1280, height: 800 });
  const logoResponses: { url: string; status: number; headers: Record<string, string> }[] = [];
  page.on('response', (response) => {
    if (/\/assets\/mollu-archive-r4b-small-/.test(response.url())) {
      logoResponses.push({
        url: response.url(),
        status: response.status(),
        headers: response.headers(),
      });
    }
  });
  await page.goto('/terms');
  await expectThemeAttribute(page, theme);
  await waitForScreen(page);

  for (const [where, width, size] of [
    ['.frame-side', 1280, { width: 160, height: 61 }],
    ['.frame-bar', 390, { width: 105, height: 40 }],
  ] as const) {
    await page.setViewportSize({ width, height: 800 });
    const home = page.locator(where).getByRole('link', { name: '몰루 아카이브', exact: true });
    await expect(home).toHaveAttribute('href', '/');
    await expect(home).toHaveAttribute('aria-label', '몰루 아카이브');
    // alt="": the images are not read on their own; the link's label is the name.
    await expect(home.getByRole('img')).toHaveCount(0);

    const { shown, hidden } = LOGO_FILES[theme];
    const logo = home.locator(`img[src*="mollu-archive-r4b-small-${shown}"]`);
    const other = home.locator(`img[src*="mollu-archive-r4b-small-${hidden}"]`);
    await expect(logo).toBeVisible();
    await expect(logo).toHaveAttribute('alt', '');
    await expect(other).toBeHidden();
    await expect
      .poll(() =>
        logo.evaluate((image: HTMLImageElement) => (image.complete ? image.naturalWidth : 0)),
      )
      .toBeGreaterThan(0);
    const box = await logo.boundingBox();
    expect(box && { width: box.width, height: box.height }, where).toEqual(size);
  }
  expect(await heightOf(page.locator('.frame-bar'))).toBe(60);

  const { shown } = LOGO_FILES[theme];
  const response = logoResponses.find((entry) => entry.url.includes(`-${shown}`));
  expect(response, `the ${shown} logo was fetched`).toBeDefined();
  expect(response?.status).toBe(200);
  expect(response?.headers['content-type']).toBe('image/svg+xml');
  expect(response?.headers['cache-control']).toBe('max-age=31536000, public, immutable');
});

/**
 * How far the h1's first ink sits right of its text box: "몰" of GyeonggiTitle Bold at 30px,
 * measured on a 4x screenshot (styles.css, .site-name).
 */
const H1_INK_INSET = 0.5;

// The logo's first ink stands on the line where the h1 starts (direction.md 4.6): the top bar's
// link is pulled left by the logo's empty edge. From 64rem the logo heads the sidebar, away from
// the page, so only the top bar's widths are measured. The logo's ink is found by drawing the file the page shows
// into a canvas, so a new drawing with another edge fails here instead of drifting.
test('the logo and the h1 start on one line', async ({ page }, testInfo) => {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    await expectThemeAttribute(page, themeOf(testInfo));
    await waitForScreen(page);
    const logo = page.locator('.site-logo:visible');
    await expect
      .poll(() =>
        logo.evaluate((image: HTMLImageElement) => (image.complete ? image.naturalWidth : 0)),
      )
      .toBeGreaterThan(0);
    const lines = await logo.evaluate((image: HTMLImageElement) => {
      const scale = 16;
      const canvas = document.createElement('canvas');
      canvas.width = image.width * scale;
      canvas.height = image.height * scale;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('No 2d canvas');
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      let ink = -1;
      for (let x = 0; x < canvas.width && ink < 0; x++) {
        for (let y = 0; y < canvas.height; y++) {
          if (data[(y * canvas.width + x) * 4 + 3] > 127) {
            ink = x / scale;
            break;
          }
        }
      }
      const heading = document.querySelector('main h1');
      const range = document.createRange();
      range.selectNodeContents(heading?.firstChild ?? document.body);
      return {
        logoInk: image.getBoundingClientRect().left + ink,
        textLeft: range.getBoundingClientRect().left,
        link: (image.closest('a') as HTMLElement).getBoundingClientRect(),
      };
    });
    expect(
      Math.abs(lines.logoInk - (lines.textLeft + H1_INK_INSET)),
      `at ${width}px`,
    ).toBeLessThanOrEqual(1);
    // Still inside the window with room for the 2px focus ring and its 2px offset, and 44px high.
    expect(lines.link.left, `at ${width}px`).toBeGreaterThanOrEqual(4);
    expect(lines.link.height, `at ${width}px`).toBeGreaterThanOrEqual(44);
    const widths = await widthsOf(page);
    expect(widths.scrollWidth, `at ${width}px`).toBeLessThanOrEqual(widths.pageWidth);
  }
});

test('the footer is muted ink on fog with muted links, as is a hint', async ({
  page,
}, testInfo) => {
  const colors = FRAME_COLORS[themeOf(testInfo)];
  await page.goto('/');
  await expectThemeAttribute(page, themeOf(testInfo));

  const footer = page.getByRole('contentinfo');
  await expect(footer).toHaveCSS('background-color', colors.fog);
  await expect(footer).toHaveCSS('color', colors.inkMuted);
  await expect(footer.getByText(/비공식 팬 사이트/)).toHaveCSS('color', colors.inkMuted);
  for (const name of ['서비스 이용 약관', '개인정보처리방침', '참고 자료']) {
    await expect(footer.getByRole('link', { name, exact: true }), name).toHaveCSS(
      'color',
      colors.inkMuted,
    );
  }
  // The name line is ink, text and not a link (5.6).
  await expect(footer.getByText('몰루 아카이브', { exact: true })).toHaveCSS(
    'color',
    INK[themeOf(testInfo)],
  );
  // The guest's hint in the account place (5.1a).
  await expect(page.locator('.frame-side .frame-hint')).toHaveCSS('color', colors.inkMuted);
});

/** `--ink` (direction.md 2.1, 2.2): headings, labels, buttons, the draft line. */
const INK: Record<Theme, string> = { light: 'rgb(45, 70, 100)', dark: 'rgb(229, 232, 243)' };

// --ink and --text are 1.02:1 apart, so neither the eye nor axe tells them apart: this pins which
// role takes which.
test('a heading is in ink, and an error panel in the running text', async ({ page }, testInfo) => {
  const theme = themeOf(testInfo);
  // A read screen whose tactic the server could not give: the h1 and the error panel.
  await page.route('**/api/v1/tactics/broken', (route) =>
    route.fulfill({
      status: 500,
      contentType: 'application/problem+json',
      body: JSON.stringify({ status: 500 }),
    }),
  );
  await page.goto('/tactics/broken');
  await expectThemeAttribute(page, theme);

  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1 })).toHaveCSS('color', INK[theme]);
  await expect(main.getByRole('alert')).toHaveCSS('color', BODY_COLORS[theme].text);

  // The panel's padding and edge are inside the text column (direction.md 4.6): it starts and
  // ends where the heading does.
  const heading = await main.getByRole('heading', { level: 1 }).boundingBox();
  const panel = await main.getByRole('alert').boundingBox();
  expect([panel?.x, panel?.width], 'the error panel in the column').toEqual([
    heading?.x,
    heading?.width,
  ]);
});

function heightOf(target: Locator): Promise<number> {
  return target.evaluate((element) => element.getBoundingClientRect().height);
}

// What a person presses is 44px high or more (direction.md 4.6). A link in a sentence is the one
// exception: the agreement's two links on sign-up, which a visitor does not see. The member's
// screens are measured in e2e/account.spec.ts.
test('what a visitor presses is at least 44px high', async ({ page }, testInfo) => {
  await page.goto('/');
  const side = page.locator('.frame-side');
  const footer = page.getByRole('contentinfo');
  const sidebarLogin = page.locator('.frame-side').getByRole('button', { name: '로그인' });
  // The account place answers after GET /api/v1/me.
  await expect(sidebarLogin).toBeVisible();
  const targets: [string, Locator][] = [
    ["the site's name", side.getByRole('link', { name: '몰루 아카이브' })],
    ['the sidebar 로그인', sidebarLogin],
    ['the theme button', side.getByRole('button', { name: THEME_BUTTON[themeOf(testInfo)] })],
    ...['서비스 이용 약관', '개인정보처리방침', '참고 자료'].map((name): [string, Locator] => [
      name,
      footer.getByRole('link', { name, exact: true }),
    ]),
  ];
  for (const [what, target] of targets) {
    expect(await heightOf(target), what).toBeGreaterThanOrEqual(44);
  }

  // The login popup's controls (direction.md 5.10a).
  await sidebarLogin.click();
  const popup = page.getByRole('dialog', { name: '로그인' });
  for (const [what, target] of [
    ['Google', popup.getByRole('link', { name: 'Google 계정으로 계속하기' })],
    ['패스키', popup.getByRole('button', { name: '패스키로 로그인' })],
    ['닫기', popup.getByRole('button', { name: '닫기' })],
  ] as const) {
    expect(await heightOf(target), what).toBeGreaterThanOrEqual(44);
  }
  await page.keyboard.press('Escape');

  // The links on a line of their own in the page.
  for (const [path, name] of [
    ['/tactics/nothing', '택틱 목록으로 가기'],
    ['/references', 'SchaleDB'],
    ['/references', '폰트 라이선스'],
  ]) {
    await page.goto(path);
    const link = page.getByRole('main').getByRole('link', { name });
    await expect(link).toBeVisible();
    expect(await heightOf(link), `${path} ${name}`).toBeGreaterThanOrEqual(44);
  }
});

// The references link sits after the legal links in the footer (direction.md 5.6), and the
// references page lists its two links one under the other (direction.md 5.12): each a 44px box, at
// least 8px from the links beside it, above or below it (plan 14.5, direction.md 4.6). Measured
// after GyeonggiTitle has arrived, as the fonts decide the widths and so where the links wrap.
test('the references links are 44px high and 8px from their neighbours', async ({ page }) => {
  for (const [path, part, name] of [
    ['/terms', 'contentinfo', '참고 자료'],
    ['/references', 'main', 'SchaleDB'],
    ['/references', 'main', '폰트 라이선스'],
  ] as const) {
    for (const width of [320, 360, 1280]) {
      await measure(path, part, name, width);
    }
  }

  async function measure(
    path: string,
    part: 'contentinfo' | 'main',
    name: string,
    width: number,
  ): Promise<void> {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(path);
    await waitForGyeonggiTitle(page);
    const scope = page.getByRole(part);
    await expect(scope.getByRole('link', { name, exact: true })).toBeVisible();
    const boxes = await scope.evaluate((element) =>
      [...element.querySelectorAll('a')].map((link) => {
        const rect = link.getBoundingClientRect();
        return {
          name: link.textContent ?? '',
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
        };
      }),
    );
    const mine = boxes.find((box) => box.name === name);
    expect(mine, `${path} ${name} at ${width}`).toBeDefined();
    if (!mine) return;
    expect(mine.bottom - mine.top, `${path} ${name} height at ${width}`).toBeGreaterThanOrEqual(44);
    for (const other of boxes) {
      if (other === mine) continue;
      // The gap between two boxes: sideways when they share a line, up and down otherwise.
      const sideways = Math.max(other.left - mine.right, mine.left - other.right);
      const upAndDown = Math.max(other.top - mine.bottom, mine.top - other.bottom);
      expect(
        Math.max(sideways, upAndDown),
        `${path} ${name}: the gap to ${other.name} at ${width}`,
      ).toBeGreaterThanOrEqual(8);
    }
  }
});

type FontResponse = { url: URL; status: number; headers: Record<string, string> };

/** The faces of GyeonggiTitle the page has, as "weight status". */
function gyeonggiFaces(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.fonts]
      .filter((face) => face.family.replace(/"/g, '') === 'GyeonggiTitle')
      .map((face) => `${face.weight} ${face.status}`)
      .sort(),
  );
}

/**
 * Waits until both faces of GyeonggiTitle have arrived and nothing is still loading. A face loads
 * once text in it is laid out, so this polls first. document.fonts.check() is not used: it can be
 * true with no matching face at all.
 */
async function waitForGyeonggiTitle(page: Page): Promise<void> {
  await expect.poll(() => gyeonggiFaces(page)).toEqual(['500 loaded', '700 loaded']);
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

/** What Vite makes of a font's name: `[name]-[hash][extname]`, an 8-character hash. */
const FONT_PATH = /^\/assets\/([^/]+)-[\w-]{8}\.(woff2|woff)$/;

/** The Content-Type of each font format the site serves (plan 14.2). */
const FONT_TYPES: Record<string, string> = { woff2: 'font/woff2', woff: 'font/woff' };

// /terms has running text (Medium) and headings (Bold), so both faces of GyeonggiTitle are used.
test('the text fonts come from the site itself, as hashed files kept for a year', async ({
  page,
}) => {
  const outside: string[] = [];
  page.on('request', (request) => {
    if (goesOut(request.url())) outside.push(request.url());
  });
  // Every font the browser fetches, whatever its name or format, so the checks below also catch
  // a font of another format or not under /assets/.
  const fonts: FontResponse[] = [];
  page.on('response', (response) => {
    if (response.request().resourceType() === 'font') {
      fonts.push({
        url: new URL(response.url()),
        status: response.status(),
        headers: response.headers(),
      });
    }
  });

  await page.goto('/terms');
  await waitForScreen(page);
  await waitForGyeonggiTitle(page);
  expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toBe(FONT_TEXT);

  const origin = new URL(page.url()).origin;
  expect(fonts.length).toBeGreaterThan(0);
  for (const font of fonts) {
    const where = font.url.href;
    expect(font.url.origin, where).toBe(origin);
    // The year-long immutable cache is safe only because Vite puts a content hash in the name.
    const path = FONT_PATH.exec(font.url.pathname);
    expect(path, where).not.toBeNull();
    expect(font.status, where).toBe(200);
    expect(font.headers['content-type'], where).toBe(FONT_TYPES[path?.[2] ?? '']);
    expect(font.headers['cache-control'], where).toBe('max-age=31536000, public, immutable');
  }

  // GyeonggiTitle's two files, as the official bundle had them: the build and the server change
  // the name only (plan 14.2, NOTICE.txt). The bodies are fetched again to be hashed here.
  const gyeonggi = fonts.filter((font) => font.url.pathname.startsWith('/assets/GyeonggiTitle-'));
  const served = new Map<string, string>();
  for (const font of gyeonggi) {
    const response = await page.request.get(font.url.href);
    expect(response.status(), font.url.href).toBe(200);
    const name = `${FONT_PATH.exec(font.url.pathname)?.[1]}.woff`;
    served.set(
      name,
      createHash('sha256')
        .update(await response.body())
        .digest('hex'),
    );
  }
  expect(gyeonggi.map((font) => font.url.pathname.split('.').pop())).toEqual(['woff', 'woff']);
  expect(Object.fromEntries(served)).toEqual(Object.fromEntries(GYEONGGI_HASHES));
  expect(GYEONGGI_HASHES.size).toBe(2);

  expect(outside).toEqual([]);
});

/** A font Chromium drew a node's own text with (CDP CSS.PlatformFontUsage). */
type PlatformFont = {
  familyName: string;
  postScriptName?: string;
  isCustomFont: boolean;
  glyphCount: number;
};

/** The PostScript names in GyeonggiTitle's name tables (NOTICE.txt). */
const GYEONGGI_MEDIUM = 'GyeonggiTitleM';
const GYEONGGI_BOLD = 'GyeonggiTitleB';

/**
 * The fonts Chromium drew the text of each element of [selector] with, read with the DevTools
 * protocol: document.fonts tells what arrived, not what drew a letter. CSS.getPlatformFontsForNode
 * counts the node's own text children only, so the elements read here have no child elements.
 */
async function drawnFonts(page: Page, selector: string): Promise<PlatformFont[][]> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
    const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector });
    const result: PlatformFont[][] = [];
    for (const nodeId of nodeIds) {
      const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
      result.push(fonts);
    }
    return result;
  } finally {
    await cdp.detach();
  }
}

type DomNode = {
  nodeId: number;
  attributes?: string[];
  children?: DomNode[];
  pseudoElements?: DomNode[];
};

/**
 * The one pseudo-element allowed a letter: the zero-width space before a name's bracketed variant,
 * the place the line may break (styles.css, .student-name-variant). It draws nothing.
 */
function drawsBreakOnly(node: DomNode): boolean {
  const at = node.attributes ?? [];
  const classes = at[at.indexOf('class') + 1] ?? '';
  return at.includes('class') && classes.split(' ').includes('student-name-variant');
}

/**
 * The letters the pseudo-elements (::before, ::after) inside [selector] draw, by font, read like
 * [drawnFonts]. CSS.getPlatformFontsForNode of an element leaves its pseudo-elements out, so a
 * sign written with `content` would go unseen there.
 */
async function pseudoElementGlyphs(page: Page, selector: string): Promise<Record<string, number>> {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const { root } = (await cdp.send('DOM.getDocument', { depth: -1 })) as { root: DomNode };
    const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector });
    const byId = new Map<number, DomNode>();
    const index = (node: DomNode) => {
      byId.set(node.nodeId, node);
      for (const child of [...(node.children ?? []), ...(node.pseudoElements ?? [])]) index(child);
    };
    index(root);
    const pseudo: number[] = [];
    const collect = (node: DomNode) => {
      if (!drawsBreakOnly(node)) {
        for (const each of node.pseudoElements ?? []) pseudo.push(each.nodeId);
      }
      for (const child of node.children ?? []) collect(child);
    };
    for (const nodeId of nodeIds) {
      const node = byId.get(nodeId);
      if (node) collect(node);
    }
    const glyphs: Record<string, number> = {};
    for (const nodeId of pseudo) {
      const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
      for (const font of fonts) {
        const name = font.postScriptName || font.familyName;
        glyphs[name] = (glyphs[name] ?? 0) + font.glyphCount;
      }
    }
    return glyphs;
  } finally {
    await cdp.detach();
  }
}

/** A font as the checks compare it: which file, and whether it is a web font. */
function face(font: PlatformFont) {
  return { postScriptName: font.postScriptName, isCustomFont: font.isCustomFont };
}

// V18 (plan 14.8): the letters are drawn with GyeonggiTitle of the right weight, as the browser
// really drew them, and none of them with Pretendard or a device font. These elements hold Hangul
// and basic Latin only, all of which the files have (all 11,172 modern Hangul, the 95 basic Latin).
test('headings are drawn with GyeonggiTitle Bold and running text with Medium', async ({
  page,
}, testInfo) => {
  test.skip(themeOf(testInfo) === 'dark', 'The fonts do not depend on the theme.');

  await page.goto('/terms');
  await waitForScreen(page);
  await waitForGyeonggiTitle(page);

  // The first paragraph of running text with nothing inside it but Hangul and basic Latin: a
  // link or a strong would hide its letters, and a sign GyeonggiTitle lacks falls to Pretendard.
  await page.evaluate(() => {
    const plain = [...document.querySelectorAll('.legal > p:not(.draft)')].find(
      (p) => p.childElementCount === 0 && /^[ -~가-힣\s]+$/.test(p.textContent ?? ''),
    );
    plain?.setAttribute('data-v18', 'running-text');
  });
  const elements: [string, string, string][] = [
    ['h1', 'main h1', GYEONGGI_BOLD],
    // The site's name is the logo, a drawing: a sidebar item is Bold.
    ['the sidebar item', '.frame-side a[href="/tactics"]', GYEONGGI_BOLD],
    ['running text', '[data-v18="running-text"]', GYEONGGI_MEDIUM],
  ];
  const report: Record<string, PlatformFont[]> = {};
  for (const [what, selector, postScriptName] of elements) {
    const drawn = await drawnFonts(page, selector);
    expect(drawn.length, `${what} (${selector})`).toBe(1);
    report[what] = drawn[0];
    expect(drawn[0].map(face), what).toEqual([{ postScriptName, isCustomFont: true }]);
    expect(drawn[0][0].glyphCount, what).toBeGreaterThan(0);
  }
  writeFileSync(testInfo.outputPath('v18-fonts.json'), `${JSON.stringify(report, null, 2)}\n`);
});

// For the eye check (plan 9.4): how many letters of each visitor screen fall to Pretendard or a
// device font. Not a failure: a sign GyeonggiTitle lacks goes to Pretendard on purpose.
test('the letters each screen draws without GyeonggiTitle are written down', async ({
  page,
}, testInfo) => {
  test.skip(themeOf(testInfo) === 'dark', 'The fonts do not depend on the theme.');

  const report: Record<string, Record<string, number>> = {};
  for (const path of VISITOR_PATHS) {
    await page.goto(path);
    await waitForScreen(page);
    await waitForGyeonggiTitle(page);
    const glyphs: Record<string, number> = {};
    for (const fonts of await drawnFonts(page, 'body *')) {
      for (const font of fonts) {
        const name = font.postScriptName || font.familyName;
        glyphs[name] = (glyphs[name] ?? 0) + font.glyphCount;
      }
    }
    report[path] = glyphs;
  }
  writeFileSync(testInfo.outputPath('glyphs-by-font.json'), `${JSON.stringify(report, null, 2)}\n`);
});

// The read screen draws every letter with the site's two fonts (plan step 7, section 4.5): the
// target chevron and the triangle between blocks are SVG masks, not letters a device font would
// draw. Pretendard is a web font too, so a letter it draws counts as the site's. The cards' drawn
// signs (the bands' faces, the triangles, the cover) are pseudo-elements with no letter at all:
// Pretendard has ▶ and ›, so a triangle written as a letter would pass the first check.
test('no letter on the read screen falls back to a system font', async ({ page }, testInfo) => {
  test.skip(themeOf(testInfo) === 'dark', 'The fonts do not depend on the theme.');

  for (const path of [readPath(READ_EXAMPLE_ID), readPath(READ_TWO_PARTIES_ID)]) {
    await page.goto(path);
    await waitForScreen(page);
    await waitForGyeonggiTitle(page);
    const device: Record<string, number> = {};
    let drawnGlyphs = 0;
    for (const fonts of await drawnFonts(page, 'body *')) {
      for (const font of fonts) {
        drawnGlyphs += font.glyphCount;
        if (font.isCustomFont) continue;
        const name = font.postScriptName || font.familyName;
        device[name] = (device[name] ?? 0) + font.glyphCount;
      }
    }
    expect(drawnGlyphs, `letters drawn on ${path}`).toBeGreaterThan(0);
    expect(device, `letters a device font drew on ${path}`).toEqual({});
    expect(
      await pseudoElementGlyphs(page, '.tactic-view'),
      `letters the cards' pseudo-elements drew on ${path}`,
    ).toEqual({});
  }
});

// OFL 1.1 asks that every copy of the font carry the copyright line and the license. Vite ships
// the woff2 files without the package's LICENSE.txt, so the site serves it from web/public, and
// GyeonggiTitle's notice (its rights holder, the official page, the terms and the hashes) is
// appended to it (plan 14.5).
test('the font license is served as a text file beside the site', async ({ request }) => {
  const response = await request.get('/licenses/fonts.txt');

  expect(response.status()).toBe(200);
  const headers = response.headers();
  // It holds Korean (GyeonggiTitle's notice), so the encoding is named, not left to a guess.
  expect(headers['content-type'].toLowerCase().replace(/\s/g, '')).toBe('text/plain;charset=utf-8');
  // Not under /assets/: the name has no hash, so the browser checks it every time.
  expect(headers['cache-control']).toBe('no-cache');
  const text = await response.text();
  expect(text).toContain(
    'Copyright (c) 2021, Kil Hyung-jin (https://github.com/orioncactus/pretendard),',
  );
  expect(text).toContain('SIL OPEN FONT LICENSE Version 1.1');
  // The whole license, word for word, first; GyeonggiTitle's notice, word for word, last.
  expect(text.startsWith(PRETENDARD_LICENSE)).toBe(true);
  expect(text.endsWith(GYEONGGI_NOTICE)).toBe(true);
  expect(text).toContain('권리자: 경기도');
});

/**
 * Every screen a visitor can open now, the missing one included, and the read screen with the two
 * seeded tactics that hold every kind of card, block and target (e2e/tactics.ts).
 */
const VISITOR_PATHS = [
  '/',
  '/raids',
  '/coupons',
  // The login popup over the home, with its failure line (direction.md 5.10a).
  '/?login=error',
  // A member's page and an address not served: home with their notices (spec 7).
  '/me',
  '/terms',
  '/privacy',
  '/references',
  '/nothing-here',
  readPath(READ_EXAMPLE_ID),
  readPath(READ_TWO_PARTIES_ID),
];

/** The read screen with the longest texts and 20 parties: for the width check only. */
const LONG_TEXT_PATH = readPath(READ_LONG_TEXT_ID);

/**
 * Waits until the screen shows what it will show: its heading, the account place's 로그인 (it is
 * not drawn until GET /api/v1/me answers) and no loading text. Home's notice of an address it was
 * sent from is a status that stays, and is no loading text.
 */
async function waitForScreen(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  // Attached, not visible: below 64rem the sidebar is not drawn and the drawer is closed
  // (e2e/site-frame.spec.ts).
  await expect(page.locator('.frame-login').first()).toBeAttached();
  await expect(page.getByRole('status').and(page.locator(':not(.home-alert-line)'))).toHaveCount(0);
}

/** The page's width and the room it has: the page scrolls sideways when the first is larger. */
function widthsOf(page: Page) {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    pageWidth: document.documentElement.getBoundingClientRect().width,
  }));
}

// Nothing scrolls sideways (direction.md 4.6): at 320 CSS px, the reflow width of WCAG 1.4.10, at a
// common phone's 360 and at a desktop's 1280. A member's screens with the longest name are in
// e2e/account.spec.ts; the read screen at 390px is in e2e/read.spec.ts.
test("a visitor's screens fit 320, 360 and 1280px wide windows", async ({ page }, testInfo) => {
  for (const width of [320, 360, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of [...VISITOR_PATHS, LONG_TEXT_PATH]) {
      await page.goto(path);
      await expectThemeAttribute(page, themeOf(testInfo));
      await waitForScreen(page);
      const widths = await widthsOf(page);
      expect(widths.scrollWidth, `${path} at ${width}px`).toBeLessThanOrEqual(widths.pageWidth);
    }
  }
});

// Forced colors (Windows contrast themes): the system paints, and what shows an edge or the focus
// must still be drawn (direction.md 7.3). These two hold even without a rule of the site's; the
// ones that need its rules (the primary button, the check boxes, the done notice) are a member's
// and are in e2e/account.spec.ts.
test('in forced colors the secondary button keeps its border and the focus its ring', async ({
  page,
}, testInfo) => {
  test.skip(themeOf(testInfo) === 'dark', 'Forced colors replace the theme; light is enough.');

  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('/');
  await waitForScreen(page);
  expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true);

  // At 1280px every stop from the skip link through the sidebar to its foot's 로그인 keeps a ring
  // (5.1a, 31.1): the logo, the collapse button, the group heads, the items and the mode button.
  const login = page.locator('.frame-side').getByRole('button', { name: '로그인', exact: true });
  let stops = 0;
  while (!(await login.evaluate((element) => element === document.activeElement))) {
    expect(stops++, 'the Tab stops before 로그인').toBeLessThan(40);
    await page.keyboard.press('Tab');
    const focused = await page.evaluate(() => {
      const element = document.activeElement;
      return element === null
        ? { name: 'nothing focused', outline: 'none' }
        : {
            name: element.getAttribute('aria-label') ?? element.textContent ?? element.tagName,
            // A tile of look C draws its ring around its plate (::before).
            outline: [getComputedStyle(element), getComputedStyle(element, '::before')]
              .map((style) => style.outlineStyle)
              .reduce((own, plate) => (own === 'none' ? plate : own)),
          };
    });
    expect(focused.outline, `the focus ring on ${focused.name}`).not.toBe('none');
  }

  // The popup's Google is a bordered box the system keeps.
  await page.keyboard.press('Enter');
  const google = page
    .getByRole('dialog', { name: '로그인' })
    .getByRole('link', { name: 'Google 계정으로 계속하기' });
  await expect(google).toBeFocused();
  await expect(google).not.toHaveCSS('border-top-style', 'none');
  expect(
    await google.evaluate((element) => Number.parseFloat(getComputedStyle(element).borderTopWidth)),
    'the border of the Google box',
  ).toBeGreaterThan(0);
  expect(
    await google.evaluate((element) => getComputedStyle(element).outlineStyle),
    'the focus ring on Google',
  ).not.toBe('none');
});

// The draft notice of the terms and the privacy policy is a mist panel with no edge of its own. In
// forced colors the mist turns into the page's Canvas, so the panel keeps a transparent border for
// the system to paint (V12; plan 14.7; direction.md 7.3). Outside forced colors it stays unseen.
test('in forced colors the draft notice keeps an edge', async ({ page }, testInfo) => {
  test.skip(themeOf(testInfo) === 'dark', 'Forced colors replace the theme; light is enough.');

  const edgeOf = () =>
    page.locator('.legal .draft').evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        style: style.borderTopStyle,
        width: Number.parseFloat(style.borderTopWidth),
        color: style.borderTopColor,
        background: style.backgroundColor,
      };
    });

  for (const path of ['/terms', '/privacy']) {
    await page.emulateMedia({ forcedColors: 'active' });
    await page.goto(path);
    await waitForScreen(page);
    expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true);
    const forced = await edgeOf();
    expect(forced.style, `the border style of the draft notice on ${path}`).toBe('solid');
    expect(forced.width, `the border width of the draft notice on ${path}`).toBeGreaterThan(0);
    expect(forced.color, `the border color of the draft notice on ${path}`).not.toBe(
      forced.background,
    );

    await page.emulateMedia({ forcedColors: 'none' });
    expect(
      (await edgeOf()).color,
      `the border color of the draft notice on ${path} outside forced colors`,
    ).toBe('rgba(0, 0, 0, 0)');
  }
});

/** The pressed card's and the tabs' edges as getComputedStyle reports them. */
function edgesOf(page: Page) {
  return page.evaluate(() => {
    const edge = (element: Element | null, side: 'Top' | 'Bottom') => {
      if (element === null) throw new Error('no element');
      const style = getComputedStyle(element);
      return {
        style: style.getPropertyValue(`border-${side.toLowerCase()}-style`),
        width: style.getPropertyValue(`border-${side.toLowerCase()}-width`),
        color: style.getPropertyValue(`border-${side.toLowerCase()}-color`),
      };
    };
    // The system color the pressed card's edge takes, as this browser resolves it.
    const probe = document.createElement('div');
    probe.style.color = 'Highlight';
    document.body.append(probe);
    const highlight = getComputedStyle(probe).color;
    probe.remove();
    return {
      highlight,
      pressedCard: edge(document.querySelector('.tactic-card.is-pressed'), 'Top'),
      otherCard: edge(document.querySelector('.tactic-card:not(.is-pressed)'), 'Top'),
      chosenTab: edge(document.querySelector('.party-tab[aria-selected="true"]'), 'Bottom'),
      otherTab: edge(document.querySelector('.party-tab[aria-selected="false"]'), 'Bottom'),
    };
  });
}

// The read screen in forced colors (direction.md 7.3; plan step 7, section 4.3): the sky and sun
// faces are gone, so the pressed card keeps its 2px edge in Highlight, apart from the other
// cards' edge, and the chosen tab its line, a border the system paints; an unchosen tab has none.
test('in forced colors the pressed card and the chosen tab keep an edge, and an unchosen tab has none', async ({
  page,
}, testInfo) => {
  test.skip(themeOf(testInfo) === 'dark', 'Forced colors replace the theme; light is enough.');

  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto(readPath(READ_TWO_PARTIES_ID));
  await waitForScreen(page);
  expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true);
  const first = page.getByRole('tabpanel').locator('.card-toggle').first();
  await first.click();
  await expect(first).toHaveAttribute('aria-pressed', 'true');

  const edges = await edgesOf(page);
  expect(edges.pressedCard, 'the pressed card').toEqual({
    style: 'solid',
    width: '2px',
    color: edges.highlight,
  });
  expect(edges.otherCard.color, 'the other cards keep their own edge').not.toBe(edges.highlight);
  expect(edges.chosenTab.style, 'the chosen tab').toBe('solid');
  expect(edges.chosenTab.width, 'the chosen tab').toBe('2px');
  expect(edges.otherTab.style, 'an unchosen tab').toBe('none');

  // Outside forced colors the sky band alone shows the chosen tab: no line, and the same height.
  await page.emulateMedia({ forcedColors: 'none' });
  const plain = await edgesOf(page);
  expect(plain.chosenTab.style, 'the chosen tab outside forced colors').toBe('none');
  const heights = await page
    .locator('.party-tab')
    .evaluateAll((tabs) => tabs.map((tab) => tab.getBoundingClientRect().height));
  expect(new Set(heights).size, 'the tabs are as high as each other').toBe(1);
});

/** The WCAG 2.2 A and AA rules of axe-core (spec 7): not its best practices, AAA or experiments. */
const WCAG_A_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

type AxeResults = Awaited<ReturnType<AxeBuilder['analyze']>>;
type AxeRule = AxeResults['violations'][number];

/** "rule: target" for every element a rule points at, the form a failure prints. */
function ruleTargets(rules: AxeRule[]): string[] {
  return rules.flatMap((rule) => rule.nodes.map((node) => `${rule.id}: ${node.target.join(' ')}`));
}

/** What a person reads later (plan 9.4): the rules axe reports, without the HTML around them. */
function summary(rules: AxeRule[]) {
  return rules.map((rule) => ({
    id: rule.id,
    impact: rule.impact,
    help: rule.help,
    targets: rule.nodes.map((node) => node.target.join(' ')),
  }));
}

// axe-core checks a visitor's screens in both themes against the WCAG A and AA rules (plan 9.2,
// V17). A serious or critical violation fails; a moderate or minor one and what axe could not
// decide (incomplete, such as text over a pseudo-element) go to a JSON file in the test's output
// folder for a person to read. The check is never narrowed: a violation is fixed on the screen.
// One test a screen, so that the failing screen is in the test's name.
for (const path of VISITOR_PATHS) {
  test(`axe finds no serious WCAG A or AA violation on ${path}`, async ({ page }, testInfo) => {
    const theme = themeOf(testInfo);
    // axe runs in the page: Playwright puts axe-core's code into it, and the wrapper finishes the
    // run in a blank page of the same context. Neither may fetch anything from elsewhere.
    const outside: string[] = [];
    page.context().on('request', (request) => {
      if (goesOut(request.url())) outside.push(request.url());
    });

    await page.goto(path);
    await expectThemeAttribute(page, theme);
    await waitForScreen(page);

    const results = await new AxeBuilder({ page }).withTags(WCAG_A_AA).analyze();
    const serious = results.violations.filter(
      (rule) => rule.impact === 'serious' || rule.impact === 'critical',
    );
    const report = {
      path,
      theme,
      engine: results.testEngine,
      lesserViolations: summary(
        results.violations.filter(
          (rule) => rule.impact !== 'serious' && rule.impact !== 'critical',
        ),
      ),
      incomplete: summary(results.incomplete),
      // What ran and found nothing wrong, so that empty lists above are not read as no run.
      passed: results.passes.map((rule) => rule.id),
      // WCAG 2.5.8 (24px). Whether it ran here: in passes, or inapplicable with nothing to look at.
      targetSize: {
        passes: results.passes.some((rule) => rule.id === 'target-size'),
        inapplicable: results.inapplicable.some((rule) => rule.id === 'target-size'),
        violations: results.violations.some((rule) => rule.id === 'target-size'),
        incomplete: results.incomplete.some((rule) => rule.id === 'target-size'),
      },
    };
    // A read screen's address has a slash inside: "tactics-<id>", not a folder that is not there.
    const name = path === '/' ? 'home' : path.slice(1).replaceAll(/[/?=]/g, '-') || 'home';
    writeFileSync(
      testInfo.outputPath(`axe-${name}-${theme}.json`),
      `${JSON.stringify(report, null, 2)}\n`,
    );

    expect(ruleTargets(serious), 'serious and critical violations').toEqual([]);
    expect(outside, 'requests to other hosts').toEqual([]);
  });
}
