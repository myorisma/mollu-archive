import type { Member, Party, TacticDocument, TacticReason } from '../../api';
import { partyName } from '../format';
import { TACTIC_LIMITS } from '../limits';

// The composition rules of spec 6.5 that the editor checks while one types (plan step 8, section
// 3.5): the server refuses a save that breaks them, and the editor shows the same reasons at the
// same fields first. The cases of server/src/test/resources/tactic/composition-rules.json hold this
// file and the server's TacticValidator to the same answers (rules.test.ts, TacticValidatorTest).

/** The reasons of the rules below: those of the server's `composition()` and startSkillNotMember. */
export type CompositionReason = Extract<
  TacticReason,
  | 'multipleAssists'
  | 'studentTwiceInParty'
  | 'studentInTwoParties'
  | 'tooManyStartSkills'
  | 'duplicateStartSkill'
  | 'startSkillNotMember'
>;

/**
 * A broken rule, with the JSON Pointer of its field from the document's root ("/parties/0/...").
 * The server's pointer of the same field starts with "/tactic/document" ([SAVE_DOCUMENT_ROOT]).
 */
export type RuleBreak = { reason: CompositionReason; path: string };

/** Where the document sits in a save body, the start of the server's pointers into it. */
export const SAVE_DOCUMENT_ROOT = '/tactic/document';

/**
 * Every broken composition rule of [document], in the server's order and with its pointers:
 *
 * - One assist in the whole tactic: every assist after the first is refused, at its `assist`.
 * - A student is in a party once, the assist included: the second member, at its `studentId`.
 * - An own student (not an assist) plays in one party: each later party's member, once a party.
 *   The assist may be another party's own student.
 * - At most [TACTIC_LIMITS.START_SKILLS] start skills, distinct, of the party's members.
 */
export function compositionBreaks(document: TacticDocument): RuleBreak[] {
  const breaks: RuleBreak[] = [];
  let assists = 0;
  const ownInEarlierParties = new Set<number>();
  document.parties.forEach((party, p) => {
    const path = `/parties/${p}`;
    // startSkillNotMember comes from the server's party check, before the composition.
    const memberIds = new Set(party.members.map((member) => member.studentId));
    party.startSkills.forEach((studentId, s) => {
      if (!memberIds.has(studentId)) {
        breaks.push({ reason: 'startSkillNotMember', path: `${path}/startSkills/${s}` });
      }
    });
  });
  document.parties.forEach((party, p) => {
    const path = `/parties/${p}`;
    const inThisParty = new Set<number>();
    const reportedInTwoParties = new Set<number>();
    party.members.forEach((member, m) => {
      const memberPath = `${path}/members/${m}`;
      if (member.assist) {
        assists += 1;
        if (assists > TACTIC_LIMITS.ASSISTS_PER_TACTIC) {
          breaks.push({ reason: 'multipleAssists', path: `${memberPath}/assist` });
        }
      }
      if (inThisParty.has(member.studentId)) {
        breaks.push({ reason: 'studentTwiceInParty', path: `${memberPath}/studentId` });
      }
      inThisParty.add(member.studentId);
      if (
        !member.assist &&
        ownInEarlierParties.has(member.studentId) &&
        !reportedInTwoParties.has(member.studentId)
      ) {
        reportedInTwoParties.add(member.studentId);
        breaks.push({ reason: 'studentInTwoParties', path: `${memberPath}/studentId` });
      }
    });
    for (const member of party.members) {
      if (!member.assist) ownInEarlierParties.add(member.studentId);
    }

    if (party.startSkills.length > TACTIC_LIMITS.START_SKILLS) {
      breaks.push({ reason: 'tooManyStartSkills', path: `${path}/startSkills` });
    }
    const started = new Set<number>();
    party.startSkills.forEach((studentId, s) => {
      if (started.has(studentId)) {
        breaks.push({ reason: 'duplicateStartSkill', path: `${path}/startSkills/${s}` });
      }
      started.add(studentId);
    });
  });
  return breaks;
}

/** The tactic's assist, the first one when a document breaks the rule: its party and member. */
export function tacticAssist(document: TacticDocument): { party: number; member: Member } | null {
  for (const [p, party] of document.parties.entries()) {
    const member = party.members.find((each) => each.assist);
    if (member) return { party: p, member };
  }
  return null;
}

/**
 * Where a student the own-student picker of party [party] cannot take already is (plan 3.5 "어기는
 * 길 자체를 없앤다"; direction.md 5.8 "어느 창이 쓰나": the picker shows them off, with the
 * reason): [party] itself when it is in this party, the assist included, else the other party that
 * has it as an own student. Null when the picker may take the student: another party's assist
 * stays, as an own student may be another party's assist.
 */
export function ownPickParty(
  document: TacticDocument,
  party: number,
  studentId: number,
): number | null {
  const here = document.parties[party]?.members.some((member) => member.studentId === studentId);
  if (here) return party;
  const other = document.parties.findIndex((each) =>
    each.members.some((member) => member.studentId === studentId && !member.assist),
  );
  return other < 0 ? null : other;
}

/**
 * Why the own-student picker of party [party] cannot take [studentId], or undefined when it can:
 * "이 파티에 있습니다." or "2파티에 있습니다." (the other party's name, [partyName]). Another
 * party's assist is no reason (spec 6.5: it may be one of my students there).
 */
export function ownPickReason(
  document: TacticDocument,
  party: number,
  studentId: number,
): string | undefined {
  const at = ownPickParty(document, party, studentId);
  if (at === null) return undefined;
  return at === party
    ? '이 파티에 있습니다.'
    : `${partyName(document.parties[at], at)}에 있습니다.`;
}

/**
 * Why the assist picker of party [party] cannot take [studentId], or undefined when it can: a
 * student already in this party is "이 파티에 있습니다." (the picker shows it
 * off). Another party's own students stay pickable (the assist may be one of
 * them, spec 6.5). Whether the picker opens at all is [assistBlocked].
 */
export function assistPickReason(
  document: TacticDocument,
  party: number,
  studentId: number,
): string | undefined {
  const here = document.parties[party]?.members.some((member) => member.studentId === studentId);
  return here ? '이 파티에 있습니다.' : undefined;
}

/**
 * Why party [party] cannot take an assist, or null when it can: the tactic has one already
 * ([TACTIC_LIMITS.ASSISTS_PER_TACTIC]), in this party or another. Its student is in the answer for
 * the sentence ("조력자는 택틱에 한 명입니다(노노미).").
 */
export function assistBlocked(document: TacticDocument): { studentId: number } | null {
  const assist = tacticAssist(document);
  return assist ? { studentId: assist.member.studentId } : null;
}

/**
 * The members that slot [slot] of the start order may take, in the members' order: the party's
 * members not in another slot already. Slot [slot] itself may keep its student. Null past the
 * last slot: the editor has [TACTIC_LIMITS.START_SKILLS] slots and no more (plan 3.5).
 */
export function startSkillChoices(party: Party, slot: number): number[] | null {
  if (slot < 0 || slot >= TACTIC_LIMITS.START_SKILLS) return null;
  const taken = new Set(party.startSkills.filter((_, s) => s !== slot));
  return party.members.map((member) => member.studentId).filter((id) => !taken.has(id));
}

/**
 * The start order in its two parts (plan 3.5): the first [TACTIC_LIMITS.START_SKILLS_IN_HAND] are
 * in hand at the start ("시작할 때 손에"), the rest come in after ("다음 순서").
 */
export function splitStartSkills<T>(startSkills: readonly T[]): { inHand: T[]; next: T[] } {
  return {
    inHand: startSkills.slice(0, TACTIC_LIMITS.START_SKILLS_IN_HAND),
    next: startSkills.slice(TACTIC_LIMITS.START_SKILLS_IN_HAND),
  };
}
