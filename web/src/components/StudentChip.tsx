import type { Student } from '../api';
import { formText } from '../tactic/names';
import { FaceTile } from './NameBubble';
import { StudentFace, useFace } from './StudentFace';
import { StudentName } from './StudentName';

/**
 * A student's image and name, as a read-only chip (docs/design/direction.md 5.5): 40px high, the
 * 32px face 4px from its left edge, then the name on one line, a variant in brackets after it in
 * 12px Medium. Without an image, or when the image does not load, the name alone is shown, so a
 * student is always recognisable, and the chip keeps its height. The face has the name bubble
 * (NameBubble.tsx), for the read screen with its names turned off.
 *
 * [tacticRole] is the tactic role of a student whose name another one shares (the read screen), and
 * [badge] a small label at the chip's end ("조력" for a borrowed student). A student with two forms
 * has the form badge on the face and the number after the name (direction.md 5.8).
 */
export function StudentChip({
  student,
  tacticRole = null,
  badge,
}: {
  student: Pick<Student, 'name' | 'imageUrl'> & { formNo?: number | null };
  tacticRole?: string | null;
  badge?: { text: string; spoken: string };
}) {
  const face = useFace(student.imageUrl);
  const formNo = student.formNo ?? null;
  const bubble = `${student.name}${formNo === null ? '' : ` ${formText(formNo)}`}${
    tacticRole ? ` · ${tacticRole}` : ''
  }`;

  return (
    <span className="student-chip">
      {face.src !== null && (
        <FaceTile name={bubble}>
          {/* The size is the face's 32px, as in styles.css. */}
          <StudentFace face={face} size={32} className="student-chip-image" formNo={formNo} />
        </FaceTile>
      )}
      <StudentName
        name={student.name}
        role={tacticRole}
        formNo={formNo}
        fallback={face.src === null}
      />
      {badge && (
        <>
          {/* Said as a word apart from the name: "카린, 조력자". */}
          <span className="visually-hidden">, {badge.spoken}</span>
          <span className="student-chip-badge" aria-hidden="true">
            {badge.text}
          </span>
        </>
      )}
    </span>
  );
}
