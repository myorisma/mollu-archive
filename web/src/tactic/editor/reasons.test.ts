import { describe, expect, it } from 'vitest';
import type { TacticContent, TacticReason } from '../../api';
import { EXAMPLE } from '../../testing/tacticFixtures';
import { type EditorField, pathToField, reasonText, UNKNOWN_REASON } from './reasons';
import { compositionBreaks, SAVE_DOCUMENT_ROOT } from './rules';

// Plan step 8, section 7, test 10: the sentence of each reason, and the editor field of each
// pointer the server sends (TacticValidator's paths, from the save body).

// Every reason of the server, once: the type makes the list complete.
const REASONS: Record<TacticReason, true> = {
  unknownKind: true,
  unsupportedSchemaVersion: true,
  unknownStudent: true,
  unknownGimmick: true,
  unknownExTag: true,
  secondTargetNotAllowed: true,
  secondTargetSame: true,
  gimmickOfOtherBoss: true,
  gimmickTargetNotAllowed: true,
  gimmickTargetNotMember: true,
  startSkillNotMember: true,
  multipleAssists: true,
  studentTwiceInParty: true,
  studentInTwoParties: true,
  tooManyStartSkills: true,
  duplicateStartSkill: true,
  unknownBoss: true,
  contentNotForBoss: true,
  terrainNotForBoss: true,
  armorTypeNotBossArmor: true,
  difficultyTooHigh: true,
  bossNotReleased: true,
  unknownSeason: true,
  seasonMismatch: true,
  seasonNotRepresentative: true,
  tooLarge: true,
  tooLong: true,
  tooMany: true,
  invalidVideoUrl: true,
  invalidText: true,
  numberOutOfRange: true,
  noUniqueItem: true,
  startHpRequired: true,
  invalidId: true,
  duplicateId: true,
  unknownProperty: true,
  invalidValue: true,
  duplicateProperty: true,
  duplicateSlot: true,
  invalidTimeRemaining: true,
  publishConditionUnmet: true,
  malformedJson: true,
  unknownPicture: true,
  duplicatePicture: true,
  pictureQuota: true,
};
const reasons = Object.keys(REASONS) as TacticReason[];

describe('reasonText', () => {
  it.each(reasons)('has a sentence of its own for %s', (reason) => {
    const text = reasonText(reason);
    expect(text).not.toBe(UNKNOWN_REASON);
    expect(text.trim()).not.toBe('');
    expect(text.endsWith('.')).toBe(true);
  });

  it('gives each reason another sentence', () => {
    expect(new Set(reasons.map(reasonText)).size).toBe(reasons.length);
  });

  it.each([
    ['multipleAssists', '조력자는 택틱 전체에 1명'],
    ['studentTwiceInParty', '같은 학생이 한 파티에 두 번'],
    ['studentInTwoParties', '내 학생은 한 파티에만'],
    ['tooManyStartSkills', '시작 스킬은 5개까지'],
    ['duplicateStartSkill', '시작 스킬에 두 번'],
    ['invalidTimeRemaining', '03:30.000'],
  ] as const)('says what %s means', (reason, words) => {
    expect(reasonText(reason)).toContain(words);
  });

  it('falls back for a reason it does not know, and a key of every object', () => {
    expect(reasonText('somethingNew')).toBe(UNKNOWN_REASON);
    expect(reasonText('toString')).toBe(UNKNOWN_REASON);
  });
});

/** The example of spec 6.3 as sent: members striker1 (10001) and special1 (20001), steps s1 to s4. */
const SENT = {
  title: '',
  description: '',
  bossKey: 'e2e-boss',
  content: 'total_assault',
  terrain: 'street',
  armorType: 'special',
  difficulty: 'insane',
  document: EXAMPLE,
} as TacticContent;

describe('pathToField', () => {
  // One pointer for each place a reason of the server points at (TacticValidator).
  it.each<[string, string, EditorField]>([
    ['tooLong', '/tactic/title', { area: 'cover', field: 'title' }],
    ['invalidText', '/tactic/description', { area: 'cover', field: 'description' }],
    ['invalidVideoUrl', '/tactic/videoUrl', { area: 'cover', field: 'videoUrl' }],
    ['tooLong', '/tactic/score', { area: 'cover', field: 'score' }],
    [
      'tooLong',
      '/tactic/document/parties/0/clearTime',
      { area: 'party', party: 0, field: 'clearTime' },
    ],
    ['seasonMismatch', '/tactic/seasonId', { area: 'cover', field: 'seasonId' }],
    ['seasonNotRepresentative', '/tactic/seasonId', { area: 'cover', field: 'seasonId' }],
    ['unknownBoss', '/tactic/bossKey', { area: 'boss', field: 'bossKey' }],
    ['contentNotForBoss', '/tactic/content', { area: 'boss', field: 'content' }],
    ['terrainNotForBoss', '/tactic/terrain', { area: 'boss', field: 'terrain' }],
    ['armorTypeNotBossArmor', '/tactic/armorType', { area: 'boss', field: 'armorType' }],
    ['difficultyTooHigh', '/tactic/difficulty', { area: 'boss', field: 'difficulty' }],
    ['tooLarge', '/tactic/document', { area: 'document' }],
    ['unsupportedSchemaVersion', '/tactic/document/schemaVersion', { area: 'document' }],
    ['tooMany', '/tactic/document/parties', { area: 'parties' }],
    ['tooLong', '/tactic/document/parties/0/name', { area: 'party', party: 0, field: 'name' }],
    ['tooMany', '/tactic/document/parties/0/steps', { area: 'party', party: 0, field: 'steps' }],
    [
      'numberOutOfRange',
      '/tactic/document/parties/0/startHp/bars',
      { area: 'party', party: 0, field: 'startHp' },
    ],
    [
      'duplicateSlot',
      '/tactic/document/parties/0/members/1/slot',
      { area: 'member', party: 0, slot: 'special1', field: 'slot' },
    ],
    [
      'studentTwiceInParty',
      '/tactic/document/parties/0/members/1/studentId',
      { area: 'member', party: 0, slot: 'special1', field: 'studentId' },
    ],
    [
      'multipleAssists',
      '/tactic/document/parties/0/members/1/assist',
      { area: 'member', party: 0, slot: 'special1', field: 'assist' },
    ],
    [
      'numberOutOfRange',
      '/tactic/document/parties/0/members/0/spec/skills/ex',
      { area: 'member', party: 0, slot: 'striker1', field: 'spec', spec: 'skills.ex' },
    ],
    [
      'tooManyStartSkills',
      '/tactic/document/parties/0/startSkills',
      { area: 'startSkills', party: 0, slot: null },
    ],
    [
      'duplicateStartSkill',
      '/tactic/document/parties/0/startSkills/1',
      { area: 'startSkills', party: 0, slot: 1 },
    ],
    [
      'duplicateId',
      '/tactic/document/parties/0/steps/1/id',
      { area: 'step', party: 0, stepId: 's2', field: 'id' },
    ],
    [
      'tooLong',
      '/tactic/document/parties/0/steps/2/label',
      { area: 'step', party: 0, stepId: 's3', field: 'label' },
    ],
    [
      'invalidTimeRemaining',
      '/tactic/document/parties/0/steps/1/timing/value',
      { area: 'step', party: 0, stepId: 's2', field: 'timing' },
    ],
    [
      'tooLong',
      '/tactic/document/parties/0/steps/0/memo',
      { area: 'step', party: 0, stepId: 's1', field: 'memo' },
    ],
    [
      'tooMany',
      '/tactic/document/parties/0/steps/0/blocks',
      { area: 'step', party: 0, stepId: 's1', field: 'blocks' },
    ],
    [
      'unknownStudent',
      '/tactic/document/parties/0/steps/0/blocks/1/studentId',
      { area: 'block', party: 0, stepId: 's1', blockId: 'b2', field: 'studentId' },
    ],
    [
      'unknownGimmick',
      '/tactic/document/parties/0/steps/1/blocks/0/gimmickId',
      { area: 'block', party: 0, stepId: 's2', blockId: 'b3', field: 'gimmickId' },
    ],
    [
      'unknownExTag',
      '/tactic/document/parties/0/steps/0/blocks/1/exTagId',
      { area: 'block', party: 0, stepId: 's1', blockId: 'b2', field: 'exTagId' },
    ],
    [
      'gimmickOfOtherBoss',
      '/tactic/document/parties/0/steps/1/blocks/1/target/gimmickId',
      { area: 'block', party: 0, stepId: 's2', blockId: 'b4', field: 'target' },
    ],
    [
      'secondTargetSame',
      '/tactic/document/parties/0/steps/0/blocks/1/secondTarget',
      { area: 'block', party: 0, stepId: 's1', blockId: 'b2', field: 'secondTarget' },
    ],
    [
      'unknownStudent',
      '/tactic/document/parties/0/steps/0/blocks/1/secondTarget/studentId',
      { area: 'block', party: 0, stepId: 's1', blockId: 'b2', field: 'secondTarget' },
    ],
    [
      'tooLong',
      '/tactic/document/parties/0/steps/3/blocks/1/variant',
      { area: 'block', party: 0, stepId: 's4', blockId: 'b6', field: 'variant' },
    ],
    [
      'invalidText',
      '/tactic/document/parties/0/steps/3/blocks/0/label',
      { area: 'block', party: 0, stepId: 's4', blockId: 'b5', field: 'label' },
    ],
    [
      'invalidId',
      '/tactic/document/parties/0/steps/3/blocks/0/id',
      { area: 'block', party: 0, stepId: 's4', blockId: 'b5', field: 'id' },
    ],
  ])('%s at %s', (_, path, field) => {
    expect(pathToField(path, SENT)).toEqual(field);
  });

  it('names members, steps and blocks by slot and id, so moving after the save keeps them', () => {
    // Index 1 is s2 in what was sent, whatever the editor holds now.
    expect(pathToField('/tactic/document/parties/0/steps/1/memo', SENT)).toMatchObject({
      stepId: 's2',
    });
  });

  it("points the live rules' breaks at the same fields", () => {
    const twice = structuredClone(SENT);
    twice.document.parties[0].members[1] = { slot: 'special1', studentId: 10001, assist: false };
    twice.document.parties[0].startSkills = [10001];
    const [found, ...more] = compositionBreaks(twice.document);
    expect(more).toEqual([]);
    expect(pathToField(SAVE_DOCUMENT_ROOT + found.path, twice)).toEqual({
      area: 'member',
      party: 0,
      slot: 'special1',
      field: 'studentId',
    });
  });

  it.each([
    ['no pointer', ''],
    ['the body', '/tactic'],
    ['the revision', '/revision'],
    ['an unknown cover field', '/tactic/visibility'],
    ['inside a cover field', '/tactic/title/x'],
    ['a party past the end', '/tactic/document/parties/1/name'],
    ['a party that is not an index', '/tactic/document/parties/01/name'],
    ['a member past the end', '/tactic/document/parties/0/members/2/studentId'],
    ['a start skill past the end', '/tactic/document/parties/0/startSkills/2'],
    ['a step past the end', '/tactic/document/parties/0/steps/4/id'],
    ['a block past the end', '/tactic/document/parties/0/steps/0/blocks/2/studentId'],
    ["a divider's blocks", '/tactic/document/parties/0/steps/2/blocks/0/id'],
    ['an unknown step field', '/tactic/document/parties/0/steps/0/extra'],
    ['an unknown block field', '/tactic/document/parties/0/steps/0/blocks/0/extra'],
    ['an unknown party field', '/tactic/document/parties/0/extra'],
    ['inside a name', '/tactic/document/parties/0/name/0'],
    ['inside a clear time', '/tactic/document/parties/0/clearTime/0'],
    ["the cover clear time, now the parties'", '/tactic/clearTime'],
  ])('has no field for %s', (_, path) => {
    expect(pathToField(path, SENT)).toBeNull();
  });

  it('reads the escapes of a pointer', () => {
    expect(pathToField('/tactic/ti~1tle', SENT)).toBeNull();
    expect(pathToField('/~0tactic/title', SENT)).toBeNull();
  });
});
