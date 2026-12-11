import { type FormEvent, type RefObject, useId, useState } from 'react';
import { textLength } from '../../tactic/limits';
import { Dialog } from '../Dialog';

/**
 * A window with one text field, such as the text of a written-in block (direction.md 5.8 "고른
 * 블록"). "바꾸기" stores it, an empty one where [allowEmpty] clears it.
 */
export function TextDialog({
  title,
  label,
  hint,
  initial,
  limit,
  allowEmpty,
  onSave,
  onClose,
  returnFocus,
}: {
  title: string;
  label: string;
  hint?: string;
  initial: string;
  limit: number;
  allowEmpty: boolean;
  onSave: (text: string) => void;
  onClose: () => void;
  /** The button that opened it (Dialog's [returnFocus]). */
  returnFocus?: RefObject<HTMLElement | null>;
}) {
  const [text, setText] = useState(initial);
  const inputId = useId();
  const hintId = useId();
  const tooLong = textLength(text) > limit;
  const empty = text.trim() === '' && !allowEmpty;

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (tooLong || empty) return;
    onSave(text.trim());
  }

  return (
    // Typed words are kept from a stray press outside: only Esc and 취소 drop them (2026-12-08).
    <Dialog
      title={title}
      onClose={onClose}
      initialFocus="input"
      returnFocus={returnFocus}
      backdropClose={text === initial}
    >
      <form onSubmit={onSubmit} className="dialog-form">
        <div className="field">
          <label htmlFor={inputId}>{label}</label>
          <input
            id={inputId}
            value={text}
            aria-invalid={tooLong || undefined}
            aria-describedby={hintId}
            onChange={(event) => setText(event.target.value)}
          />
          <p id={hintId} className={tooLong ? 'hint error' : 'hint'}>
            {tooLong ? `${limit}자까지 쓸 수 있습니다.` : (hint ?? `${limit}자까지 씁니다.`)}
          </p>
        </div>
        <p className="dialog-actions">
          <button type="submit" className="button" aria-disabled={tooLong || empty || undefined}>
            바꾸기
          </button>
          <button type="button" className="button" onClick={onClose}>
            취소
          </button>
        </p>
      </form>
    </Dialog>
  );
}
