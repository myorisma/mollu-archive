import type { Locator } from '@playwright/test';

/**
 * The scroll cue drawn over a table's scroll box (direction.md 67.2 "Three tables, one look"): the
 * sides that have a shade, how far the start one begins from the end of the last sticky column
 * ([sticky], a head cell), the end line and corner, and whether that column has its end line drawn
 * outside it.
 */
export function cueOf(box: Locator, sticky: string) {
  return box.evaluate((element, selector) => {
    const frame = element.parentElement as HTMLElement;
    const head = element.querySelector(selector) as HTMLElement;
    const drawn = (which: string) => {
      const style = getComputedStyle(frame, which);
      return style.content === 'none' ? null : style;
    };
    const [start, end] = [drawn('::before'), drawn('::after')];
    return {
      start:
        start &&
        Math.round(
          frame.getBoundingClientRect().left +
            Number.parseFloat(start.left) -
            head.getBoundingClientRect().right,
        ),
      end: end && [end.width, end.borderRightWidth, end.borderTopRightRadius],
      line: getComputedStyle(head).boxShadow !== 'none',
    };
  }, sticky);
}

/** Scrolls [box] sideways to the start, the middle or the end. */
export const scrollBox = (box: Locator, to: 'start' | 'middle' | 'end') =>
  box.evaluate((element, where) => {
    const spare = element.scrollWidth - element.clientWidth;
    element.scrollLeft = where === 'start' ? 0 : where === 'middle' ? spare / 2 : spare;
  }, to);

/**
 * In forced colors, which drop the shades and the shadow lines: the start line's width, its distance
 * from the end of the last sticky column and whether it has a shade, then the same of the end line.
 */
export function forcedCueOf(box: Locator, sticky: string) {
  return box.evaluate((element, selector) => {
    const frame = element.parentElement as HTMLElement;
    const head = element.querySelector(selector) as HTMLElement;
    const [start, end] = ['::before', '::after'].map((which) => getComputedStyle(frame, which));
    const from = frame.getBoundingClientRect().left + Number.parseFloat(start.left);
    return {
      start: [
        start.borderLeftWidth,
        // Not -0, which toEqual tells from 0.
        Math.round(from - head.getBoundingClientRect().right) || 0,
        start.backgroundImage,
      ],
      end: [end.borderRightWidth, end.backgroundImage],
    };
  }, sticky);
}
