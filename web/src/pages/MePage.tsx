import { type FormEvent, useId, useRef, useState } from 'react';
import { useAccount } from '../account';
import { type Me, type Provider, updateMe } from '../api';
import { DisplayNameField } from '../components/DisplayNameField';
import { VisitorGuide } from '../components/Guards';
import { LogoutButton } from '../components/LogoutButton';
import { PasskeySection } from '../components/PasskeySection';
import { SubmitButton } from '../components/SubmitButton';
import { DISPLAY_NAME_MAX_LENGTH, hasDisplayNameLength, teacherName } from '../displayName';
import { errorMessage, hasCode } from '../errorMessages';
import { useArrivalFocus } from '../useArrivalFocus';

/** Spec 7: a linked login is shown by its provider's name. */
const PROVIDER_NAMES: Record<Provider, string> = { google: 'Google', discord: 'Discord' };

/** The service is for the Korean players: the join date is the date in Korea. */
const joinDate = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'long', timeZone: 'Asia/Seoul' });

/**
 * `/me`, the small "my info" screen of step 5 (plan section 7): the display name and a form to
 * change it, the linked logins, the role, the join date, and logout. The account settings of
 * step 13 grow out of it.
 */
export function MePage() {
  const { account } = useAccount();

  if (account.status === 'member') return <MemberInfo me={account.me} />;
  return (
    <>
      <h1>내 정보</h1>
      {account.status === 'loading' && <p role="status">불러오는 중입니다.</p>}
      {account.status === 'failed' && (
        <p role="alert" className="error">
          {errorMessage(account.error, '내 정보를 불러오지 못했습니다.')}
        </p>
      )}
      {account.status === 'visitor' && <VisitorGuide account={account} />}
    </>
  );
}

type Result = { kind: 'renamed' } | { kind: 'failed'; message: string } | null;

function MemberInfo({ me }: { me: Me }) {
  const { setMe, setSessionEnded } = useAccount();
  const renameTitle = useId();
  const renameHint = useId();
  // A menu item here takes the focus to the heading (a member's: the menu shows the item to one).
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const [draft, setDraft] = useState(me.displayName);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<Result>(null);
  // The server stores the name trimmed and in NFC; the same name again is no change.
  const changed = draft.trim().normalize('NFC') !== me.displayName;
  const ready = !sending && changed && hasDisplayNameLength(draft);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready) return;
    setSending(true);
    setResult(null);
    try {
      const renamed = await updateMe({ displayName: draft });
      setDraft(renamed.displayName);
      setMe(renamed);
      setResult({ kind: 'renamed' });
    } catch (error: unknown) {
      // The session ended (logged out elsewhere, or 14 days after the login): a visitor now, told
      // why on the login guide.
      if (hasCode(error, 'unauthenticated')) {
        setSessionEnded();
        return;
      }
      setResult({ kind: 'failed', message: errorMessage(error) });
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <h1 ref={heading} tabIndex={-1}>
        내 정보
      </h1>
      <dl className="details">
        <dt>표시 이름</dt>
        <dd>{teacherName(me)}</dd>
        <dt>역할</dt>
        <dd>{me.role === 'admin' ? '관리자' : '회원'}</dd>
        <dt>연결된 로그인</dt>
        <dd>{me.identities.map((identity) => PROVIDER_NAMES[identity.provider]).join(', ')}</dd>
        <dt>가입일</dt>
        <dd>
          <time dateTime={me.joinedAt}>{joinDate.format(new Date(me.joinedAt))}</time>
        </dd>
      </dl>
      <section aria-labelledby={renameTitle}>
        <h2 id={renameTitle}>표시 이름 바꾸기</h2>
        <form className="form" onSubmit={onSubmit}>
          <DisplayNameField
            label="새 표시 이름"
            value={draft}
            readOnly={sending}
            onChange={(value) => {
              setDraft(value);
              setResult(null);
            }}
          />
          {/* Why the button may be off: a screen reader hears it with the button. */}
          <p id={renameHint} className="hint">
            {`지금 표시 이름과 다른 1~${DISPLAY_NAME_MAX_LENGTH}자 이름을 적으면 바꿀 수 있습니다.`}
          </p>
          <p>
            <SubmitButton ready={ready} describedBy={renameHint}>
              바꾸기
            </SubmitButton>
          </p>
          {result?.kind === 'renamed' && (
            <p role="status" className="done">
              표시 이름을 바꿨습니다.
            </p>
          )}
          {result?.kind === 'failed' && (
            <p role="alert" className="error">
              {result.message}
            </p>
          )}
        </form>
      </section>
      <PasskeySection />
      <p className="me-logout">
        <LogoutButton className="button" />
      </p>
    </>
  );
}
