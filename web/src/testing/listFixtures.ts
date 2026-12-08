// Test support for the unit tests: items of the public list and its liked filter, as the server
// answers them (plan step 11, sections 4 and 6.3). Nothing outside *.test.* files imports it.
import type { TacticList, TacticListItem } from '../api';

/**
 * A public tactic with a party 1 of two (one borrowed): the My tactics card's fields (spec 8,
 * 2026-12-05).
 */
export function listItem(changes: Partial<TacticListItem> = {}): TacticListItem {
  return {
    publicId: 'L1',
    title: '공개 택틱',
    boss: {
      key: 'e2e-boss',
      name: '시험 보스',
      portraitUrl: null,
      lobbyBgUrl: null,
      portraitFace: { x: 50, y: 50, scale: 1 },
    },
    content: 'total_assault',
    difficulty: 'torment',
    terrain: 'street',
    armorType: 'special',
    author: { displayName: '작성자' },
    likeCount: 3,
    liked: false,
    publishedAt: '2026-11-29T03:00:00Z',
    partyCount: 1,
    score: null,
    preview: {
      members: [
        { slot: 1, studentId: 10001, assist: true },
        { slot: 5, studentId: 20001, assist: false },
      ],
      startSkills: [20001],
    },
    students: [
      {
        id: 10001,
        name: '학생10001',
        imageUrl: null,
        attackType: 'explosion',
        hasUniqueItem: true,
      },
      {
        id: 20001,
        name: '학생20001',
        imageUrl: null,
        attackType: 'explosion',
        hasUniqueItem: true,
      },
    ],
    ...changes,
  };
}

/** One page of [items] as the server answers it, 10 a page. */
export function listPage(items: TacticListItem[], page = 1, totalCount = items.length): TacticList {
  return { items, page, totalCount, totalPages: Math.ceil(totalCount / 10) };
}
