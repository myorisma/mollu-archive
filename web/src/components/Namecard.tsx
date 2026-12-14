import { useEffect, useId, useRef, useState } from 'react';
import { useAccount } from '../account';
import { fetchStudents, type Me, type Student, type UpdateMeRequest, updateMe } from '../api';
import { DISPLAY_NAME_MAX_LENGTH, displayNameLength, hasDisplayNameLength } from '../displayName';
import { codeMessage, errorMessage, hasCode } from '../errorMessages';
import { TacticNames } from '../tactic/names';
import { StudentPicker } from './editor/StudentPicker';
import { EditButton, InlineEdit } from './InlineEdit';
import { LogoutButton } from './LogoutButton';
import { useFace } from './StudentFace';

/** The service is for the Korean players: the join date is the date in Korea. */
const joinDate = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'long', timeZone: 'Asia/Seoul' });

const byName = (a: Student, b: Student) => a.name.localeCompare(b.name, 'ko') || a.id - b.id;

/** The code rules of spec 6.2 (AI picks until confirmed), as the server checks them. */
const CODES = {
  friendCode: { label: '친구 코드', pattern: /^[A-Z]{6,12}$/, error: 'invalidFriendCode' },
  memberCode: { label: '회원 코드', pattern: /^[A-Z0-9]{10,16}$/, error: 'invalidMemberCode' },
} as const;

type CodeField = keyof typeof CODES;

/** A code as the server stores it: no white space anywhere, uppercase. */
export function codeOf(raw: string): string {
  return raw.replace(/\s/g, '').toUpperCase();
}

type Line = { kind: 'done' | 'failed'; text: string } | null;

/**
 * 내 정보's 명함 (direction.md 5.10b "The 명함 restructure"): the cover band, the 당번 학생, the
 * name line with its ✎, the 대표 대사, the two codes, and the foot with the join date and 로그아웃.
 * Owner-only: nothing of it is shown to anyone else (spec 6.2). The band is the default 맑은 하늘
 * until the 명함 꾸미기 dialog comes.
 */
export function Namecard({ me }: { me: Me }) {
  const { setMe, setSessionEnded } = useAccount();
  const titleId = useId();
  const [line, setLine] = useState<Line>(null);
  const [students, setStudents] = useState<{ list: Student[]; names: TacticNames } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchStudents(controller.signal)
      .then((answer) => {
        const list = answer.students.toSorted(byName);
        setStudents({ list, names: new TacticNames(list, []) });
      })
      .catch(() => {
        // Without the students the card shows the 당번 by nothing; the picker cannot open.
      });
    return () => controller.abort();
  }, []);

  /**
   * Sends [request]: null once saved (with [done] as the card's line), else the sentence to show.
   * An ended session turns the screen into the visitor's at once.
   */
  async function send(request: UpdateMeRequest, done: string): Promise<string | null> {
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
      return errorMessage(error, '저장하지 못했습니다.');
    }
  }

  const duty =
    me.dutyStudentId != null ? (students?.names.student(me.dutyStudentId) ?? null) : null;
  const legacyName = displayNameLength(me.displayName) > DISPLAY_NAME_MAX_LENGTH;

  return (
    <section aria-labelledby={titleId} className="surface namecard">
      <div className="namecard-band is-sky" aria-hidden="true" />
      <div className="namecard-body">
        <h2 id={titleId} className="visually-hidden">
          명함
        </h2>
        <DutyStudent
          me={me}
          students={students}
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
            return send({ displayName: draft }, '닉네임을 수정했습니다.');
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
            {duty && <figcaption>{duty.name}</figcaption>}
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
  onPick,
}: {
  me: Me;
  students: { list: Student[]; names: TacticNames } | null;
  onPick: (student: Student) => void;
}) {
  const [picking, setPicking] = useState(false);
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
          aria-disabled={students === null || undefined}
          onClick={() => {
            if (students !== null) setPicking(true);
          }}
        >
          {id === null ? '당번 학생 선택' : '변경'}
        </button>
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
