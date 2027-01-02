import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import {
  type AdminSettings,
  changeAdminSettings,
  fetchAdminSettings,
  fetchSuspendedMembers,
  type SuspendedMember,
  unsuspendMember,
} from '../api';
import { IgField } from '../components/IgField';
import { SubmitButton } from '../components/SubmitButton';
import { useFailureToast, useToast } from '../components/Toast';
import { errorMessage } from '../errorMessages';
import { dateText } from '../tactic/format';
import { useArrivalFocus } from '../useArrivalFocus';

type Loaded<T> =
  | { status: 'loading' }
  | { status: 'loaded'; value: T }
  | { status: 'failed'; error: unknown };

/**
 * `/admin/settings`, 설정 (design standard 59.4; spec 11.3): the sign-up switch, saved on press,
 * the 조력자 찾기 numbers (assist board plan 14 R2), and the members whose writing is suspended,
 * each with 정지 풀기. The results are toasts (65.5,
 * from 2027-01-02). App.tsx lets only the admin reach it.
 */
export function AdminSettingsPage() {
  return <SettingsBody />;
}

function SettingsBody() {
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);

  return (
    <div className="admin-schedule admin-settings">
      <title>설정 · 몰루 아카이브</title>
      <h1 ref={heading} tabIndex={-1}>
        설정
      </h1>
      <SignupSection />
      <AssistSection />
      <SuspendedSection />
    </div>
  );
}

/** The 조력자 찾기 numbers (assist board plan 5.4, 5.5, 14 R2): field, label, hint. */
const ASSIST_FIELDS = [
  {
    key: 'assistLendMax',
    label: '빌려줘요 글 수',
    hint: '한 회원이 서버마다 올려 둘 수 있는 빌려줘요 글 수입니다. 마감한 글과 숨겨진 글도 셉니다.',
  },
  {
    key: 'assistSeekMax',
    label: '구해요 글 수',
    hint: '한 회원이 서버마다 올려 둘 수 있는 구해요 글 수입니다. 마감한 글과 숨겨진 글도 셉니다.',
  },
  {
    key: 'assistReportThreshold',
    label: '자동 숨김 신고 수',
    hint: '이만큼의 회원이 신고하면 글이 목록에서 숨겨집니다.',
  },
] as const;

type AssistKey = (typeof ASSIST_FIELDS)[number]['key'];
const ASSIST_MAX = 100;

/** A whole number from 1 to 100 as typed, or null. */
function assistNumber(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d{1,3}$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return value >= 1 && value <= ASSIST_MAX ? value : null;
}

/** "조력자 찾기": the three numbers, saved together by 저장 (a done toast, 65.5). */
function AssistSection() {
  const titleId = useId();
  const ids = useId();
  const [loaded, setLoaded] = useState<Loaded<AdminSettings>>({ status: 'loading' });
  const [form, setForm] = useState<Record<AssistKey, string>>({
    assistLendMax: '',
    assistSeekMax: '',
    assistReportThreshold: '',
  });
  const [wrong, setWrong] = useState<AssistKey[]>([]);
  const [busy, setBusy] = useState(false);
  const fields = useRef<Partial<Record<AssistKey, HTMLInputElement | null>>>({});
  const toast = useToast();
  const failed = useFailureToast();

  useEffect(() => {
    const controller = new AbortController();
    fetchAdminSettings(controller.signal)
      .then((value) => {
        setLoaded({ status: 'loaded', value });
        setForm({
          assistLendMax: String(value.assistLendMax),
          assistSeekMax: String(value.assistSeekMax),
          assistReportThreshold: String(value.assistReportThreshold),
        });
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setLoaded({ status: 'failed', error: failure });
      });
    return () => controller.abort();
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const lend = assistNumber(form.assistLendMax);
    const seek = assistNumber(form.assistSeekMax);
    const threshold = assistNumber(form.assistReportThreshold);
    const bad = ASSIST_FIELDS.map((field) => field.key).filter(
      (key) => assistNumber(form[key]) === null,
    );
    setWrong(bad);
    if (lend === null || seek === null || threshold === null) {
      fields.current[bad[0]]?.focus();
      return;
    }
    setBusy(true);
    failed(null);
    try {
      const saved = await changeAdminSettings({
        assistLendMax: lend,
        assistSeekMax: seek,
        assistReportThreshold: threshold,
      });
      setForm({
        assistLendMax: String(saved.assistLendMax),
        assistSeekMax: String(saved.assistSeekMax),
        assistReportThreshold: String(saved.assistReportThreshold),
      });
      toast('done', '조력자 찾기 설정을 저장했습니다.');
    } catch (failure) {
      failed(errorMessage(failure, '저장하지 못했습니다.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="admin-section" aria-labelledby={titleId}>
      <h2 id={titleId}>조력자 찾기</h2>
      {loaded.status === 'loading' && <p role="status">불러오는 중입니다.</p>}
      {loaded.status === 'failed' && (
        <p role="alert" className="error">
          {errorMessage(loaded.error, '설정을 불러오지 못했습니다.')}
        </p>
      )}
      {loaded.status === 'loaded' && (
        <form className="form" onSubmit={onSubmit} noValidate>
          {ASSIST_FIELDS.map((field) => {
            const id = `${ids}-${field.key}`;
            const invalid = wrong.includes(field.key);
            return (
              <div className="field" key={field.key}>
                <label htmlFor={id}>{field.label}</label>
                <IgField
                  ref={(input) => {
                    fields.current[field.key] = input;
                  }}
                  id={id}
                  className="assist-number"
                  inputMode="numeric"
                  autoComplete="off"
                  value={form[field.key]}
                  readOnly={busy}
                  aria-invalid={invalid || undefined}
                  aria-describedby={`${id}-hint`}
                  onChange={(event) =>
                    setForm((now) => ({ ...now, [field.key]: event.target.value }))
                  }
                />
                <span id={`${id}-hint`} className={invalid ? 'hint error' : 'hint'}>
                  {invalid ? '1부터 100까지의 정수만 넣을 수 있습니다.' : field.hint}
                </span>
              </div>
            );
          })}
          <p className="admin-actions">
            <SubmitButton busy={busy} describedBy={`${ids}-save`} kind="final">
              <span className="notice-submit-words">
                <span aria-hidden={busy || undefined} className={busy ? 'is-hidden' : undefined}>
                  저장
                </span>
                <span aria-hidden={!busy || undefined} className={busy ? undefined : 'is-hidden'}>
                  저장하는 중
                </span>
              </span>
            </SubmitButton>
          </p>
          <p id={`${ids}-save`} className="hint">
            세 값을 함께 저장합니다. 각 값은 1부터 100까지입니다.
          </p>
        </form>
      )}
    </section>
  );
}

/** "회원가입": the switch of new sign-ups. */
function SignupSection() {
  const titleId = useId();
  const labelId = useId();
  const [settings, setSettings] = useState<Loaded<AdminSettings>>({ status: 'loading' });
  const [sending, setSending] = useState(false);
  const failed = useFailureToast();

  useEffect(() => {
    const controller = new AbortController();
    fetchAdminSettings(controller.signal)
      .then((value) => setSettings({ status: 'loaded', value }))
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setSettings({ status: 'failed', error: failure });
      });
    return () => controller.abort();
  }, []);

  async function toggle(open: boolean) {
    if (sending) return;
    setSending(true);
    failed(null);
    try {
      setSettings({ status: 'loaded', value: await changeAdminSettings({ signupOpen: !open }) });
    } catch (failure) {
      failed(errorMessage(failure, '바꾸지 못했습니다.'));
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="admin-section" aria-labelledby={titleId}>
      <h2 id={titleId}>회원가입</h2>
      {settings.status === 'loading' && <p role="status">불러오는 중입니다.</p>}
      {settings.status === 'failed' && (
        <p role="alert" className="error">
          {errorMessage(settings.error, '설정을 불러오지 못했습니다.')}
        </p>
      )}
      {settings.status === 'loaded' && (
        <>
          <p className="admin-actions">
            <span id={labelId}>새 회원가입 받기</span>
            {/* role="switch" with aria-checked, as the growth table's: its words are ON and OFF. */}
            <button
              type="button"
              role="switch"
              aria-checked={settings.value.signupOpen}
              aria-labelledby={labelId}
              aria-disabled={sending || undefined}
              className="growth-switch"
              onClick={() => void toggle(settings.value.signupOpen)}
            >
              <span className="growth-switch-text" aria-hidden="true">
                {settings.value.signupOpen ? 'ON' : 'OFF'}
              </span>
              <span className="growth-switch-knob" aria-hidden="true" />
            </button>
          </p>
          <p className="hint">
            {settings.value.signupOpen
              ? '끄면 새 회원은 가입할 수 없습니다. 이미 가입한 회원은 그대로 로그인합니다.'
              : '지금 새 회원가입을 받지 않습니다.'}
          </p>
        </>
      )}
    </section>
  );
}

/** "글쓰기 정지된 회원 n명": newest first, each with 정지 풀기 (no dialog). */
function SuspendedSection() {
  const titleId = useId();
  const ids = useId();
  const [members, setMembers] = useState<Loaded<SuspendedMember[]>>({ status: 'loading' });
  const [lifting, setLifting] = useState<number | null>(null);
  const toast = useToast();
  const failed = useFailureToast();
  const sectionHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchSuspendedMembers(controller.signal)
      .then((value) => setMembers({ status: 'loaded', value }))
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setMembers({ status: 'failed', error: failure });
      });
    return () => controller.abort();
  }, []);

  async function lift(member: SuspendedMember) {
    if (lifting !== null) return;
    setLifting(member.id);
    failed(null);
    try {
      await unsuspendMember(member.id);
      setMembers((now) =>
        now.status === 'loaded'
          ? { ...now, value: now.value.filter((each) => each.id !== member.id) }
          : now,
      );
      // The pressed button went with its row: the focus goes to the section's heading, as a toast
      // never takes it (65.5).
      sectionHeading.current?.focus();
      toast('done', `${member.displayName} 선생님의 정지를 풀었습니다.`);
    } catch (failure) {
      failed(errorMessage(failure, '정지를 풀지 못했습니다.'));
    } finally {
      setLifting(null);
    }
  }

  return (
    <section className="admin-section" aria-labelledby={titleId}>
      <h2 id={titleId} ref={sectionHeading} tabIndex={-1}>
        {members.status === 'loaded'
          ? `글쓰기 정지된 회원 ${members.value.length}명`
          : '글쓰기 정지된 회원'}
      </h2>
      <p className="hint">정지는 택틱 화면의 '작성자 글쓰기 정지'로 합니다.</p>
      {members.status === 'loading' && <p role="status">불러오는 중입니다.</p>}
      {members.status === 'failed' && (
        <p role="alert" className="error">
          {errorMessage(members.error, '목록을 불러오지 못했습니다.')}
        </p>
      )}
      {members.status === 'loaded' && members.value.length === 0 && (
        <p>글쓰기가 정지된 회원이 없습니다.</p>
      )}
      {members.status === 'loaded' && members.value.length > 0 && (
        <ul className="suspended-list">
          {members.value.map((member) => {
            const nameId = `${ids}-${member.id}`;
            return (
              <li key={member.id} className="suspended-row">
                <div className="suspended-who">
                  <p id={nameId} className="suspended-name">
                    <b>{member.displayName} 선생님</b>
                  </p>
                  <p className="suspended-meta">
                    {member.reason
                      ? `${dateText(member.suspendedAt)} 정지 · ${member.reason}`
                      : `${dateText(member.suspendedAt)} 정지`}
                  </p>
                </div>
                <button
                  type="button"
                  className="tool-button"
                  aria-describedby={nameId}
                  aria-disabled={lifting === member.id || undefined}
                  onClick={() => void lift(member)}
                >
                  정지 풀기
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
