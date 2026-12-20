import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { scrollCue } from '../myStudents';

/**
 * Scrolls a focused cell out from under the sticky columns and the shades, or into the box when it
 * is out of it. The box's scroll padding is as wide as those, so Chromium and Firefox stop a focus
 * there by themselves; WebKit does not for a focus by Shift+Tab or by the script, so the scroll is
 * asked here, where the padding is kept. A control wider than the room between them (the 성급 chip
 * on a phone) is centred by the browser, half under the columns, so its start edge is put at them
 * instead and the screen edge cuts its tail.
 */
export function keepClear(scroller: HTMLElement, target: EventTarget) {
  if (!(target instanceof HTMLElement) || target === scroller) return;
  if (target.closest('.growth-who, .growth-perfect-cell')) return;
  const sticky = (
    scroller.querySelector('tbody .growth-perfect-cell') ??
    scroller.querySelector('tbody .growth-who')
  )?.getBoundingClientRect();
  const end = Number.parseFloat(getComputedStyle(scroller).scrollPaddingInlineEnd) || 0;
  const box = target.getBoundingClientRect();
  const view = scroller.getBoundingClientRect();
  if (sticky !== undefined) {
    const room = view.left + scroller.clientLeft + scroller.clientWidth - end - sticky.right;
    if (box.width > room) {
      // Already clear of the columns, it stays: asked again, Chromium nudges it a few pixels.
      const toStart = () => {
        if (target.getBoundingClientRect().left < sticky.right)
          target.scrollIntoView?.({ block: 'nearest', inline: 'start' });
      };
      toStart();
      // WebKit scrolls to the cell's end from a timer that can come after the next frame, which
      // puts its start under them: asked again in the one after.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (document.activeElement === target) toStart();
        }),
      );
      return;
    }
  }
  if ((sticky !== undefined && box.left < sticky.right) || box.right > view.right - end) {
    target.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }
}

/**
 * The scroll box of a wide table and its cue (direction.md 67.2 "Scroll cue", "Three tables, one
 * look"): an edge mark at each side with hidden columns, at the box's end and beside the sticky
 * columns. Drawn over the box, as the cells are opaque. A component of its own, so that a scroll
 * does not render the rows.
 *
 * [sticky] finds the head of the last sticky column, and [line] is the width of an end line drawn
 * outside its cell. The shade starts there, and so does the room a focused cell is scrolled into.
 */
export function TableScroll({
  className,
  labelledBy,
  label,
  sticky,
  line = 0,
  children,
}: {
  className: string;
  labelledBy?: string;
  label?: string;
  sticky: string;
  line?: number;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [cue, setCue] = useState({ start: false, end: false, edge: 0, bar: 0 });

  useLayoutEffect(() => {
    const element = box.current;
    const head = element?.querySelector(sticky);
    if (!element || !head) return;
    const measure = () => {
      const next = {
        ...scrollCue(element.scrollLeft, element.clientWidth, element.scrollWidth),
        edge: head.getBoundingClientRect().right - element.getBoundingClientRect().left + line,
        // The scroll bar under the table, where it takes room.
        bar: element.offsetHeight - 2 * element.clientTop - element.clientHeight,
      };
      setCue((now) =>
        now.start === next.start &&
        now.end === next.end &&
        now.edge === next.edge &&
        now.bar === next.bar
          ? now
          : next,
      );
    };
    measure();
    element.addEventListener('scroll', measure, { passive: true });
    // The box with the window and an opened fold, the table and its names with the rows listed.
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    for (const each of [element, element.firstElementChild, head])
      if (each) observer?.observe(each);
    return () => {
      element.removeEventListener('scroll', measure);
      observer?.disconnect();
    };
  }, [sticky, line]);

  return (
    <div
      className={['table-cue', cue.start && 'has-start', cue.end && 'has-end']
        .filter(Boolean)
        .join(' ')}
      style={{ '--edge': `${cue.edge}px`, '--bar': `${cue.bar}px` } as CSSProperties}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: a scroll box for the wide table */}
      <div
        ref={box}
        className={className}
        role="group"
        aria-labelledby={labelledBy}
        aria-label={label}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the keyboard's way to scroll the table
        tabIndex={0}
        onFocus={(event) => keepClear(event.currentTarget, event.target)}
      >
        {children}
      </div>
    </div>
  );
}
