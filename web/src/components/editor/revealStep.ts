/**
 * Brings the top of a step into view when it is not on the screen: inside the steps box when the
 * box scrolls on its own (direction.md 29.8), else in the page under the sticky bar.
 */
export function revealStep(step: HTMLElement) {
  const scroller = step.closest<HTMLElement>('.steps-scroll');
  const own = scroller !== null && scroller.scrollHeight > scroller.clientHeight + 1;
  const view = own ? scroller.getBoundingClientRect() : { top: 0, bottom: window.innerHeight };
  const { top } = step.getBoundingClientRect();
  const margin = Number.parseFloat(getComputedStyle(step).scrollMarginTop) || 0;
  if (top < view.top + margin || top > view.bottom - 48) step.scrollIntoView?.({ block: 'start' });
}
