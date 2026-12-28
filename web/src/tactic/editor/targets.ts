import type { Block, Gimmick, TacticDocument, Target } from '../../api';
import type { TacticNames } from '../names';

// Whom a skill block may be used on, as the editor offers it (plan step 8, 4.12 detail 5): this
// party's strikers (the assist too), the boss, the boss's gimmicks and a written-in one. Specials
// and other parties' students are not offered. The server does not check this; a target saved
// before that is not among them stays as it is.

/** Every gimmick id the document points at, in blocks and in targets. */
export function gimmicksInDocument(document: TacticDocument): Set<number> {
  const ids = new Set<number>();
  for (const party of document.parties) {
    for (const step of party.steps) {
      if (step.kind !== 'card') continue;
      for (const block of step.blocks) {
        if (block.type === 'gimmick') ids.add(block.gimmickId);
        const skill = block.type === 'ex' || block.type === 'basic' || block.type === 'copy';
        if (skill && block.target?.kind === 'gimmick') {
          ids.add(block.target.gimmickId);
        }
      }
    }
  }
  return ids;
}

/**
 * The targets offered for a skill block of party [party], in this order: the party's strikers in
 * their slots, the boss, then the boss's gimmicks that are on or that the document already points
 * at (before step 10 the boss lists are mostly empty, so these are the document's own). The
 * written-in target is typed, not picked, so it is not in the list.
 */
export function targetCandidates(
  document: TacticDocument,
  party: number,
  bossGimmicks: readonly Pick<Gimmick, 'id' | 'active'>[],
): Target[] {
  const strikers = strikerCandidates(document, party);
  const used = gimmicksInDocument(document);
  const gimmicks = bossGimmicks
    .filter((gimmick) => gimmick.active || used.has(gimmick.id))
    .map((gimmick): Target => ({ kind: 'gimmick', gimmickId: gimmick.id }));
  return [...strikers, { kind: 'boss' }, ...gimmicks];
}

/** The party's strikers in their slots, the assist too. */
export function strikerCandidates(document: TacticDocument, party: number): Target[] {
  const members = document.parties[party]?.members ?? [];
  return members
    .filter((member) => member.slot.startsWith('striker'))
    .toSorted((a, b) => a.slot.localeCompare(b.slot))
    .map((member): Target => ({ kind: 'student', studentId: member.studentId }));
}

/**
 * Whether an EX block's tag takes two students (`targetCount` 2, spec 6.3 "Second target of an EX
 * block"): its picker then offers the party's strikers only, two at most.
 */
export function takesTwoTargets(block: Block, names: TacticNames): boolean {
  return names.exTag(block)?.targetCount === 2;
}

/**
 * The students offered for a 퇴각 block of party [party] (direction.md 56.2): the party's members,
 * strikers then specials, each in their slots. No boss, gimmick or written-in target: the server
 * takes only a member (spec 6.5-2).
 */
export function memberCandidates(document: TacticDocument, party: number): Target[] {
  const members = document.parties[party]?.members ?? [];
  const order = (slot: string) => `${slot.startsWith('striker') ? 0 : 1}${slot}`;
  return members
    .toSorted((a, b) => order(a.slot).localeCompare(order(b.slot)))
    .map((member): Target => ({ kind: 'student', studentId: member.studentId }));
}
