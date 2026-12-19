import { describe, expect, it } from 'vitest';
import { NEWS, newsLine, patchGroups, sortNews } from './news';

describe('몰루 아카이브 소식 files (home plan 5.2)', () => {
  it('loads the bundled files with the file name as the anchor', () => {
    const open = NEWS.find((entry) => entry.id === '2026-12-19-open');
    expect(open).toMatchObject({ kind: 'notice', date: '2026-12-19' });
    expect(open?.kind === 'notice' && open.body.length).toBeGreaterThan(0);
  });

  it('every bundled file has a known kind, a date and its lines', () => {
    for (const entry of NEWS) {
      expect(entry.date, entry.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(entry.title, entry.id).not.toBe('');
      if (entry.kind === 'notice') expect(entry.body.length, entry.id).toBeGreaterThan(0);
      else expect(entry.kind, entry.id).toBe('patch');
    }
  });

  it('puts the newest date first, and on one date the later file name first', () => {
    const entries = sortNews({
      './content/news/2026-12-12-update.json': { kind: 'patch', date: '2026-12-12', title: 'a' },
      './content/news/2026-12-20-b.json': {
        kind: 'notice',
        date: '2026-12-20',
        title: 'b',
        body: [],
      },
      './content/news/2026-12-20-c.json': {
        kind: 'notice',
        date: '2026-12-20',
        title: 'c',
        body: [],
      },
      './content/news/2026-12-15-d.json': {
        kind: 'notice',
        date: '2026-12-15',
        title: 'd',
        body: [],
      },
    });
    expect(entries.map((entry) => entry.id)).toEqual([
      '2026-12-20-c',
      '2026-12-20-b',
      '2026-12-15-d',
      '2026-12-12-update',
    ]);
  });

  it('names a notice by its title and a patch note by its group counts, empty groups dropped', () => {
    const [patch, notice] = sortNews({
      './a/2026-12-12-update.json': {
        kind: 'patch',
        date: '2026-12-12',
        title: '12월 12일 업데이트',
        added: ['가', '나'],
        changed: [],
        fixed: ['다', '라', '마', '바'],
      },
      './a/2026-12-01-notice.json': {
        kind: 'notice',
        date: '2026-12-01',
        title: '점검 안내',
        body: [],
      },
    });
    expect(newsLine(patch)).toBe('새로 생긴 것 2 · 고친 것 4');
    expect(patchGroups(patch).map((group) => group.name)).toEqual(['새로 생긴 것', '고친 것']);
    expect(newsLine(notice)).toBe('점검 안내');
  });
});
