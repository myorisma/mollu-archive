import { describe, expect, it } from 'vitest';
import {
  FRAME_NAV,
  type FrameNavGroup,
  frameItemLabel,
  frameNavFor,
  NAV_TILES,
  navRootProps,
} from './siteFrameNav';
import { comingSoonScreens, SITE_NAV } from './siteNav';

const shape = (groups: readonly FrameNavGroup[]) =>
  groups.map((group) => [group.label, group.items.map((item) => `${item.label} ${item.href}`)]);

// direction.md 31.1 "Menu groups".
const TOP = [undefined, ['홈 /', '미래시 /future', '학생부 /students', '쿠폰 /coupons']];
const RAIDS = ['총력전·대결전', ['시즌·보스 정보 /raids', '택틱 /tactics']];
const STORY = ['스토리', ['메인 스토리 /stories/main', '이벤트 스토리 /stories/events']];
const OFFICE = [
  '나의 집무실',
  [
    '내 택틱 /me/tactics',
    '내 학생 /me/students',
    '내 모집 기록 /me/recruitment',
    '내 총력전/대결전 기록 /me/raids',
    '내 정보 /me',
  ],
];
const ADMIN = [
  '관리',
  [
    '기초 데이터 /admin/base-data',
    '확정 일정 /admin/schedule',
    '기믹 목록 /admin/gimmicks',
    '기믹 제안 /admin/gimmick-proposals',
    '신고 /admin/reports',
    '설정 /admin/settings',
  ],
];

describe('FRAME_NAV', () => {
  it('regroups the menu as 31.1 says', () => {
    expect(shape(FRAME_NAV)).toEqual([TOP, RAIDS, STORY, OFFICE, ADMIN]);
  });

  it('keeps every address of the old menu, each once', () => {
    const hrefs = (groups: readonly { items: readonly { href: string }[] }[]) =>
      groups.flatMap((group) => group.items.map((item) => item.href)).sort();
    expect(hrefs(FRAME_NAV)).toEqual(hrefs(SITE_NAV));
  });

  it('keeps the items of siteNav.ts with their 준비 중 lines, the renamed /raids too', () => {
    const items = FRAME_NAV.flatMap((group) => group.items);
    const raids = items.find((item) => item.href === '/raids');
    const old = SITE_NAV.flatMap((group) => group.items).find((item) => item.href === '/raids');
    expect(raids?.comingSoon).toBe(old?.comingSoon);
    // The routes are siteNav.ts's: the same 준비 중 screens as before.
    expect(comingSoonScreens().map((screen) => screen.item.href)).toContain('/raids');
  });

  it('gives each named group a drawing, and the top items theirs', () => {
    for (const group of FRAME_NAV) {
      if (group.label === undefined) {
        for (const item of group.items) expect(item.icon, item.label).toBeTruthy();
      } else {
        expect(group.icon, group.label).toBeTruthy();
      }
    }
  });
});

describe('frameItemLabel', () => {
  it('names /raids "시즌·보스 정보" and leaves the others', () => {
    const all = SITE_NAV.flatMap((group) => group.items);
    expect(all.map(frameItemLabel)).toEqual(
      all.map((item) => (item.href === '/raids' ? '시즌·보스 정보' : item.label)),
    );
  });
});

describe('frameNavFor', () => {
  it('hides 나의 집무실 and 관리 from a guest, and while the account loads', () => {
    expect(shape(frameNavFor('guest'))).toEqual([TOP, RAIDS, STORY]);
    expect(shape(frameNavFor('loading'))).toEqual([TOP, RAIDS, STORY]);
  });

  it('adds 나의 집무실 for a member and 관리 for an admin', () => {
    expect(shape(frameNavFor('member'))).toEqual([TOP, RAIDS, STORY, OFFICE]);
    expect(shape(frameNavFor('admin'))).toEqual([TOP, RAIDS, STORY, OFFICE, ADMIN]);
  });
});

describe('the look switch (direction.md 31.4)', () => {
  it('is C now: the panel with the tiles', () => {
    expect(NAV_TILES).toBe(true);
    expect(navRootProps()).toEqual({ className: 'panel', 'data-nav': 'tiles' });
  });

  it('draws A as the same panel without the tiles attribute', () => {
    expect(navRootProps(false)).toEqual({ className: 'panel' });
  });
});
