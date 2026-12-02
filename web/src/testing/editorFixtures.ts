// Test support for the editor's unit tests. Not part of the app.
import type { Boss, Gimmick, Student, TacticDocument, TacticEditResponse } from '../api';
import { fakeServer, member, type Sent, signupStatus } from './fakeServer';
import { EXAMPLE } from './tacticFixtures';

type Answer = (request: Sent) => Response | Promise<Response>;

function student(id: number, name: string, role: Student['role']): Student {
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
    exTags: [],
  };
}

/** Made-up students: the example's 10001 and 20001, and more to pick, the copier among them. */
export const EDIT_STUDENTS: Student[] = [
  student(10001, '시험학생일', 'striker'),
  student(10004, '시험학생사', 'striker'),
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
  };
}

/** 31 common and on, 33 common and off; 32 the boss's and off (the example uses 31 and 32). */
export const COMMON_GIMMICKS: Gimmick[] = [
  gimmick(31, '시험 공용 블록', true),
  gimmick(33, '꺼진 공용 블록', false),
];
export const BOSS_GIMMICKS: Gimmick[] = [gimmick(32, '시험 부위', false)];

export const EMPTY_DOCUMENT: TacticDocument = { schemaVersion: 1, parties: [] };

/** The author's tactic T1 as `GET /tactics/T1/edit` answers it. */
export function editResponse(
  document: TacticDocument = EXAMPLE,
  changes: Partial<TacticEditResponse> = {},
): TacticEditResponse {
  return {
    publicId: 'T1',
    revision: 3,
    visibility: 'private',
    hidden: false,
    draft: null,
    draftSavedAt: null,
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
      originalAuthor: null,
      score: null,
      clearTimeMs: null,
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
    'GET /api/v1/bosses': () => Response.json({ bosses: [EDIT_BOSS] }),
    'GET /api/v1/seasons': () => Response.json({ seasons: [] }),
    'GET /api/v1/gimmicks/common': () => Response.json({ gimmicks: commonGimmicks }),
    'GET /api/v1/bosses/e2e-boss/gimmicks': () => Response.json({ gimmicks: BOSS_GIMMICKS }),
    ...routes,
  });
}
