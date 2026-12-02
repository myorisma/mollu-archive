import type { TacticContent, TacticEditResponse } from '../../api';
import { defaultPartyName } from '../format';
import { addParty, renameParty, sameContent } from './edit';

// Reading the server's draft (plan step 9, sections 4.3 and 4.4). A draft is the screen's own
// JSON, `{ "v": 1, "tactic": <TacticContent> }`, which the server keeps without reading it as a
// type. The screen therefore looks at the shape before it opens one: what is an object, a list, a
// text or a number, the items that must be there, and the kinds that pick a shape. The values'
// ranges are not looked at: the save does that.

/** The draft's shape version. Raise it when an old draft no longer reads as a TacticContent. */
export const DRAFT_VERSION = 1;

/** The draft the editor keeps on the server for [content]. */
export function draftOf(content: TacticContent): Record<string, unknown> {
  return { v: DRAFT_VERSION, tactic: content };
}

/**
 * The content the editor starts from: a tactic with no party gets one empty party, so the
 * composition window has a party to fill, and a new tactic's one empty party with no name gets its
 * default name "파티1" (plan 3.2d). That is part of the starting point, not an edit: an empty party
 * is nothing to lose, and the first save sends it (plan step 8, 4.3).
 */
export function startingContent(content: TacticContent): TacticContent {
  const { parties } = content.document;
  if (parties.length === 0) return addParty(content);
  const [first] = parties;
  const fresh =
    parties.length === 1 &&
    !first.name &&
    first.members.length === 0 &&
    first.steps.length === 0 &&
    first.startSkills.length === 0;
  return fresh ? renameParty(content, 0, defaultPartyName(0)) : content;
}

type Check = (value: unknown) => boolean;
type Shape = Record<string, Check>;

const text: Check = (value) => typeof value === 'string';
const num: Check = (value) => typeof value === 'number';
const bool: Check = (value) => typeof value === 'boolean';
const optional =
  (check: Check): Check =>
  (value) =>
    value === undefined || value === null || check(value);
const list =
  (check: Check): Check =>
  (value) =>
    Array.isArray(value) && value.every(check);

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const object =
  (shape: Shape): Check =>
  (value) =>
    isObject(value) && Object.entries(shape).every(([key, check]) => check(value[key]));

/** An object whose [key] names one of [shapes], with that shape. */
const kinds =
  (key: string, shapes: Record<string, Shape>): Check =>
  (value) => {
    if (!isObject(value)) return false;
    const kind = value[key];
    return typeof kind === 'string' && Object.hasOwn(shapes, kind) && object(shapes[kind])(value);
  };

const target = kinds('kind', {
  student: { studentId: num },
  boss: {},
  gimmick: { gimmickId: num },
  custom: { label: text },
});

/** A key the shape must not have, which the save would refuse as an unknown property. */
const absent: Check = (value) => value === undefined;

const skill: Shape = {
  id: text,
  studentId: num,
  variant: optional(text),
  target: optional(target),
};

/** Only an EX points at an EX step tag (spec 6.3 "EX 단계 태그"). */
const ex: Shape = { ...skill, exTagId: optional(num) };
const basic: Shape = { ...skill, exTagId: absent };

/** A copy has no variant (spec 6.3 "사본 블록"), nor a tag. */
const copy: Shape = { id: text, studentId: num, target: optional(target), exTagId: absent };

const block = kinds('type', {
  ex,
  basic,
  copy,
  gimmick: { id: text, gimmickId: num },
  custom: { id: text, label: text },
});

const timing = kinds('type', {
  cost: { value: num },
  timeRemaining: { value: text },
  auto: {},
  immediate: {},
  none: {},
});

const step = kinds('kind', {
  card: { id: text, timing, blocks: list(block), memo: optional(text) },
  divider: { id: text, label: text },
});

const spec = object({
  star: optional(num),
  weaponStar: optional(num),
  weaponLevel: optional(num),
  skills: optional(
    object({
      ex: optional(num),
      basic: optional(num),
      enhanced: optional(num),
      sub: optional(num),
    }),
  ),
  equipmentTiers: optional(list(num)),
  uniqueItemTier: optional(num),
  bondRank: optional(num),
  potential: optional(
    object({ maxHp: optional(num), attack: optional(num), healing: optional(num) }),
  ),
});

const SLOT: Shape = {
  striker1: num,
  striker2: num,
  striker3: num,
  striker4: num,
  special1: num,
  special2: num,
};
const slot: Check = (value) => typeof value === 'string' && Object.hasOwn(SLOT, value);

const party = object({
  name: optional(text),
  members: list(object({ slot, studentId: num, assist: bool, spec: optional(spec) })),
  startSkills: list(num),
  startHp: optional(object({ unit: text, value: num })),
  steps: list(step),
});

const content = object({
  title: text,
  description: text,
  bossKey: text,
  content: text,
  terrain: text,
  armorType: text,
  difficulty: text,
  seasonId: optional(num),
  videoUrl: optional(text),
  originalAuthor: optional(text),
  score: optional(num),
  clearTimeMs: optional(num),
  document: object({ schemaVersion: num, parties: list(party) }),
});

/**
 * Takes out a member spec's old `stats` (health, attack and crit numbers), which the potential
 * levels replaced (plan step 9, section 3.2): the server refuses a save that holds it.
 */
function withoutOldStats(read: TacticContent): TacticContent {
  for (const each of read.document.parties) {
    for (const member of each.members) {
      if (member.spec) Reflect.deleteProperty(member.spec, 'stats');
    }
  }
  return read;
}

/**
 * Takes out the server tag, which a draft written before spec v1.25 holds: the tag is gone, and the
 * server refuses a save that still sends it. The draft opens as if it never had one.
 */
function withoutServerTag(read: TacticContent): TacticContent {
  Reflect.deleteProperty(read, 'serverTag');
  return read;
}

/** The content of a stored draft, or null for one of another version or shape. */
export function readDraft(draft: unknown): TacticContent | null {
  if (!isObject(draft) || draft.v !== DRAFT_VERSION || !content(draft.tactic)) return null;
  return withoutServerTag(withoutOldStats(structuredClone(draft.tactic) as TacticContent));
}

/** What the editor says above itself about the draft it found. */
export type DraftNotice =
  | { kind: 'opened'; savedAt: string | null }
  | { kind: 'unreadable' }
  | null;

/**
 * What the editor opens with (plan step 9, 4.4): the draft when there is one and it reads, else
 * the saved content. `saved` is what "바뀜" is compared with. A draft that holds the same as the
 * saved content (after "되돌리기") is opened without a word: there is nothing to tell.
 */
export function openingState(response: TacticEditResponse): {
  saved: TacticContent;
  edited: TacticContent;
  notice: DraftNotice;
} {
  const saved = startingContent(response.tactic);
  if (response.draft === null || response.draft === undefined) {
    return { saved, edited: saved, notice: null };
  }
  const read = readDraft(response.draft);
  if (read === null) return { saved, edited: saved, notice: { kind: 'unreadable' } };
  const edited = startingContent(read);
  if (sameContent(saved, edited)) return { saved, edited: saved, notice: null };
  return { saved, edited, notice: { kind: 'opened', savedAt: response.draftSavedAt ?? null } };
}
