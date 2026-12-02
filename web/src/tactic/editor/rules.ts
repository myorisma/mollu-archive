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
 * One key for both forms of a student with two forms (spec 6.5, plan 3.2e): the rules count the
 * two as one student, as the server's TacticValidator does. Without the students, every ID is its
 * own key.
 */
export type SameStudent = (studentId: number) => number;

const ownKey: SameStudent = (studentId) => studentId;

/**
 * The key of [students]' pairs: the lower ID of the two forms. A link written on one form alone is
 * enough, as on the server.
 */
export function sameStudentOf(
  students: readonly { id: number; linkedStudentId?: number | null }[],
): SameStudent {
  const other = new Map<number, number>();
  for (const student of students) {
    const linked = student.linkedStudentId;
    if (linked == null) continue;
    other.set(student.id, linked);
    if (!other.has(linked)) other.set(linked, student.id);
  }
  if (other.size === 0) return ownKey;
  return (studentId) => Math.min(studentId, other.get(studentId) ?? studentId);
}

/**
 * Every broken composition rule of [document], in the server's order and with its pointers:
 *
 * - One assist in the whole tactic: every assist after the first is refused, at its `assist`.
 * - A student is in a party once, the assist included: the second member, at its `studentId`.
 * - An own student (not an assist) plays in one party: each later party's member, once a party.
 *   The assist may be another party's own student.
 * - At most [TACTIC_LIMITS.START_SKILLS] start skills, distinct, of the party's members.
 *
 * The two forms of one student are one student in the two member rules ([same], spec 6.5).
 */
export function compositionBreaks(
  document: TacticDocument,
  same: SameStudent = ownKey,
): RuleBreak[] {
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
      const student = same(member.studentId);
      if (inThisParty.has(student)) {
        breaks.push({ reason: 'studentTwiceInParty', path: `${memberPath}/studentId` });
      }
      inThisParty.add(student);
      if (
        !member.assist &&
        ownInEarlierParties.has(student) &&
        !reportedInTwoParties.has(student)
      ) {
        reportedInTwoParties.add(student);
        breaks.push({ reason: 'studentInTwoParties', path: `${memberPath}/studentId` });
      }
    });
    for (const member of party.members) {
      if (!member.assist) ownInEarlierParties.add(same(member.studentId));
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
 * has it as an own student, with whether it is there as the student's other form ([same], plan
 * 3.2e: the two forms count as one student). Null when the picker may take the student: another
 * party's assist stays, as an own student may be another party's assist.
 */
export function ownPickedAt(
  document: TacticDocument,
  party: number,
  studentId: number,
  same: SameStudent = ownKey,
): PickedAt | null {
  const key = same(studentId);
  const found = (members: readonly Member[], ownOnly: boolean) =>
    members.find((member) => same(member.studentId) === key && !(ownOnly && member.assist));
  const here = found(document.parties[party]?.members ?? [], false);
  if (here) return { party, otherForm: here.studentId !== studentId };
  for (const [p, each] of document.parties.entries()) {
    const there = found(each.members, true);
    if (there) return { party: p, otherForm: there.studentId !== studentId };
  }
  return null;
}

/** Where [ownPickedAt] finds the student, and whether as its other form. */
export type PickedAt = { party: number; otherForm: boolean };

/** The party of [ownPickedAt], or null when the picker may take the student. */
export function ownPickParty(
  document: TacticDocument,
  party: number,
  studentId: number,
  same: SameStudent = ownKey,
): number | null {
  return ownPickedAt(document, party, studentId, same)?.party ?? null;
}

/** "이 파티에 있습니다.", "파티2에 있습니다.", or "같은 학생의 다른 폼이 …" for the other form. */
function pickedText(document: TacticDocument, party: number, at: PickedAt): string {
  const where = at.party === party ? '이 파티' : partyName(document.parties[at.party], at.party);
  return `${at.otherForm ? '같은 학생의 다른 폼이 ' : ''}${where}에 있습니다.`;
}

/**
 * Why the own-student picker of party [party] cannot take [studentId], or undefined when it can:
 * "이 파티에 있습니다." or "파티2에 있습니다." (the other party's name, [partyName]), and "같은
 * 학생의 다른 폼이 파티2에 있습니다." for the other form (plan 6절 21). Another party's assist is no
 * reason (spec 6.5: it may be one of my students there).
 */
export function ownPickReason(
  document: TacticDocument,
  party: number,
  studentId: number,
  same: SameStudent = ownKey,
): string | undefined {
  const at = ownPickedAt(document, party, studentId, same);
  return at === null ? undefined : pickedText(document, party, at);
}

/**
 * Why party [party] cannot take [studentId] as its assist, or undefined when it can: a student
 * already in this party, or its other form, is "이 파티에 있습니다." (the picker shows it off).
 * Another party's own students stay pickable (the assist may be one of them, spec 6.5), and so do
 * their other forms. Whether the tactic may take an assist at all is [assistBlocked].
 */
export function assistPickReason(
  document: TacticDocument,
  party: number,
  studentId: number,
  same: SameStudent = ownKey,
): string | undefined {
  const key = same(studentId);
  const here = document.parties[party]?.members.find((member) => same(member.studentId) === key);
  if (!here) return undefined;
  return pickedText(document, party, { party, otherForm: here.studentId !== studentId });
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
