import { type FormEvent, useId, useState } from 'react';
import type { Target } from '../../api';
import { sameTarget, targetCandidates } from '../../tactic/editor/targets';
import { TACTIC_LIMITS, textLength } from '../../tactic/limits';
import { Dialog } from '../Dialog';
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
 * Whom the chosen skill block is used on (plan step 8, 4.12 detail 5): this party's strikers, the
 * boss, the boss's gimmicks (targets.ts), or a written-in one, and "대상 없음" unless [allowNone] is
 * false: the step block's "+" opens it without (direction.md 29.6). The current target is pressed; one saved before that is not among them shows first and stays until another is
 * picked.
 */
export function TargetPicker({
  party,
  current,
  allowNone = true,
  onPick,
  onClose,
}: {
  party: number;
  current: Target | null;
  allowNone?: boolean;
  onPick: (target: Target | null) => void;
  onClose: () => void;
}) {
  const { content, names, bossGimmicks } = useEditor();
  const candidates = targetCandidates(content.document, party, bossGimmicks);
  const outside = current !== null && !candidates.some((each) => sameTarget(each, current));
  const customId = useId();
  const [custom, setCustom] = useState(current?.kind === 'custom' ? current.label : '');
  const tooLong = textLength(custom) > TACTIC_LIMITS.LABEL;

  function onCustom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const label = custom.trim();
    if (label === '' || tooLong) return;
    onPick({ kind: 'custom', label });
  }

  const button = (target: Target) => {
    const pressed = sameTarget(target, current);
    if (target.kind === 'student') {
      return (
        <PickChip
          student={names.student(target.studentId)}
          pressed={pressed}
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
        aria-pressed={pressed}
        onClick={() => onPick(target)}
      >
        {targetWords(target, names)}
      </button>
    );
  };

  return (
    <Dialog title="대상 선택" onClose={onClose} className="picker">
      <p className="hint">이 파티의 스트라이커와 보스, 보스의 기믹을 고르거나 직접 입력합니다.</p>
      {outside && current && (
        <p className="target-outside">
          지금 대상: <strong>{targetWords(current, names)}</strong> (목록 밖이지만 그대로 둡니다)
        </p>
      )}
      {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
      <ul className="picker-list" role="list" aria-label="대상 후보">
        {candidates.map((target) => (
          <li key={JSON.stringify(target)}>{button(target)}</li>
        ))}
      </ul>
      <form className="target-custom" onSubmit={onCustom}>
        <div className="field">
          <label htmlFor={customId}>직접 입력</label>
          <span className="inline-field">
            <input
              className="inline-field-input"
              id={customId}
              value={custom}
              aria-invalid={tooLong || undefined}
              onChange={(event) => setCustom(event.target.value)}
            />
            <button
              type="submit"
              className="tool-button"
              aria-disabled={custom.trim() === '' || tooLong || undefined}
            >
              적용
            </button>
          </span>
          {tooLong && <p className="hint error">{TACTIC_LIMITS.LABEL}자까지 쓸 수 있습니다.</p>}
        </div>
      </form>
      <p className="dialog-actions">
        {allowNone && (
          <button
            type="button"
            className="button"
            aria-pressed={current === null}
            onClick={() => onPick(null)}
          >
            대상 없음
          </button>
        )}
        <button type="button" className="button" onClick={onClose}>
          닫기
        </button>
      </p>
    </Dialog>
  );
}
