import type { Block, StudentExTag, TacticGimmick, TacticStudent } from '../api';
import { TACTIC_ROLE_LABELS } from '../labels';

/** A student as the cards draw it. */
export type NamedStudent = {
  id: number;
  /** The source's full name, as it is: the screen splits it into lines, never stores that. */
  name: string;
  /**
   * The tactic role, written when another student of the response has the same name and the same
   * form number: then the role is what tells them apart.
   */
  role: string | null;
  /** The form of a student with two (1, 2), shown as a badge and after the name (plan 4.12-8). */
  formNo: number | null;
  /**
   * The name with its form and role, as a screen reader says it: "호시노(무장) 폼 1", or
   * "호시노(무장) · 탱커" while the form numbers are not in yet.
   */
  label: string;
  imageUrl: string | null;
  /** The attack type, whose color the formation card takes (plan 3.2b); null when not known. */
  attackType: TacticStudent['attackType'] | null;
  /** The tactic role the formation card's role box shows; null when not known. */
  tacticRole: NonNullable<TacticStudent['tacticRole']> | null;
  /** Whether the student has a unique item: 퍼펙트 적용 shows its tier only then (spec 6.3). */
  hasUniqueItem: boolean;
};

/**
 * A gimmick as the cards draw it. A switched-off one keeps its name (spec 6.2). [arrowBefore]
 * is kept but not drawn: the leading arrow is off (direction.md 32.9).
 */
export type NamedGimmick = {
  id: number;
  name: string;
  playerAction: boolean;
  arrowBefore: boolean;
  /** Its block may name one student of the party (퇴각, spec 6.2, 6.3). */
  studentTarget: boolean;
};

/** What a student the list lacks is called. With a server that is right it never shows. */
export const UNKNOWN_STUDENT = '알 수 없는 학생';
export const UNKNOWN_GIMMICK = '알 수 없는 기믹';

/** What a form number reads as after the name: "폼 1" (direction.md 5.8 "폼 번호"). */
export function formText(formNo: number): string {
  return `폼 ${formNo}`;
}

/**
 * The names a tactic's document points at, by id (plan step 7, section 4.2). It takes lists of the
 * read response's shape; the editor's preview gives it the student list it already has, whose
 * entries have the same fields. [exTags] are the EX step tags the blocks may point at (spec 6.2):
 * the response's list, and in the editor the students' too.
 */
export class TacticNames {
  private readonly students: Map<number, NamedStudent>;
  private readonly gimmicks: Map<number, NamedGimmick>;
  private readonly exTags: Map<number, StudentExTag>;

  constructor(
    students: readonly (Pick<
      TacticStudent,
      'id' | 'name' | 'tacticRole' | 'imageUrl' | 'formNo'
    > & {
      attackType?: TacticStudent['attackType'] | null;
      hasUniqueItem?: boolean;
    })[],
    gimmicks: readonly TacticGimmick[],
    exTags: readonly StudentExTag[] = [],
  ) {
    this.exTags = new Map(exTags.map((tag) => [tag.id, tag]));
    // Two students that the name and the form number do not tell apart get their roles.
    const key = (student: (typeof students)[number]) => `${student.formNo ?? ''} ${student.name}`;
    const count = new Map<string, number>();
    for (const student of students) count.set(key(student), (count.get(key(student)) ?? 0) + 1);
    this.students = new Map(
      students.map((student) => {
        const shared = (count.get(key(student)) ?? 0) > 1;
        const role = shared && student.tacticRole ? TACTIC_ROLE_LABELS[student.tacticRole] : null;
        const formNo = student.formNo ?? null;
        const form = formNo === null ? '' : ` ${formText(formNo)}`;
        return [
          student.id,
          {
            id: student.id,
            name: student.name,
            role,
            formNo,
            label: `${student.name}${form}${role ? ` · ${role}` : ''}`,
            imageUrl: student.imageUrl ?? null,
            attackType: student.attackType ?? null,
            tacticRole: student.tacticRole ?? null,
            // Not known is taken as having one, as the editor's table does: the server judges it.
            hasUniqueItem: student.hasUniqueItem ?? true,
          },
        ];
      }),
    );
    this.gimmicks = new Map(gimmicks.map((gimmick) => [gimmick.id, { ...gimmick }]));
  }

  student(id: number): NamedStudent {
    return (
      this.students.get(id) ?? {
        id,
        name: UNKNOWN_STUDENT,
        role: null,
        formNo: null,
        label: UNKNOWN_STUDENT,
        imageUrl: null,
        attackType: null,
        tacticRole: null,
        hasUniqueItem: true,
      }
    );
  }

  /**
   * The tag an EX block points at, or null: a block of another kind, an EX without a tag, or a tag
   * the response does not have, which is drawn as a plain EX (plan 4.4).
   */
  exTag(block: Block): StudentExTag | null {
    if (block.type !== 'ex' || block.exTagId === undefined || block.exTagId === null) return null;
    return this.exTags.get(block.exTagId) ?? null;
  }

  gimmick(id: number): NamedGimmick {
    return (
      this.gimmicks.get(id) ?? {
        id,
        name: UNKNOWN_GIMMICK,
        playerAction: false,
        arrowBefore: false,
        studentTarget: false,
      }
    );
  }
}
