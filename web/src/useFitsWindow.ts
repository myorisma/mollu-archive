import { useLayoutEffect, useRef, useState } from 'react';

/** The gap above a sticky part (68.10, 88.3). */
export const STICKY_TOP = 16;

/**
 * Whether [node]'s content fits the window below the sticky gap, so a page may stick it; while it
 * does not, it scrolls with the page (user 2026-12-22; 68.10, 88.3). The content is measured, not
 * the box (`scrollHeight`): a sticky part with a fixed height keeps its box when its content grows.
 * Followed as the window, the box or any of its children resize, and when its children change.
 * [onCheck] runs on each measure first, for a page that sizes something by the room left.
 */
export function useFitsWindow(
  node: HTMLElement | null,
  active: boolean,
  onCheck?: (node: HTMLElement) => void,
): boolean {
  const [fits, setFits] = useState(false);
  const check = useRef(onCheck);
  check.current = onCheck;
  useLayoutEffect(() => {
    if (!active || !node || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      check.current?.(node);
      setFits(node.scrollHeight + STICKY_TOP * 2 <= window.innerHeight);
    };
    const resizes = new ResizeObserver(measure);
    const follow = () => {
      resizes.disconnect();
      resizes.observe(node);
      for (const child of node.children) resizes.observe(child);
    };
    // A child swapped in (another student, another boss) is followed too.
    const mutations = new MutationObserver(() => {
      follow();
      measure();
    });
    measure();
    follow();
    mutations.observe(node, { childList: true });
    window.addEventListener('resize', measure);
    return () => {
      resizes.disconnect();
      mutations.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [node, active]);
  return fits;
}
