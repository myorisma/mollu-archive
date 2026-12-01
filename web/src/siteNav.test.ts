import { describe, expect, it } from 'vitest';
import { isEditorPath, SITE_NAV, type SiteNavGroup, siteNavFor } from './siteNav';

const shape = (groups: readonly SiteNavGroup[]) =>
  groups.map((group) => [group.label, group.items.map((item) => `${item.label} ${item.href}`)]);

describe('siteNavFor', () => {
  it('gives a member the screens that exist, by group', () => {
    expect(shape(siteNavFor(true))).toEqual([
      ['택틱', ['택틱 목록 /tactics', '새 택틱 /tactics/new']],
      ['내 집무실', ['내 택틱 /me/tactics', '북마크 /bookmarks', '내 정보 /me']],
    ]);
  });

  it('gives a visitor the list alone: the rest needs a login (5.1a)', () => {
    expect(shape(siteNavFor(false))).toEqual([['택틱', ['택틱 목록 /tactics']]]);
  });

  it('keeps for a visitor the open items, and drops a group left empty', () => {
    const groups: SiteNavGroup[] = [
      {
        id: 'a',
        label: '열린 묶음',
        icon: '',
        items: [
          { href: '/open', label: '누구나' },
          { href: '/mine', label: '회원만', membersOnly: true },
        ],
      },
      {
        id: 'b',
        label: '닫힌 묶음',
        icon: '',
        items: [{ href: '/closed', label: '회원만', membersOnly: true }],
      },
    ];

    expect(shape(siteNavFor(false, groups))).toEqual([['열린 묶음', ['누구나 /open']]]);
  });

  it('has one group id and one address each', () => {
    const ids = SITE_NAV.map((group) => group.id);
    const hrefs = SITE_NAV.flatMap((group) => group.items.map((item) => item.href));
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(hrefs).size).toBe(hrefs.length);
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
