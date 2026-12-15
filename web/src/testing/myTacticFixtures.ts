// Test support for the unit tests: My tactics items as the server answers them (spec 7
// `GET /me/tactics`, the v7 card). Nothing outside *.test.* files imports it.
import type { MyTacticItem } from '../api';

/** A torment tactic of two parties, party 1 with a 조력자 and a start order of two. */
export function myTacticItem(changes: Partial<MyTacticItem> = {}): MyTacticItem {
  return {
    publicId: 'M1',
    title: '내 시험 택틱 1',
    boss: {
      key: 'e2e-boss',
      name: '시험 보스',
      portraitUrl: '/assets/bosses/banner-insane/e2e-boss.png',
      lobbyBgUrl: '/assets/bosses/lobby-bg/e2e-boss/street.png',
      portraitFace: { x: 25, y: 60, scale: 1 },
    },
    content: 'total_assault',
    difficulty: 'torment',
    terrain: 'street',
    armorType: 'special',
    visibility: 'private',
    hidden: false,
    removedPictures: 0,
    hasDraft: false,
    createdAt: '2026-11-27T03:00:00Z',
    updatedAt: '2026-11-28T03:00:00Z',
    partyCount: 2,
    score: '47,316,210',
    preview: {
      members: [
        { slot: 5, studentId: 20001, assist: false },
        { slot: 1, studentId: 10001, assist: false },
        { slot: 2, studentId: 10002, assist: true },
      ],
      startSkills: [10002, 20001],
    },
    students: [
      {
        id: 10001,
        name: '학생10001',
        imageUrl: null,
        attackType: 'explosion',
        hasUniqueItem: true,
      },
      { id: 10002, name: '학생10002', imageUrl: null, attackType: 'pierce', hasUniqueItem: true },
      { id: 20001, name: '학생20001', imageUrl: null, attackType: 'mystic', hasUniqueItem: true },
    ],
    likeCount: 0,
    liked: false,
    ...changes,
  };
}
