import type { TacticContent, TacticEditResponse } from '../../api';
import { defaultPartyName } from '../format';
import { addParty, renameParty, sameContent } from './edit';

// Reading the server's draft (plan step 9, sections 4.3 and 4.4). A draft is the screen's own
// JSON, `{ "v": 2, "tactic": <TacticContent> }`, which the server keeps without reading it as a
// type. The screen therefore looks at the shape before it opens one: what is an object, a list, a
// text or a number, the items that must be there, and the kinds that pick a shape. The values'
// ranges are not looked at: the save does that. A draft of version 1 is moved to 2 first
// ([upgradeDraft], spec 6.3).

/**
 * The draft's shape version. Raise it when an old draft no longer reads as a TacticContent. 2:
 * the starting HP became `{ bars, man }` (spec 6.3).
 */
export const DRAFT_VERSION = 2;

/** The tactic document's `schemaVersion`, the only one the server reads (spec 6.3). */
export const SCHEMA_VERSION = 2;

/** The draft the editor keeps on the server for [content]. Its document says [SCHEMA_VERSION]. */
export function draftOf(content: TacticContent): Record<string, unknown> {
  const tactic =
    content.document.schemaVersion === SCHEMA_VERSION
      ? content
      : { ...content, document: { ...content.document, schemaVersion: SCHEMA_VERSION } };
  return { v: DRAFT_VERSION, tactic };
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

/**
 * Only an EX points at an EX step tag (spec 6.3 "EX 단계 태그"), and only an EX has a second target
 * (spec 6.3 "Second target of an EX block").
 */
const ex: Shape = { ...skill, exTagId: optional(num), secondTarget: optional(target) };
const basic: Shape = { ...skill, exTagId: absent, secondTarget: absent };

/** A copy has no variant (spec 6.3 "사본 블록"), nor a tag. */
const copy: Shape = {
  id: text,
  studentId: num,
  target: optional(target),
  exTagId: absent,
  secondTarget: absent,
};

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
  card: {
    id: text,
    timing,
    blocks: list(block),
    memo: optional(text),
    picture: optional(object({ id: text })),
  },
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
  members: list(
    object({ slot, studentId: num, assist: bool, spec: optional(spec), perfect: optional(bool) }),
  ),
  startSkills: list(num),
  startHp: optional(object({ bars: optional(num), man: optional(num) })),
  steps: list(step),
  /** Spec 6.3 "Clear time per party". */
  clearTime: optional(text),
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
  score: optional(text),
  document: object({ schemaVersion: num, parties: list(party) }),
});

/**
 * One party's `startHp` of version 1, `{ value, unit }`, as version 2 has it (spec 6.3): a number
 * `value` with `unit` "bar" becomes `{ bars }`, with "man" `{ man }`. A draft is not fully filled
 * in, so a missing `startHp` stays missing and one without a number `value`, or with a missing or
 * unknown `unit`, is dropped: the field is empty and the author fills it again. The server's
 * migration (V17) follows the same rule for the drafts it keeps.
 */
function startHpOfVersion1(party: Record<string, unknown>): void {
  if (!Object.hasOwn(party, 'startHp')) return;
  const hp = party.startHp;
  const value = isObject(hp) ? hp.value : undefined;
  const unit = isObject(hp) ? hp.unit : undefined;
  if (typeof value === 'number' && unit === 'bar') party.startHp = { bars: value };
  else if (typeof value === 'number' && unit === 'man') party.startHp = { man: value };
  else Reflect.deleteProperty(party, 'startHp');
}

/**
 * A draft of envelope version 1 as version 2 (spec 6.3 "Drafts"): the starting HP of each party
 * moves by [startHpOfVersion1], a `schemaVersion` in the document becomes 2, and the envelope says
 * `v: 2`. Nothing else changes. Any other draft comes back as it is. [draft] is not changed.
 */
export function upgradeDraft(draft: unknown): unknown {
  if (!isObject(draft) || draft.v !== 1) return draft;
  const copy = structuredClone(draft);
  copy.v = DRAFT_VERSION;
  const tactic = copy.tactic;
  if (!isObject(tactic) || !isObject(tactic.document)) return copy;
  const document = tactic.document;
  if (Object.hasOwn(document, 'schemaVersion')) document.schemaVersion = SCHEMA_VERSION;
  if (Array.isArray(document.parties)) {
    for (const each of document.parties) if (isObject(each)) startHpOfVersion1(each);
  }
  return copy;
}

/** A clear time in milliseconds as the read screen wrote it: mm:ss.SSS, as V17 moves it too. */
function clearTimeOfMs(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1000);
  const millis = ms % 1000;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

/**
 * The tactic info as it is since 2026-12-03 (spec 4.1): 원작자 is gone, and the score and the clear
 * time are text. A draft written before keeps a number score ("4006"), a clear time in
 * milliseconds as the read screen showed it, and no 원작자; the server would refuse the old items.
 */
function withTextInfo(tactic: Record<string, unknown>): void {
  Reflect.deleteProperty(tactic, 'originalAuthor');
  if (typeof tactic.score === 'number') tactic.score = String(tactic.score);
  if (Object.hasOwn(tactic, 'clearTimeMs')) {
    const ms = tactic.clearTimeMs;
    if (typeof ms === 'number' && Number.isInteger(ms) && ms >= 0 && tactic.clearTime == null) {
      tactic.clearTime = clearTimeOfMs(ms);
    }
    Reflect.deleteProperty(tactic, 'clearTimeMs');
  }
}

/**
 * The cover's clear time of a draft written before it moved into the parties (spec 6.3 "Clear time
 * per party"): it goes to the last party, the only one when there is one, unless that party has a
 * time already, and with no party it is dropped. The cover key always goes: the server refuses it.
 */
function clearTimeIntoParty(tactic: Record<string, unknown>): void {
  if (!Object.hasOwn(tactic, 'clearTime')) return;
  const time = tactic.clearTime;
  Reflect.deleteProperty(tactic, 'clearTime');
  const parties = isObject(tactic.document) ? tactic.document.parties : undefined;
  const last: unknown = Array.isArray(parties) ? parties.at(-1) : undefined;
  if (typeof time === 'string' && time.trim() !== '' && isObject(last) && last.clearTime == null) {
    last.clearTime = time;
  }
}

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
export function readDraft(stored: unknown): TacticContent | null {
  const draft = upgradeDraft(stored);
  if (!isObject(draft) || draft.v !== DRAFT_VERSION || !isObject(draft.tactic)) return null;
  const tactic = structuredClone(draft.tactic);
  withTextInfo(tactic);
  clearTimeIntoParty(tactic);
  if (!content(tactic)) return null;
  const read = withoutServerTag(withoutOldStats(tactic as TacticContent));
  // The server reads only the current version; a draft of this envelope has no other.
  read.document.schemaVersion = SCHEMA_VERSION;
  return read;
}

/**
 * What the editor says above itself about the server's draft (direction.md 5.8 "Draft notice"):
 * - `offer`: a readable draft that differs from a saved 편성 that is not empty, which is shown,
 *   locked, until "이어서 편집" or "버리기" is pressed;
 * - `unreadable`: a draft whose shape the screen cannot read, shown the same way with "버리기" only;
 * - `continuing`: the draft is the edited content, after "이어서 편집" or, with `direct`, because
 *   the saved 편성 was empty when the editor opened (spec 14 item 79).
 * [savedAt] is when the server wrote the draft, or null when it does not say.
 */
export type DraftNotice =
  | { kind: 'offer'; savedAt: string | null; draft: TacticContent }
  | { kind: 'unreadable'; savedAt: string | null }
  | { kind: 'continuing'; savedAt: string | null; draft: TacticContent; direct: boolean }
  | null;

/** Whether the notice locks the editor until it is answered (spec 6.1). */
export function locks(notice: DraftNotice): boolean {
  return notice?.kind === 'offer' || notice?.kind === 'unreadable';
}

/**
 * Whether no party of [content] has a member or a step. A proxy for "never saved": it is also true
 * of a private tactic saved with no student (spec 6.1), so the words say what is shown.
 */
export function formationEmpty(content: TacticContent): boolean {
  return content.document.parties.every(
    (party) => party.members.length === 0 && party.steps.length === 0,
  );
}

/**
 * What the editor opens with (spec 6.1, from 2026-12-06): always the saved content. A draft that
 * differs is offered, one that cannot be read is said; a draft equal to the saved content (a row
 * left by the revert before 2026-12-06) opens without a word. The one exception: over an empty
 * saved 편성 a readable draft opens directly, unlocked (spec 14 item 79, confirmed 2026-12-06);
 * an unreadable one is said and locks as anywhere else. `saved` is what "바뀜" is compared with.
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
  const savedAt = response.draftSavedAt ?? null;
  const read = readDraft(response.draft);
  if (read === null) return { saved, edited: saved, notice: { kind: 'unreadable', savedAt } };
  const draft = startingContent(read);
  if (sameContent(saved, draft)) return { saved, edited: saved, notice: null };
  if (formationEmpty(saved)) {
    return { saved, edited: draft, notice: { kind: 'continuing', savedAt, draft, direct: true } };
  }
  return { saved, edited: saved, notice: { kind: 'offer', savedAt, draft } };
}
