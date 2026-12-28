import type { Page } from '@playwright/test';

/**
 * The room between each 초회 mark and the next portrait's New in [list] (negative: they overlap), as
 * drawn (tilted boxes). Also, for the report: the rr container's width, the portraits on the first
 * line, the list's width, and the width all portraits need on one line, with and without the
 * marked portraits' end margin.
 */
export async function firstMarkClearance(page: Page, list: string) {
  return page.evaluate((selector) => {
    const items = [...document.querySelectorAll(`${selector} > :is(.portrait, .rr-pick)`)];
    const gaps: number[] = [];
    for (const item of items) {
      const mark = item.querySelector(':scope > .first-mark');
      const next = item.nextElementSibling?.querySelector('.pickup-new');
      if (!mark || !next) continue;
      gaps.push(
        Math.round((next.getBoundingClientRect().left - mark.getBoundingClientRect().right) * 10) /
          10,
      );
    }
    const box = document.querySelector(selector) as HTMLElement;
    const gap = Number.parseFloat(getComputedStyle(box).columnGap) || 0;
    const margins = items.map(
      (item) => Number.parseFloat(getComputedStyle(item).marginInlineEnd) || 0,
    );
    const widths = items.map((item) => item.getBoundingClientRect().width);
    const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
    const needed = sum(widths) + gap * Math.max(0, items.length - 1) + sum(margins);
    const top = items[0]?.getBoundingClientRect().top;
    return {
      gaps,
      container: (document.querySelector('.rr-page') as HTMLElement).clientWidth,
      firstLine: items.filter((item) => Math.abs(item.getBoundingClientRect().top - top) < 1)
        .length,
      of: items.length,
      line: Math.round(box.clientWidth),
      needed: Math.round(needed),
      neededWithoutMargin: Math.round(needed - sum(margins)),
    };
  }, list);
}
