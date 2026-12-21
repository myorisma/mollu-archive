import type { Locator, Page } from '@playwright/test';

/**
 * Every boss picture and lobby background as a near-white one: the words' worst ground. The
 * tactics' bosses, which have no pictures in the test data, get them in the answers of
 * /api/v1/tactics (every object with a face point is a boss).
 */
export async function whiteBossArt(page: Page): Promise<void> {
  await page.route('**/images/{bosses,raids}/**', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="923" height="284"><rect width="923" height="284" fill="#fafafa"/></svg>',
    }),
  );
  await page.route(
    (url) => url.pathname.startsWith('/api/v1/tactics'),
    async (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      const response = await route.fetch();
      const pictured = (value: unknown): unknown => {
        if (Array.isArray(value)) return value.map(pictured);
        if (!value || typeof value !== 'object') return value;
        const entries = Object.fromEntries(
          Object.entries(value).map(([key, each]) => [key, pictured(each)]),
        );
        return 'portraitFace' in entries
          ? {
              ...entries,
              portraitUrl: '/images/bosses/banner/white.png',
              lobbyBgUrl: '/images/bosses/lobby-bg/white/street.png',
              portraitFace: { x: 50, y: 50, scale: 1 },
            }
          : entries;
      };
      const json = response.ok() ? pictured(await response.json()) : undefined;
      return json === undefined ? route.fulfill({ response }) : route.fulfill({ response, json });
    },
  );
}

/** A shot of the viewport with [css] added to the page for it. */
async function shotWith(page: Page, css: string): Promise<string> {
  const style = await page.addStyleTag({ content: css });
  // Two frames, so that WebKit has painted the style before the shot.
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  );
  const shot = await page.screenshot({ animations: 'disabled' });
  await style.evaluate((element) => (element as HTMLElement).remove());
  return shot.toString('base64');
}

/**
 * Each colored type word and season chip word under [card], with its contrast to the brightest
 * pixel behind its letters: the pixels a shot with the words differs in from a shot without them,
 * one pixel around them included. The text shadow is left out of both shots, so of the measure
 * (direction.md 5.8, 52.1). The viewport is shot, in its own coordinates.
 */
export async function wordContrasts(
  page: Page,
  card: Locator,
): Promise<{ text: string; contrast: number }[]> {
  await card.scrollIntoViewIfNeeded();
  const words = await card.evaluate((element) => {
    const found: { text: string; color: string; box: number[] }[] = [];
    for (const line of element.querySelectorAll('.ig-type, .future-season')) {
      const walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) {
        const node = walk.currentNode as Text;
        const parent = node.parentElement as HTMLElement;
        if (!node.data.trim() || parent.closest('.visually-hidden')) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const box = range.getBoundingClientRect();
        found.push({
          text: node.data.trim(),
          color: getComputedStyle(parent).color,
          box: [box.left, box.top, box.width, box.height],
        });
      }
    }
    return found;
  });
  if (words.length === 0) throw new Error('the card has no type or season words');
  const quiet = '.ig-text * { text-shadow: none !important; }';
  const written = await shotWith(page, quiet);
  const bare = await shotWith(
    page,
    `${quiet} .ig-text * { color: transparent !important; -webkit-text-fill-color: transparent !important; }`,
  );
  return page.evaluate(
    async ([shots, each]) => {
      // A canvas of the page, not an OffscreenCanvas: WebKit's Playwright build has none.
      const pixels = async (shot: string) => {
        const image = await createImageBitmap(
          await (await fetch(`data:image/png;base64,${shot}`)).blob(),
        );
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('no canvas');
        context.drawImage(image, 0, 0);
        return { context, scale: image.width / window.innerWidth };
      };
      const [shown, hidden] = await Promise.all(shots.map(pixels));
      const luminance = (rgb: ArrayLike<number>) => {
        const [r, g, b] = [rgb[0], rgb[1], rgb[2]].map((value) => {
          const part = value / 255;
          return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      // The shot is in device pixels (2 per CSS pixel in the WebKit project).
      const { scale } = shown;
      return each.map(({ text, color, box }) => {
        const [x, y, w, h] = box.map((value) => Math.round(value * scale));
        const near1 = Math.max(1, Math.round(scale));
        const a = shown.context.getImageData(x, y, w, h).data;
        const b = hidden.context.getImageData(x, y, w, h).data;
        const ink = (column: number, row: number) => {
          const at = (row * w + column) * 4;
          return (
            Math.abs(a[at] - b[at]) +
              Math.abs(a[at + 1] - b[at + 1]) +
              Math.abs(a[at + 2] - b[at + 2]) >
            30
          );
        };
        const word = luminance((color.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number));
        // No letter found reads 0: a shot that misses the words must not pass.
        let contrast = 0;
        let found = false;
        for (let row = 0; row < h; row++) {
          for (let column = 0; column < w; column++) {
            let near = false;
            for (let dy = -near1; dy <= near1 && !near; dy++)
              for (let dx = -near1; dx <= near1 && !near; dx++) {
                const r = row + dy;
                const c = column + dx;
                near = r >= 0 && r < h && c >= 0 && c < w && ink(c, r);
              }
            if (!near) continue;
            const at = (row * w + column) * 4;
            const behind = luminance([b[at], b[at + 1], b[at + 2]]);
            const [dark, light] = [word, behind].sort((p, q) => p - q);
            const ratio = (light + 0.05) / (dark + 0.05);
            contrast = found ? Math.min(contrast, ratio) : ratio;
            found = true;
          }
        }
        return { text, contrast: Math.round(contrast * 100) / 100 };
      });
    },
    [[written, bare], words] as const,
  );
}

/** The type and season words of [card] under 4.5:1, as "word contrast". */
export async function wordsUnder45(page: Page, card: Locator): Promise<string[]> {
  return (await wordContrasts(page, card))
    .filter((word) => word.contrast < 4.5)
    .map((word) => `${word.text} ${word.contrast}`);
}
