import type { MouseEvent, ReactNode } from 'react';
import type { Target } from '../../api';
import type { TacticNames } from '../../tactic/names';
import { StudentFigure } from './StudentFigure';

/** A target as the hidden text says it, with its kind: "호시노", "보스", "좌 컨트롤러, 기믹". */
export function targetSpoken(target: Target, names: TacticNames): string {
  switch (target.kind) {
    case 'student':
      return names.student(target.studentId).label;
    case 'boss':
      return '보스';
    case 'gimmick':
      return `${names.gimmick(target.gimmickId).name}, 기믹`;
    case 'custom':
      return `${target.label}, 직접 입력`;
  }
}

/**
 * The hidden words of a block's target, ", 대상 좌 컨트롤러, 기믹" (a student and the boss without
 * a kind), and of an EX's two: ", 대상 아리스(무장), 슈에링(수영복)". In the editor they are
 * inside the block's button, so they are part of its name.
 */
export function TargetSpoken({
  target,
  second,
  names,
}: {
  target: Target;
  second?: Target | null;
  names: TacticNames;
}) {
  const words = second
    ? `${targetSpoken(target, names)}, ${targetSpoken(second, names)}`
    : targetSpoken(target, names);
  return <span className="visually-hidden target-spoken">, 대상 {words}</span>;
}

/**
 * Whom a skill is used on, drawn after the student's tile (direction.md 4.2 "대상", 29.5): a
 * chevron in --tag, then a student by a 32px face tile, the boss in a 32px word chip, a gimmick in
 * a dotted box, a written-in one in a dashed box. No names under faces. Drawn for the eye only
 * (TargetSpoken says it). [control] is the editor's "−" on the target's top left (29.6), the one
 * part a keyboard reaches.
 *
 * In the editor the drawn target sits beside the block's button and above its cover, so a click on
 * it (a face, the 보스 chip, a gimmick or a written-in one) is handed to that button: it chooses the
 * block, as a click anywhere on the block does.
 *
 * An EX's [second] target follows the first after the same chevron, 4px apart, with its own "−"
 * ([secondControl]); [after] is the editor's second "+" when there is none yet (direction.md 56.3).
 */
export function BlockTarget({
  target,
  names,
  control,
  second,
  secondControl,
  after,
}: {
  target: Target;
  names: TacticNames;
  control?: ReactNode;
  second?: Target | null;
  secondControl?: ReactNode;
  after?: ReactNode;
}) {
  return (
    <span className="block-target">
      <span className="target-chevron" aria-hidden="true" />
      <TargetWho target={target} names={names} control={control} />
      {second && <TargetWho target={second} names={names} control={secondControl} />}
      {after}
    </span>
  );
}

/** One drawn target, with the editor's "−" on its top left. */
function TargetWho({
  target,
  names,
  control,
}: {
  target: Target;
  names: TacticNames;
  control?: ReactNode;
}) {
  let drawn: ReactNode;
  switch (target.kind) {
    case 'student':
      drawn = <StudentFigure student={names.student(target.studentId)} size={32} />;
      break;
    case 'boss':
      drawn = <span className="target-name is-boss">보스</span>;
      break;
    case 'gimmick':
      drawn = (
        <span className="target-name is-gimmick">{names.gimmick(target.gimmickId).name}</span>
      );
      break;
    case 'custom':
      drawn = <span className="target-name is-custom is-written">{target.label}</span>;
      break;
  }
  return (
    <span className="target-who">
      <span className="target-drawn" aria-hidden="true" onClick={pressBlock}>
        {drawn}
      </span>
      {control}
    </span>
  );
}

/** Hands a click on the drawn target to the editor's block button, when the block has one. */
function pressBlock(event: MouseEvent<HTMLSpanElement>) {
  event.currentTarget
    .closest('.block')
    ?.querySelector<HTMLButtonElement>(':scope > .block-press')
    ?.click();
}

/** A 12px plus, the mark of the "+" place. */
export function PlusMark() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M6 1.5v9M1.5 6h9" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/**
 * The empty target place of a skill block in the card being edited (direction.md 29.6 "Fd"): the
 * chevron and the editor's dashed "+" ([control]) that opens the target picker.
 */
export function BlockTargetSlot({ control }: { control: ReactNode }) {
  return (
    <span className="block-target is-empty">
      <span className="target-chevron" aria-hidden="true" />
      {control}
    </span>
  );
}
