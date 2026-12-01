import type { NamedStudent } from '../../tactic/names';
import { StudentFace, useFace } from '../StudentFace';
import { StudentName } from '../StudentName';

/**
 * A student in a card, face first (plan step 7, section 4.6; direction.md 4.2): the face, 40px in a
 * block and 28px in a target, with the full name under it. Without a face the name stands in its
 * place and stays when the names are turned off. A student with two forms has the form badge on
 * the face and the number after the name (direction.md 5.8). Drawn for the eye only: the block's hidden text
 * says who it is.
 */
export function StudentFigure({ student, size }: { student: NamedStudent; size: 40 | 28 }) {
  const face = useFace(student.imageUrl);
  return (
    <span className={`student-figure student-figure-${size}`} aria-hidden="true">
      <StudentFace face={face} size={size} className="student-face" formNo={student.formNo} />
      <StudentName
        name={student.name}
        role={student.role}
        formNo={student.formNo}
        fallback={face.src === null}
      />
    </span>
  );
}
