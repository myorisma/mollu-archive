import { expect, type Locator } from '@playwright/test';

/**
 * Each date in [dates] is drawn on one line (direction.md 102: "A date never breaks"; rules §6):
 * every box of its words starts on the first line's top, and a date with a box of its own does not
 * overrun it (the 5.25em news column). Returns the texts, for the caller to pin.
 */
export async function expectDatesOneLine(dates: Locator, what: string): Promise<string[]> {
  const drawn = await dates.evaluateAll((elements) =>
    elements.map((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const tops = [...range.getClientRects()].filter((rect) => rect.width > 0).map((r) => r.top);
      // Parts of one line in other sizes sit a few pixels apart; a second line is a line height down.
      const first = Math.min(...tops);
      // A box of its own (a grid cell, a block) that its words overrun: wider than its column.
      const over = element.clientWidth > 0 && element.scrollWidth > element.clientWidth;
      return {
        text: element.textContent ?? '',
        lines: over || tops.some((top) => top > first + 8),
      };
    }),
  );
  expect(drawn.length, `${what}: dates drawn`).toBeGreaterThan(0);
  expect
    .soft(
      drawn.filter((each) => each.lines).map((each) => each.text),
      `${what}: one line`,
    )
    .toEqual([]);
  return drawn.map((each) => each.text);
}
