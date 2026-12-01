import { type FormEvent, type ReactNode, useCallback, useEffect, useId, useState } from 'react';
import { useAccount } from '../account';
import { fetchSignupStatus, type SignupStatus, signUp } from '../api';
import { DisplayNameField } from '../components/DisplayNameField';
import { SubmitButton } from '../components/SubmitButton';
import { hasDisplayNameLength, teacherName } from '../displayName';
import { errorMessage, hasCode } from '../errorMessages';
import { TERMS_VERSION } from '../legal';
import { goTo } from '../navigation';

type StatusState =
  | { status: 'loading' }
  | { status: 'loaded'; signup: SignupStatus }
  | { status: 'failed'; error: unknown };

/**
 * `/signup`. The server sends the browser here after a provider's login that is not a member's
 * yet. `GET /api/v1/signup` alone tells the four states apart (plan step 5, section 7): a login
 * waiting for sign-up, one waiting for agreeing to new terms, and without one, sign-up closed or
 * open.
 */
export function SignupPage() {
  const { account } = useAccount();
  const [state, setState] = useState<StatusState>({ status: 'loading' });
  // What the last try ran into. It stays when the state below changes because of it.
  const [problem, setProblem] = useState<string | null>(null);
  // Asking the server again after a try that changed its state: nothing to send until it answers.
  const [reloading, setReloading] = useState(false);

  const load = useCallback((signal?: AbortSignal) => {
    fetchSignupStatus(signal)
      .then((signup) => setState({ status: 'loaded', signup }))
      .catch((error: unknown) => {
        if (signal?.aborted) return;
        setState({ status: 'failed', error });
      })
      .finally(() => setReloading(false));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  function onFailure(error: unknown) {
    setProblem(errorMessage(error));
    // These change the server's state: new terms to read, the waiting login gone or expired, or
    // sign-up closed (the server then drops the waiting login). Ask again and show what is now.
    if (
      hasCode(error, 'termsVersionChanged') ||
      hasCode(error, 'noPendingIdentity') ||
      hasCode(error, 'signupClosed')
    ) {
      setReloading(true);
      load();
    }
  }

  const reason = state.status === 'loaded' ? state.signup.pending?.reason : undefined;
  const loading = <p role="status">불러오는 중입니다.</p>;
  let body: ReactNode;
  if (state.status === 'loading') {
    body = loading;
  } else if (state.status === 'failed') {
    body = (
      <p role="alert" className="error">
        {errorMessage(state.error, '가입 상태를 불러오지 못했습니다.')}
      </p>
    );
  } else if (reason && state.signup.termsVersion !== TERMS_VERSION) {
    // The agreement records the server's version, but the linked pages show this bundle's text:
    // a tab opened before a release, or a server set to another version. Agree to nothing then.
    body = (
      <p role="alert" className="error">
        이 화면의 약관과 서버의 약관 판이 다릅니다. 화면을 새로 고친 뒤 다시 시도해 주세요.
      </p>
    );
  } else if (reason === 'signup') {
    body = (
      <SignupForm
        termsVersion={state.signup.termsVersion}
        locked={reloading}
        onSend={() => setProblem(null)}
        onFailure={onFailure}
      />
    );
  } else if (reason === 'reconsent') {
    body = (
      <ReconsentForm
        termsVersion={state.signup.termsVersion}
        locked={reloading}
        onSend={() => setProblem(null)}
        onFailure={onFailure}
      />
    );
  } else if (account.status === 'loading') {
    // Without a waiting login, what to say depends on whether this is a member already.
    body = loading;
  } else if (account.status === 'member') {
    body = (
      <>
        <p>이미 가입했습니다. 지금 {teacherName(account.me)}으로 로그인되어 있습니다.</p>
        <p>
          <a className="standalone-link" href="/me">
            내 정보 보기
          </a>
        </p>
      </>
    );
  } else if (!state.signup.signupOpen) {
    body = (
      <>
        <p>지금은 가입을 받지 않습니다. 이미 가입한 분은 로그인하면 됩니다.</p>
        <p>
          <a className="standalone-link" href="/login">
            로그인 화면으로 가기
          </a>
        </p>
      </>
    );
  } else {
    body = (
      <>
        <p>먼저 Google로 로그인해 주세요. 처음 로그인하면 이 화면에서 가입을 마칩니다.</p>
        <p>
          <a className="standalone-link" href="/login">
            로그인 화면으로 가기
          </a>
        </p>
      </>
    );
  }

  return (
    <>
      <h1>{reason === 'reconsent' ? '약관 동의' : '가입'}</h1>
      {problem && (
        <p role="alert" className="error">
          {problem}
        </p>
      )}
      {body}
    </>
  );
}

type FormProps = {
  /** The server's version, the same as the one the linked pages show (checked above). */
  termsVersion: number;
  /** The page is asking the server again: the form waits for the answer. */
  locked: boolean;
  /** A new try: the last problem no longer applies. */
  onSend: () => void;
  onFailure: (error: unknown) => void;
};

// While a form is sent, nothing in it is `disabled`: that would drop the focus. The name is
// read-only, the boxes ignore clicks, and the submit handler does nothing (SubmitButton).

function SignupForm({ termsVersion, locked, onSend, onFailure }: FormProps) {
  const hintId = useId();
  const [name, setName] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [adult, setAdult] = useState(false);
  const [sending, setSending] = useState(false);
  const ready = !sending && !locked && agreed && adult && hasDisplayNameLength(name);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready) return;
    setSending(true);
    onSend();
    try {
      await signUp({ termsVersion, ageConfirmed: true, displayName: name });
      // A page load: the home screen, and a new CSRF cookie for the new login.
      goTo('/');
    } catch (error: unknown) {
      setSending(false);
      onFailure(error);
    }
  }

  return (
    <form className="form" onSubmit={onSubmit}>
      <p>몰루 아카이브에서 쓸 표시 이름을 정하고 약관에 동의하면 가입됩니다.</p>
      <DisplayNameField label="표시 이름" value={name} onChange={setName} readOnly={sending} />
      <TermsAgreement checked={agreed} locked={sending} onChange={setAgreed} />
      <Check checked={adult} locked={sending} onChange={setAdult}>
        만 14세 이상입니다
      </Check>
      <p id={hintId} className="hint">
        표시 이름을 적고 두 항목에 체크하면 가입할 수 있습니다.
      </p>
      <p>
        <SubmitButton ready={ready} describedBy={hintId}>
          가입하기
        </SubmitButton>
      </p>
    </form>
  );
}

function ReconsentForm({ termsVersion, locked, onSend, onFailure }: FormProps) {
  const hintId = useId();
  const [agreed, setAgreed] = useState(false);
  const [sending, setSending] = useState(false);
  const ready = !sending && !locked && agreed;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready) return;
    setSending(true);
    onSend();
    try {
      // Agreeing again asks for nothing else: the display name and the age check stay.
      await signUp({ termsVersion });
      goTo('/');
    } catch (error: unknown) {
      setSending(false);
      onFailure(error);
    }
  }

  return (
    <form className="form" onSubmit={onSubmit}>
      <p>약관이 바뀌었습니다. 바뀐 이용약관과 개인정보처리방침을 읽고 동의하면 로그인됩니다.</p>
      <TermsAgreement checked={agreed} locked={sending} onChange={setAgreed} />
      <p id={hintId} className="hint">
        동의에 체크하면 로그인할 수 있습니다.
      </p>
      <p>
        <SubmitButton ready={ready} describedBy={hintId}>
          동의하고 로그인
        </SubmitButton>
      </p>
    </form>
  );
}

/** A check box that ignores clicks while [locked], and stays in the tab order. */
function Check({
  checked,
  locked,
  onChange,
  children,
}: {
  checked: boolean;
  locked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="check">
      <input
        type="checkbox"
        checked={checked}
        aria-disabled={locked || undefined}
        onChange={(event) => {
          if (!locked) onChange(event.target.checked);
        }}
      />
      {children}
    </label>
  );
}

/**
 * The links open in a new tab, so the form keeps what was typed. Each link is described by the
 * hint that says so, for someone who reaches a link with Tab (docs/design/direction.md 5.3). The
 * hint stays out of the label: in it, it would become part of the check box's name.
 */
function TermsAgreement({
  checked,
  locked,
  onChange,
}: {
  checked: boolean;
  locked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const newTabHint = useId();
  return (
    <div className="agreement">
      <Check checked={checked} locked={locked} onChange={onChange}>
        <span>
          <a href="/terms" target="_blank" rel="noreferrer" aria-describedby={newTabHint}>
            이용약관
          </a>
          과{' '}
          <a href="/privacy" target="_blank" rel="noreferrer" aria-describedby={newTabHint}>
            개인정보처리방침
          </a>
          에 동의합니다
        </span>
      </Check>
      <p id={newTabHint} className="hint">
        두 글은 새 탭에서 열립니다.
      </p>
    </div>
  );
}
