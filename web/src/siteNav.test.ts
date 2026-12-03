import { describe, expect, it } from 'vitest';
import { isCurrentItem, isEditorPath, SITE_NAV, type SiteNavGroup, siteNavFor } from './siteNav';

const shape = (groups: readonly SiteNavGroup[]) =>
  groups.map((group) => [group.label, group.items.map((item) => `${item.label} ${item.href}`)]);

describe('siteNavFor', () => {
  it('gives a member the top-level items, then 내 집무실 (5.1a)', () => {
    expect(shape(siteNavFor(true))).toEqual([
      [undefined, ['총력전·대결전 /raids', '택틱 /tactics']],
      ['내 집무실', ['내 택틱 /me/tactics', '북마크 /bookmarks', '내 정보 /me']],
    ]);
  });

  it('gives a visitor the top-level items alone: 내 집무실 needs a login (5.1a)', () => {
    expect(shape(siteNavFor(false))).toEqual([
      [undefined, ['총력전·대결전 /raids', '택틱 /tactics']],
    ]);
  });

  it('has no write item: writing starts from the list (5.9)', () => {
    const hrefs = SITE_NAV.flatMap((group) => group.items.map((item) => item.href));
    expect(hrefs).not.toContain('/tactics/new');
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

describe('isCurrentItem', () => {
  const tactics = SITE_NAV[0].items[1];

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
