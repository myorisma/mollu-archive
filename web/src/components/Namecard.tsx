import { useCallback, useEffect, useId, useRef, useState } from 'react';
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
import { StudentPicker } from './editor/StudentPicker';
import { EditButton, InlineEdit } from './InlineEdit';
import { LogoutButton } from './LogoutButton';
import { NamecardDialog } from './NamecardDialog';
import { useFace } from './StudentFace';

/** The service is for the Korean players: the join date is the date in Korea. */
const joinDate = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'long', timeZone: 'Asia/Seoul' });

const byName = (a: Student, b: Student) => a.name.localeCompare(b.name, 'ko') || a.id - b.id;

/** The code rules of spec 6.2 (AI picks until confirmed), as the server checks them. */
const CODES = {
  friendCode: { label: '친구 코드', pattern: /^[A-Z]{8}$/, error: 'invalidFriendCode' },
  memberCode: { label: '회원 코드', pattern: /^[A-Z0-9]{13}$/, error: 'invalidMemberCode' },
} as const;

type CodeField = keyof typeof CODES;

/** A code as the server stores it: no white space anywhere, uppercase. */
export function codeOf(raw: string): string {
  return raw.replace(/\s/g, '').toUpperCase();
}

type Line = { kind: 'done' | 'failed'; text: string } | null;

/** The student list as the card holds it. */
type Students = { list: Student[]; names: TacticNames };

/** The line under 당번 학생 when the student list did not come (direction.md 51.4). */
export const STUDENTS_FAILED = '학생 목록을 불러오지 못했습니다. 다시 누르면 다시 불러옵니다.';

/**
 * 내 정보's 명함 (direction.md 5.10b "The 명함 restructure"): the cover band, the 당번 학생, the
 * name line with its ✎, the 대표 대사, the two codes, and the foot with the join date and 로그아웃.
 * Owner-only: nothing of it is shown to anyone else (spec 6.2). The band is the member's
 * background, set in the 명함 꾸미기 dialog; the 당번 학생 background falls back to 맑은 하늘 when the
 * student's upper-body picture is missing or fails to load.
 */
export function Namecard({ me }: { me: Me }) {
  const { setMe, setSessionEnded } = useAccount();
  const titleId = useId();
  const [line, setLine] = useState<Line>(null);
  const [students, setStudents] = useState<Students | null>(null);
  const [studentsFailed, setStudentsFailed] = useState(false);
  const [decorating, setDecorating] = useState(false);
  const decorate = useRef<HTMLButtonElement>(null);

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
   * Sends [request]: null once saved (with [done] as the card's line), else the sentence to show.
   * An ended session turns the screen into the visitor's at once. [suspended] is what a refusal of
   * a suspended member says the press could not do (design standard 59.5).
   */
  async function send(
    request: UpdateMeRequest,
    done: string,
    suspended?: SuspendedPress,
  ): Promise<string | null> {
    setLine(null);
    try {
      setMe(await updateMe(request));
      setLine({ kind: 'done', text: done });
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
  const portrait = useFace(me.dutyCollectionUrl);
  const background =
    me.namecardBackground === 'student' && !portrait.src ? 'sky' : me.namecardBackground;
  const legacyName = displayNameLength(me.displayName) > DISPLAY_NAME_MAX_LENGTH;

  return (
    <section aria-labelledby={titleId} className="surface namecard">
      <div className="namecard-cover">
        <div className={`namecard-band is-${background}`} aria-hidden="true">
          {background === 'student' && (
            <img
              className="namecard-picture"
              src={portrait.src ?? undefined}
              alt=""
              onError={portrait.fail}
            />
          )}
        </div>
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
            if (failed !== null) setLine({ kind: 'failed', text: failed });
          }}
        />
        <InlineEdit
          className="namecard-name-line"
          label="닉네임"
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
        <div className="namecard-codes">
          <Code field="friendCode" value={me.friendCode ?? ''} send={send} />
          <Code field="memberCode" value={me.memberCode ?? ''} send={send} />
        </div>
        <p className="namecard-foot">
          <span>
            <time dateTime={me.joinedAt}>{joinDate.format(new Date(me.joinedAt))}</time> 가입
          </span>
          <LogoutButton className="quiet-action" />
        </p>
        {line && (
          <p
            role={line.kind === 'done' ? 'status' : 'alert'}
            className={line.kind === 'done' ? 'done' : 'error'}
          >
            {line.text}
          </p>
        )}
      </div>
      {decorating && (
        <NamecardDialog
          me={me}
          portrait={portrait.src}
          returnFocus={decorate}
          save={(request) => send(request, '명함을 꾸몄습니다.')}
          onClose={() => setDecorating(false)}
        />
      )}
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
 * One code (direction.md 5.10b "Codes"): its label with a ✎, the code and "복사"; empty, the text
 * action "+ … 입력". Saved empty it is cleared.
 */
function Code({
  field,
  value,
  send,
}: {
  field: CodeField;
  value: string;
  send: (request: UpdateMeRequest, done: string) => Promise<string | null>;
}) {
  const { label, pattern, error } = CODES[field];
  return (
    <InlineEdit
      className="namecard-code"
      label={label}
      value={value}
      upperCase
      caption={
        <span className="namecard-code-label" aria-hidden="true">
          {label}
        </span>
      }
      view={(opener) =>
        value === '' ? (
          <>
            <span className="namecard-code-label">{label}</span>
            <button ref={opener.ref} type="button" className="text-action" onClick={opener.open}>
              {`+ ${label} 입력`}
            </button>
          </>
        ) : (
          <>
            <span className="namecard-code-label">
              {label}
              <EditButton label={`${label} 수정`} opener={opener} />
            </span>
            <CopyCode code={value} />
          </>
        )
      }
      check={(draft) => {
        const code = codeOf(draft);
        return code === '' || pattern.test(code) ? null : codeMessage(error);
      }}
      save={(draft) => {
        const code = codeOf(draft);
        if (code === value) return Promise.resolve(null);
        return send(
          { [field]: code },
          code === '' ? `${label}를 삭제했습니다.` : `${label}를 수정했습니다.`,
        );
      }}
    />
  );
}

/**
 * The code and "복사" (direction.md 5.10b "Copy"): the clipboard, and "복사했습니다" for 2 seconds;
 * when the clipboard is refused the code is selected and a line says how to copy it.
 */
function CopyCode({ code }: { code: string }) {
  const text = useRef<HTMLSpanElement>(null);
  const [state, setState] = useState<'copied' | 'failed' | null>(null);

  useEffect(() => {
    if (state !== 'copied') return;
    const timer = setTimeout(() => setState(null), 2000);
    return () => clearTimeout(timer);
  }, [state]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setState('copied');
    } catch {
      const selection = window.getSelection();
      if (text.current && selection) selection.selectAllChildren(text.current);
      setState('failed');
    }
  }

  return (
    <>
      <span className="namecard-code-value">
        <span ref={text} className="namecard-code-text">
          {code}
        </span>
        <button type="button" className="text-action" onClick={copy}>
          복사
        </button>
        <span role="status" className="namecard-copied">
          {state === 'copied' ? '복사했습니다' : ''}
        </span>
      </span>
      {state === 'failed' && (
        <p role="alert" className="hint error">
          복사하지 못했습니다. 길게 눌러 복사해 주세요.
        </p>
      )}
    </>
  );
}
