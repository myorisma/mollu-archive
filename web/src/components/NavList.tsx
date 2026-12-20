import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { scrollCue } from '../myStudents';

/** The room kept clear at each edge for the cue: `scroll-padding-block` of `.frame-nav-list`. */
const CLEAR_REM = 1;

/**
 * The named groups of the menu, the one part of the open sidebar that scrolls (direction.md 31.1
 * "More below, more above"): a cue at each edge with hidden rows, and the current page's row
 * brought into view when the list is first drawn, on another page, when that row first appears,
 * and when the open sidebar comes back; at no other time, so the person's own scroll stays. Not
 * [scrolls] (the rail, the drawer): neither. A component of its own, so that a scroll does not
 * render the rows.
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

  // biome-ignore lint/correctness/useExhaustiveDependencies: path: another page, another row
  useLayoutEffect(() => {
    const list = box.current;
    const row = list?.querySelector('[aria-current="page"]');
    if (!scrolls || !hasCurrent || !list || !row) return;
    // The list alone, by the least: scrollIntoView would also move what is around it.
    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const edges = list.getBoundingClientRect();
    const { top, bottom } = row.getBoundingClientRect();
    const above = top - (edges.top + CLEAR_REM * rem);
    const below = bottom - (edges.bottom - CLEAR_REM * rem);
    if (above < 0) list.scrollTop += above;
    else if (below > 0) list.scrollTop += below;
  }, [scrolls, path, hasCurrent]);

  // After every render too: a fold or the account's answer changes the rows, not the box.
  useLayoutEffect(() => {
    const list = box.current;
    if (!list) return;
    const measure = () => {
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
