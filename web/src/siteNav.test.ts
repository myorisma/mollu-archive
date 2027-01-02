import { describe, expect, it } from 'vitest';
import {
  comingSoonScreens,
  isCurrentItem,
  isEditorPath,
  reaches,
  SITE_NAV,
  type SiteNavGroup,
} from './siteNav';

const shape = (groups: readonly SiteNavGroup[]) =>
  groups.map((group) => [group.label, group.items.map((item) => `${item.label} ${item.href}`)]);

const TOP = [
  undefined,
  [
    '홈 /',
    '미래시 /future',
    '모집 추천 /pickups',
    '시즌 정보 /raids',
    '보스 정보 /bosses',
    '택틱 /tactics',
    '학생부 /students',
    '메인 스토리 /stories/main',
    '이벤트 스토리 /stories/events',
    '쿠폰 /coupons',
  ],
] as const;
const OFFICE = [
  '나의 집무실',
  [
    '내 택틱 /me/tactics',
    '내 학생 /me/students',
    '내 모집 기록 /me/recruitment',
    '내 총·대결전 기록 /me/raids',
    '내 정보 /me',
  ],
] as const;
const ADMIN = [
  '관리',
  [
    '기초 데이터 /admin/base-data',
    '확정 일정 /admin/schedule',
    '그림 지우기 /admin/card-pictures',
    '기믹 목록 /admin/gimmicks',
    '기믹 제안 /admin/gimmick-proposals',
    '문의 /admin/inquiries',
    '지난 신고 /admin/reports',
    '설정 /admin/settings',
  ],
] as const;

describe('SITE_NAV', () => {
  it('has the top items, then 나의 집무실 and 관리', () => {
    expect(shape(SITE_NAV)).toEqual([TOP, OFFICE, ADMIN]);
  });

  it('has no write item and no bookmarks item (5.9)', () => {
    const hrefs = SITE_NAV.flatMap((group) => group.items.map((item) => item.href));
    expect(hrefs).not.toContain('/tactics/new');
    expect(hrefs).not.toContain('/bookmarks');
  });

  it('gives each top-level item a picture, and each named group one', () => {
    for (const group of SITE_NAV) {
      if (group.label === undefined) {
        for (const item of group.items) expect(item.icon).toBeTruthy();
      } else {
        expect(group.icon).toBeTruthy();
      }
    }
  });

  it('has one group id and one address each', () => {
    const ids = SITE_NAV.map((group) => group.id);
    const hrefs = SITE_NAV.flatMap((group) => group.items.map((item) => item.href));
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it('tags the screens built in beta, and never a 준비 중 item (86.3)', () => {
    const items = SITE_NAV.flatMap((group) => group.items);
    expect(items.filter((item) => item.beta).map((item) => item.href)).toEqual([
      '/raids',
      '/bosses',
      '/stories/main',
      '/stories/events',
      '/coupons',
    ]);
    expect(items.filter((item) => item.beta && item.comingSoon)).toEqual([]);
  });
});

describe('reaches', () => {
  it.each([
    ['guest', 'everyone', true],
    ['guest', 'member', false],
    ['member', 'member', true],
    ['member', 'admin', false],
    ['admin', 'member', true],
    ['admin', 'admin', true],
    ['loading', 'member', false],
  ] as const)('%s and a %s page: %s', (viewer, audience, yes) => {
    expect(reaches(viewer, audience)).toBe(yes);
  });
});

describe('comingSoonScreens', () => {
  it('lists every item without a screen, with its audience and line', () => {
    const screens = comingSoonScreens().map(
      (screen) => `${screen.item.href} ${screen.audience} ${screen.line}`,
    );
    // 미래시 has its screen (Step 11b, direction.md 5.14).
    expect(screens.some((each) => each.startsWith('/future '))).toBe(false);
    // 시즌·보스 정보 has its screen (direction.md 88).
    expect(screens.some((each) => each.startsWith('/raids '))).toBe(false);
    // 쿠폰 has its screen (direction.md 89).
    expect(screens.some((each) => each.startsWith('/coupons '))).toBe(false);
    expect(screens).toContain('/me/raids member 이 화면은 준비 중입니다.');
    expect(screens.some((line) => line.startsWith('/me/students '))).toBe(false);
    expect(screens.some((line) => line.startsWith('/students '))).toBe(false);
    // 이벤트 스토리 has its screen (beta, direction.md 90).
    expect(screens.some((line) => line.startsWith('/stories/events '))).toBe(false);
    // 메인 스토리 is open in beta (direction.md 91, plan 2026-12-28 6.1).
    expect(screens.some((line) => line.startsWith('/stories/main '))).toBe(false);
    expect(screens.some((line) => line.startsWith('/me/recruitment '))).toBe(false);
    expect(screens.some((line) => line.startsWith('/admin/settings '))).toBe(false);
    expect(screens.some((line) => line.startsWith('/tactics '))).toBe(false);
    expect(screens.some((line) => line.startsWith('/me '))).toBe(false);
    expect(screens.some((line) => line.startsWith('/admin/schedule '))).toBe(false);
    expect(screens.some((line) => line.startsWith('/admin/reports '))).toBe(false);
    expect(screens).toHaveLength(4);
  });
});

describe('isCurrentItem', () => {
  const tactics = SITE_NAV[0].items[5];

  it.each([
    ['/tactics', true],
    // The list's 작성 leads there, so the list's item stays current.
    ['/tactics/new', true],
    ['/tactics/abc', false],
    ['/tactics/abc/edit', false],
    ['/raids', false],
  ])('marks 택틱 on %s: %s', (path, current) => {
    expect(tactics.label).toBe('택틱');
    expect(isCurrentItem(tactics, path)).toBe(current);
  });
});

describe('isCurrentItem below another address', () => {
  const [, , , raids, bosses] = SITE_NAV[0].items;

  // A boss page keeps its address under /raids and belongs to 보스 정보 (direction.md 88.12).
  it.each([
    ['/raids', 'raids'],
    ['/raids/binah', 'bosses'],
    ['/bosses', 'bosses'],
    ['/raidsx', null],
    ['/bosses/binah', null],
    // 보스 통계 joined 시즌 정보 (direction.md 88.19).
    ['/stats', 'raids'],
  ])('on %s marks %s', (path, current) => {
    expect([raids?.label, bosses?.label]).toEqual(['시즌 정보', '보스 정보']);
    expect(raids && isCurrentItem(raids, path)).toBe(current === 'raids');
    expect(bosses && isCurrentItem(bosses, path)).toBe(current === 'bosses');
  });
});

describe('isEditorPath', () => {
  it.each([
    ['/tactics/abc/edit', true],
    ['/tactics/new', false],
    ['/tactics/abc', false],
    ['/tactics/abc/preview', false],
    ['/tactics/abc/edit/more', false],
    ['/Tactics/abc/edit', false],
  ])('%s: %s', (path, editor) => {
    expect(isEditorPath(path)).toBe(editor);
  });
});
