import type {
  ArmorType,
  Block,
  CardStep,
  Content,
  Difficulty,
  DividerStep,
  Member,
  MemberSpec,
  Party,
  Season,
  Slot,
  StartHp,
  Step,
  TacticContent,
  Target,
  Terrain,
  Timing,
} from '../../api';
import { defaultPartyName } from '../format';
import { TACTIC_LIMITS } from '../limits';
import { SLOTS } from '../slots';
import { readSpec, type SpecPath } from '../spec';

// The editor's actions as pure functions over the content being edited (plan step 8, section 4.3).
// Each takes a content and gives a new one; the one it was given is never changed, so the editor's
// state keeps the saved content beside the edited one. An action that cannot apply (an index past
// the end, a step that is not there, a list at its limit) gives the same content back.
//
// The editor's reducer calls these. Step 9's drag and drop calls the same "move" functions once,
// when a thing is dropped (spec 10, step 9, notes 1 and 2).

/** A new id for a step or a block: given when it is made and never changed (spec 6.3). */
export function newId(): string {
  return crypto.randomUUID();
}

export { SLOTS };

// ---- small helpers ----

function withDocumentParties(content: TacticContent, parties: Party[]): TacticContent {
  return { ...content, document: { ...content.document, parties } };
}

function updateParty(
  content: TacticContent,
  index: number,
  change: (party: Party) => Party,
): TacticContent {
  const party = content.document.parties[index];
  if (party === undefined) return content;
  const changed = change(party);
  if (changed === party) return content;
  return withDocumentParties(
    content,
    content.document.parties.map((each, at) => (at === index ? changed : each)),
  );
}

/** [list] with the item at [from] moved to [to], or [list] itself when either is out of range. */
export function moved<T>(list: readonly T[], from: number, to: number): readonly T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const copy = [...list];
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return copy;
}

/** [object] without the key [key], for an optional field cleared. */
function without<T extends object, K extends keyof T>(object: T, key: K): T {
  const copy = { ...object };
  Reflect.deleteProperty(copy, key);
  return copy;
}

function updateStep(
  content: TacticContent,
  party: number,
  stepId: string,
  change: (step: Step) => Step,
): TacticContent {
  return updateParty(content, party, (each) => {
    const at = each.steps.findIndex((step) => step.id === stepId);
    if (at < 0) return each;
    const changed = change(each.steps[at]);
    if (changed === each.steps[at]) return each;
    return { ...each, steps: each.steps.map((step, i) => (i === at ? changed : step)) };
  });
}

function updateCard(
  content: TacticContent,
  party: number,
  stepId: string,
  change: (card: CardStep) => CardStep,
): TacticContent {
  return updateStep(content, party, stepId, (step) => (step.kind === 'card' ? change(step) : step));
}

function updateBlock(
  content: TacticContent,
  party: number,
  stepId: string,
  blockId: string,
  change: (block: Block) => Block,
): TacticContent {
  return updateCard(content, party, stepId, (card) => {
    const at = card.blocks.findIndex((block) => block.id === blockId);
    if (at < 0) return card;
    const changed = change(card.blocks[at]);
    if (changed === card.blocks[at]) return card;
    return { ...card, blocks: card.blocks.map((block, i) => (i === at ? changed : block)) };
  });
}

// ---- parties ----

/**
 * A party at the end with its default name "파티N" written in (plan 3.2d), no members and no steps;
 * nothing past [TACTIC_LIMITS.PARTIES].
 */
export function addParty(content: TacticContent): TacticContent {
  const { parties } = content.document;
  if (parties.length >= TACTIC_LIMITS.PARTIES) return content;
  return withDocumentParties(content, [
    ...parties,
    { name: defaultPartyName(parties.length), members: [], startSkills: [], steps: [] },
  ]);
}

/**
 * The parties in their new places, [from] giving each one's place before. A name nobody changed,
 * which is exactly the default name of its place before, follows its new place; any other name
 * stays (plan 3.2d).
 */
function renumbered(parties: readonly Party[], from: readonly number[]): Party[] {
  return parties.map((party, at) =>
    party.name === defaultPartyName(from[at]) && from[at] !== at
      ? { ...party, name: defaultPartyName(at) }
      : party,
  );
}

/**
 * The parties a composition of 보스 통계 hands over (spec 11.2 "From a composition to tactics"), each
 * with its default name, no steps and no start order; only into a tactic with no member yet, so an
 * edited one is never overwritten. Nothing past [TACTIC_LIMITS.PARTIES]; an empty party is left out.
 */
export function handParties(content: TacticContent, parties: readonly Member[][]): TacticContent {
  const handed = parties.filter((members) => members.length > 0).slice(0, TACTIC_LIMITS.PARTIES);
  if (handed.length === 0 || content.document.parties.some((party) => party.members.length > 0))
    return content;
  return withDocumentParties(
    content,
    handed.map((members, at) => ({
      name: defaultPartyName(at),
      members: bySlot(members),
      startSkills: [],
      steps: [],
    })),
  );
}

/** Removes the party with its steps and blocks; the default names after it move up. */
export function removeParty(content: TacticContent, index: number): TacticContent {
  const { parties } = content.document;
  if (index < 0 || index >= parties.length) return content;
  const kept = parties.flatMap((party, at) => (at === index ? [] : [{ party, at }]));
  return withDocumentParties(
    content,
    renumbered(
      kept.map(({ party }) => party),
      kept.map(({ at }) => at),
    ),
  );
}

/** The party's name; an empty one is no name, and the screen shows "파티N" (spec 6.3). */
export function renameParty(content: TacticContent, index: number, name: string): TacticContent {
  return updateParty(content, index, (party) =>
    name === '' ? without(party, 'name') : { ...party, name },
  );
}

/** Moves a party; the default names follow the new places, as in [removeParty]. */
export function moveParty(content: TacticContent, from: number, to: number): TacticContent {
  const { parties } = content.document;
  const places = moved(
    parties.map((_, at) => at),
    from,
    to,
  );
  if (places.every((place, at) => place === at)) return content;
  return withDocumentParties(
    content,
    renumbered(
      places.map((place) => parties[place]),
      places,
    ),
  );
}

// ---- members ----

function bySlot(members: readonly Member[]): Member[] {
  return [...members].sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot));
}

/** The party's start order without the students no member is any more (spec 6.5-3). */
function startSkillsOfMembers(party: Party): Party {
  const ids = new Set(party.members.map((member) => member.studentId));
  const kept = party.startSkills.filter((id) => ids.has(id));
  return kept.length === party.startSkills.length ? party : { ...party, startSkills: kept };
}

function putMember(content: TacticContent, index: number, member: Member): TacticContent {
  return updateParty(content, index, (party) =>
    startSkillsOfMembers({
      ...party,
      members: bySlot([...party.members.filter((each) => each.slot !== member.slot), member]),
    }),
  );
}

/**
 * The party's own student [studentId] in [slot], in place of whoever was there. A start skill of
 * the student who left goes too. Whether the student may be there is the rules' (rules.ts): the
 * picker leaves out those who may not, and a document that breaks a rule shows why.
 */
export function setMember(
  content: TacticContent,
  index: number,
  slot: Slot,
  studentId: number,
): TacticContent {
  return putMember(content, index, { slot, studentId, assist: false });
}

/** The borrowed student [studentId] in [slot], with the assist mark. */
export function setAssist(
  content: TacticContent,
  index: number,
  slot: Slot,
  studentId: number,
): TacticContent {
  return putMember(content, index, { slot, studentId, assist: true });
}

/**
 * Empties [slot], and the start order loses the student (spec 6.5-3). The student's blocks stay:
 * the server does not ask whether a block's student is a member (plan 4.3).
 */
export function clearMember(content: TacticContent, index: number, slot: Slot): TacticContent {
  return updateParty(content, index, (party) => {
    if (!party.members.some((member) => member.slot === slot)) return party;
    return startSkillsOfMembers({
      ...party,
      members: party.members.filter((member) => member.slot !== slot),
    });
  });
}

function updateMember(
  content: TacticContent,
  index: number,
  slot: Slot,
  change: (member: Member) => Member,
): TacticContent {
  return updateParty(content, index, (party) => {
    const member = party.members.find((each) => each.slot === slot);
    if (member === undefined) return party;
    const changed = change(member);
    if (changed === member) return party;
    return { ...party, members: party.members.map((each) => (each === member ? changed : each)) };
  });
}

/** [spec] with [value] at [path], or without it for null; a group left empty goes with it. */
export function changedSpec(spec: MemberSpec, path: SpecPath, value: number | null): MemberSpec {
  const [key, sub] = path.split('.') as [keyof MemberSpec, string | undefined];
  const next: Record<string, unknown> = { ...spec };
  if (key === 'equipmentTiers') {
    // The list's places are the equipment slots, with no gap (spec 6.3): emptying one empties
    // those behind it too, and one behind an empty slot cannot be written.
    const tiers = (spec.equipmentTiers ?? []).slice(0, TACTIC_LIMITS.EQUIPMENT_TIERS);
    const at = Number(sub);
    if (value === null) tiers.length = Math.min(at, tiers.length);
    else if (at > tiers.length || at >= TACTIC_LIMITS.EQUIPMENT_TIERS) return spec;
    else tiers[at] = value;
    if (tiers.length > 0) next[key] = tiers;
    else delete next[key];
  } else if (sub !== undefined) {
    const group = { ...(spec[key] as Record<string, number | null> | null | undefined) };
    if (value === null) delete group[sub];
    else group[sub] = value;
    if (Object.values(group).some((each) => each != null)) next[key] = group;
    else delete next[key];
  } else if (value === null) delete next[key];
  else next[key] = value;
  return next as MemberSpec;
}

/**
 * One value of a member's spec (plan step 9, 4.5), the member named by its slot; null takes it out.
 * An empty item is left out, not written as null, and so is a spec with nothing in it (spec 6.3
 * "비운 항목"). The range is not looked at here: the rules show it and the server refuses it.
 */
export function setSpec(
  content: TacticContent,
  index: number,
  slot: Slot,
  path: SpecPath,
  value: number | null,
): TacticContent {
  return updateMember(content, index, slot, (member) => {
    const spec = member.spec ?? {};
    if ((readSpec(spec, path) ?? null) === value) return member;
    const next = changedSpec(spec, path, value);
    if (next === spec) return member;
    return Object.keys(next).length === 0 ? without(member, 'spec') : { ...member, spec: next };
  });
}

/** Several values of one member's spec at once, in their order, as [setSpec] puts each. */
export function setSpecValues(
  content: TacticContent,
  index: number,
  slot: Slot,
  values: readonly (readonly [SpecPath, number | null])[],
): TacticContent {
  return values.reduce((now, [path, value]) => setSpec(now, index, slot, path, value), content);
}

/**
 * A member's whole spec at once, or none for null (plan 3.4, 3.6). An empty spec is left out, as
 * [setSpec] does.
 */
export function setMemberSpec(
  content: TacticContent,
  index: number,
  slot: Slot,
  spec: MemberSpec | null | undefined,
): TacticContent {
  return updateMember(content, index, slot, (member) => {
    if (sameContent(member.spec ?? null, spec ?? null)) return member;
    return spec == null || Object.keys(spec).length === 0
      ? without(member, 'spec')
      : { ...member, spec };
  });
}

/** [members] back in the party that still holds [from], wherever it is now; none, no change. */
export function restoreMembers(
  content: TacticContent,
  from: readonly Member[],
  members: readonly Member[],
): TacticContent {
  const index = content.document.parties.findIndex((party) => party.members === from);
  return updateParty(content, index, (party) => ({ ...party, members: [...members] }));
}

/**
 * A member's "퍼펙트 적용" (direction.md 27, spec 6.3 `perfect`): only the mark. The stored spec
 * stays as it is under it and the screens show the 퍼펙트 values while it is on ([shownSpec]), so
 * off brings the stored values back.
 */
export function setPerfect(
  content: TacticContent,
  index: number,
  slot: Slot,
  perfect: boolean,
): TacticContent {
  return updateMember(content, index, slot, (member) => {
    if (!perfect) return 'perfect' in member ? without(member, 'perfect') : member;
    return member.perfect === true ? member : { ...member, perfect: true };
  });
}

/** The start order, no more than [TACTIC_LIMITS.START_SKILLS] (plan 3.4b). */
export function setStartSkills(
  content: TacticContent,
  index: number,
  studentIds: readonly number[],
): TacticContent {
  return updateParty(content, index, (party) => ({
    ...party,
    startSkills: studentIds.slice(0, TACTIC_LIMITS.START_SKILLS),
  }));
}

/**
 * Puts [member] back in its slot: the undo of a removal (plan 3.2b 되돌리기), spec values and all.
 * Only what the removal changed comes back: the member, and its start skill at its place in the
 * order [startSkills] it left, before the first one that came after it and is still there. Other
 * changes to the order since then stay. A slot filled since stays as it is, and a full order
 * takes no more (spec 6.5-3).
 */
export function restoreMember(
  content: TacticContent,
  index: number,
  member: Member,
  startSkills: readonly number[],
): TacticContent {
  return updateParty(content, index, (party) => {
    if (party.members.some((each) => each.slot === member.slot)) return party;
    const id = member.studentId;
    const back = { ...party, members: bySlot([...party.members, member]) };
    const was = startSkills.indexOf(id);
    const order = party.startSkills;
    if (was < 0 || order.includes(id) || order.length >= TACTIC_LIMITS.START_SKILLS) {
      return startSkillsOfMembers(back);
    }
    const after = startSkills.slice(was + 1).find((each) => order.includes(each));
    const at = after === undefined ? order.length : order.indexOf(after);
    return startSkillsOfMembers({
      ...back,
      startSkills: [...order.slice(0, at), id, ...order.slice(at)],
    });
  });
}

/**
 * The member at [slot] as the other form [studentId] of the same student (plan 3.2b "폼 변환
 * 학생", 3.2e): the spec values and the assist mark stay, and a start skill of the member is the
 * new form's at the same place. The document has no field for the form: the student id is it.
 */
export function switchForm(
  content: TacticContent,
  index: number,
  slot: Slot,
  studentId: number,
): TacticContent {
  return updateParty(content, index, (party) => {
    const member = party.members.find((each) => each.slot === slot);
    if (member === undefined || member.studentId === studentId) return party;
    return {
      ...party,
      members: party.members.map((each) => (each === member ? { ...each, studentId } : each)),
      startSkills: party.startSkills.map((id) => (id === member.studentId ? studentId : id)),
    };
  });
}

/** The start order with the student at [from] moved to [to] (plan 3.4b, the selected skill row). */
export function moveStartSkill(
  content: TacticContent,
  index: number,
  from: number,
  to: number,
): TacticContent {
  return updateParty(content, index, (party) => {
    const order = [...party.startSkills];
    if (from === to || from < 0 || to < 0 || from >= order.length || to >= order.length) {
      return party;
    }
    const [moved] = order.splice(from, 1);
    order.splice(to, 0, moved);
    return { ...party, startSkills: order };
  });
}

/** The boss's health when the party goes in, or none. */
export function setStartHp(
  content: TacticContent,
  index: number,
  startHp: StartHp | null,
): TacticContent {
  return updateParty(content, index, (party) =>
    startHp === null ? without(party, 'startHp') : { ...party, startHp },
  );
}

/** The party's clear time (spec 6.3 "Clear time per party"); null removes the key. */
export function setClearTime(
  content: TacticContent,
  index: number,
  clearTime: string | null,
): TacticContent {
  // Emptying a field that holds no time is no edit, so no undo step that undoes nothing.
  if (clearTime === null && content.document.parties[index]?.clearTime == null) return content;
  return updateParty(content, index, (party) =>
    clearTime === null ? without(party, 'clearTime') : { ...party, clearTime },
  );
}

// ---- steps ----

/** [step] right after the step [after], or at the end without one or when it is not there. */
function insertStep(
  content: TacticContent,
  index: number,
  after: string | null,
  step: Step,
): TacticContent {
  const steps = content.document.parties[index]?.steps ?? [];
  const at = after === null ? -1 : steps.findIndex((each) => each.id === after);
  return insertStepAt(content, index, at < 0 ? steps.length : at + 1, step);
}

/** [step] at [at] in the party's order. */
function insertStepAt(
  content: TacticContent,
  index: number,
  at: number,
  step: Step,
): TacticContent {
  return updateParty(content, index, (party) => {
    if (party.steps.length >= TACTIC_LIMITS.STEPS_PER_PARTY) return party;
    const steps = [...party.steps];
    steps.splice(at, 0, step);
    return { ...party, steps };
  });
}

/** A card with no timing, no blocks and no memo, after the step [after] (design 5.8). */
export function addCard(
  content: TacticContent,
  index: number,
  after: string | null,
  id: string = newId(),
): TacticContent {
  const card: CardStep = { kind: 'card', id, timing: { type: 'none' }, blocks: [] };
  return insertStep(content, index, after, card);
}

/** An empty card at [at] in the party's order: where a palette block dropped between steps goes. */
export function addCardAt(
  content: TacticContent,
  index: number,
  at: number,
  id: string = newId(),
): TacticContent {
  const card: CardStep = { kind: 'card', id, timing: { type: 'none' }, blocks: [] };
  return insertStepAt(content, index, at, card);
}

/** A divider after the step [after]. */
export function addDivider(
  content: TacticContent,
  index: number,
  after: string | null,
  label = '',
  id: string = newId(),
): TacticContent {
  const divider: DividerStep = { kind: 'divider', id, label };
  return insertStep(content, index, after, divider);
}

/** Removes a card with its blocks, or a divider. */
export function removeStep(content: TacticContent, index: number, stepId: string): TacticContent {
  return updateParty(content, index, (party) => {
    const steps = party.steps.filter((step) => step.id !== stepId);
    return steps.length === party.steps.length ? party : { ...party, steps };
  });
}

/** Moves a step from [from] to [to] in the party's order. The step keeps its id. */
export function moveStep(
  content: TacticContent,
  index: number,
  from: number,
  to: number,
): TacticContent {
  return updateParty(content, index, (party) => {
    const steps = moved(party.steps, from, to);
    return steps === party.steps ? party : { ...party, steps: [...steps] };
  });
}

export function setTiming(
  content: TacticContent,
  index: number,
  stepId: string,
  timing: Timing,
): TacticContent {
  return updateCard(content, index, stepId, (card) => ({ ...card, timing }));
}

/** The card's memo; an empty one is no memo. */
export function setMemo(
  content: TacticContent,
  index: number,
  stepId: string,
  memo: string,
): TacticContent {
  return updateCard(content, index, stepId, (card) =>
    memo === '' ? without(card, 'memo') : { ...card, memo },
  );
}

/** The card's picture (plan 2026-12-08-card-pictures, 3.1); null takes it off. */
export function setPicture(
  content: TacticContent,
  index: number,
  stepId: string,
  picture: { id: string } | null,
): TacticContent {
  return updateCard(content, index, stepId, (card) => {
    if (picture === null) return card.picture == null ? card : without(card, 'picture');
    return card.picture?.id === picture.id ? card : { ...card, picture };
  });
}

export function setDividerLabel(
  content: TacticContent,
  index: number,
  stepId: string,
  label: string,
): TacticContent {
  return updateStep(content, index, stepId, (step) =>
    step.kind === 'divider' ? { ...step, label } : step,
  );
}

// ---- blocks ----

/** What a palette chip puts at a card's end (plan 4.12, details 1 and 2): a block without its id. */
export type NewBlock =
  /** An EX, or with [exTagId] one of the student's EX step tags (spec 6.3). The plain EX that
   * follows a tag's block is its own block: the palette does not put it in by itself. */
  | { type: 'ex'; studentId: number; exTagId?: number }
  | { type: 'basic'; studentId: number }
  | { type: 'copy'; studentId: number }
  | { type: 'gimmick'; gimmickId: number }
  | { type: 'custom'; label: string };

/**
 * The palette's block in the card [stepId], before its block [at] (a drop) or at its end (a press);
 * nothing past [TACTIC_LIMITS.BLOCKS_PER_CARD].
 */
export function addBlock(
  content: TacticContent,
  index: number,
  stepId: string,
  block: NewBlock,
  id: string = newId(),
  at?: number,
): TacticContent {
  return updateCard(content, index, stepId, (card) => {
    if (card.blocks.length >= TACTIC_LIMITS.BLOCKS_PER_CARD) return card;
    const blocks = [...card.blocks];
    blocks.splice(at ?? blocks.length, 0, { ...block, id });
    return { ...card, blocks };
  });
}

export function removeBlock(
  content: TacticContent,
  index: number,
  stepId: string,
  blockId: string,
): TacticContent {
  return updateCard(content, index, stepId, (card) => {
    const blocks = card.blocks.filter((block) => block.id !== blockId);
    return blocks.length === card.blocks.length ? card : { ...card, blocks };
  });
}

/** A block's place: its card and its index there. */
export type BlockPlace = { stepId: string; index: number };

function cardOf(party: Party | undefined, stepId: string): CardStep | undefined {
  const step = party?.steps.find((each) => each.id === stepId);
  return step?.kind === 'card' ? step : undefined;
}

/**
 * Moves a block from [from] to [to], in its card or to another card of the party (step 9, 4.1).
 * [to].index is the block's index once it is there. The block keeps its id. A card that holds
 * [TACTIC_LIMITS.BLOCKS_PER_CARD] blocks takes no more.
 */
export function moveBlock(
  content: TacticContent,
  index: number,
  from: BlockPlace,
  to: BlockPlace,
): TacticContent {
  if (from.stepId === to.stepId) {
    return updateCard(content, index, from.stepId, (card) => {
      const blocks = moved(card.blocks, from.index, to.index);
      return blocks === card.blocks ? card : { ...card, blocks: [...blocks] };
    });
  }
  const party = content.document.parties[index];
  const block = cardOf(party, from.stepId)?.blocks[from.index];
  const target = cardOf(party, to.stepId);
  if (block === undefined || target === undefined) return content;
  if (target.blocks.length >= TACTIC_LIMITS.BLOCKS_PER_CARD) return content;
  if (to.index < 0 || to.index > target.blocks.length) return content;
  const without = updateCard(content, index, from.stepId, (card) => ({
    ...card,
    blocks: card.blocks.filter((_, at) => at !== from.index),
  }));
  return updateCard(without, index, to.stepId, (card) => {
    const blocks = [...card.blocks];
    blocks.splice(to.index, 0, block);
    return { ...card, blocks };
  });
}

/**
 * The student of an EX, basic skill or copy block. An EX's step tag is the student's own (spec 6.5
 * 2), so it goes when the student changes and stays when the student is the same; a second target
 * goes with the tag (spec 6.3).
 */
export function setBlockStudent(
  content: TacticContent,
  index: number,
  stepId: string,
  blockId: string,
  studentId: number,
): TacticContent {
  return updateBlock(content, index, stepId, blockId, (block) => {
    if (block.type === 'ex' && block.exTagId != null && block.studentId !== studentId) {
      const { exTagId: _gone, secondTarget: _second, ...rest } = block;
      return { ...rest, studentId };
    }
    return block.type === 'ex' || block.type === 'basic' || block.type === 'copy'
      ? { ...block, studentId }
      : block;
  });
}

/**
 * Whom a skill block is used on, or a 퇴각 block's student (spec 6.3), or no one. An EX's second
 * target moves into the first place when the first is taken out, and goes when the first becomes
 * one that is no student (spec 6.3 "Second target of an EX block").
 */
export function setTarget(
  content: TacticContent,
  index: number,
  stepId: string,
  blockId: string,
  target: Target | null,
): TacticContent {
  return updateBlock(content, index, stepId, blockId, (block) => {
    if (block.type === 'custom') return block;
    if (block.type === 'ex' && block.secondTarget != null) {
      const rest = without(block, 'secondTarget');
      if (target === null) return { ...rest, target: block.secondTarget };
      return target.kind === 'student' ? { ...block, target } : { ...rest, target };
    }
    return target === null ? without(block, 'target') : { ...block, target };
  });
}

/**
 * An EX's second target, beside a student target (spec 6.3), or none. Whether the tag takes two is
 * the caller's: the editor offers the place only then.
 */
export function setSecondTarget(
  content: TacticContent,
  index: number,
  stepId: string,
  blockId: string,
  target: Target | null,
): TacticContent {
  return updateBlock(content, index, stepId, blockId, (block) => {
    if (block.type !== 'ex' || block.target?.kind !== 'student') return block;
    return target === null ? without(block, 'secondTarget') : { ...block, secondTarget: target };
  });
}

/** The text of a written-in block. */
export function setCustomLabel(
  content: TacticContent,
  index: number,
  stepId: string,
  blockId: string,
  label: string,
): TacticContent {
  return updateBlock(content, index, stepId, blockId, (block) =>
    block.type === 'custom' ? { ...block, label } : block,
  );
}

// ---- the cover ----

/** The cover's fields that nothing else depends on (plan decision 1). */
export type CoverField = 'title' | 'description' | 'videoUrl' | 'score' | 'seasonId';

/** A cover field; null clears an optional one. */
export function setCover<K extends CoverField>(
  content: TacticContent,
  field: K,
  value: TacticContent[K],
): TacticContent {
  return { ...content, [field]: value };
}

/** The five boss conditions (spec 6.5-4). */
export type BossConditions = {
  bossKey: string;
  content: Content;
  terrain: Terrain;
  armorType: ArmorType;
  difficulty: Difficulty;
};

/**
 * The result of a change that may take the season tag off: the content, and whether the tag went,
 * which the editor says once (spec 6.5 "맞지 않게 된 시즌 태그는 편집기가 지우고 알린다").
 */
export type SeasonFit = { content: TacticContent; seasonCleared: boolean };

/**
 * Whether [season] may tag [content] (spec 6.5-6, the server's checkSeason): the same boss, content
 * and terrain, and a grand assault's armor type among the season's. The list holds merged seasons
 * by the rows that represent them, so any of them is a tag the server takes.
 */
export function seasonFits(content: TacticContent, season: Season): boolean {
  return (
    season.bossKey === content.bossKey &&
    season.content === content.content &&
    season.terrain === content.terrain &&
    (content.content !== 'grand_assault' ||
      season.armorTypes.some((each) => each.armorType === content.armorType))
  );
}

/**
 * Takes the season tag off when it no longer fits. A season the list [seasons] lacks is left: the
 * editor cannot tell, and the server decides on save.
 */
function fitSeason(content: TacticContent, seasons: readonly Season[]): SeasonFit {
  if (content.seasonId == null) return { content, seasonCleared: false };
  const season = seasons.find((each) => each.id === content.seasonId);
  if (season === undefined || seasonFits(content, season)) {
    return { content, seasonCleared: false };
  }
  return { content: { ...content, seasonId: null }, seasonCleared: true };
}

export function setBossConditions(
  content: TacticContent,
  conditions: BossConditions,
  seasons: readonly Season[],
): SeasonFit {
  return fitSeason({ ...content, ...conditions }, seasons);
}

// ---- changed or not ----

/**
 * Whether two contents are the same tree (plan 4.3, spec 13 "바뀜"): the same values at the same
 * keys, arrays in order. A key that is missing, undefined or null is the same: the server writes
 * an empty optional field as null, and the actions above drop it.
 */
export function sameContent(a: unknown, b: unknown): boolean {
  // Edits share every unchanged part, so the same object needs no walk.
  if (Object.is(a, b)) return true;
  if (a == null || b == null) return a == null && b == null;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, at) => sameContent(item, b[at]));
  }
  if (typeof a === 'object' && typeof b === 'object') {
    const left = a as Record<string, unknown>;
    const right = b as Record<string, unknown>;
    const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
    for (const key of keys) {
      if (!sameContent(left[key], right[key])) return false;
    }
    return true;
  }
  return Object.is(a, b);
}
