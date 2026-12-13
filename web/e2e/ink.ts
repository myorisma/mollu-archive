import type { Locator, Page } from '@playwright/test';

/**
 * The rows a part draws inside [box]: a screenshot of the box as it is, and one with [hide] done
 * to the part, compared pixel by pixel in the page's own canvas. Returns the first row that
 * differs and the end of the last, in CSS px from the box's top (and the columns, from its left),
 * or null when none differ
 * (direction.md 3.4: where the ink of a text or an icon sits, which its box does not say). The
 * part's style and class are put back after.
 */
export async function inkRows(
  page: Page,
  box: Locator,
  part: Locator,
  hide: (element: HTMLElement | SVGElement) => void,
): Promise<{ top: number; bottom: number; left: number; right: number } | null> {
  const area = await box.boundingBox();
  if (!area) throw new Error('the box is not on the screen');
  const clip = {
    x: Math.floor(area.x) - 2,
    y: Math.floor(area.y) - 4,
    width: Math.ceil(area.width) + 4,
    height: Math.ceil(area.height) + 8,
  };
  const shown = await page.screenshot({ clip, animations: 'disabled' });
  const before = await part.evaluate((element) =>
    ['style', 'class'].map((name) => element.getAttribute(name)),
  );
  await part.evaluate(hide);
  const hidden = await page.screenshot({ clip, animations: 'disabled' });
  await part.evaluate((element, values) => {
    ['style', 'class'].forEach((name, index) => {
      const value = values[index];
      if (value === null) element.removeAttribute(name);
      else element.setAttribute(name, value);
    });
  }, before);
  const rows = await page.evaluate(
    async ([a, b]) => {
      const load = async (data: string) =>
        createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const [one, two] = await Promise.all([load(a), load(b)]);
      // A canvas of the page, not an OffscreenCanvas: WebKit's Playwright build has none.
      const canvas = document.createElement('canvas');
      canvas.width = one.width;
      canvas.height = one.height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('no canvas');
      context.drawImage(one, 0, 0);
      const x = context.getImageData(0, 0, one.width, one.height).data;
      context.clearRect(0, 0, one.width, one.height);
      context.drawImage(two, 0, 0);
      const y = context.getImageData(0, 0, one.width, one.height).data;
      let top = -1;
      let bottom = -1;
      let left = one.width;
      let right = -1;
      for (let row = 0; row < one.height; row++) {
        for (let column = 0; column < one.width; column++) {
          const at = (row * one.width + column) * 4;
          const change =
            Math.abs(x[at] - y[at]) +
            Math.abs(x[at + 1] - y[at + 1]) +
            Math.abs(x[at + 2] - y[at + 2]);
          if (change > 60) {
            if (top < 0) top = row;
            bottom = row;
            left = Math.min(left, column);
            right = Math.max(right, column);
          }
        }
      }
      return { top, bottom, left, right, scale: one.height };
    },
    [shown.toString('base64'), hidden.toString('base64')] as const,
  );
  if (rows.top < 0) return null;
  const scale = rows.scale / clip.height;
  const offset = area.y - clip.y;
  const across = area.x - clip.x;
  return {
    top: rows.top / scale - offset,
    bottom: (rows.bottom + 1) / scale - offset,
    left: rows.left / scale - across,
    right: (rows.right + 1) / scale - across,
  };
}

async function inkMiddle(
  page: Page,
  box: Locator,
  part: Locator,
  hide: (element: HTMLElement | SVGElement) => void,
): Promise<number> {
  const rows = await inkRows(page, box, part, hide);
  return rows ? (rows.top + rows.bottom) / 2 : Number.NaN;
}

/**
 * How far the ink of [text] sits above the ink of [icon], both inside [box], in CSS px. Positive is
 * higher, NaN when a part drew nothing there. The text is made transparent and the icon hidden in
 * turn; nothing moves.
 */
export async function inkAbove(
  page: Page,
  box: Locator,
  text: Locator,
  icon: Locator,
): Promise<number> {
  const textMiddle = await inkMiddle(page, box, text, (element) => {
    element.style.setProperty('color', 'transparent', 'important');
    element.style.setProperty('-webkit-text-fill-color', 'transparent', 'important');
  });
  const iconMiddle = await inkMiddle(page, box, icon, (element) => {
    element.style.setProperty('visibility', 'hidden', 'important');
  });
  return iconMiddle - textMiddle;
}

/**
 * [part]'s box once the page stops moving it: the same box over 500ms of frames. Late answers
 * (the filter's lists, the pictures) can still push the cards down by a fraction of a pixel.
 */
export async function settledBox(
  part: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> {
  let last = await part.boundingBox();
  let since = Date.now();
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    await part.page().waitForTimeout(100);
    const now = await part.boundingBox();
    if (!now || !last || now.y !== last.y || now.x !== last.x) {
      last = now;
      since = Date.now();
    } else if (Date.now() - since >= 500) {
      return now;
    }
  }
  throw new Error('the part kept moving');
}

/**
 * Moves [shifted] (a positioned box, by a relative top, so nothing else moves) until [part]'s top
 * falls on a whole CSS pixel. Ink measured after it no longer depends on the sub-pixel place the
 * layout gave, which the engines round each in their own way: one place, one answer.
 */
export async function onWholePixel(shifted: Locator, part: Locator): Promise<void> {
  await shifted.evaluate((element) => element.style.removeProperty('top'));
  const box = await settledBox(part);
  const fraction = box.y - Math.floor(box.y);
  await shifted.evaluate((element, by) => {
    element.style.setProperty('top', `${-by}px`);
  }, fraction);
}

/**
 * [inkAbove] with [icon] first put on a whole pixel by moving [shifted] ([onWholePixel]). If the
 * page moved the icon while it was measured (a late answer above it), it measures again, up to
 * three times, so a moving page gives no number at all instead of a wrong one.
 */
export async function inkAboveOnWholePixel(
  page: Page,
  shifted: Locator,
  box: Locator,
  text: Locator,
  icon: Locator,
): Promise<number> {
  for (let attempt = 0; attempt < 3; attempt++) {
    await onWholePixel(shifted, icon);
    const before = await icon.boundingBox();
    const above = await inkAbove(page, box, text, icon);
    const after = await icon.boundingBox();
    const still = before && after && before.y === after.y && after.y === Math.round(after.y);
    if (still && !Number.isNaN(above)) return above;
  }
  throw new Error('the page kept moving the icon while it was measured');
}
