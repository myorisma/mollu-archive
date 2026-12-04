import { describe, expect, it } from 'vitest';
import {
  comingSoonScreens,
  isCurrentItem,
  isEditorPath,
  reaches,
  SITE_NAV,
  type SiteNavGroup,
  siteNavFor,
} from './siteNav';

const shape = (groups: readonly SiteNavGroup[]) =>
  groups.map((group) => [group.label, group.items.map((item) => `${item.label} ${item.href}`)]);

const TOP = [
  undefined,
  [
    '홈 /',
    '미래시 /future',
    '총력전·대결전 /raids',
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
    '내 총력전/대결전 기록 /me/raids',
    '내 정보 /me',
  ],
] as const;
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
] as const;

describe('siteNavFor', () => {
  it('gives a member the eight top items, then 나의 집무실 (5.1a, 2026-12-04)', () => {
    expect(shape(siteNavFor('member'))).toEqual([TOP, OFFICE]);
  });

  it('gives an admin 관리 after 나의 집무실', () => {
    expect(shape(siteNavFor('admin'))).toEqual([TOP, OFFICE, ADMIN]);
  });

  it('keeps 나의 집무실 for a guest without its items: the login place goes there', () => {
    expect(shape(siteNavFor('guest'))).toEqual([TOP, ['나의 집무실', []]]);
  });

  it('draws only the top items while the account loads, so no 로그인 flashes', () => {
    expect(shape(siteNavFor('loading'))).toEqual([TOP]);
  });

  it('has no write item and no bookmarks item (5.9)', () => {
    const hrefs = SITE_NAV.flatMap((group) => group.items.map((item) => item.href));
    expect(hrefs).not.toContain('/tactics/new');
    expect(hrefs).not.toContain('/bookmarks');
  });

  it('gives each top-level item a picture for the rail, and each named group one', () => {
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
    expect(screens).toContain(
      '/raids everyone 시즌 정보와 보스 스펙, 스킬을 볼 수 있는 화면을 준비하고 있습니다.',
    );
    expect(screens).toContain('/me/students member 이 화면은 준비 중입니다.');
    expect(screens).toContain('/admin/settings admin 이 화면은 준비 중입니다.');
    expect(screens.some((line) => line.startsWith('/tactics '))).toBe(false);
    expect(screens.some((line) => line.startsWith('/me '))).toBe(false);
    expect(screens.some((line) => line.startsWith('/admin/schedule '))).toBe(false);
    expect(screens).toHaveLength(13);
  });
});

describe('isCurrentItem', () => {
  const tactics = SITE_NAV[0].items[3];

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
