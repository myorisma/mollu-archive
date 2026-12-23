import {
  type ChangeEvent,
  type FormEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useAccount } from '../account';
import { fetchStudents, type Me, type Student, type UpdateMeRequest, updateMe } from '../api';
import { DISPLAY_NAME_MAX_LENGTH, displayNameLength, hasDisplayNameLength } from '../displayName';
import {
  codeMessage,
  errorMessage,
  hasCode,
  type SuspendedPress,
  suspendedText,
} from '../errorMessages';
import { TacticNames } from '../tactic/names';
import { COPY_FAILED, CopyButton } from './CopyButton';
import { StudentPicker } from './editor/StudentPicker';
import { IgField } from './IgField';
import { EditButton, InlineEdit } from './InlineEdit';
import { NamecardDialog } from './NamecardDialog';
import { useFace } from './StudentFace';
import { useToast } from './Toast';

const byName = (a: Student, b: Student) => a.name.localeCompare(b.name, 'ko') || a.id - b.id;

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

/** From 80rem 기본 정보 is a card of its own beside the 명함; below, it sits in the 명함. */
const WIDE = '(width >= 80rem)';

/** Follows the wide query. jsdom has no matchMedia. */
function subscribeWide(onChange: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => {};
  const media = window.matchMedia(WIDE);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
}

function wideNow(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(WIDE).matches;
}

/** Saves part of the member and says [done]; the error's words when it did not go. */
type Send = (request: UpdateMeRequest, done: string) => Promise<string | null>;

/** A code as the server stores it: no white space anywhere, uppercase. */
export function codeOf(raw: string): string {
  return raw.replace(/\s/g, '').toUpperCase();
}

/** The student list as the card holds it. */
type Students = { list: Student[]; names: TacticNames };

/** The line under 당번 학생 when the student list did not come (direction.md 51.4). */
export const STUDENTS_FAILED = '학생 목록을 불러오지 못했습니다. 다시 누르면 다시 불러옵니다.';

/**
 * 내 정보's 명함 (direction.md 5.10b "The 명함 restructure"): the cover band, the 당번 학생, the
 * name line with its ✎, the 대표 대사, the two codes, and the foot band with the join date and
 * 로그아웃. Owner-only: nothing of it is shown to anyone else (spec 6.2). The band is the member's
 * CSS background, set in the 명함 꾸미기 dialog (65.6). Results show as toasts (65.4).
 */
export function Namecard({ me }: { me: Me }) {
  const { setMe, setSessionEnded } = useAccount();
  const titleId = useId();
  const toast = useToast();
  const [students, setStudents] = useState<Students | null>(null);
  const [studentsFailed, setStudentsFailed] = useState(false);
  const [decorating, setDecorating] = useState(false);
  const decorate = useRef<HTMLButtonElement>(null);
  // From the name reset notice's 닉네임 바꾸러 가기 (75.2): the ✎ field opens once, then the state
  // leaves the history entry so a reload does not open it again.
  const location = useLocation();
  const navigate = useNavigate();
  const editName = (location.state as { editName?: boolean } | null)?.editName === true;
  const { pathname, search, hash } = location;
  useEffect(() => {
    if (editName) navigate({ pathname, search, hash }, { replace: true, state: null });
  }, [editName, navigate, pathname, search, hash]);

  /** Loads the student list: the 당번's face and name, and the picker's choices. */
  const loadStudents = useCallback(async (signal?: AbortSignal): Promise<Students | null> => {
    try {
      const list = (await fetchStudents(signal)).students.toSorted(byName);
      const loaded = { list, names: new TacticNames(list, []) };
      setStudents(loaded);
      setStudentsFailed(false);
      return loaded;
    } catch {
      if (!signal?.aborted) setStudentsFailed(true);
      return null;
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadStudents(controller.signal);
    return () => controller.abort();
  }, [loadStudents]);

  /**
   * Sends [request]: null once saved (with [done] as a toast), else the sentence to show.
   * An ended session turns the screen into the visitor's at once. [suspended] is what a refusal of
   * a suspended member says the press could not do (design standard 59.5).
   */
  async function send(
    request: UpdateMeRequest,
    done: string,
    suspended?: SuspendedPress,
  ): Promise<string | null> {
    try {
      setMe(await updateMe(request));
      toast('done', done);
      return null;
    } catch (error: unknown) {
      if (hasCode(error, 'unauthenticated')) {
        setSessionEnded();
        return null;
      }
      if (suspended && hasCode(error, 'writeSuspended')) return suspendedText(suspended);
      return errorMessage(error, '저장하지 못했습니다.');
    }
  }

  const duty =
    me.dutyStudentId != null ? (students?.names.student(me.dutyStudentId) ?? null) : null;
  const legacyName = displayNameLength(me.displayName) > DISPLAY_NAME_MAX_LENGTH;
  const wide = useSyncExternalStore(subscribeWide, wideNow, () => false);

  return (
    <>
      <section aria-labelledby={titleId} className="surface namecard">
        <div className="namecard-cover">
          <div className={`namecard-band is-${me.namecardBackground}`} aria-hidden="true" />
          <button
            ref={decorate}
            type="button"
            className="namecard-decorate"
            aria-haspopup="dialog"
            onClick={() => setDecorating(true)}
          >
            <span>
              <span aria-hidden="true">✎</span> 명함 꾸미기
            </span>
          </button>
        </div>
        <div className="namecard-body">
          <h2 id={titleId} className="visually-hidden">
            명함
          </h2>
          <DutyStudent
            me={me}
            students={students}
            failed={studentsFailed}
            load={loadStudents}
            onPick={async (student) => {
              const failed = await send({ dutyStudentId: student.id }, '당번 학생을 변경했습니다.');
              if (failed !== null) toast('error', failed);
            }}
          />
          <InlineEdit
            className="namecard-name-line"
            label="닉네임"
            autoOpen={editName}
            value={me.displayName}
            view={(opener) => (
              <p className="namecard-name-row">
                <span className={legacyName ? 'namecard-name is-legacy' : 'namecard-name'}>
                  <b>{me.displayName}</b>
                  <span className="namecard-teacher"> 선생님</span>
                </span>
                <EditButton label="닉네임 수정" opener={opener} />
              </p>
            )}
            check={(draft) =>
              hasDisplayNameLength(draft)
                ? null
                : `앞뒤 공백을 뺀 1~${DISPLAY_NAME_MAX_LENGTH}자로 입력해 주세요.`
            }
            save={(draft) => {
              // The same name again is no change: the field closes without a request.
              if (draft.trim().normalize('NFC') === me.displayName) return Promise.resolve(null);
              return send({ displayName: draft }, '닉네임을 수정했습니다.', '이름을 바꿀');
            }}
            hint={(draft) => {
              const length = displayNameLength(draft);
              return `화면에는 "이름 선생님"으로 보입니다. 앞뒤 공백을 뺀 1~${DISPLAY_NAME_MAX_LENGTH}자입니다. (${length}/${DISPLAY_NAME_MAX_LENGTH}자)`;
            }}
          />
          {me.cardLine && (
            <figure className="namecard-quote">
              <blockquote>
                <p>{`“${me.cardLine}”`}</p>
              </blockquote>
              {/* The 당번's name only under the official recruit line; the member's own line has none
                  (direction.md 5.10b), also when official mode falls back to it for a 당번 with no
                  recruit line. */}
              {duty && me.namecardLineMode === 'official' && me.officialLine != null && (
                <figcaption>{duty.name}</figcaption>
              )}
            </figure>
          )}
          {/* shortcut: a code typed but not saved is dropped when the window crosses 80rem; one
              place for the codes (CSS only) if that ever matters. */}
          {!wide && (
            <div className="namecard-codes">
              <Code field="friendCode" value={me.friendCode ?? ''} send={send} />
              <Code field="memberCode" value={me.memberCode ?? ''} send={send} />
            </div>
          )}
        </div>
        {decorating && (
          <NamecardDialog
            me={me}
            returnFocus={decorate}
            save={(request) => send(request, '명함을 꾸몄습니다.')}
            onClose={() => setDecorating(false)}
          />
        )}
      </section>
      {wide && <NamecardCodes me={me} send={send} />}
    </>
  );
}

/**
 * 기본 정보 (2026-12-24 design proposal, AI pick for the user to confirm): from 80rem the two codes
 * stand in a card of their own, so the page can stand in columns.
 */
function NamecardCodes({ me, send }: { me: Me; send: Send }) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className="surface me-info">
      <h2 id={titleId}>기본 정보</h2>
      <Code field="friendCode" value={me.friendCode ?? ''} send={send} />
      <Code field="memberCode" value={me.memberCode ?? ''} send={send} />
    </section>
  );
}

/**
 * The 당번 학생 (direction.md 5.10b "Head row"): the face, 80px, over the band's edge, with the
 * name and "변경"; with none an empty tile and "당번 학생 선택". Both open the student picker in its
 * single-pick mode; a pick saves at once.
 */
function DutyStudent({
  me,
  students,
  failed,
  load,
  onPick,
}: {
  me: Me;
  students: Students | null;
  /** The list did not come: the line under says so, and a press loads it again. */
  failed: boolean;
  load: () => Promise<Students | null>;
  onPick: (student: Student) => void;
}) {
  const [picking, setPicking] = useState(false);
  const [loading, setLoading] = useState(false);
  const failedId = useId();
  const opener = useRef<HTMLButtonElement>(null);
  const id = me.dutyStudentId ?? null;
  const duty = id !== null && students ? students.names.student(id) : null;
  const face = useFace(duty?.imageUrl);

  return (
    <div className="namecard-head">
      <span className={face.src ? 'namecard-face' : 'namecard-face is-empty'} aria-hidden="true">
        {face.src ? (
          <img src={face.src} alt="" width={80} height={80} onError={face.fail} />
        ) : (
          id === null && '+'
        )}
      </span>
      <span className="namecard-duty">
        {id !== null && (
          <>
            <span className="namecard-duty-label">당번 학생</span>
            <span className="namecard-duty-name">{duty?.label ?? ''}</span>
          </>
        )}
        <button
          ref={opener}
          type="button"
          className="text-action"
          aria-haspopup="dialog"
          aria-describedby={failed ? failedId : undefined}
          onClick={async () => {
            if (students !== null) {
              setPicking(true);
              return;
            }
            // Never off (51.4): with no list yet the press loads it, and opens the picker once it came.
            if (loading) return;
            setLoading(true);
            const loaded = await load();
            setLoading(false);
            if (loaded !== null) setPicking(true);
          }}
        >
          {id === null ? '당번 학생 선택' : '변경'}
        </button>
        {failed && (
          <span id={failedId} role="alert" className="namecard-duty-failed hint error">
            {STUDENTS_FAILED}
          </span>
        )}
      </span>
      {picking && students && (
        <StudentPicker
          title="당번 학생 선택"
          choices={students.list.map((student) => ({ student, pressed: student.id === id }))}
          toNamed={(student) => students.names.student(student.id)}
          pickedWord="당번"
          onPick={(student) => {
            setPicking(false);
            if (student.id !== id) onPick(student);
          }}
          onClose={() => setPicking(false)}
          returnFocus={opener}
        />
      )}
    </div>
  );
}

/**
 * One code (direction.md 65.1; round 2 of the 2026-12-24 design proposal, AI pick for the user to
 * confirm): always the same field, its placeholder the format. Saved, the copy icon sits at the
 * plate's end; once the value differs from the saved one, "저장" takes its place and the keys
 * show beside the label (round 3), taking no line, so nothing below moves. Enter or 저장
 * saves, Escape puts the saved value back, leaving the field saves nothing. Saved empty it is
 * cleared. Letters turn uppercase as they are typed or pasted, in the value itself, with the caret
 * and the selection kept; during an IME composition the value is left alone until it ends (5.10b).
 */
function Code({ field, value, send }: { field: CodeField; value: string; send: Send }) {
  const { label, pattern, error, placeholder } = CODES[field];
  const fieldId = useId();
  const errorId = useId();
  const hintId = useId();
  const input = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const [draft, setDraft] = useState(value);
  // The value the server stored may differ from the one sent: the field follows the stored one.
  const [stored, setStored] = useState(value);
  if (value !== stored) {
    setStored(value);
    setDraft(value);
  }
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const composing = useRef(false);
  const caret = useRef<{
    start: number;
    end: number;
    direction: 'forward' | 'backward' | 'none';
  } | null>(null);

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
    if (composing.current || native.isComposing) {
      setDraft(event.currentTarget.value);
      return;
    }
    upper(event.currentTarget);
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const code = codeOf(draft);
    if (code === value) {
      setDraft(value);
      setProblem(null);
      return;
    }
    if (code !== '' && !pattern.test(code)) {
      setProblem(codeMessage(error));
      return;
    }
    setSending(true);
    const failed = await send(
      { [field]: code },
      code === '' ? `${label}를 삭제했습니다.` : `${label}를 수정했습니다.`,
    );
    setSending(false);
    if (failed !== null) {
      setProblem(failed);
      return;
    }
    setDraft(code);
    // 저장, which may hold the focus, goes: the focus stays in the field.
    input.current?.focus();
  }

  /** The copy icon (66.8): a done toast, or the code selected in the field and an error toast. */
  async function copy(): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(value);
      toast('done', `${label}를 복사했습니다.`);
      return true;
    } catch {
      input.current?.select();
      toast('error', COPY_FAILED);
      return false;
    }
  }

  const dirty = draft !== value;
  const describedBy = [problem ? errorId : null, dirty ? hintId : null].filter(Boolean).join(' ');
  return (
    <form className="namecard-code field" onSubmit={onSubmit}>
      <span className="namecard-code-head">
        <label htmlFor={fieldId} className="namecard-code-label">
          {label}
        </label>
        {/* Only while changed, and only for a keyboard and a mouse (account.css): no line of its own. */}
        {dirty && (
          <span id={hintId} className="namecard-code-keys">
            Enter로 저장 · Esc로 취소
          </span>
        )}
      </span>
      <IgField
        ref={input}
        id={fieldId}
        className="code-field"
        value={draft}
        placeholder={placeholder}
        aria-invalid={problem !== null || undefined}
        aria-describedby={describedBy || undefined}
        readOnly={sending}
        spellCheck={false}
        autoComplete="off"
        autoCapitalize="characters"
        onChange={onChange}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={(event) => {
          composing.current = false;
          upper(event.currentTarget);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || sending) return;
          event.preventDefault();
          event.stopPropagation();
          setDraft(value);
          setProblem(null);
        }}
        end={
          dirty ? (
            <button type="submit" className="text-action">
              {sending ? '저장하는 중' : '저장'}
            </button>
          ) : (
            value !== '' && <CopyButton label={`${label} 복사`} copy={copy} />
          )
        }
      />
      {problem && (
        <p id={errorId} role="alert" className="hint error">
          {problem}
        </p>
      )}
    </form>
  );
}
