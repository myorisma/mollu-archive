import { type RefObject, useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router';

/**
 * A screen reached by a link inside the app (the router's PUSH: a menu item, a card) takes the
 * focus to its h1, which carries `tabIndex={-1}`: the top of the new screen, where a page load
 * would have started reading. An opened address, back and forward, and a replaced entry (a guard's
 * redirect, a dropped flag) leave the focus where the browser put it.
 *
 * Only a new path counts: a move on the same screen (a search, a pager) is the screen's own
 * business. A new path counts even when the router keeps the component, as it does between two
 * 준비 중 pages. [keepScroll]: a page that puts its scroll place back focuses without scrolling.
 */
export function useArrivalFocus(heading: RefObject<HTMLElement | null>, keepScroll = false): void {
  const { pathname } = useLocation();
  const navigationType = useNavigationType();
  // [pathname] alone: the type of a later move on the same path must not bring the focus back.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    if (navigationType === 'PUSH') heading.current?.focus({ preventScroll: keepScroll });
  }, [pathname]);
}

/**
 * A detail reached by a link inside the app takes the focus to its h1, as [useArrivalFocus] does,
 * once the h1 is drawn ([drawn]): it waits for the page's data.
 */
export function useArrivalFocusOnData(heading: RefObject<HTMLElement | null>, drawn: boolean) {
  const pushed = useRef(useNavigationType() === 'PUSH');
  useEffect(() => {
    if (!drawn || !pushed.current) return;
    pushed.current = false;
    heading.current?.focus();
  }, [drawn, heading]);
}
