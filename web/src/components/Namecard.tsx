import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useAccount } from '../account';
import {
  ApiError,
  fetchStudents,
  type Me,
  type Student,
  type UpdateMeRequest,
  updateMe,
} from '../api';
import { DISPLAY_NAME_MAX_LENGTH, displayNameLength } from '../displayName';
import { errorMessage, hasCode, type SuspendedPress, suspendedText } from '../errorMessages';
import { TacticNames } from '../tactic/names';
import { StudentPicker } from './editor/StudentPicker';
import { NamecardDialog } from './NamecardDialog';
import { useFace } from './StudentFace';
import { useFailureToast, useToast } from './Toast';

const byName = (a: Student, b: Student) => a.name.localeCompare(b.name, 'ko') || a.id - b.id;

/** The student list as the card holds it. */
type Students = { list: Student[]; names: TacticNames };

/** The line under 당번 학생 when the student list did not come (direction.md 51.4). */
export const STUDENTS_FAILED = '학생 목록을 불러오지 못했습니다. 다시 누르면 다시 불러옵니다.';

/**
 * Why a change of 내 정보 was not saved: [wrong] when the server refused the value (400, 409),
 * which is said by the field; else the save failed (the server, the network), an error toast
 * (direction.md 65.5 "From 2027-01-02").
 */
export type SaveRefusal = { text: string; wrong: boolean };

/**
 * What [useSaveMe] gives: sends a change of 내 정보 (a `PATCH /me` body, or another request that
 * answers the member), null once saved, else why not.
 */
export type SaveMe = (
  request: UpdateMeRequest | (() => Promise<Me>),
  done: string,
  suspended?: SuspendedPress,
) => Promise<SaveRefusal | null>;

/**
 * Sends a change of 내 정보: null once saved (with [done] as a toast), else why not. An ended
 * session turns the screen into the visitor's at once. [suspended] is what a refusal of a
 * suspended member says the press could not do (design standard 59.5).
 */
export function useSaveMe(): SaveMe {
  const { setMe, setSessionEnded } = useAccount();
  const toast = useToast();
  return useCallback(
    async (request, done, suspended) => {
      try {
        setMe(await (typeof request === 'function' ? request() : updateMe(request)));
        toast('done', done);
        return null;
      } catch (error: unknown) {
        if (hasCode(error, 'unauthenticated')) {
          setSessionEnded();
          return null;
        }
        if (suspended && hasCode(error, 'writeSuspended')) {
          return { text: suspendedText(suspended), wrong: false };
        }
        const wrong = error instanceof ApiError && (error.status === 400 || error.status === 409);
        return { text: errorMessage(error, '저장하지 못했습니다.'), wrong };
      }
    },
    [setMe, setSessionEnded, toast],
  );
}

/**
 * 내 정보's 명함 (direction.md 5.10b "The 명함 restructure", 97.2): the cover band with 명함
 * 꾸미기, the 당번 학생, the name line and the 대표 대사. Owner-only: nothing of it is shown to
 * anyone else (spec 6.2). The band is the member's CSS background, set in the 명함 꾸미기 dialog
 * (65.6). Results show as toasts (65.4). The name and the codes are edited in 기본 정보.
 */
export function Namecard({ me }: { me: Me }) {
  const titleId = useId();
  // A failed pick goes at the next pick, or once one works.
  const pickFailed = useFailureToast();
  const send = useSaveMe();
  const [students, setStudents] = useState<Students | null>(null);
  const [studentsFailed, setStudentsFailed] = useState(false);
  const pressFailed = useFailureToast();
  const [decorating, setDecorating] = useState(false);
  const decorate = useRef<HTMLButtonElement>(null);

  /**
   * Loads the student list: the 당번's face and name, and the picker's choices. Failed on the
   * page's load, the line under the button says so; failed on a press, an error toast (65.5).
   */
  const loadStudents = useCallback(
    async (signal?: AbortSignal): Promise<Students | null> => {
      try {
        const list = (await fetchStudents(signal)).students.toSorted(byName);
        const loaded = { list, names: new TacticNames(list, []) };
        setStudents(loaded);
        setStudentsFailed(false);
        pressFailed(null);
        return loaded;
      } catch {
        if (signal?.aborted) return null;
        if (signal) setStudentsFailed(true);
        else pressFailed(STUDENTS_FAILED);
        return null;
      }
    },
    [pressFailed],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadStudents(controller.signal);
    return () => controller.abort();
  }, [loadStudents]);

  const duty =
    me.dutyStudentId != null ? (students?.names.student(me.dutyStudentId) ?? null) : null;
  const legacyName = displayNameLength(me.displayName) > DISPLAY_NAME_MAX_LENGTH;

  return (
    <section aria-labelledby={titleId} className="namecard">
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
            pickFailed(failed?.text ?? null);
          }}
        />
        <p className="namecard-name-row">
          <span className={legacyName ? 'namecard-name is-legacy' : 'namecard-name'}>
            <b>{me.displayName}</b>
            <span className="namecard-teacher"> 선생님</span>
          </span>
        </p>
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
      </div>
      {decorating && (
        <NamecardDialog
          me={me}
          returnFocus={decorate}
          // A failure stays in the dialog (65.5, results inside an open dialog).
          save={async (request) => (await send(request, '명함을 꾸몄습니다.'))?.text ?? null}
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
  /** The list did not come on the page's load: the line under says so, and a press loads it again. */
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
