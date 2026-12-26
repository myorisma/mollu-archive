import { expect, type Locator } from '@playwright/test';

/**
 * Each date in [dates] is drawn on one line (direction.md 102: "A date never breaks"; rules §6):
 * every box of its words starts on the first line's top. Returns the texts, for the caller to pin.
 */
export async function expectDatesOneLine(dates: Locator, what: string): Promise<string[]> {
  const drawn = await dates.evaluateAll((elements) =>
    elements.map((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const tops = [...range.getClientRects()].filter((rect) => rect.width > 0).map((r) => r.top);
      // Parts of one line in other sizes sit a few pixels apart; a second line is a line height down.
      const first = Math.min(...tops);
      return { text: element.textContent ?? '', lines: tops.some((top) => top > first + 8) };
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
