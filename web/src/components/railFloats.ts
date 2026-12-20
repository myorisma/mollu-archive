import { type RefObject, useEffect, useLayoutEffect } from 'react';
import { scrollRowIntoBox } from '../scrollRow';

/*
 * What stands beside the collapsed rail (direction.md 31.2 "Short windows"). The rail scrolls when
 * its icons are taller than the window, and a scroll box clips what hangs out of it, so the flyouts
 * and the icons' name labels are `position: fixed` and take their height from here.
 */

/** The flyouts: they stand outside the rail's scroll. */
const FLYOUTS = '.frame-nav-head + ul, .frame-flyout';

/** The room a flyout keeps from the window's top and bottom (px). */
const EDGE = 8;

/**
 * Keeps the open flyout of [owner] level with its icon's top, moved up as far as it must to end
 * inside the window; its styles cap a taller one. Followed as the window or its content resizes.
 * Returns the way to stop.
 */
export function placeFlyout(owner: HTMLElement): () => void {
  const icon = owner.querySelector<HTMLElement>(':scope > button');
  const panel = owner.querySelector<HTMLElement>(':scope > :is(ul, .frame-flyout)');
  if (!icon || !panel) return () => {};
  const place = () => {
    const lowest = window.innerHeight - EDGE - panel.offsetHeight;
    const top = Math.max(EDGE, Math.min(icon.getBoundingClientRect().top, lowest));
    panel.style.top = `${top}px`;
  };
  place();
  window.addEventListener('resize', place);
  // A failed logout adds its band to the open account flyout.
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null;
  observer?.observe(panel);
  return () => {
    window.removeEventListener('resize', place);
    observer?.disconnect();
    panel.style.removeProperty('top');
  };
}

/** Calls [onScroll] when [box] is scrolled away from where it is now; returns the way to stop. */
export function onScrollAway(box: HTMLElement, onScroll: () => void): () => void {
  // The event of a scroll made before now may still be to come: the place decides.
  const from = box.scrollTop;
  const listener = () => {
    if (box.scrollTop !== from) onScroll();
  };
  box.addEventListener('scroll', listener, { passive: true });
  return () => box.removeEventListener('scroll', listener);
}

/**
 * The icons' name labels while [rail]: an icon the pointer or the focus comes to is marked
 * `data-tip` with its middle in `--tip-top`, and styles show its label while it is hovered or has the
 * keyboard's focus. They go when the rail scrolls. An icon the keyboard comes to is scrolled in whole
 * first: Firefox leaves one that is partly in view as it is. Another [layout] of the icons, or a
 * resize, places the labels again.
 */
export function useRailLabels(
  side: RefObject<HTMLElement | null>,
  rail: boolean,
  layout: string,
): void {
  // biome-ignore lint/correctness/useExhaustiveDependencies: layout: the icons stand elsewhere
  useEffect(() => {
    const box = side.current;
    if (!box || !rail) return;
    let shownAt = box.scrollTop;
    const controlOf = (target: EventTarget | null) =>
      (target as Element | null)?.closest<HTMLElement>('a, button') ?? null;
    const inView = (control: HTMLElement) => {
      const edges = box.getBoundingClientRect();
      const { top, bottom } = control.getBoundingClientRect();
      // WebKit drops the fraction of a scroll, so an icon may stop up to 1px short.
      return top >= edges.top - 1 && bottom <= edges.bottom + 1;
    };
    const hide = () => {
      for (const control of box.querySelectorAll<HTMLElement>('[data-tip]')) {
        delete control.dataset.tip;
        control.style.removeProperty('--tip-top');
      }
    };
    const show = (control: HTMLElement) => {
      // Scrolled, with the event still to come.
      if (box.scrollTop !== shownAt) hide();
      const { top, height } = control.getBoundingClientRect();
      control.style.setProperty('--tip-top', `${top + height / 2}px`);
      control.dataset.tip = '';
      shownAt = box.scrollTop;
    };
    const onPointerOver = (event: PointerEvent) => {
      const control = controlOf(event.target);
      if (control) show(control);
    };
    const onFocusIn = (event: FocusEvent) => {
      const control = controlOf(event.target);
      if (!control || control.closest(FLYOUTS)) return;
      // Not under a mouse press, whose click would miss the icon. Not for the focus that the rail's
      // scroll gives back from a flyout to its own icon: the person's scroll stays.
      const owner = (event.relatedTarget as Element | null)?.closest('[data-flyout]');
      const scrolledAway = owner?.contains(control) && box.scrollTop !== shownAt;
      if (control.matches(':focus-visible') && !scrolledAway) scrollRowIntoBox(box, control);
      if (inView(control)) show(control);
    };
    const onScroll = () => {
      if (box.scrollTop !== shownAt) hide();
    };
    const placeAgain = () => {
      // The focused icon had its label, so it was in view: a lower window may have cut it off.
      const seen = box.querySelector<HTMLElement>('[data-tip]:focus-visible');
      hide();
      if (seen && !seen.closest(FLYOUTS)) scrollRowIntoBox(box, seen);
      for (const control of box.querySelectorAll<HTMLElement>(
        ':is(a, button):is(:hover, :focus-visible)',
      ))
        if (inView(control)) show(control);
    };
    // The button that collapsed the sidebar has the focus, or the pointer, already.
    placeAgain();
    box.addEventListener('pointerover', onPointerOver);
    box.addEventListener('focusin', onFocusIn);
    box.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', placeAgain);
    return () => {
      box.removeEventListener('pointerover', onPointerOver);
      box.removeEventListener('focusin', onFocusIn);
      box.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', placeAgain);
      hide();
    };
  }, [side, rail, layout]);
}

/**
 * Brings the current page's icon, its own or its group's, into view when the [rail] is first drawn,
 * on another page, and on another [layout] of the icons (the account's answer adds groups). Then the
 * focused one, such as the button that collapsed the sidebar, which wins where both do not fit.
 */
export function useRailCurrentInView(
  side: RefObject<HTMLElement | null>,
  rail: boolean,
  path: string,
  layout: string,
): void {
  // biome-ignore lint/correctness/useExhaustiveDependencies: path, layout: another icon or place
  useLayoutEffect(() => {
    const box = side.current;
    if (!rail || !box) return;
    const icon = box.querySelector(
      '[data-current] > .frame-nav-head, :is([data-group="top"], .frame-inquiry) [aria-current="page"]',
    );
    if (icon) scrollRowIntoBox(box, icon);
    const focused = document.activeElement;
    if (focused && box.contains(focused) && !focused.closest(FLYOUTS))
      scrollRowIntoBox(box, focused);
  }, [side, rail, path, layout]);
}
