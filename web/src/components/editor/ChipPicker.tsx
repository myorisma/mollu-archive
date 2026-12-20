import { type RefObject, useId } from 'react';
import type { Student } from '../../api';
import type { NamedStudent } from '../../tactic/names';
import { Dialog } from '../Dialog';
import { useGameButton } from '../GameButton';
import { StudentFace, useFace } from '../StudentFace';
import { StudentName } from '../StudentName';

/**
 * A student chip to press (direction.md 5.5 "조작용 칩"): a 44px `<button aria-pressed>`, the face
 * and the name, the form badge and number for a student with two forms (plan 4.12-8). One that
 * cannot be picked is off (`aria-disabled`) with its reason under it, joined by aria-describedby.
 */
export function PickChip({
  student,
  pressed = false,
  off,
  onPick,
  extra,
}: {
  student: NamedStudent;
  pressed?: boolean;
  off?: string;
  onPick: () => void;
  extra?: string;
}) {
  const face = useFace(student.imageUrl);
  const whyId = useId();
  return (
    <span className="pick">
      <button
        type="button"
        className="student-chip is-control"
        aria-pressed={pressed}
        aria-disabled={off ? true : undefined}
        aria-describedby={off ? whyId : undefined}
        onClick={() => {
          if (!off) onPick();
        }}
      >
        <StudentFace face={face} size={32} className="student-chip-image" formNo={student.formNo} />
        <StudentName
          name={student.name}
          role={student.role}
          formNo={student.formNo}
          fallback={face.src === null}
        />
        {extra && <span className="student-chip-badge">{extra}</span>}
      </button>
      {off && (
        <span id={whyId} className="pick-why">
          {off}
        </span>
      )}
    </span>
  );
}

/**
 * A few students as chips that wrap, one press picks and closes (direction.md 5.8 "학생 고르기
 * 창(검색)", "어느 창이 쓰나"): the start-skill picker, whose students are the party's members not
 * in another place yet, six at most, so there is no name to type. The many-student pickers search
 * instead (StudentPicker). [returnFocus] is the button that opened it, as in StudentPicker.
 */
export function ChipPicker({
  title,
  lead,
  students,
  toNamed,
  onPick,
  onClose,
  returnFocus,
}: {
  title: string;
  lead?: string;
  students: readonly Student[];
  toNamed: (student: Student) => NamedStudent;
  onPick: (student: Student) => void;
  onClose: () => void;
  returnFocus?: RefObject<HTMLElement | null>;
}) {
  const closeLook = useGameButton('sub', { small: true });
  return (
    <Dialog title={title} onClose={onClose} className="picker" returnFocus={returnFocus}>
      {lead && <p className="hint">{lead}</p>}
      {students.length === 0 ? (
        <p className="hint">고를 수 있는 학생이 없습니다.</p>
      ) : (
        // biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it
        <ul className="picker-list" role="list">
          {students.map((student) => (
            <li key={student.id}>
              <PickChip student={toNamed(student)} onPick={() => onPick(student)} />
            </li>
          ))}
        </ul>
      )}
      <p className="dialog-actions">
        <button type="button" {...closeLook} onClick={onClose}>
          닫기
        </button>
      </p>
    </Dialog>
  );
}
