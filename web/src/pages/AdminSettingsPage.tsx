import { useEffect, useId, useRef, useState } from 'react';
import {
  type AdminSettings,
  changeAdminSettings,
  fetchAdminSettings,
  fetchSuspendedMembers,
  type SuspendedMember,
  unsuspendMember,
} from '../api';
import { Announcer, useAnnounce } from '../components/Announcer';
import { errorMessage } from '../errorMessages';
import { monthDayText } from '../tactic/format';
import { useArrivalFocus } from '../useArrivalFocus';

type Loaded<T> =
  | { status: 'loading' }
  | { status: 'loaded'; value: T }
  | { status: 'failed'; error: unknown };

/**
 * `/admin/settings`, 설정 (design standard 59.4; spec 11.3): the sign-up switch, saved on press,
 * and the members whose writing is suspended, each with 정지 풀기. App.tsx lets only the admin
 * reach it.
 */
export function AdminSettingsPage() {
  return (
    <Announcer>
      <SettingsBody />
    </Announcer>
  );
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
      <SuspendedSection />
    </div>
  );
}

/** "회원가입": the switch of new sign-ups. */
function SignupSection() {
  const titleId = useId();
  const labelId = useId();
  const [settings, setSettings] = useState<Loaded<AdminSettings>>({ status: 'loading' });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    setError(null);
    try {
      setSettings({ status: 'loaded', value: await changeAdminSettings({ signupOpen: !open }) });
    } catch (failure) {
      setError(errorMessage(failure, '바꾸지 못했습니다.'));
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
            {error && (
              <span role="alert" className="inline-error">
                {error}
              </span>
            )}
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
  const announce = useAnnounce();
  const titleId = useId();
  const ids = useId();
  const [members, setMembers] = useState<Loaded<SuspendedMember[]>>({ status: 'loading' });
  const [lifting, setLifting] = useState<number | null>(null);
  const [failed, setFailed] = useState<{ id: number; text: string } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const doneLine = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchSuspendedMembers(controller.signal)
      .then((value) => setMembers({ status: 'loaded', value }))
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) setMembers({ status: 'failed', error: failure });
      });
    return () => controller.abort();
  }, []);

  // The pressed button went with its row: the line takes the focus.
  useEffect(() => {
    if (done !== null) doneLine.current?.focus();
  }, [done]);

  async function lift(member: SuspendedMember) {
    if (lifting !== null) return;
    setLifting(member.id);
    setFailed(null);
    setDone(null);
    try {
      await unsuspendMember(member.id);
      setMembers((now) =>
        now.status === 'loaded'
          ? { ...now, value: now.value.filter((each) => each.id !== member.id) }
          : now,
      );
      const line = `${member.displayName} 선생님의 정지를 풀었습니다.`;
      setDone(line);
      announce(line);
    } catch (failure) {
      setFailed({ id: member.id, text: errorMessage(failure, '정지를 풀지 못했습니다.') });
    } finally {
      setLifting(null);
    }
  }

  return (
    <section className="admin-section" aria-labelledby={titleId}>
      <h2 id={titleId}>
        {members.status === 'loaded'
          ? `글쓰기 정지된 회원 ${members.value.length}명`
          : '글쓰기 정지된 회원'}
      </h2>
      <p className="hint">정지는 신고 목록의 '작성자 글쓰기 정지'로 합니다.</p>
      {done && (
        <p ref={doneLine} role="status" tabIndex={-1} className="done">
          {done}
        </p>
      )}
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
                      ? `${monthDayText(member.suspendedAt)} 정지 · ${member.reason}`
                      : `${monthDayText(member.suspendedAt)} 정지`}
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
                {failed?.id === member.id && (
                  <p role="alert" className="inline-error">
                    {failed.text}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
