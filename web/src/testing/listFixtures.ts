// Test support for the unit tests: items of the public list and the bookmarks, as the server
// answers them (plan step 11, sections 4 and 6.3). Nothing outside *.test.* files imports it.
import type { TacticList, TacticListItem } from '../api';

/** A public tactic with a first party of two (one borrowed) and a first card. */
export function listItem(changes: Partial<TacticListItem> = {}): TacticListItem {
  return {
    publicId: 'L1',
    title: '공개 택틱',
    boss: { key: 'e2e-boss', name: '시험 보스', portraitFace: { x: 50, y: 50 } },
    content: 'total_assault',
    difficulty: 'torment',
    terrain: 'street',
    armorType: 'special',
    author: { displayName: '작성자' },
    likeCount: 3,
    publishedAt: '2026-11-29T03:00:00Z',
    members: [
      { slot: 'special1', studentId: 20001, assist: false },
      { slot: 'striker1', studentId: 10001, assist: true },
    ],
    firstCard: {
      timing: { type: 'cost', value: 6.5 },
      blocks: [{ type: 'ex', id: 'b1', studentId: 10001, target: { kind: 'boss' } }],
    },
    students: [
      { id: 10001, name: '학생10001', imageUrl: null, attackType: 'explosion' },
      { id: 20001, name: '학생20001', imageUrl: null, attackType: 'explosion' },
    ],
    gimmicks: [],
    exTags: [],
    ...changes,
  };
}

/** One page of [items] as the server answers it, 10 a page. */
export function listPage(items: TacticListItem[], page = 1, totalCount = items.length): TacticList {
  return { items, page, totalCount, totalPages: Math.ceil(totalCount / 10) };
}
