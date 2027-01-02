import { type RefObject, useLayoutEffect, useState } from 'react';

/** The most a 전투 콘텐츠 card row grows (71.2): 3rem, so the boss picture is not cut too far. */
const BATTLE_GROW_MAX = 48;

/**
 * The height each 전투 콘텐츠 card row grows by (71.2): the right stack's extra height over the left
 * column's own, shared by the three card rows (전투 콘텐츠 two, 전술 대회 one), at most 48px, in
 * whole pixels. Nothing when the stack is not taller. 전술 대회 takes the rest by filling its panel.
 */
export function battleGrowth(stackHeight: number, leftHeight: number): number {
  return Math.floor(Math.min(Math.max(0, stackHeight - leftHeight) / 3, BATTLE_GROW_MAX));
}

/** The row width of each battle row's last measure (kept over the effect's reruns). */
const measuredWidths = new WeakMap<HTMLElement, number>();

/**
 * Keeps [row]'s (the home battle row's) `--grow`, `data-grow`, `--left-h` and `--bottom-h` (71.2a, 79.6): measured with the growth
 * off and the left column at its own height (`data-measuring`), again whenever a side changes size.
 * The CSS uses them only side by side (from 60rem). While a 업데이트 소식 notice is open nothing is
 * measured and the left column keeps `--left-h`, its height with every notice closed, so no left
 * panel moves or changes size (71.2a, 79.6); a width change drops the kept values and waits for the notices to close. Measured in a script: the left column's own height
 * is not a length CSS can compare with the stack's. [drawn] changes when the panels in the row do
 * (an answer came), so the new ones are watched too.
 */
export function useBattleGrowth(
  row: RefObject<HTMLElement | null>,
  drawn: readonly unknown[],
): void {
  useLayoutEffect(() => {
    const element = row.current;
    if (!element || typeof ResizeObserver !== 'function') return;
    const measure = () => {
      const left = element.querySelector<HTMLElement>(':scope > .home-left');
      const stack = element.querySelector<HTMLElement>(':scope > .home-stack');
      if (!left || !stack) return;
      const width = element.getBoundingClientRect().width;
      if (element.querySelector('.home-note-toggle[aria-expanded="true"]')) {
        // The kept values hold within the width they were measured at only: at another (a one-column
        // --left-h widened past 60rem) the left column goes to its own height until the notices close.
        if (width !== measuredWidths.get(element)) {
          delete element.dataset.grow;
          element.style.removeProperty('--grow');
          element.style.removeProperty('--left-h');
          element.style.removeProperty('--bottom-h');
        }
        return;
      }
      measuredWidths.set(element, width);
      const before = element.style.getPropertyValue('--grow');
      delete element.dataset.grow;
      element.dataset.measuring = '';
      const share = battleGrowth(
        stack.getBoundingClientRect().height,
        left.getBoundingClientRect().height,
      );
      delete element.dataset.measuring;
      if (share > 0) {
        element.dataset.grow = '';
        if (before !== `${share}px`) element.style.setProperty('--grow', `${share}px`);
      } else element.style.removeProperty('--grow');
      // The height a notice opening keeps (71.2a, 79.6).
      element.style.setProperty('--left-h', `${left.getBoundingClientRect().height}px`);
      // 이번 달 생일's and 공식 링크's shared height, kept too (79.6 from 2027-01-02).
      const birthdays = element.querySelector<HTMLElement>('.home-birthdays');
      if (birthdays)
        element.style.setProperty('--bottom-h', `${birthdays.getBoundingClientRect().height}px`);
      else element.style.removeProperty('--bottom-h');
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    for (const side of element.children) {
      observer.observe(side);
      for (const part of side.children) observer.observe(part);
    }
    return () => observer.disconnect();
  }, [row, ...drawn]);
}

/**
 * Whether [row] (the home battle row) lays its two columns side by side, as its CSS decides (from
 * 60rem, with both columns drawn): read from the grid's computed columns, so it never disagrees with
 * the container query. Read before the paint and again whenever the row changes size.
 */
export function useSideBySide(row: RefObject<HTMLElement | null>): boolean {
  const [sideBySide, setSideBySide] = useState(false);
  useLayoutEffect(() => {
    const element = row.current;
    if (!element) return;
    const read = () =>
      setSideBySide(getComputedStyle(element).gridTemplateColumns.trim().split(/\s+/).length === 2);
    read();
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(read);
    observer.observe(element);
    return () => observer.disconnect();
  });
  return sideBySide;
}
