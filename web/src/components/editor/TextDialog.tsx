import { type FormEvent, type RefObject, useId, useRef, useState } from 'react';
import { textLength } from '../../tactic/limits';
import { Dialog } from '../Dialog';
import { useGameButton } from '../GameButton';
import { IgField } from '../IgField';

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
  const input = useRef<HTMLInputElement>(null);
  // 바꾸기 stays on (51.4): a press with nothing to store focuses the field and says why.
  const [missed, setMissed] = useState(false);
  const emptyShown = missed && empty;
  // The in-game pair (direction.md 51.3, 51.2c): the blue ig-ok and the white ig-sub.
  const yes = useGameButton('ok', { small: true });
  const no = useGameButton('sub', { small: true });

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (tooLong || empty) {
      setMissed(true);
      input.current?.focus();
      return;
    }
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
          <IgField
            ref={input}
            id={inputId}
            value={text}
            aria-invalid={tooLong || emptyShown || undefined}
            aria-describedby={hintId}
            onChange={(event) => setText(event.target.value)}
          />
          <p id={hintId} className={tooLong || emptyShown ? 'hint error' : 'hint'}>
            {tooLong
              ? `${limit}자까지 쓸 수 있습니다.`
              : emptyShown
                ? '비워 둘 수 없습니다.'
                : (hint ?? `${limit}자까지 씁니다.`)}
          </p>
        </div>
        <p className="dialog-actions">
          <button type="submit" className={yes.className} style={yes.style}>
            바꾸기
          </button>
          <button type="button" className={no.className} style={no.style} onClick={onClose}>
            취소
          </button>
        </p>
      </form>
    </Dialog>
  );
}
