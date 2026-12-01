/**
 * The items of the left sidebar (docs/design/direction.md 5.1a), which the narrow header menu
 * lists too. Only screens that exist have an item; a screen that comes later adds its entry here
 * (step 11b's "미래시", step 12's "통계").
 */
export type SiteNavItem = {
  /** The screen's path, compared with the router's tidied path to mark the current item. */
  href: string;
  label: string;
  /** Needs a login, so a visitor does not see it. */
  membersOnly?: boolean;
};

export type SiteNavGroup = {
  id: string;
  label: string;
  /** The 20px line drawing of the editor's narrow rail: path data in a 20×20 box, drawn by us. */
  icon: string;
  items: readonly SiteNavItem[];
};

export const SITE_NAV: readonly SiteNavGroup[] = [
  {
    id: 'tactics',
    label: '택틱',
    // Two cards of a tactic, one after the other.
    icon: 'M4 3h12v5H4z M4 12h12v5H4z M10 8v4',
    items: [
      { href: '/tactics', label: '택틱 목록' },
      { href: '/tactics/new', label: '새 택틱', membersOnly: true },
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
