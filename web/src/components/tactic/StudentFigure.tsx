import type { ReactNode } from 'react';
import type { NamedStudent } from '../../tactic/names';
import { FaceTile } from '../NameBubble';
import { StudentFace, useFace } from '../StudentFace';
import { StudentName } from '../StudentName';

/**
 * A student in a step block, face only (direction.md 4.2 "한 겹 블록", 29.5): the face tile, 44px
 * as a skill block and 32px as its target, with no name under it on any screen. Who it is shows in
 * the name bubble (NameBubble.tsx; [main] marks the block's own student, whose bubble also shows on
 * the block's focus) and in the block's hidden text. Without a face the name stands in its place
 * (spec 4.1), and [symbol], which otherwise sits on the tile's bottom right corner, follows it. A
 * student with two forms has the form badge on the face. [bubble] is what the name bubble says when
 * it is more than the name: an EX step tag's block adds the tag's full name (direction.md 4.2).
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
      {face.src !== null ? (
        <FaceTile name={bubble ?? student.label} main={main}>
          <StudentFace face={face} size={size} className="student-face" formNo={student.formNo} />
          {/* A layer of the face's shape, so a tab as wide as the face keeps its corner (38.3). */}
          {symbol && <span className="face-tab-layer">{symbol}</span>}
        </FaceTile>
      ) : (
        <>
          <StudentName name={student.name} role={student.role} formNo={student.formNo} fallback />
          {symbol}
        </>
      )}
    </span>
  );
}
