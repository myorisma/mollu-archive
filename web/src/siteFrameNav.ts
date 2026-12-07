import { reaches, SITE_NAV, type SiteNavGroup, type SiteNavItem, type Viewer } from './siteNav';

/*
 * The menu of the new site frame, 3안 (docs/design/direction.md 31.1 "Menu groups"; spec 7): the
 * same items at the same addresses as siteNav.ts, regrouped. Only the new frame reads it; the old
 * frame keeps SITE_NAV's order. The items are SITE_NAV's own objects (found by address), so a
 * 준비 중 line and the routes of App.tsx stay one list. When the old frame goes (direction.md 31.5),
 * this becomes the menu and SITE_NAV keeps only the routes' list.
 */

export type FrameNavGroupId = 'top' | 'raids' | 'story' | 'office' | 'admin';

export type FrameNavGroup = {
  id: FrameNavGroupId;
  /** The group's name; the four top items have none. */
  label?: string;
  /** The group's 20px line drawing, path data in a 20×20 box (the rail's icon, 31.2). */
  icon?: string;
  audience: SiteNavGroup['audience'];
  items: readonly SiteNavItem[];
};

/** "시즌·보스 정보": the item at /raids, called "총력전·대결전" until 2026-12-07 (31.1). */
export const RAIDS_ITEM_LABEL = '시즌·보스 정보';

function item(href: string): SiteNavItem {
  for (const group of SITE_NAV) {
    const found = group.items.find((candidate) => candidate.href === href);
    if (found) return found;
  }
  throw new Error(`siteNav.ts has no item at ${href}`);
}

function groupOf(id: 'office' | 'admin'): SiteNavGroup {
  const found = SITE_NAV.find((group) => group.id === id);
  if (!found) throw new Error(`siteNav.ts has no group ${id}`);
  return found;
}

const office = groupOf('office');
// The item at /raids, renamed; its drawing is now its group's.
const { icon: raidsIcon, ...raidsItem } = item('/raids');
const admin = groupOf('admin');

export const FRAME_NAV: readonly FrameNavGroup[] = [
  {
    id: 'top',
    audience: 'everyone',
    items: [item('/'), item('/future'), item('/students'), item('/coupons')],
  },
  {
    id: 'raids',
    label: '총력전·대결전',
    // A shield with a line across (the /raids item's drawing).
    icon: raidsIcon,
    audience: 'everyone',
    items: [{ ...raidsItem, label: frameItemLabel(raidsItem) }, item('/tactics')],
  },
  {
    id: 'story',
    label: '스토리',
    // An open book (the main story's drawing).
    icon: item('/stories/main').icon,
    audience: 'everyone',
    items: [item('/stories/main'), item('/stories/events')],
  },
  { id: 'office', label: office.label, icon: office.icon, audience: 'member', items: office.items },
  { id: 'admin', label: admin.label, icon: admin.icon, audience: 'admin', items: admin.items },
];

/**
 * The groups [viewer] sees in the new frame: 나의 집무실 for members only (a guest's 로그인 is in
 * the sidebar's foot, 31.1) and 관리 for admins. While the account loads, the groups for everyone.
 */
export function frameNavFor(
  viewer: Viewer,
  groups: readonly FrameNavGroup[] = FRAME_NAV,
): FrameNavGroup[] {
  return groups.filter((group) => reaches(viewer, group.audience));
}

/** An item's name in the new frame: the /raids item is "시즌·보스 정보" there (its 준비 중 h1 too). */
export function frameItemLabel(entry: SiteNavItem): string {
  return entry.href === '/raids' ? RAIDS_ITEM_LABEL : entry.label;
}

/**
 * The menu's look (direction.md 31.4 "A stays a switch"): true draws C, the four top items as
 * leaned 2×2 tiles; false draws A, the same items as rows. It is the site's look, not a
 * preference: nobody using the site switches it.
 */
export const NAV_TILES = true;

/**
 * The attributes of a navigation root of the new frame (the sidebar, later its rail, and the
 * narrow menu): the fixed class `panel` draws the panel ground, the rows' cut plates and the foot
 * strip (look A); `data-nav="tiles"` adds the tiles (look C). A is the same markup without it.
 */
export function navRootProps(tiles: boolean = NAV_TILES): {
  className: string;
  'data-nav'?: 'tiles';
} {
  return tiles ? { className: 'panel', 'data-nav': 'tiles' } : { className: 'panel' };
}
