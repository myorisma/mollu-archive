import { useEffect, useId, useRef, useState } from 'react';
import type { SiteNavGroup } from '../siteNav';

type Props = {
  className: string;
  /** From siteNavFor: with none, nothing is drawn, not an empty navigation. */
  groups: SiteNavGroup[];
  /** The screen's path (navigation.ts `tidyPath`): its item is the current page. */
  path: string;
  /**
   * The editor's sidebar: each group also gets a button, which styles.css shows between 64rem and
   * 80rem in place of the group's label, with the items in a panel beside it. At other widths the
   * button is not shown and the items are listed as on every screen.
   */
  rail?: boolean;
};

/**
 * `<nav aria-label="사이트">` (docs/design/direction.md 5.1a): the groups as labelled lists. It is
 * drawn twice on a page, as the sidebar and inside the header menu, and styles.css shows one of
 * the two by the width, so an item is never read twice.
 */
export function SiteNav({ className, groups, path, rail = false }: Props) {
  const id = useId();
  // The group whose panel is open in the rail.
  const [openId, setOpenId] = useState<string | null>(null);
  const openRef = useRef<HTMLDivElement>(null);

  // Esc closes the panel and gives the focus back to its button. A press outside the group closes
  // it too, another group's button included, whose own click then opens that one. So does the
  // focus moving out of the group (Tab): an open panel must not cover what has it.
  useEffect(() => {
    const group = openRef.current;
    if (openId === null || !group) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      group.querySelector('button')?.focus();
      setOpenId(null);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!group.contains(event.target as Node)) setOpenId(null);
    };
    // With no new target (a press on nothing that takes focus) the pointer handler decides.
    const onFocusOut = (event: FocusEvent) => {
      const next = event.relatedTarget as Node | null;
      if (next && !group.contains(next)) setOpenId(null);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown, true);
    group.addEventListener('focusout', onFocusOut);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown, true);
      group.removeEventListener('focusout', onFocusOut);
    };
  }, [openId]);

  if (groups.length === 0) return null;

  return (
    <nav className={`site-nav ${className}`} aria-label="사이트">
      {groups.map((group) => {
        const open = openId === group.id;
        const labelId = `${id}${group.id}-label`;
        const listId = `${id}${group.id}-list`;
        return (
          <div
            key={group.id}
            ref={open ? openRef : undefined}
            className="site-nav-group"
            data-open={open || undefined}
          >
            {rail && (
              <button
                type="button"
                className="rail-button"
                aria-expanded={open}
                aria-controls={listId}
                onClick={() => setOpenId(open ? null : group.id)}
              >
                <svg
                  viewBox="0 0 20 20"
                  width="20"
                  height="20"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path
                    d={group.icon}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span>{group.label}</span>
              </button>
            )}
            <p id={labelId} className="site-nav-label">
              {group.label}
            </p>
            <ul id={listId} aria-labelledby={labelId}>
              {group.items.map((item) => (
                <li key={item.href}>
                  <a href={item.href} aria-current={path === item.href ? 'page' : undefined}>
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}
