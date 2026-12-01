import type { ReactNode } from 'react';
import type { Target } from '../../api';
import type { TacticNames } from '../../tactic/names';
import { StudentFigure } from './StudentFigure';

/**
 * Whom a skill is used on, after a divider and a chevron (direction.md 4.2): a student by face
 * and name, the boss in words, a gimmick in a dotted box, a written-in one in a dashed box. The
 * drawn part is hidden from screen readers; one hidden text says it with its kind, ", 대상 좌
 * 컨트롤러, 직접 입력" (a student and the boss without one).
 */
export function BlockTarget({ target, names }: { target: Target; names: TacticNames }) {
  let spoken: string;
  let drawn: ReactNode;
  switch (target.kind) {
    case 'student': {
      const student = names.student(target.studentId);
      spoken = student.label;
      drawn = <StudentFigure student={student} size={28} />;
      break;
    }
    case 'boss':
      spoken = '보스';
      drawn = (
        <span className="target-name" aria-hidden="true">
          보스
        </span>
      );
      break;
    case 'gimmick': {
      const { name } = names.gimmick(target.gimmickId);
      spoken = `${name}, 기믹`;
      drawn = (
        <span className="target-name is-gimmick" aria-hidden="true">
          {name}
        </span>
      );
      break;
    }
    case 'custom':
      spoken = `${target.label}, 직접 입력`;
      drawn = (
        <span className="target-name is-custom is-written" aria-hidden="true">
          {target.label}
        </span>
      );
      break;
  }
  return (
    <span className="block-target">
      <span className="visually-hidden">, 대상 {spoken}</span>
      <span className="target-chevron" aria-hidden="true" />
      {drawn}
    </span>
  );
}
