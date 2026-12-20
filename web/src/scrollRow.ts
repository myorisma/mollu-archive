/**
 * Scrolls [box] alone, by the least that shows [row] whole and [clearRem] inside its edges, with no
 * animation. (`scrollIntoView` would also move what is around the box.)
 */
export function scrollRowIntoBox(box: Element, row: Element, clearRem = 0): void {
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const edges = box.getBoundingClientRect();
  const { top, bottom } = row.getBoundingClientRect();
  const above = top - (edges.top + clearRem * rem);
  const below = bottom - (edges.bottom - clearRem * rem);
  if (above < 0) box.scrollTop += above;
  else if (below > 0) box.scrollTop += below;
}
