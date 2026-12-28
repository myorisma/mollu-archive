import type { ReactNode } from 'react';
import { Link } from 'react-router';

/** The list entry a page was opened from: its address's search and its key, for the scroll place. */
export type ListEntry = { key: string; search: string };

/**
 * "‹ {list}" (direction.md 68.17, 5.10c): the quiet text action at the top of a detail. Always a
 * link to the list at [path], never a step back in history; opened from the list ([entry]), with
 * that entry's filters and scroll place (useScrollPlace's `scrollOf`).
 */
export function BackLink({
  path,
  entry,
  children,
}: {
  path: string;
  entry: ListEntry | null;
  children: ReactNode;
}) {
  return (
    <Link
      className="text-action back-link"
      to={`${path}${entry?.search ?? ''}`}
      state={entry && { scrollOf: entry.key }}
    >
      <span aria-hidden="true">‹ </span>
      {children}
    </Link>
  );
}
