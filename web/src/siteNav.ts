/**
 * The items of the left sidebar (docs/design/direction.md 5.1a), which the narrow header menu
 * lists too: the top-level items without a group name, then the 내 집무실 group. Only screens that
 * exist have an item; a screen that comes later adds its entry here (step 11b's "미래시", first of
 * the top-level items).
 */
export type SiteNavItem = {
  /** The screen's path, compared with the router's tidied path to mark the current item. */
  href: string;
  label: string;
  /** Needs a login, so a visitor does not see it. */
  membersOnly?: boolean;
  /** Other paths that mark this item as the current page (the list's 작성 goes to /tactics/new). */
  alsoCurrentOn?: readonly string[];
  /**
   * The 20px line drawing of a top-level item in the editor's narrow rail, where the item is a
   * link of its own: path data in a 20×20 box, drawn by us. Items of a named group have none.
   */
  icon?: string;
};

export type SiteNavGroup = {
  id: string;
  /** The group's name; the top-level items have none, and no rail button. */
  label?: string;
  /** The rail button's 20px line drawing, as an item's icon. */
  icon?: string;
  items: readonly SiteNavItem[];
};

export const SITE_NAV: readonly SiteNavGroup[] = [
  {
    id: 'top',
    items: [
      {
        href: '/raids',
        label: '총력전·대결전',
        // A shield with a line across.
        icon: 'M10 2.5l6 2.5v4.5c0 4-2.6 6.6-6 8-3.4-1.4-6-4-6-8V5z M4.5 9.5h11',
      },
      {
        href: '/tactics',
        label: '택틱',
        alsoCurrentOn: ['/tactics/new'],
        // Two cards of a tactic, one after the other.
        icon: 'M4 3h12v5H4z M4 12h12v5H4z M10 8v4',
      },
    ],
  },
  {
    id: 'office',
    label: '내 집무실',
    // A room with a window and a door.
    icon: 'M3 17h14 M5 17V3h10v14 M8.5 17v-5h3v5 M8 7h4',
    items: [
      { href: '/me/tactics', label: '내 택틱', membersOnly: true },
      { href: '/bookmarks', label: '북마크', membersOnly: true },
      { href: '/me', label: '내 정보', membersOnly: true },
    ],
  },
];

/** Whether the item is the screen at `path` (the router's tidied path). */
export function isCurrentItem(item: SiteNavItem, path: string): boolean {
  return path === item.href || (item.alsoCurrentOn?.includes(path) ?? false);
}

/**
 * What a member or anyone else sees: the items for them, and no group left empty. Anyone else is
 * a visitor, an account still loading and a failed GET /api/v1/me.
 */
export function siteNavFor(
  member: boolean,
  groups: readonly SiteNavGroup[] = SITE_NAV,
): SiteNavGroup[] {
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => member || !item.membersOnly),
    }))
    .filter((group) => group.items.length > 0);
}

/**
 * `/tactics/{publicId}/edit`, the one screen that folds the sidebar into a narrow rail between
 * 64rem and 80rem. Case sensitive, as the routes are (App.tsx).
 */
export function isEditorPath(path: string): boolean {
  return /^\/tactics\/[^/]+\/edit$/.test(path);
}
