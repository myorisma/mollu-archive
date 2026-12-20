import { type FormEvent, type RefObject, useId, useRef, useState } from 'react';
import type { Target } from '../../api';
import { memberCandidates, targetCandidates } from '../../tactic/editor/targets';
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
