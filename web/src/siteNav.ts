/**
 * The site's screens in the menu (docs/design/direction.md 5.1a; spec 7): the eight top-level
 * items, then 나의 집무실 for members, then 관리 for admins. The menu shows them regrouped
 * (siteFrameNav.ts, direction.md 31.1); here they are one list with the routes of App.tsx. Every
 * item is in now; one whose screen is not built opens the 준비 중 page at its own address.
 */
export type SiteNavItem = {
  /** The screen's path, compared with the router's tidied path to mark the current item. */
  href: string;
  label: string;
  /** Other paths that mark this item as the current page (the list's 작성 goes to /tactics/new). */
  alsoCurrentOn?: readonly string[];
  /** Every path under this one marks this item too (`/raids/{key}` for 보스 정보, direction.md 88.12). */
  currentBelow?: string;
  /**
   * The item's 20px line drawing (the menu's tiles and rows, and the rail's icons): path data
   * in a 20×20 box, drawn by us. Items of a named group have none.
   */
  icon?: string;
  /**
   * The screen is the 준비 중 page: `true` for its default line, or the item's own line (spec 7:
   * 총력전·대결전). An item with a built screen has none.
   */
  comingSoon?: string | true;
  /**
   * The screen is built but in beta: the menu shows a Beta tag after the name (direction.md 86.3).
   * The PR that builds an item's screen sets it; read as "{name}, beta".
   */
  beta?: true;
};

/** Who sees a group: everyone, members (admins too), or admins only. */
export type Audience = 'everyone' | 'member' | 'admin';

export type SiteNavGroup = {
  id: 'top' | 'office' | 'admin';
  /** The group's name; the top-level items have none. */
  label?: string;
  /** The group's 20px line drawing, as an item's icon. */
  icon?: string;
  audience: Audience;
  items: readonly SiteNavItem[];
};

/** The 준비 중 page's default line (direction.md 5.1a, AI proposal). */
export const COMING_SOON_LINE = '이 화면은 준비 중입니다.';

export const SITE_NAV: readonly SiteNavGroup[] = [
  {
    id: 'top',
    audience: 'everyone',
    items: [
      {
        href: '/',
        label: '홈',
        // A house.
        icon: 'M3 9.5L10 3.5l7 6 M5 8v8.5h10V8 M8.5 16.5v-4h3v4',
      },
      {
        href: '/future',
        label: '미래시',
        // A calendar page.
        icon: 'M3.5 5h13v11.5h-13z M3.5 8.5h13 M7 3v4 M13 3v4 M7 12h2 M11 12h2',
      },
      {
        // 모집 추천 (direction.md 106.1): right after 미래시.
        href: '/pickups',
        label: '모집 추천',
        // A five-point star.
        icon: 'M10 2.5l2.3 4.7 5.2.8-3.75 3.65.9 5.15L10 14.35 5.35 16.8l.9-5.15L2.5 8l5.2-.8z',
      },
      {
        href: '/raids',
        // Called "총력전·대결전" until 2026-12-07, now its group's name (31.1); 시즌·보스 정보
        // until 2026-12-26, when 보스 정보 got its own item (88.12).
        label: '시즌 정보',
        // A shield with a line across.
        icon: 'M10 2.5l6 2.5v4.5c0 4-2.6 6.6-6 8-3.4-1.4-6-4-6-8V5z M4.5 9.5h11',
        // Built in beta (direction.md 86.3, 88).
        beta: true,
      },
      {
        href: '/bosses',
        label: '보스 정보',
        // A head with two horns.
        icon: 'M5 3.5l2.2 4.3 M15 3.5l-2.2 4.3 M10 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z M8 11.5v1 M12 11.5v1',
        // Every boss page /raids/{key} (direction.md 88.12).
        currentBelow: '/raids',
        beta: true,
      },
      {
        // 보스 통계, Japan's ranking data (direction.md 88.17), after 보스 정보 and before 택틱.
        href: '/stats',
        label: '보스 통계',
        // A magnifier over three bars.
        icon: 'M3.5 16.5v-4 M7 16.5v-7 M10.5 16.5v-5 M13.5 9.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M15.7 8.2l2.3 2.3',
        beta: true,
      },
      {
        href: '/tactics',
        label: '택틱',
        alsoCurrentOn: ['/tactics/new'],
        // Two cards of a tactic, one after the other.
        icon: 'M4 3h12v5H4z M4 12h12v5H4z M10 8v4',
      },
      {
        href: '/students',
        label: '학생부',
        // An ID card with a face.
        icon: 'M2.5 4.5h15v11h-15z M7 10a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6z M4.5 13c.5-1.4 1.4-2 2.5-2s2 .6 2.5 2 M11.5 8h4 M11.5 11h3',
      },
      {
        href: '/stories/main',
        label: '메인 스토리',
        // An open book.
        icon: 'M10 5.5C8 4 5.5 3.8 3 4.3v11c2.5-.5 5-.3 7 1.2 2-1.5 4.5-1.7 7-1.2v-11c-2.5-.5-5-.3-7 1.2z M10 5.5v11',
        // Open in beta once every past chapter is entered (plan 2026-12-28 6.1); this also shows
        // the home's and the event pages' links to it (mainStory.ts).
        beta: true,
      },
      {
        href: '/stories/events',
        label: '이벤트 스토리',
        // A flag.
        icon: 'M5 17.5V3 M5 3.5h10l-2.5 3.5L15 10.5H5',
        beta: true,
      },
      {
        href: '/coupons',
        label: '쿠폰',
        // A ticket with a notch.
        icon: 'M2.5 6h15v2.5a1.5 1.5 0 0 0 0 3V14h-15v-2.5a1.5 1.5 0 0 0 0-3z M12.5 6v8',
        // Built in the beta batch (direction.md 86.3, 89).
        beta: true,
      },
    ],
  },
  {
    id: 'office',
    label: '나의 집무실',
    // A room with a window and a door.
    icon: 'M3 17h14 M5 17V3h10v14 M8.5 17v-5h3v5 M8 7h4',
    audience: 'member',
    items: [
      { href: '/me/tactics', label: '내 택틱' },
      { href: '/me/students', label: '내 학생' },
      { href: '/me/recruitment', label: '내 모집 기록' },
      { href: '/me/raids', label: '내 총·대결전 기록', comingSoon: true },
      { href: '/me', label: '내 정보' },
    ],
  },
  {
    id: 'admin',
    label: '관리',
    // A gear.
    icon: 'M10 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z M10 2.5v2.2 M10 15.3v2.2 M2.5 10h2.2 M15.3 10h2.2 M4.7 4.7l1.6 1.6 M13.7 13.7l1.6 1.6 M4.7 15.3l1.6-1.6 M13.7 6.3l1.6-1.6',
    audience: 'admin',
    items: [
      { href: '/admin/base-data', label: '기초 데이터', comingSoon: true },
      { href: '/admin/schedule', label: '확정 일정' },
      { href: '/admin/card-pictures', label: '그림 지우기' },
      { href: '/admin/gimmicks', label: '기믹 목록', comingSoon: true },
      { href: '/admin/gimmick-proposals', label: '기믹 제안', comingSoon: true },
      { href: '/admin/inquiries', label: '문의' },
      { href: '/admin/reports', label: '지난 신고' },
      { href: '/admin/settings', label: '설정' },
    ],
  },
];

/** The door with an arrow going in: the guest's 로그인 in the rail (31.2). */
export const LOGIN_ICON = 'M11 3h5v14h-5 M3 10h9 M9 7l3 3-3 3';

/** Whether the item is the screen at `path` (the router's tidied path). */
export function isCurrentItem(item: SiteNavItem, path: string): boolean {
  return (
    path === item.href ||
    (item.alsoCurrentOn?.includes(path) ?? false) ||
    (item.currentBelow !== undefined && path.startsWith(`${item.currentBelow}/`))
  );
}

/**
 * Who is looking, as the menu sees it: a guest (also after a failed GET /api/v1/me), a member, an
 * admin, or still unknown while the account loads.
 */
export type Viewer = 'loading' | 'guest' | 'member' | 'admin';

/** Whether [viewer] may see a group or a page meant for [audience]. */
export function reaches(viewer: Viewer, audience: Audience): boolean {
  if (audience === 'everyone') return true;
  if (audience === 'member') return viewer === 'member' || viewer === 'admin';
  return viewer === 'admin';
}

/** A 준비 중 screen: its item, who may open it, and its line (App.tsx routes them). */
export type ComingSoon = { item: SiteNavItem; audience: Audience; line: string };

export function comingSoonScreens(groups: readonly SiteNavGroup[] = SITE_NAV): ComingSoon[] {
  return groups.flatMap((group) =>
    group.items.flatMap((item) =>
      item.comingSoon
        ? [
            {
              item,
              audience: group.audience,
              line: item.comingSoon === true ? COMING_SOON_LINE : item.comingSoon,
            },
          ]
        : [],
    ),
  );
}

/** `/tactics/{publicId}/edit`, a tactic's editor (navRail.ts). Case sensitive, as the routes are. */
export function isEditorPath(path: string): boolean {
  return /^\/tactics\/[^/]+\/edit$/.test(path);
}
