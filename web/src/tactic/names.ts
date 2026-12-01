import type { TacticGimmick, TacticStudent } from '../api';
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
};

/**
 * A gimmick as the cards draw it. A switched-off one keeps its name (spec 6.2). [arrowBefore]
 * draws an arrow before its block (spec 6.2, plan 4.12-4).
 */
export type NamedGimmick = {
  id: number;
  name: string;
  playerAction: boolean;
  arrowBefore: boolean;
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
 * entries have the same fields.
 */
export class TacticNames {
  private readonly students: Map<number, NamedStudent>;
  private readonly gimmicks: Map<number, NamedGimmick>;

  constructor(
    students: readonly Pick<TacticStudent, 'id' | 'name' | 'tacticRole' | 'imageUrl' | 'formNo'>[],
    gimmicks: readonly TacticGimmick[],
  ) {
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
      }
    );
  }

  gimmick(id: number): NamedGimmick {
    return (
      this.gimmicks.get(id) ?? {
        id,
        name: UNKNOWN_GIMMICK,
        playerAction: false,
        arrowBefore: false,
      }
    );
  }
}
