import { type FormEvent, type RefObject, useId, useRef, useState } from 'react';
import type { Target } from '../../api';
import { sameStudentOf } from '../../tactic/editor/rules';
import { memberCandidates, strikerCandidates, targetCandidates } from '../../tactic/editor/targets';
import { TACTIC_LIMITS, textLength } from '../../tactic/limits';
import { Dialog } from '../Dialog';
import { useGameButton } from '../GameButton';
import { IgField } from '../IgField';
import { PickChip } from './ChipPicker';
import { useEditor } from './EditorContext';

/** A target's words for the list: the student's name, "보스", the gimmick's name. */
function targetWords(target: Target, names: ReturnType<typeof useEditor>['names']): string {
  switch (target.kind) {
    case 'student':
      return names.student(target.studentId).label;
    case 'boss':
      return '보스';
    case 'gimmick':
      return `${names.gimmick(target.gimmickId).name} (기믹)`;
    case 'custom':
      return `${target.label} (직접 입력)`;
  }
}

/**
 * Whom a skill block without a target is used on (plan step 8, 4.12 detail 5): this party's
 * strikers, the boss, the boss's gimmicks (targets.ts), or a written-in one. The step block's "+"
 * opens it (direction.md 29.6); there is no "대상 없음", since a target is taken out by its own
 * "−", and no current target to show.
 *
 * For a 퇴각 block ([membersOnly], direction.md 56.2) it offers the party's members only: no 보스,
 * gimmick or written-in target.
 */
export function TargetPicker({
  party,
  membersOnly = false,
  onPick,
  onClose,
  returnFocus,
}: {
  party: number;
  membersOnly?: boolean;
  onPick: (target: Target) => void;
  onClose: () => void;
  /** The "+" that opened it (Dialog's [returnFocus]). */
  returnFocus: RefObject<HTMLElement | null>;
}) {
  const { content, names, bossGimmicks } = useEditor();
  const candidates = membersOnly
    ? memberCandidates(content.document, party)
    : targetCandidates(content.document, party, bossGimmicks);
  const customId = useId();
  const [custom, setCustom] = useState('');
  const tooLong = textLength(custom) > TACTIC_LIMITS.LABEL;
  const customError = useId();
  const customInput = useRef<HTMLInputElement>(null);
  // 적용 stays on (51.4): a press with nothing written focuses the field and says why.
  const [missed, setMissed] = useState(false);
  const emptyShown = missed && custom.trim() === '';
  const closeLook = useGameButton('sub', { small: true });

  function onCustom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const label = custom.trim();
    if (label === '' || tooLong) {
      setMissed(true);
      customInput.current?.focus();
      return;
    }
    onPick({ kind: 'custom', label });
  }

  const button = (target: Target) => {
    if (target.kind === 'student') {
      return (
        <PickChip
          student={names.student(target.studentId)}
          pressed={false}
          onPick={() => onPick(target)}
        />
      );
    }
    return (
      <button
        type="button"
        className={
          target.kind === 'gimmick' ? 'choice target-choice is-gimmick' : 'choice target-choice'
        }
        aria-pressed={false}
        onClick={() => onPick(target)}
      >
        {targetWords(target, names)}
      </button>
    );
  };

  return (
    // A written-in target is kept from a stray press outside (2026-12-08).
    <Dialog
      title="대상 선택"
      onClose={onClose}
      className="picker"
      returnFocus={returnFocus}
      backdropClose={custom === ''}
    >
      <p className="hint">
        {membersOnly
          ? '이 파티의 학생 중에서 고릅니다.'
          : '이 파티의 스트라이커와 보스, 보스의 기믹을 고르거나 직접 입력합니다.'}
      </p>
      {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
      <ul className="picker-list" role="list" aria-label="대상 후보">
        {candidates.map((target) => (
          <li key={JSON.stringify(target)}>{button(target)}</li>
        ))}
      </ul>
      {!membersOnly && (
        <form className="target-custom" onSubmit={onCustom}>
          <div className="field">
            <label htmlFor={customId}>직접 입력</label>
            <span className="inline-field">
              <IgField
                ref={customInput}
                className="inline-field-input"
                id={customId}
                value={custom}
                aria-invalid={tooLong || emptyShown || undefined}
                aria-describedby={tooLong || emptyShown ? customError : undefined}
                onChange={(event) => setCustom(event.target.value)}
              />
              <button type="submit" className="tool-button">
                적용
              </button>
            </span>
            {(tooLong || emptyShown) && (
              <p id={customError} className="hint error">
                {tooLong ? `${TACTIC_LIMITS.LABEL}자까지 쓸 수 있습니다.` : '대상을 입력해 주세요.'}
              </p>
            )}
          </div>
        </form>
      )}
      <p className="dialog-actions">
        <button type="button" {...closeLook} onClick={onClose}>
          닫기
        </button>
      </p>
    </Dialog>
  );
}

/** The most students a tag of `targetCount` 2 takes (spec 6.3 "Second target of an EX block"). */
const MOST = 2;

/**
 * The target picker of an EX whose tag takes two students (direction.md 56.3): the party's
 * strikers only, the assist too, with no 보스, gimmick or written-in one. A chip press toggles it;
 * the second press applies both and closes, and 「1명으로 정하기」 applies one (on at 0/2 too, 51.4:
 * a press then says why and the picker stays). Opened with [first] (the second "+"), that one is
 * already pressed, and stays offered when it has left the party. Two forms of one student are one
 * student (spec 6.3): while one is pressed, the other's chip is off and says why. [onPick] gets the
 * students in the order they were pressed; 「1명으로 정하기」 on the one already set only closes.
 */
export function TwoTargetPicker({
  party,
  first,
  onPick,
  onClose,
  returnFocus,
}: {
  party: number;
  first: Target | null;
  onPick: (targets: Target[]) => void;
  onClose: () => void;
  returnFocus: RefObject<HTMLElement | null>;
}) {
  const { content, names, students } = useEditor();
  const set = first?.kind === 'student' ? first.studentId : null;
  const strikers = strikerCandidates(content.document, party).flatMap((target) =>
    target.kind === 'student' ? [target.studentId] : [],
  );
  const offered = set === null || strikers.includes(set) ? strikers : [set, ...strikers];
  const same = sameStudentOf(students);
  const [chosen, setChosen] = useState<number[]>(set === null ? [] : [set]);
  const [missed, setMissed] = useState(false);
  const nameId = useId();
  const oneLook = useGameButton('sub', { small: true });
  const closeLook = useGameButton('sub', { small: true });
  const pick = (ids: number[]) =>
    onPick(ids.map((studentId): Target => ({ kind: 'student', studentId })));

  function toggle(studentId: number) {
    const next = chosen.includes(studentId)
      ? chosen.filter((id) => id !== studentId)
      : [...chosen, studentId];
    setMissed(false);
    if (next.length === MOST) pick(next);
    else setChosen(next);
  }

  function pickOne() {
    if (chosen.length === 0) {
      setMissed(true);
      return;
    }
    if (chosen[0] === set) onClose();
    else pick(chosen);
  }

  /** Why a chip is off: the other form of a pressed student. */
  const offWhy = (studentId: number) =>
    chosen.some((id) => id !== studentId && same(id) === same(studentId))
      ? '같은 학생의 다른 폼이 대상에 있습니다.'
      : undefined;

  return (
    <Dialog
      title={
        <>
          <span id={nameId}>대상 선택</span>{' '}
          <span className="picker-count">{`${chosen.length}/${MOST}`}</span>
        </>
      }
      nameId={nameId}
      onClose={onClose}
      className="picker"
      returnFocus={returnFocus}
    >
      <p className="hint">
        이 파티의 스트라이커 중 2명까지 고릅니다. 두 번째를 고르면 바로 정해집니다.
      </p>
      {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
      <ul className="picker-list" role="list" aria-label="대상 후보">
        {offered.map((studentId) => (
          <li key={studentId}>
            <PickChip
              student={names.student(studentId)}
              pressed={chosen.includes(studentId)}
              off={offWhy(studentId)}
              onPick={() => toggle(studentId)}
            />
          </li>
        ))}
      </ul>
      <p className="hint error" aria-live="polite">
        {missed && chosen.length === 0 ? '먼저 1명을 고르세요.' : ''}
      </p>
      <p className="dialog-actions">
        <button type="button" {...closeLook} onClick={onClose}>
          닫기
        </button>
        <button type="button" {...oneLook} onClick={pickOne}>
          1명으로 정하기
        </button>
      </p>
    </Dialog>
  );
}
