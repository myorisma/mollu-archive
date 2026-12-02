import type { ReactNode } from 'react';
import type { NamedStudent } from '../../tactic/names';
import { FaceTile } from '../NameBubble';
import { StudentFace, useFace } from '../StudentFace';
import { StudentName } from '../StudentName';

/**
 * A student in a card, face first (plan step 7, section 4.6; direction.md 4.2 "한 겹 블록"): the
 * face tile, 44px as a skill block and 32px as its target, with the full name under it on one
 * line. The tile has the name bubble (NameBubble.tsx); [main] marks the block's own student, whose
 * bubble also shows on the block's focus. [symbol] goes on the tile's bottom right corner (the
 * basic skill's turning arrow), or after the name when there is no face. Without a face the name
 * stands in its place and stays when the names are turned off. A student with two forms has the
 * form badge on the face and the number after the name (direction.md 5.8). Drawn for the eye
 * only: the block's hidden text says who it is. [bubble] is what the name bubble says when it is
 * more than the name: an EX step tag's block adds the tag's full name (direction.md 4.2).
 */
export function StudentFigure({
  student,
  size,
  main = false,
  symbol,
  bubble,
}: {
  student: NamedStudent;
  size: 44 | 32;
  main?: boolean;
  symbol?: ReactNode;
  bubble?: string;
}) {
  const face = useFace(student.imageUrl);
  return (
    <span className={`student-figure student-figure-${size}`} aria-hidden="true">
      {face.src !== null && (
        <FaceTile name={bubble ?? student.label} main={main}>
          <StudentFace face={face} size={size} className="student-face" formNo={student.formNo} />
          {symbol}
        </FaceTile>
      )}
      <StudentName
        name={student.name}
        role={student.role}
        formNo={student.formNo}
        fallback={face.src === null}
      />
      {face.src === null && symbol}
    </span>
  );
}
