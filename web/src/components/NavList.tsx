import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { scrollCue } from '../myStudents';
import { scrollRowIntoBox } from '../scrollRow';

/** The room kept clear at each edge for the cue: `scroll-padding-block` of `.frame-nav-list`. */
const CLEAR_REM = 1;

const CURRENT = '[aria-current="page"]';

/** Where [list] got shorter than [before] and its current row was whole in view: still in view. */
function keepRow(list: Element, before: number): void {
  const row = list.querySelector(CURRENT);
  if (!row || list.clientHeight >= before) return;
  const edge = list.getBoundingClientRect().top;
  const { top, bottom } = row.getBoundingClientRect();
  if (top >= edge - 0.5 && bottom <= edge + before + 0.5) scrollRowIntoBox(list, row, CLEAR_REM);
}

/**
 * The named groups of the menu, the one part of the open sidebar that scrolls (direction.md 31.1
 * "More below, more above"): a cue at each edge with hidden rows, and the current page's row
 * brought into view when the list is first drawn, on another page, when that row first appears,
 * when the open sidebar comes back, and when the list gets shorter and would hide it; at no other
 * time, so the person's own scroll stays. Not [scrolls] (the rail, the drawer): neither. A component
 * of its own, so that a scroll does not render the rows.
 */
export function NavList({
  scrolls,
  path,
  hasCurrent,
  children,
}: {
  scrolls: boolean;
  path: string;
  /** Whether the current page's row is in the list. */
  hasCurrent: boolean;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [cue, setCue] = useState({ start: false, end: false });
  // The list's height as last measured, 0 while it does not scroll by itself.
  const height = useRef(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: path: another page, another row
  useLayoutEffect(() => {
    const list = box.current;
    const row = list?.querySelector(CURRENT);
    if (scrolls && hasCurrent && list && row) scrollRowIntoBox(list, row, CLEAR_REM);
  }, [scrolls, path, hasCurrent]);

  // After every render too: a fold or the account's answer changes the rows, not the box.
  useLayoutEffect(() => {
    const list = box.current;
    if (!list) return;
    const measure = () => {
      if (scrolls) keepRow(list, height.current);
      height.current = scrolls ? list.clientHeight : 0;
      const next = scrolls
        ? scrollCue(list.scrollTop, list.clientHeight, list.scrollHeight)
        : { start: false, end: false };
      setCue((now) => (now.start === next.start && now.end === next.end ? now : next));
    };
    measure();
    if (!scrolls) return;
    list.addEventListener('scroll', measure, { passive: true });
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(list);
    return () => {
      list.removeEventListener('scroll', measure);
      observer?.disconnect();
    };
  });

  return (
    <div
      className={['frame-nav-scroll', cue.start && 'has-start', cue.end && 'has-end']
        .filter(Boolean)
        .join(' ')}
    >
      <div ref={box} className="frame-nav-list">
        {children}
      </div>
    </div>
  );
}
