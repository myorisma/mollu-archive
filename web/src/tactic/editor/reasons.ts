import type { Slot, TacticContent, TacticReason } from '../../api';
import { TACTIC_LIMITS } from '../limits';
import { SPEC_PATHS, type SpecPath } from '../spec';

// What the editor says about a refused field (plan step 8, section 4.5): a sentence for each reason
// of the server (spec 6.5), and the editor field that a JSON Pointer of the server points at. The
// live rules (rules.ts) use the same two, so a rule broken while typing and one the server refused
// read alike, at the same place.

/**
 * One sentence for each reason: what is wrong, and how to put it right (direction.md 5.8 "입력칸
 * 아래 오류"). The type makes the list complete: a reason the server adds fails the type check.
 */
const REASONS: Record<TacticReason, string> = {
  // The document's kinds and version: an old screen or a hand-written body.
  unknownKind: '이 화면에서 지원하지 않는 종류입니다. 화면을 새로 고친 뒤 다시 저장해 주세요.',
  unsupportedSchemaVersion:
    '이 화면에서 지원하지 않는 문서 버전입니다. 화면을 새로 고친 뒤 다시 저장해 주세요.',
  // What the document points at.
  unknownStudent: '없는 학생입니다. 다른 학생을 골라 주세요.',
  unknownGimmick: '없는 기믹입니다. 블록을 삭제하거나 다른 기믹을 골라 주세요.',
  unknownExTag: '이 학생의 EX 단계 태그가 아닙니다. 블록을 삭제하거나 다른 태그를 골라 주세요.',
  secondTargetNotAllowed: '대상을 두 명 정할 수 없는 블록입니다. 두 번째 대상을 빼 주세요.',
  secondTargetSame: '두 대상이 같은 학생입니다. 두 번째 대상을 빼고 다시 골라 주세요.',
  gimmickOfOtherBoss: '다른 보스의 기믹입니다. 블록을 삭제하거나 이 보스의 기믹을 골라 주세요.',
  gimmickTargetNotAllowed: '대상을 정할 수 없는 기믹입니다. 대상을 빼 주세요.',
  gimmickTargetNotMember: '기믹의 대상이 이 파티에 없는 학생입니다. 대상을 빼고 다시 골라 주세요.',
  // The composition rules (spec 6.5; plan 3.5).
  startSkillNotMember: '파티에 없는 학생이 시작 스킬에 있습니다. 시작 스킬에서 빼 주세요.',
  multipleAssists: `조력자는 택틱 전체에 ${TACTIC_LIMITS.ASSISTS_PER_TACTIC}명입니다. 다른 조력자를 빼 주세요.`,
  studentTwiceInParty:
    '같은 학생이 한 파티에 두 번 있습니다. 조력자와 내 학생도 같은 학생일 수 없습니다. 한 명을 빼 주세요.',
  studentInTwoParties:
    '앞 파티에 이미 나간 학생입니다. 내 학생은 한 파티에만 쓸 수 있습니다. 다른 학생을 골라 주세요.',
  tooManyStartSkills: `시작 스킬은 ${TACTIC_LIMITS.START_SKILLS}개까지입니다. ${TACTIC_LIMITS.START_SKILLS + 1}번째부터 빼 주세요.`,
  duplicateStartSkill:
    '같은 학생이 시작 스킬에 두 번 있습니다. 한 칸을 비우거나 다른 학생을 골라 주세요.',
  // The boss conditions.
  unknownBoss: '없는 보스입니다. 보스 조건을 다시 골라 주세요.',
  contentNotForBoss: '이 보스에는 없는 콘텐츠입니다. 보스 조건을 다시 골라 주세요.',
  terrainNotForBoss: '이 보스에는 없는 지형입니다. 보스 조건을 다시 골라 주세요.',
  armorTypeNotBossArmor:
    '총력전의 방어 타입은 보스의 방어 타입입니다. 보스 조건을 다시 골라 주세요.',
  difficultyTooHigh: '이 보스와 콘텐츠에는 없는 난이도입니다. 더 낮은 난이도를 골라 주세요.',
  bossNotReleased: '아직 어느 서버에도 나오지 않은 보스입니다. 다른 보스를 골라 주세요.',
  // The season tag.
  unknownSeason: '없는 시즌입니다. 시즌 태그를 다시 골라 주세요.',
  seasonMismatch: '시즌의 보스, 콘텐츠, 지형이 택틱과 다릅니다. 시즌 태그를 다시 골라 주세요.',
  seasonNotRepresentative: '합쳐지기 전의 시즌입니다. 시즌 태그를 다시 골라 주세요.',
  // Sizes and text.
  tooLarge: '택틱이 너무 큽니다. 카드나 블록을 줄여 주세요.',
  tooLong: '글자가 너무 깁니다. 줄여 주세요.',
  tooMany: '개수가 너무 많습니다. 줄여 주세요.',
  invalidVideoUrl: 'YouTube 링크만 받습니다. 링크를 확인해 주세요.',
  invalidText: '쓸 수 없는 글자가 있습니다. 보이지 않는 글자나 줄바꿈을 지워 주세요.',
  numberOutOfRange:
    '올바르지 않은 숫자입니다. 0 이상인지, 소수점 아래가 세 자리 이하인지 확인해 주세요.',
  noUniqueItem: '애용품이 없는 학생입니다. 애용품 칸을 비워 주세요.',
  startHpRequired: '시작 체력을 넣어 주세요.',
  // Ids and the body's shape: the editor makes these, so a refusal means a screen that is out of date.
  invalidId: '카드나 블록의 ID가 잘못됐습니다. 화면을 새로 고친 뒤 다시 저장해 주세요.',
  duplicateId: '같은 ID가 두 번 있습니다. 화면을 새로 고친 뒤 다시 저장해 주세요.',
  unknownProperty:
    '이 화면에서 지원하지 않는 항목이 있습니다. 화면을 새로 고친 뒤 다시 저장해 주세요.',
  invalidValue: '올바르지 않은 값입니다. 값을 다시 골라 주세요.',
  duplicateProperty: '같은 항목이 두 번 있습니다. 화면을 새로 고친 뒤 다시 저장해 주세요.',
  duplicateSlot: '한 자리에 학생이 둘 있습니다. 한 명을 빼 주세요.',
  invalidTimeRemaining: '남은 시간은 03:30.000처럼 분:초.밀리초로 입력해 주세요.',
  publishConditionUnmet:
    '공개하려면 제목이 있고, 학생이 한 명 이상 있는 파티가 있어야 합니다. 제목을 쓰거나 학생을 편성해 주세요.',
  malformedJson: '보낸 내용을 서버가 읽지 못했습니다. 화면을 새로 고친 뒤 다시 저장해 주세요.',
  unknownPicture: '없는 그림입니다. 그림을 다시 등록해 주세요.',
  duplicatePicture: '같은 그림이 다른 카드에도 있습니다. 한 카드에서 지워 주세요.',
  pictureQuota: '그림이 너무 많습니다. 카드 그림을 줄여 주세요.',
};

/** What the editor says for a reason it does not know (a newer server). */
export const UNKNOWN_REASON = '저장할 수 없는 값입니다. 값을 확인해 주세요.';

/** The sentence for [reason], or [UNKNOWN_REASON]. */
export function reasonText(reason: string): string {
  return Object.hasOwn(REASONS, reason) ? REASONS[reason as TacticReason] : UNKNOWN_REASON;
}

/**
 * A field of the editor that an error points at. Members, steps and blocks are named by their slot
 * and ids, not their places, so an error stays on its field when the editor moves things after
 * the save (plan 4.5). Parties have no id and keep their place.
 */
export type EditorField =
  | {
      area: 'cover';
      field: 'title' | 'description' | 'videoUrl' | 'score' | 'seasonId';
    }
  | { area: 'boss'; field: 'bossKey' | 'content' | 'terrain' | 'armorType' | 'difficulty' }
  /** The document as a whole: its size or version. */
  | { area: 'document' }
  /** The party list: its count, or the publish condition's "a party with a student". */
  | { area: 'parties' }
  | { area: 'party'; party: number; field: 'name' | 'members' | 'startHp' | 'steps' | 'clearTime' }
  | {
      area: 'member';
      party: number;
      slot: Slot;
      field: 'studentId' | 'assist' | 'slot' | 'spec';
      /** The value of the spec the pointer names, when it names one the window has. */
      spec?: SpecPath;
    }
  /** One slot of the start order, from 0, or the whole order with a null slot. */
  | { area: 'startSkills'; party: number; slot: number | null }
  | {
      area: 'step';
      party: number;
      stepId: string;
      field: 'id' | 'label' | 'timing' | 'memo' | 'blocks';
    }
  | {
      area: 'block';
      party: number;
      stepId: string;
      blockId: string;
      field:
        | 'id'
        | 'studentId'
        | 'exTagId'
        | 'gimmickId'
        | 'label'
        | 'variant'
        | 'target'
        | 'secondTarget';
    };

const COVER_FIELDS = new Set(['title', 'description', 'videoUrl', 'score', 'seasonId']);
const BOSS_FIELDS = new Set(['bossKey', 'content', 'terrain', 'armorType', 'difficulty']);
const PARTY_FIELDS = new Set(['name', 'members', 'startHp', 'steps', 'clearTime']);
const MEMBER_FIELDS = new Set(['studentId', 'assist', 'slot', 'spec']);
const STEP_FIELDS = new Set(['id', 'label', 'timing', 'memo', 'blocks']);
const BLOCK_FIELDS = new Set([
  'id',
  'studentId',
  'exTagId',
  'gimmickId',
  'label',
  'variant',
  'target',
  'secondTarget',
]);

/** A JSON Pointer's tokens (RFC 6901), or null when it does not start with "/". */
function tokens(pointer: string): string[] | null {
  if (!pointer.startsWith('/')) return null;
  return pointer
    .slice(1)
    .split('/')
    .map((token) => token.replaceAll('~1', '/').replaceAll('~0', '~'));
}

/** A list index as a pointer writes it: digits, no sign, no leading zero. */
function index(token: string | undefined): number | null {
  return token !== undefined && /^(0|[1-9][0-9]*)$/.test(token) ? Number(token) : null;
}

/** The spec value that the rest of a pointer after "spec" names; a whole list is its first. */
function specPath(rest: readonly string[]): SpecPath | undefined {
  const named = rest.join('.');
  const path = named === 'equipmentTiers' ? 'equipmentTiers.0' : named;
  return SPEC_PATHS.find((each) => each === path);
}

/**
 * The editor field that the server's pointer [path] points at (plan 4.5), in the content [sent]
 * that the refused save sent. The pointers start at the save body ("/tactic/document/parties/0/
 * members/1/studentId"); deeper parts go to the field they are in ("/startHp/bars" is the start
 * health, "/blocks/0/target/studentId" the block's target). Null for a pointer the editor has no
 * field for, or that points past what [sent] has: the error panel lists it alone.
 */
export function pathToField(path: string, sent: TacticContent): EditorField | null {
  const parts = tokens(path);
  if (parts === null || parts[0] !== 'tactic') return null;
  const [, key, ...rest] = parts;
  if (key === undefined) return null;
  if (COVER_FIELDS.has(key) && rest.length === 0) {
    return { area: 'cover', field: key as Extract<EditorField, { area: 'cover' }>['field'] };
  }
  if (BOSS_FIELDS.has(key) && rest.length === 0) {
    return { area: 'boss', field: key as Extract<EditorField, { area: 'boss' }>['field'] };
  }
  if (key !== 'document') return null;

  const [partiesKey, partyToken, partyKey, ...inParty] = rest;
  if (partiesKey === undefined || partiesKey === 'schemaVersion') {
    return rest.length <= 1 ? { area: 'document' } : null;
  }
  if (partiesKey !== 'parties') return null;
  if (partyToken === undefined) return { area: 'parties' };
  const p = index(partyToken);
  const party = p === null ? undefined : sent.document.parties[p];
  if (p === null || party === undefined) return null;
  if (partyKey === undefined) return null;

  if (partyKey === 'startSkills') {
    if (inParty.length === 0) return { area: 'startSkills', party: p, slot: null };
    const s = index(inParty[0]);
    if (s === null || s >= party.startSkills.length || inParty.length > 1) return null;
    return { area: 'startSkills', party: p, slot: s };
  }
  if (!PARTY_FIELDS.has(partyKey)) return null;
  const [itemToken, itemKey, ...inItem] = inParty;
  if (
    itemToken === undefined ||
    partyKey === 'name' ||
    partyKey === 'clearTime' ||
    partyKey === 'startHp'
  ) {
    if ((partyKey === 'name' || partyKey === 'clearTime') && inParty.length > 0) return null;
    return {
      area: 'party',
      party: p,
      field: partyKey as Extract<EditorField, { area: 'party' }>['field'],
    };
  }

  if (partyKey === 'members') {
    const m = index(itemToken);
    const member = m === null ? undefined : party.members[m];
    if (member === undefined || itemKey === undefined || !MEMBER_FIELDS.has(itemKey)) return null;
    if (itemKey !== 'spec' && inItem.length > 0) return null;
    const field = {
      area: 'member',
      party: p,
      slot: member.slot,
      field: itemKey as Extract<EditorField, { area: 'member' }>['field'],
    } as const;
    const spec = specPath(inItem);
    return spec === undefined ? field : { ...field, spec };
  }

  // The steps.
  const s = index(itemToken);
  const step = s === null ? undefined : party.steps[s];
  if (step === undefined || itemKey === undefined) return null;
  if (itemKey === 'blocks' && inItem.length > 0 && step.kind === 'card') {
    const [blockToken, blockKey, ...inBlock] = inItem;
    const b = index(blockToken);
    const block = b === null ? undefined : step.blocks[b];
    if (block === undefined || blockKey === undefined || !BLOCK_FIELDS.has(blockKey)) return null;
    if (blockKey !== 'target' && blockKey !== 'secondTarget' && inBlock.length > 0) return null;
    return {
      area: 'block',
      party: p,
      stepId: step.id,
      blockId: block.id,
      field: blockKey as Extract<EditorField, { area: 'block' }>['field'],
    };
  }
  if (!STEP_FIELDS.has(itemKey)) return null;
  if (itemKey !== 'timing' && inItem.length > 0) return null;
  return {
    area: 'step',
    party: p,
    stepId: step.id,
    field: itemKey as Extract<EditorField, { area: 'step' }>['field'],
  };
}
