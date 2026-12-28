// Test support for the editor's unit tests. Not part of the app.
import type { Boss, Gimmick, Student, TacticDocument, TacticEditResponse } from '../api';
import { fakeServer, member, type Sent, signupStatus } from './fakeServer';
import { EXAMPLE } from './tacticFixtures';

type Answer = (request: Sent) => Response | Promise<Response>;

function student(
  id: number,
  name: string,
  role: Student['role'],
  exTags: Student['exTags'] = [],
  hasUniqueItem = false,
): Student {
  return {
    id,
    name,
    role,
    attackType: 'explosion',
    defenseType: 'light',
    tacticRole: role === 'special' ? 'supporter' : 'dealer',
    releasedJp: true,
    releasedGlobal: true,
    imageUrl: null,
    aliases: [],
    exTags,
    hasUniqueItem,
  };
}

/**
 * The switched-on EX step tags of 10004, as `GET /students` lists them: not in the admin's order,
 * which the palette follows (1충전 first). A switched-off tag is not in the list.
 */
export const TAGS_10004: Student['exTags'] = [
  { id: 802, name: '2충전', mark: 'charge', number: 2, modeState: null, order: 2, targetCount: 1 },
  { id: 801, name: '1충전', mark: 'charge', number: 1, modeState: null, order: 1, targetCount: 1 },
];

/**
 * Made-up students: the example's 10001 and 20001, and more to pick, the copier among them. 10004
 * has EX step tags; 10001 alone has a unique item.
 */
export const EDIT_STUDENTS: Student[] = [
  student(10001, '시험학생일', 'striker', [], true),
  student(10004, '시험학생사', 'striker', TAGS_10004),
  student(10005, '시험학생오', 'striker'),
  student(10006, '시험학생육', 'striker'),
  student(10007, '시험학생칠', 'striker'),
  student(20001, '시험학생이(수영복)', 'special'),
  student(20002, '시험학생삼', 'special'),
  student(20003, '시험학생팔', 'special'),
  // The copier (tactic/copy.ts): its own ID, a made-up name.
  student(20041, '시험리오', 'special'),
];

export const EDIT_BOSS: Boss = {
  key: 'e2e-boss',
  name: '시험 보스',
  supportsTotalAssault: true,
  supportsGrandAssault: false,
  armorType: 'special',
  subArmorType: 'light',
  terrains: ['street'],
  maxDifficultyJp: 'lunatic',
  maxDifficultyGlobal: 'insane',
  bannerFace: { x: 50, y: 50, scale: 1 },
  insaneFace: { x: 50, y: 50, scale: 1 },
  lobbyBackgrounds: [],
  stats: [],
  battleSeconds: [],
};

function gimmick(id: number, name: string, active: boolean): Gimmick {
  return {
    id,
    name,
    active,
    arrowBefore: false,
    category: null,
    displayOrder: id,
    playerAction: false,
    studentTarget: false,
  };
}

/** A common block with the student target flag, on (퇴각, spec 6.2); not in [COMMON_GIMMICKS]. */
export const RETREAT_GIMMICK: Gimmick = { ...gimmick(34, '시험 퇴각', true), studentTarget: true };

/** 31 common and on, 33 common and off; 32 the boss's and off (the example uses 31 and 32). */
export const COMMON_GIMMICKS: Gimmick[] = [
  gimmick(31, '시험 공용 블록', true),
  gimmick(33, '꺼진 공용 블록', false),
];
export const BOSS_GIMMICKS: Gimmick[] = [gimmick(32, '시험 부위', false)];

export const EMPTY_DOCUMENT: TacticDocument = { schemaVersion: 2, parties: [] };

/** The author's tactic T1 as `GET /tactics/T1/edit` answers it. */
export function editResponse(
  document: TacticDocument = EXAMPLE,
  changes: Partial<TacticEditResponse> = {},
): TacticEditResponse {
  return {
    publicId: 'T1',
    pictures: {},
    revision: 3,
    visibility: 'private',
    hidden: false,
    draft: null,
    draftSavedAt: null,
    updatedAt: '2026-11-27T05:07:00Z',
    exTags: [],
    tactic: {
      title: '시험 택틱',
      description: '',
      bossKey: 'e2e-boss',
      content: 'total_assault',
      terrain: 'street',
      armorType: 'special',
      difficulty: 'insane',
      seasonId: null,
      videoUrl: null,
      score: null,
      clearTime: null,
      document,
    },
    ...changes,
  };
}

/**
 * The server a member's editor of T1 talks to: everything it loads, and [routes] on top (the
 * writes, or another answer for one of these).
 */
export function editServer(
  routes: Record<string, Answer> = {},
  tactic: TacticEditResponse = editResponse(EMPTY_DOCUMENT),
  commonGimmicks: Gimmick[] = COMMON_GIMMICKS,
) {
  return fakeServer({
    'GET /api/v1/me': () => Response.json(member()),
    'GET /api/v1/signup': () => Response.json(signupStatus()),
    'GET /api/v1/tactics/T1/edit': () => Response.json(tactic),
    'GET /api/v1/students': () => Response.json({ students: EDIT_STUDENTS }),
    'GET /api/v1/me/students': () => Response.json({ students: [] }),
    'GET /api/v1/bosses': () => Response.json({ bosses: [EDIT_BOSS] }),
    'GET /api/v1/seasons': () => Response.json({ seasons: [] }),
    'GET /api/v1/gimmicks/common': () => Response.json({ gimmicks: commonGimmicks }),
    'GET /api/v1/bosses/e2e-boss/gimmicks': () => Response.json({ gimmicks: BOSS_GIMMICKS }),
    ...routes,
  });
}
