// Test support for the read screen's unit tests. Not part of the app.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  StudentExTag,
  TacticDocument,
  TacticGimmick,
  TacticResponse,
  TacticStudent,
} from '../api';
import { TacticNames } from '../tactic/names';
import { EXAMPLE_DOCUMENT } from './exampleDocument';

/** A document of server/src/test/resources/tactic/, which the server tests save and read back. */
export function readFixture(name: 'read-two-parties' | 'read-long-text'): TacticDocument {
  // A path, not a URL: under jsdom, URL is jsdom's, which node:fs does not take.
  const file = join(import.meta.dirname, `../../../server/src/test/resources/tactic/${name}.json`);
  return JSON.parse(readFileSync(file, 'utf8')) as TacticDocument;
}

/** The example document of spec 6.3 as the type the views take. */
export const EXAMPLE: TacticDocument = EXAMPLE_DOCUMENT as unknown as TacticDocument;

/**
 * Made-up students for the ids the fixtures use; 10001 has an image and a unique item, the others
 * neither.
 */
export const STUDENTS: TacticStudent[] = [
  {
    id: 9001,
    name: '시험학생구',
    tacticRole: 'dealer',
    imageUrl: null,
    attackType: 'explosion',
    hasUniqueItem: false,
  },
  {
    id: 10001,
    name: '시험학생일',
    tacticRole: 'dealer',
    imageUrl: '/images/students/10001.webp',
    attackType: 'explosion',
    hasUniqueItem: true,
  },
  {
    id: 10002,
    name: '시험호시노(무장)',
    tacticRole: 'tanker',
    imageUrl: null,
    attackType: 'pierce',
    hasUniqueItem: false,
  },
  {
    id: 10003,
    name: '시험호시노(무장)',
    tacticRole: 'dealer',
    imageUrl: null,
    attackType: 'pierce',
    hasUniqueItem: false,
  },
  {
    id: 20001,
    name: '시험학생이(수영복)',
    tacticRole: 'supporter',
    imageUrl: null,
    attackType: 'mystic',
    hasUniqueItem: false,
  },
  {
    id: 20002,
    name: '시험학생삼',
    tacticRole: 'healer',
    imageUrl: null,
    attackType: 'sonic',
    hasUniqueItem: false,
  },
];

/**
 * Gimmick 31 is common and on; 32 the boss's, done by the player, and switched off; 34 common with
 * the student target flag (퇴각, spec 6.2).
 */
export const GIMMICKS: TacticGimmick[] = [
  { id: 31, name: '시험 공용 블록', playerAction: false, arrowBefore: false, studentTarget: false },
  { id: 32, name: '시험 부위', playerAction: true, arrowBefore: false, studentTarget: false },
  { id: 34, name: '시험 퇴각', playerAction: false, arrowBefore: false, studentTarget: true },
];

/**
 * EX step tags (spec 6.2) the blocks of the tests may point at: 701 a charge with a number, 702 a
 * start without one, 703 and 704 a mode's ON and OFF.
 */
export const EX_TAGS: StudentExTag[] = [
  { id: 701, name: '1충전', mark: 'charge', number: 1, modeState: null, order: 1, targetCount: 1 },
  { id: 702, name: '시동', mark: 'start', number: null, modeState: null, order: 1, targetCount: 1 },
  {
    id: 703,
    name: '연사모드 진입',
    mark: 'mode',
    number: null,
    modeState: 'on',
    order: 1,
    targetCount: 1,
  },
  {
    id: 704,
    name: '연사모드 해제',
    mark: 'mode',
    number: null,
    modeState: 'off',
    order: 2,
    targetCount: 1,
  },
];

export const NAMES = new TacticNames(STUDENTS, GIMMICKS, EX_TAGS);

/** A read response for the example, link-shared, by someone else. */
export function tacticResponse(changes: Partial<TacticResponse> = {}): TacticResponse {
  return {
    publicId: 'e2eReadExample00000001',
    pictures: {},
    author: { displayName: '시험선생' },
    mine: false,
    visibility: 'link',
    hidden: false,
    isFork: false,
    forkedFrom: null,
    likeCount: 0,
    liked: false,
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
      document: EXAMPLE,
    },
    gimmicks: GIMMICKS,
    exTags: [],
    boss: {
      key: 'e2e-boss',
      name: '시험 보스',
      armorType: 'special',
      subArmorType: 'light',
      portraitUrl: null,
      lobbyBgUrl: null,
      portraitFace: { x: 50, y: 50, scale: 1 },
    },
    season: null,
    students: STUDENTS.filter((student) => student.id === 10001 || student.id === 20001),
    createdAt: '2026-11-27T01:00:00Z',
    updatedAt: '2026-11-28T01:00:00Z',
    publishedAt: '2026-11-28T01:00:00Z',
    ...changes,
  };
}
