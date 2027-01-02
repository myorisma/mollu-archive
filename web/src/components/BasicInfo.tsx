import {
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useLocation, useNavigate } from 'react-router';
import { clearGameProfileField, type Me, putGameProfile } from '../api';
import { ASSIST_OPEN } from '../assist';
import { DISPLAY_NAME_MAX_LENGTH, displayNameLength, hasDisplayNameLength } from '../displayName';
import { codeMessage } from '../errorMessages';
import { CopyButton, useCopyText } from './CopyButton';
import { IgField } from './IgField';
import { type SaveRefusal, useSaveMe } from './Namecard';
import { useFailureToast } from './Toast';

/** The code rules of spec 6.2, as the server checks them; the placeholder is the format (65.1). */
const CODES = {
  friendCode: {
    label: '친구 코드',
    pattern: /^[A-Z]{8}$/,
    error: 'invalidFriendCode',
    placeholder: '영문 8자',
  },
  memberCode: {
    label: '회원 코드',
    pattern: /^[A-Z0-9]{13}$/,
    error: 'invalidMemberCode',
    placeholder: '영문·숫자 13자',
  },
} as const;

type CodeField = keyof typeof CODES;

/** A code as the server stores it: no white space anywhere, uppercase. */
export function codeOf(raw: string): string {
  return raw.replace(/\s/g, '').toUpperCase();
}

/**
 * 기본 정보 (direction.md 97.2): 닉네임, 친구 코드 and 회원 코드, each an always-open 36px
 * `IgField` with its label (beside it from 64rem, above it under). Under 80rem it sits in the 명함
 * under a dotted line; from 80rem it is the first settings section right of the 명함. The 친구 코드
 * is the 한국 game profile's; it leaves for the 조력자 찾기 section where that shows (76.7).
 */
export function BasicInfo({ me }: { me: Me }) {
  const titleId = useId();
  const send = useSaveMe();
  // From the name reset notice's 닉네임 바꾸러 가기 (75.2): the name field takes the focus once,
  // then the state leaves the history entry so a reload does not do it again.
  const location = useLocation();
  const navigate = useNavigate();
  const editName = (location.state as { editName?: boolean } | null)?.editName === true;
  const { pathname, search, hash } = location;
  useEffect(() => {
    if (editName) navigate({ pathname, search, hash }, { replace: true, state: null });
  }, [editName, navigate, pathname, search, hash]);

  return (
    <section aria-labelledby={titleId} className="me-basic">
      <h2 id={titleId}>기본 정보</h2>
      <SettingField
        label="닉네임"
        value={me.displayName}
        arrive={editName}
        same={(draft) => draft.trim().normalize('NFC') === me.displayName}
        check={(draft) =>
          hasDisplayNameLength(draft)
            ? null
            : `앞뒤 공백을 뺀 1~${DISPLAY_NAME_MAX_LENGTH}자로 입력해 주세요.`
        }
        save={(draft) => send({ displayName: draft }, '닉네임을 수정했습니다.', '이름을 바꿀')}
        hint={(draft, dirty) =>
          dirty
            ? `${displayNameLength(draft)}/${DISPLAY_NAME_MAX_LENGTH}자`
            : `화면에는 "이름 선생님"으로 보입니다. 1~${DISPLAY_NAME_MAX_LENGTH}자`
        }
      />
      {!ASSIST_OPEN && me.role !== 'admin' && (
        <Code
          field="friendCode"
          value={me.gameProfiles.find((each) => each.server === 'kr')?.friendCode ?? ''}
          save={(code, done) =>
            send(
              () =>
                code === ''
                  ? clearGameProfileField('kr', 'friendCode')
                  : putGameProfile('kr', { friendCode: code }),
              done,
            )
          }
        />
      )}
      <Code
        field="memberCode"
        value={me.memberCode ?? ''}
        save={(code, done) => send({ memberCode: code }, done)}
      />
    </section>
  );
}

/** One code (direction.md 65.1, 97.2): uppercase as typed, its copy icon in the field once saved. */
export function Code({
  field,
  value,
  save,
}: {
  field: CodeField;
  value: string;
  /** Sends the code ('' clears it); [done] is 기본 정보's toast for it. */
  save: (code: string, done: string) => Promise<SaveRefusal | null>;
}) {
  const { label, pattern, error, placeholder } = CODES[field];
  const copyText = useCopyText();
  return (
    <SettingField
      label={label}
      value={value}
      placeholder={placeholder}
      code
      same={(draft) => codeOf(draft) === value}
      check={(draft) => {
        const code = codeOf(draft);
        return code !== '' && !pattern.test(code) ? codeMessage(error) : null;
      }}
      save={(draft) => {
        const code = codeOf(draft);
        return save(code, code === '' ? `${label}를 삭제했습니다.` : `${label}를 수정했습니다.`);
      }}
      saved={(input) =>
        value !== '' && (
          <CopyButton
            label={`${label} 복사`}
            copy={async () => {
              const copied = await copyText(value, null, `${label}를 복사했습니다.`);
              // Refused: the code selected in its field, for the person to copy (66.8).
              if (!copied) {
                input()?.focus();
                input()?.select();
              }
              return copied;
            }}
          />
        )
      }
    />
  );
}

/**
 * One always-open field of 기본 정보 (direction.md 65.1, 97.2). "저장" shows inside the field's
 * end once the value differs from the saved one, with the key hint under it; Enter or 저장 saves,
 * Escape puts the saved value back, leaving the field saves nothing. 저장 is never off (51.4): a
 * value [check] refuses, or a refusal [save] answers, keeps the draft with the reason under it; a
 * save that failed for another reason keeps the draft too, and says so in an error toast (65.5).
 * A code ([code]) turns its letters uppercase as typed or pasted, in the value itself, with the
 * caret and the selection kept; during an IME composition the value is left alone until it ends
 * (5.10b). [saved] draws what sits at the end while nothing is changed (a code's copy icon).
 */
export function SettingField({
  label,
  value,
  placeholder,
  code = false,
  arrive = false,
  same,
  check,
  save,
  hint,
  saved,
}: {
  label: string;
  /** The stored value, '' when there is none. */
  value: string;
  placeholder?: string;
  code?: boolean;
  /** Takes the focus with its text selected once (내 정보 reached from the name reset notice). */
  arrive?: boolean;
  /** Whether the draft is the stored value again: no request, the stored value back. */
  same: (draft: string) => boolean;
  check: (draft: string) => string | null;
  /** Sends the draft: null once saved, else why not. */
  save: (draft: string) => Promise<SaveRefusal | null>;
  /** The line under the field, at rest and while changed (the nickname's rule, then its count). */
  hint?: (draft: string, dirty: boolean) => string;
  saved?: (input: () => HTMLInputElement | null) => ReactNode;
}) {
  const fieldId = useId();
  const errorId = useId();
  const hintId = useId();
  const keysId = useId();
  const input = useRef<HTMLInputElement>(null);
  const form = useRef<HTMLFormElement>(null);
  // null: the field shows the stored value.
  const [draft, setDraft] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const failedToast = useFailureToast();
  const [focus, setFocus] = useState<'field' | 'select' | null>(null);
  const composing = useRef(false);
  const caret = useRef<{
    start: number;
    end: number;
    direction: 'forward' | 'backward' | 'none';
  } | null>(null);

  const shown = draft ?? value;
  const dirty = shown !== value;

  // A state, so the focus moves after the draw, after the page's own arrival focus (useArrivalFocus).
  useEffect(() => {
    if (arrive) setFocus('select');
  }, [arrive]);

  useEffect(() => {
    if (focus === null) return;
    input.current?.focus();
    if (focus === 'select') input.current?.select();
    setFocus(null);
  }, [focus]);

  // The caret and the selection where they were before the letters turned uppercase.
  useLayoutEffect(() => {
    const at = caret.current;
    if (at === null || input.current === null) return;
    caret.current = null;
    input.current.setSelectionRange(at.start, at.end, at.direction);
  });

  function upper(element: HTMLInputElement) {
    const raw = element.value;
    const next = raw.toUpperCase();
    if (next !== raw && next.length === raw.length) {
      caret.current = {
        start: element.selectionStart ?? next.length,
        end: element.selectionEnd ?? next.length,
        direction: element.selectionDirection ?? 'none',
      };
    }
    setDraft(next);
  }

  function onChange(event: ChangeEvent<HTMLInputElement>) {
    setProblem(null);
    const native = event.nativeEvent as InputEvent;
    if (!code || composing.current || native.isComposing) {
      setDraft(event.currentTarget.value);
      return;
    }
    upper(event.currentTarget);
  }

  // An answer may come after the person moved on: the focus comes back only from the body (저장
  // went) or from inside this field's form, never out of another field.
  function focusHere() {
    const at = document.activeElement;
    if (at === null || at === document.body || form.current?.contains(at)) setFocus('field');
  }

  function reset() {
    if (sending) return;
    setDraft(null);
    setProblem(null);
    failedToast(null);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    failedToast(null);
    if (same(shown)) {
      reset();
      // 저장, which may hold the focus, goes.
      setFocus('field');
      return;
    }
    const refused = check(shown);
    if (refused !== null) {
      setProblem(refused);
      input.current?.focus();
      return;
    }
    setSending(true);
    const failed = await save(shown);
    setSending(false);
    if (failed !== null) {
      // The other kind of failure goes: a field error, or the toast.
      setProblem(failed.wrong ? failed.text : null);
      failedToast(failed.wrong ? null : failed.text);
      focusHere();
      return;
    }
    setDraft(null);
    // 저장, which may hold the focus, goes: the focus stays in the field.
    focusHere();
  }

  const shownHint = hint?.(shown, dirty);
  const describedBy = [
    problem ? errorId : null,
    shownHint ? hintId : null,
    dirty ? keysId : null,
  ].filter(Boolean);
  return (
    <form ref={form} className="me-field" onSubmit={onSubmit}>
      <label htmlFor={fieldId}>{label}</label>
      <IgField
        ref={input}
        id={fieldId}
        className={code ? 'me-field-plate is-code' : 'me-field-plate'}
        value={shown}
        placeholder={placeholder}
        aria-invalid={problem !== null || undefined}
        aria-describedby={describedBy.join(' ') || undefined}
        readOnly={sending}
        spellCheck={false}
        autoComplete="off"
        autoCapitalize={code ? 'characters' : undefined}
        onChange={onChange}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={(event) => {
          composing.current = false;
          if (code) upper(event.currentTarget);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return;
          event.preventDefault();
          event.stopPropagation();
          reset();
        }}
        end={
          dirty ? (
            <button type="submit" className="text-action">
              저장
            </button>
          ) : (
            saved?.(() => input.current)
          )
        }
      />
      {problem && (
        <p id={errorId} role="alert" className="hint error">
          {problem}
        </p>
      )}
      {shownHint && (
        <p id={hintId} className="hint">
          {shownHint}
        </p>
      )}
      {dirty && (
        <p id={keysId} className="hint">
          {/* The status here, not on 저장: a wider button would cut a 13-letter code at 320. */}
          {sending ? '저장하는 중' : 'Enter로 저장 · Esc로 취소'}
        </p>
      )}
    </form>
  );
}
