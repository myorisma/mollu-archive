import type { Locator, Page } from '@playwright/test';

/**
 * The rows a part draws inside [box]: a screenshot of the box as it is, and one with [hide] done
 * to the part, compared pixel by pixel in the page's own canvas. Returns the middle of the rows
 * that differ, in CSS px from the box's top (direction.md 3.4: where the ink of a text or an icon
 * sits, which its box does not say).
 */
async function inkMiddle(
  page: Page,
  box: Locator,
  part: Locator,
  hide: (element: HTMLElement | SVGElement) => void,
): Promise<number> {
  const area = await box.boundingBox();
  if (!area) throw new Error('the box is not on the screen');
  const clip = {
    x: Math.floor(area.x) - 2,
    y: Math.floor(area.y) - 4,
    width: Math.ceil(area.width) + 4,
    height: Math.ceil(area.height) + 8,
  };
  const shown = await page.screenshot({ clip, animations: 'disabled' });
  const before = await part.evaluate((element) => element.getAttribute('style'));
  await part.evaluate(hide);
  const hidden = await page.screenshot({ clip, animations: 'disabled' });
  await part.evaluate((element, style) => {
    if (style === null) element.removeAttribute('style');
    else element.setAttribute('style', style);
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
          }
        }
      }
      return { top, bottom, scale: one.height };
    },
    [shown.toString('base64'), hidden.toString('base64')] as const,
  );
  if (rows.top < 0) throw new Error('the part drew nothing');
  const scale = rows.scale / clip.height;
  return (rows.top + rows.bottom + 1) / 2 / scale;
}

/**
 * How far the ink of [text] sits above the ink of [icon], both inside [box], in CSS px. Positive is
 * higher. The text is made transparent and the icon hidden in turn; nothing moves.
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
