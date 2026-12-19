import {
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { IgField } from './IgField';

/** What the view gets to open the field: the element the focus comes back to, and the opener. */
export type Opener = { ref: RefObject<HTMLButtonElement | null>; open: () => void };

/**
 * The ✎ of an inline edit (direction.md 5.10b "Inline edit"): a 44px target with its accessible
 * name ("닉네임 수정"), the pencil for the eye.
 */
export function EditButton({ label, opener }: { label: string; opener: Opener }) {
  return (
    <button
      ref={opener.ref}
      type="button"
      className="edit-button"
      aria-label={label}
      onClick={opener.open}
    >
      <span aria-hidden="true">✎</span>
    </button>
  );
}

/**
 * One value edited in place (direction.md 5.10b "Inline edit"; 닉네임, the codes, a passkey's
 * name): [view] draws the value with its opener (an [EditButton], or a "+ … 입력" text action),
 * which swaps it for an `ig-field` (51.2a) with the text action 저장 inside it and 취소 after it.
 * The field opens with its text selected; Enter saves, Escape cancels; 취소 or Escape gives the
 * focus back to the opener. 저장 is never off (51.4): a press with a value [check] refuses keeps
 * the field open with the reason under it, joined by `aria-describedby`, and so does a refusal
 * [save] answers. Once saved the view comes back and the opener has the focus again.
 *
 * [upperCase] (the codes, 5.10b): letters turn uppercase as they are typed or pasted, in the value
 * itself, with the caret and the selection kept; during an IME composition the value is left
 * alone until the composition ends.
 */
export function InlineEdit({
  label,
  value,
  view,
  check,
  save,
  hint,
  upperCase = false,
  caption,
  className,
  onEditing,
}: {
  /** The field's accessible name ("닉네임"). */
  label: string;
  /** The stored value, '' when there is none: what the field opens with. */
  value: string;
  view: (opener: Opener) => ReactNode;
  /** The reason a value cannot be saved, or null. Checked before anything is sent. */
  check: (draft: string) => string | null;
  /** Sends the value: null once it is saved, else what to say under the field. */
  save: (draft: string) => Promise<string | null>;
  /** The line under the field (the nickname's rule and count). */
  hint?: (draft: string) => ReactNode;
  upperCase?: boolean;
  /** What stays above the field while it is open (a code's label). */
  caption?: ReactNode;
  className?: string;
  /** Told when the field opens and closes (a passkey row hides its 삭제 meanwhile). */
  onEditing?: (editing: boolean) => void;
}) {
  const opener = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const errorId = useId();
  const hintId = useId();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Where the focus goes after the next draw: the field when it opens, the opener when it closes.
  const [focus, setFocus] = useState<'field' | 'opener' | null>(null);
  const composing = useRef(false);
  const caret = useRef<{
    start: number;
    end: number;
    direction: 'forward' | 'backward' | 'none';
  } | null>(null);

  useEffect(() => {
    if (focus === 'field') {
      field.current?.focus();
      field.current?.select();
    }
    if (focus === 'opener') opener.current?.focus();
    if (focus !== null) setFocus(null);
  }, [focus]);

  // The caret and the selection where they were before the letters turned uppercase.
  useLayoutEffect(() => {
    const at = caret.current;
    if (at === null || field.current === null) return;
    caret.current = null;
    field.current.setSelectionRange(at.start, at.end, at.direction);
  });

  function toggle(open: boolean) {
    setEditing(open);
    onEditing?.(open);
  }

  function open() {
    setDraft(value);
    setError(null);
    toggle(true);
    setFocus('field');
  }

  function close() {
    if (sending) return;
    toggle(false);
    setError(null);
    setFocus('opener');
  }

  function upper(input: HTMLInputElement) {
    const raw = input.value;
    const next = raw.toUpperCase();
    if (next !== raw && next.length === raw.length) {
      caret.current = {
        start: input.selectionStart ?? next.length,
        end: input.selectionEnd ?? next.length,
        direction: input.selectionDirection ?? 'none',
      };
    }
    setDraft(next);
  }

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    setError(null);
    const native = event.nativeEvent as InputEvent;
    if (!upperCase || composing.current || native.isComposing) {
      setDraft(event.currentTarget.value);
      return;
    }
    upper(event.currentTarget);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const refused = check(draft);
    if (refused !== null) {
      setError(refused);
      field.current?.focus();
      return;
    }
    setSending(true);
    const failed = await save(draft);
    setSending(false);
    if (failed === null) {
      toggle(false);
      setFocus('opener');
      return;
    }
    setError(failed);
    field.current?.focus();
  }

  if (!editing) {
    return <div className={className}>{view({ ref: opener, open })}</div>;
  }

  const shownHint = hint?.(draft);
  const describedBy = [error ? errorId : null, shownHint ? hintId : null].filter(Boolean).join(' ');
  return (
    <div className={className}>
      {caption}
      <form className="inline-form" onSubmit={onSubmit}>
        <IgField
          ref={field}
          type="text"
          value={draft}
          aria-label={label}
          aria-invalid={error !== null || undefined}
          aria-describedby={describedBy || undefined}
          readOnly={sending}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize={upperCase ? 'characters' : undefined}
          onChange={onChange}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={(event) => {
            composing.current = false;
            if (upperCase) upper(event.currentTarget);
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            close();
          }}
          end={
            <button type="submit" className="text-action">
              {sending ? '저장하는 중' : '저장'}
            </button>
          }
        />
        <button type="button" className="text-action" onClick={close}>
          취소
        </button>
      </form>
      {error && (
        <p id={errorId} role="alert" className="hint error">
          {error}
        </p>
      )}
      {shownHint && (
        <p id={hintId} className="hint">
          {shownHint}
        </p>
      )}
    </div>
  );
}
