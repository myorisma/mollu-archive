import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { scrollCue } from '../../myStudents';
import { keepClear } from '../editor/GrowthTable';

/**
 * The 표 view's scroll box and its cue (direction.md 67.2 "Scroll cue"): an edge mark at each side
 * with hidden columns, at the box's end and beside the sticky names. Drawn over the box, as the cells
 * are opaque. A component of its own, so that a scroll does not render the rows.
 */
export function TableScroll({ labelledBy, children }: { labelledBy: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [cue, setCue] = useState({ start: false, end: false, names: 0, bar: 0 });

  useLayoutEffect(() => {
    const element = box.current;
    const names = element?.querySelector<HTMLElement>('thead .growth-who');
    if (!element || !names) return;
    const measure = () => {
      const next = {
        ...scrollCue(element.scrollLeft, element.clientWidth, element.scrollWidth),
        names: names.getBoundingClientRect().width,
        // The scroll bar under the table, where it takes room.
        bar: element.offsetHeight - 2 * element.clientTop - element.clientHeight,
      };
      setCue((now) =>
        now.start === next.start &&
        now.end === next.end &&
        now.names === next.names &&
        now.bar === next.bar
          ? now
          : next,
      );
    };
    measure();
    element.addEventListener('scroll', measure, { passive: true });
    // The box with the window, the table and its names with the rows listed.
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    for (const each of [element, element.firstElementChild, names])
      if (each) observer?.observe(each);
    return () => {
      element.removeEventListener('scroll', measure);
      observer?.disconnect();
    };
  }, []);

  return (
    <div
      className={['mys-table-cue', cue.start && 'has-start', cue.end && 'has-end']
        .filter(Boolean)
        .join(' ')}
      style={{ '--names': `${cue.names}px`, '--bar': `${cue.bar}px` } as CSSProperties}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: a scroll box for the wide table */}
      <div
        ref={box}
        className="growth-scroll mys-table-scroll"
        role="group"
        aria-labelledby={labelledBy}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the keyboard's way to scroll the table
        tabIndex={0}
        onFocus={(event) => keepClear(event.currentTarget, event.target)}
      >
        {children}
      </div>
    </div>
  );
}
