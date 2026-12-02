import type { CardStep, Party } from '../api';

// The copied skill (사본, spec 6.3 "사본 블록"). One special student makes copies of the other
// members' skills; the copy block names the student whose skill was copied.

/**
 * The student who makes copies, by the base data's student ID: "리오" (20041). Only this one:
 * "리오(무장)" (10133) does not (spec 6.3, awaiting the user's check).
 */
export const COPIER_STUDENT_ID = 20041;

/** The party has the copier among its members, as its own student or as the assist. */
export function hasCopier(party: Party | undefined): boolean {
  return party?.members.some((member) => member.studentId === COPIER_STUDENT_ID) ?? false;
}

/**
 * The editor's one warning that does not stop a save (spec 6.5 "저장을 막지 않는 경고";
 * direction.md 5.8 "리오를 편성에서 빼면"): the card holds a copy block and its party has no copier.
 */
export function copyWithoutCopier(party: Party | undefined, card: CardStep): boolean {
  return card.blocks.some((block) => block.type === 'copy') && !hasCopier(party);
}
