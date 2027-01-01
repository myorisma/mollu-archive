import { readFileSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { LONG_NAME } from './accounts';

// The read screen's test data (plan step 7, section 8 "시험 자료(e2e)"): what e2e/global-setup.ts
// puts into the run's schema for e2e/read.spec.ts, and the theme and screenshot tests that open
// the same addresses. Nothing here reads the database; global-setup.ts writes it.

/**
 * The students the test documents point at (server/src/test/resources/tactic/), the same rows as
 * TacticTestData.STUDENT_ROWS of the server tests: keep the two alike. A student a document points
 * at but this list lacks reads as "알 수 없는 학생", which the tests would catch. The names are
 * made up. [icon] marks the one student that gets the test icon; the others have no image.
 */
export const READ_STUDENTS = [
  { id: 9001, name: '학생9001', role: 'striker', tacticRole: null, icon: false, formNo: null },
  { id: 10001, name: '학생10001', role: 'striker', tacticRole: 'dealer', icon: true, formNo: null },
  {
    id: 10002,
    name: '동명학생(무장)',
    role: 'striker',
    tacticRole: 'tanker',
    icon: false,
    formNo: null,
  },
  {
    id: 10003,
    name: '동명학생(무장)',
    role: 'striker',
    tacticRole: 'dealer',
    icon: false,
    formNo: null,
  },
  {
    id: 20001,
    name: '학생20001',
    role: 'special',
    tacticRole: 'supporter',
    icon: false,
    formNo: null,
  },
  {
    id: 20002,
    name: '학생20002',
    role: 'special',
    tacticRole: 'healer',
    icon: false,
    formNo: null,
  },
  // Step 8's two forms of one student (plan 4.12-8), for the editor-basics tactic only: the server
  // tests have no such rows. Form 1 has the test icon (the badge goes on a face), form 2 none.
  { id: 10004, name: '폼학생(무장)', role: 'striker', tacticRole: 'tanker', icon: true, formNo: 1 },
  {
    id: 10005,
    name: '폼학생(무장)',
    role: 'striker',
    tacticRole: 'dealer',
    icon: false,
    formNo: 2,
  },
  // The copier of spec 6.3 "사본 블록", by its base data ID (web/src/tactic/copy.ts), for the
  // editor's copy test only (e2e/editor-palette.spec.ts): the server tests have no such row.
  {
    id: 20041,
    name: '학생20041',
    role: 'special',
    tacticRole: 'supporter',
    icon: false,
    formNo: null,
  },
] as const;

/** The boss of every read tactic: total assault, special armor with light under it, street. */
export const READ_BOSS = {
  key: 'e2e-boss',
  name: '시험 보스',
  armorType: 'special',
  subArmorType: 'light',
  terrain: 'street',
  maxDifficulty: 'lunatic',
  attackType: 'normal',
  attackTypeInsane: 'mystic',
} as const;

/**
 * The example's gimmicks (spec 6.3): 31 a common block, switched on; 32 the boss's, done by the
 * player and switched off. 33 is the boss's too, on, done by the player and with the arrow before
 * it: the editor's palette offers it (e2e/editor-palette.spec.ts); no seeded tactic uses it.
 * Made-up place names, no game text.
 */
export const READ_GIMMICKS = [
  {
    id: 31,
    bossKey: null,
    name: '시험 공용 블록',
    playerAction: false,
    arrowBefore: false,
    active: true,
  },
  {
    id: 32,
    bossKey: READ_BOSS.key,
    name: '시험 부위',
    playerAction: true,
    arrowBefore: false,
    active: false,
  },
  {
    id: 33,
    bossKey: READ_BOSS.key,
    name: '시험 장치',
    playerAction: true,
    arrowBefore: true,
    active: true,
  },
] as const;

/**
 * The public ids of the four seeded tactics, 22 letters of `^[A-Za-z0-9_-]{22}$` each
 * (TacticService.isPublicId): another length is a 404 without a query.
 */
export const READ_EXAMPLE_ID = 'e2eReadExample00000001';
export const READ_TWO_PARTIES_ID = 'e2eReadTwoParties00001';
export const READ_LONG_TEXT_ID = 'e2eReadLongText0000001';
export const READ_EDITOR_BASICS_ID = 'e2eReadEditorBasics001';

export const readPath = (publicId: string) => `/tactics/${publicId}`;

/** A test document of the server tests, as JSON text: the server tests save and read each one. */
function testDocument(name: string): string {
  return readFileSync(
    new URL(`../../server/src/test/resources/tactic/${name}`, import.meta.url),
    'utf8',
  );
}

export const EXAMPLE_DOCUMENT = testDocument('spec-6.3-example.json');

/**
 * The common blocks of migration V6 that the editor-basics tactic uses (plan step 8, section 3.6):
 * the run's schema has them from Flyway. 1, 3 and 7 have the arrow before them, 2 not.
 */
export const V6_COMMON_BLOCKS = [
  { id: 1, name: '퍼즈컨', arrowBefore: true },
  { id: 2, name: '오토', arrowBefore: false },
  { id: 3, name: '그로기', arrowBefore: true },
  { id: 7, name: '재장전 캔슬', arrowBefore: true },
] as const;

/**
 * What step 8 adds to the read screen (plan step 8): the timings Auto and 즉시, the arrow
 * before a common block (also as a card's first block), and the form badge and number (10004 with a
 * face, 10005 without), with five start skills in their two parts. Written here, not a server test
 * document: it points at V6's common blocks, which the server tests empty (TacticDbTest).
 */
export const EDITOR_BASICS_DOCUMENT = JSON.stringify({
  schemaVersion: 2,
  parties: [
    {
      name: '1파티',
      members: [
        { slot: 'striker1', studentId: 10004, assist: false },
        { slot: 'striker2', studentId: 10005, assist: false },
        { slot: 'striker3', studentId: 10001, assist: false },
        { slot: 'striker4', studentId: 9001, assist: false },
        { slot: 'special1', studentId: 20001, assist: false },
      ],
      startSkills: [10004, 10001, 20001, 10005, 9001],
      startHp: { bars: 111, man: 1000 },
      steps: [
        {
          kind: 'card',
          id: 'eb-s1',
          timing: { type: 'auto' },
          blocks: [
            { type: 'gimmick', id: 'eb-b1', gimmickId: 1 },
            { type: 'ex', id: 'eb-b2', studentId: 10004, target: { kind: 'boss' } },
          ],
        },
        {
          kind: 'card',
          id: 'eb-s2',
          timing: { type: 'immediate' },
          blocks: [
            {
              type: 'ex',
              id: 'eb-b3',
              studentId: 10001,
              target: { kind: 'student', studentId: 10005 },
            },
            { type: 'gimmick', id: 'eb-b4', gimmickId: 7 },
            { type: 'gimmick', id: 'eb-b5', gimmickId: 2 },
          ],
        },
        {
          kind: 'card',
          id: 'eb-s3',
          timing: { type: 'cost', value: 4 },
          blocks: [
            { type: 'gimmick', id: 'eb-b6', gimmickId: 3 },
            { type: 'basic', id: 'eb-b7', studentId: 10005 },
          ],
        },
      ],
    },
  ],
});

/** [TacticLimits.TITLE] letters with no space, as LONG_TITLE of TacticApiTest. */
export const LONG_TITLE = '띄어쓰기없이백자를꽉채운아주긴택틱제목'.repeat(6).slice(0, 100);
/** Longer than 160 letters, so it folds into "설명 보기" (plan step 7, section 4.1). */
export const LONG_DESCRIPTION = `${'설명이 길면 폰에서는 접어서 보여 준다. '.repeat(12)}\n\n${'두 번째 문단도 있다. '.repeat(10)}`;

/** The seeded tactics' author, a member made in SQL: the longest display name, for the byline. */
export const READ_AUTHOR_NAME = LONG_NAME;

/** When the seeded rows were made and last changed; read.spec.ts checks they stay so. */
export const SEEDED_AT = '2026-11-01T00:00:00Z';

/** A seeded tactic: the columns of `tactics` that differ between the four. */
export type ReadTactic = {
  publicId: string;
  title: string;
  description: string;
  document: string;
  score: string | null;
  /** The last party's clear time (spec 6.3 "Clear time per party"). */
  clearTime: string | null;
  videoUrl: string | null;
};

/**
 * The four read tactics, link-shared, of one author made in SQL (no login of its own). They are
 * read-only for the tests (plan section 8): a test that changes a tactic saves its own through
 * the API first.
 */
export const READ_TACTICS: ReadTactic[] = [
  {
    publicId: READ_EXAMPLE_ID,
    title: '시험 택틱',
    description: '명세서 6.3의 예시 문서를 담은 택틱입니다.',
    document: EXAMPLE_DOCUMENT,
    score: '4006+',
    clearTime: '03:05.250',
    videoUrl: 'https://www.youtube.com/watch?v=e2e-example',
  },
  {
    publicId: READ_TWO_PARTIES_ID,
    title: '두 파티 택틱',
    description: '',
    document: testDocument('read-two-parties.json'),
    score: null,
    clearTime: null,
    videoUrl: null,
  },
  {
    publicId: READ_LONG_TEXT_ID,
    title: LONG_TITLE,
    description: LONG_DESCRIPTION,
    document: testDocument('read-long-text.json'),
    score: '가'.repeat(30),
    clearTime: '나'.repeat(30),
    videoUrl: 'https://www.youtube.com/watch?v=e2e-long-text',
  },
  {
    publicId: READ_EDITOR_BASICS_ID,
    title: '편집기 기본 택틱',
    description: '',
    document: EDITOR_BASICS_DOCUMENT,
    score: null,
    clearTime: null,
    videoUrl: null,
  },
];

/**
 * Waits until the list filter's boss and student pickers are live: its students and bosses have
 * come (direction.md 5.9). The panel is drawn at first paint with those pickers off, so a key
 * pressed before this is dropped. The loading line is gone then, whatever the folds show.
 */
export async function waitFilterReady(page: Page): Promise<void> {
  // First the panel itself, so the wait cannot pass before the first render. By CSS: a phone's
  // closed fold hides it from roles.
  await expect(page.locator('main section.filter')).toBeAttached();
  await expect(page.locator('main').getByText('조건을 불러오는 중입니다.')).toHaveCount(0);
}
