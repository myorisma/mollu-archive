import {
  createContext,
  type FormEvent,
  type ReactNode,
  type RefObject,
  use,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useAccount } from '../account';
import {
  cancelSignup,
  fetchSignupStatus,
  offeredProviders,
  type SignupStatus,
  signUp,
  withdrawAtReconsent,
} from '../api';
import { hasDisplayNameLength } from '../displayName';
import { codeMessage, errorMessage, hasCode } from '../errorMessages';
import { TERMS_VERSION } from '../legal';
import {
  LOGIN_CANCELLED,
  LOGIN_FAILED,
  type LoginFlag,
  loginStart,
  NO_PASSKEY,
  noticeBack,
  type PendingStep,
  PROVIDER_NAMES,
  pendingStep,
  readLoginFlag,
  returnPath,
  WITHDRAWN_STATE,
} from '../login';
import { goTo } from '../navigation';
import { signInWithPasskey } from '../passkey';
import { Dialog } from './Dialog';
import { DisplayNameField } from './DisplayNameField';
import { focusMissing } from './focusMissing';
import { useGameButton } from './GameButton';
import { ExternalIcon } from './icons';
import { DiscordMark, GoogleMark, KeyMark } from './LoginMarks';
import { WithdrawDialog } from './WithdrawDialog';

/**
 * What opens the popup: step 1 from a 로그인 button, or a step after the provider came back.
 * [back] is where signing in returns when it is not the page under the popup: the member page of
 * the home notice (spec 7, 2026-12-04), or the page the provider came back to before a guard sent
 * the person home from it.
 */
type Request = (
  | {
      step: 'login';
      /** The flag of a failed or cancelled round trip: the line above the buttons. */
      failure?: 'error' | 'cancelled';
      /** What logging in gives, when a member action opened it (direction.md 5.10). */
      hint?: string;
      returnFocus?: RefObject<HTMLElement | null>;
    }
  | { step: PendingStep; status: SignupStatus }
) & { back?: string };

export type OpenLogin = (options?: {
  hint?: string;
  /** The home notice's member page; anything but a same-origin non-admin path is dropped. */
  back?: string;
  returnFocus?: RefObject<HTMLElement | null>;
}) => void;

/** Outside the frame (a part rendered alone) there is no popup to open: a press does nothing. */
const LoginPopupContext = createContext<OpenLogin>(() => {});

/**
 * The login popup of every page in the frame (direction.md 5.10a; spec 7): one dialog over the
 * page for sign-in, sign-up and new terms. Anyone below calls `useLoginPopup()` to open it on step 1.
 * It also reads the server's one-time `?login=` flag: the flag leaves the address at once (the
 * entry is replaced), and once the account is known a guest gets step 1 with its failure line, or
 * the step `GET /signup` says. A member never gets the popup from a flag (spec 14 item 70).
 */
export function LoginPopupProvider({ children }: { children: ReactNode }) {
  const { account } = useAccount();
  const location = useLocation();
  const navigate = useNavigate();
  const [request, setRequest] = useState<Request | null>(null);
  // The flag, and the page signing in returns to: the page the flag came back to, without the
  // flag or the hash, through the return address check ("/" when it fails, spec 8).
  const [flag, setFlag] = useState<{ flag: LoginFlag; back: string } | null>(null);

  useEffect(() => {
    const read = readLoginFlag(location.search);
    if (read.flag === null) return;
    setFlag({ flag: read.flag, back: returnPath(`${location.pathname}${read.rest}`) });
    navigate(
      { pathname: location.pathname, search: read.rest, hash: location.hash },
      { replace: true, state: location.state },
    );
  }, [location.search, location.pathname, location.hash, location.state, navigate]);

  useEffect(() => {
    if (flag === null || account.status === 'loading') return;
    setFlag(null);
    if (account.status === 'member') return;
    // A guard may send the guest home from that page while the popup opens (a member page with
    // the login notice, an admin page with the other): signing in still returns to it.
    const { back } = flag;
    if (flag.flag === 'error' || flag.flag === 'cancelled') {
      setRequest({ step: 'login', failure: flag.flag, back });
      return;
    }
    const kind = flag.flag;
    fetchSignupStatus()
      .then((status) => {
        const step = pendingStep(status, kind);
        if (step) setRequest({ step, status, back });
      })
      .catch(() => {
        // The flag is off the address, so this was the one chance to ask: step 1 says the login
        // failed, and logging in again comes back to the same page.
        setRequest({ step: 'login', failure: 'error', back });
      });
  }, [flag, account.status]);

  const open = useCallback<OpenLogin>(
    ({ back, ...options } = {}) =>
      setRequest({ step: 'login', ...options, back: noticeBack(back) ?? undefined }),
    [],
  );

  // The page to come back to: the request's, or this one as the address shows it now (the flag
  // is gone). Checked again here, where it is used (spec 8).
  const back = returnPath(request?.back ?? `${location.pathname}${location.search}`);

  return (
    <LoginPopupContext value={open}>
      {children}
      {request && <LoginPopup request={request} back={back} onClose={() => setRequest(null)} />}
    </LoginPopupContext>
  );
}

/** Opens the login popup on step 1. */
export function useLoginPopup(): OpenLogin {
  return use(LoginPopupContext);
}

type Step = 'login' | PendingStep;

const TITLES: Record<Step, string> = {
  login: '로그인',
  signup: '가입',
  consent: '약관 동의',
  closed: '가입',
};

function LoginPopup({
  request,
  back,
  onClose,
}: {
  request: Request;
  back: string;
  onClose: () => void;
}) {
  const [step, setStep] = useState<Step>(request.step);
  const [status, setStatus] = useState<SignupStatus | null>(
    request.step === 'login' ? null : request.status,
  );
  // The one line above the buttons: a failure of the round trip, of a passkey, or of a sign-up.
  const [line, setLine] = useState<string | null>(
    request.step === 'login' && request.failure
      ? request.failure === 'cancelled'
        ? LOGIN_CANCELLED
        : LOGIN_FAILED
      : null,
  );
  const body = useRef<HTMLDivElement>(null);
  const firstStep = useRef(true);
  const navigate = useNavigate();

  // Step 1 asks which sign-ins are set up; a step after the round trip came with the answer.
  useEffect(() => {
    if (status !== null) return;
    const controller = new AbortController();
    fetchSignupStatus(controller.signal)
      .then(setStatus)
      .catch(() => {
        // Google and the passkey stay; Discord shows only when the server says it is there.
      });
    return () => controller.abort();
  }, [status]);

  // A new step puts the focus on its first control (Dialog does it for the first one).
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on each new step
  useEffect(() => {
    if (firstStep.current) {
      firstStep.current = false;
      return;
    }
    body.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  }, [step]);

  const pending = step === 'signup' || step === 'consent';
  // Lifted from the sign-up step: nothing closes the popup while its answer is on the way.
  const [sending, setSending] = useState(false);
  // Leaving sign-up or new terms ends the waiting login: the person stays a guest here (5.10a).
  const close = () => {
    if (sending) return;
    if (pending) cancelSignup().catch(() => {});
    onClose();
  };

  /**
   * After a refused sign-up the server may have changed: ask again and show what it says now. From
   * the new terms step a closed sign-up is not this person's step: an ended re-consent goes to
   * 로그인 with its line (QA of PR 258).
   */
  const reload = useCallback(async (from: 'signup' | 'consent' = 'signup') => {
    try {
      const now = await fetchSignupStatus();
      setStatus(now);
      setStep(pendingStep(now, from) ?? 'login');
    } catch {
      setStep('login');
    }
  }, []);

  const returnFocus = request.step === 'login' ? request.returnFocus : undefined;
  const hint = request.step === 'login' ? request.hint : undefined;

  return (
    <Dialog
      title={TITLES[step]}
      className="login-popup"
      closeButton
      headLogo
      onClose={close}
      // A stray press must not drop the typed name and the ticks, nor the waiting login.
      backdropClose={!pending}
      initialFocus="[data-autofocus]"
      returnFocus={returnFocus}
    >
      <div ref={body} className="login-body">
        {step === 'login' && (
          <LoginStep
            back={back}
            status={status}
            hint={hint}
            line={line}
            setLine={setLine}
            onConsent={() => reload()}
          />
        )}
        {(step === 'signup' || step === 'consent') && status && (
          <SignupStep
            kind={step}
            status={status}
            back={back}
            line={line}
            setLine={setLine}
            sending={sending}
            setSending={setSending}
            onCancel={close}
            onRefused={() => reload(step)}
            onLeft={() => {
              // The waiting login went with the member: both dialogs close, home says so (5.10a).
              onClose();
              navigate('/', { state: WITHDRAWN_STATE });
            }}
          />
        )}
        {step === 'closed' && <ClosedStep onClose={onClose} />}
      </div>
    </Dialog>
  );
}

/** Step 1 (direction.md 5.10a): Google, Discord when set up, "또는", the passkey and its hint. */
function LoginStep({
  back,
  status,
  hint,
  line,
  setLine,
  onConsent,
}: {
  back: string;
  status: SignupStatus | null;
  hint?: string;
  line: string | null;
  setLine: (line: string | null) => void;
  /** A passkey of a member on older terms: on to the re-consent step. */
  onConsent: () => Promise<void>;
}) {
  const noteId = useId();
  const passkeyButton = useGameButton('sub', { className: 'login-provider is-passkey' });
  const [busy, setBusy] = useState(false);
  const providers = offeredProviders(status);
  const methods = useRef<HTMLDivElement>(null);
  const offered = providers.join(' ');

  // Before `GET /signup` answers, Google is assumed and takes the first focus. If the answer has
  // no Google (development without its keys), that link goes, and the focus with it: give it to
  // the first method left, so it stays in the dialog. Focus the person moved is left alone.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the methods change
  useEffect(() => {
    const dialog = methods.current?.closest('dialog');
    if (!dialog?.open || dialog.contains(document.activeElement)) return;
    methods.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  }, [offered]);

  async function passkey() {
    if (busy) return;
    setBusy(true);
    setLine(null);
    const outcome = await signInWithPasskey();
    if (outcome.kind === 'done') {
      // A page load: the member's page, with the cookies of the new session.
      goTo(back);
      return;
    }
    setBusy(false);
    if (outcome.kind === 'consent') await onConsent();
    else if (outcome.kind === 'none') setLine(NO_PASSKEY);
    else if (outcome.kind === 'refused') setLine(codeMessage('passkeyNotAccepted'));
    else if (outcome.kind === 'unsupported') setLine('이 브라우저에서는 패스키를 쓸 수 없어요.');
    else setLine(LOGIN_FAILED);
  }

  return (
    <>
      {hint && <p className="login-hint">{hint}</p>}
      <p className="login-lead">
        쓰던 계정으로 로그인하세요. 처음이면 닉네임과 약관 동의를 거쳐 가입돼요.
      </p>
      {line && (
        <p role="alert" className="login-failure">
          {line}
        </p>
      )}
      <div ref={methods} className="login-methods">
        {providers.includes('google') && (
          <a className="login-provider is-google" href={loginStart('google', back)} data-autofocus>
            <GoogleMark />
            Google 계정으로 계속하기
          </a>
        )}
        {providers.includes('discord') && (
          <a
            className="login-provider is-discord"
            href={loginStart('discord', back)}
            data-autofocus={providers[0] === 'discord' || undefined}
          >
            <DiscordMark />
            Discord 계정으로 계속하기
          </a>
        )}
        <p className="login-or">
          <span>또는</span>
        </p>
        <button
          type="button"
          className={passkeyButton.className}
          style={passkeyButton.style}
          aria-disabled={busy || undefined}
          aria-describedby={noteId}
          data-autofocus={providers.length === 0 || undefined}
          onClick={passkey}
        >
          <KeyMark />
          {/* Busy reads as text, not as a dimmed button (51.4). */}
          {busy ? '패스키 확인하는 중' : '패스키로 로그인'}
        </button>
        <p id={noteId} className="login-note">
          패스키는 내 정보에서 등록한 뒤에 쓸 수 있어요.
        </p>
      </div>
    </>
  );
}

/**
 * Step 2 "가입" or "약관 동의" (direction.md 5.10a; spec 3.1, 6.2): the display name and the two
 * checks of a first login, or the one check of new terms. Nothing in the form is `disabled` while
 * it is sent, so the focus stays; the submit handler does nothing then.
 */
function SignupStep({
  kind,
  status,
  back,
  line,
  setLine,
  sending,
  setSending,
  onCancel,
  onRefused,
  onLeft,
}: {
  kind: 'signup' | 'consent';
  status: SignupStatus;
  back: string;
  line: string | null;
  setLine: (line: string | null) => void;
  sending: boolean;
  setSending: (sending: boolean) => void;
  onCancel: () => void;
  onRefused: () => Promise<void>;
  onLeft: () => void;
}) {
  const hintId = useId();
  const [name, setName] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [adult, setAdult] = useState(false);
  const signup = kind === 'signup';
  const ready = !sending && agreed && (signup ? adult && hasDisplayNameLength(name) : true);
  // The button stays on (51.4): a press with a field missing marks the missing ones and moves the
  // focus to the first, after the render that marks them.
  const [missed, setMissed] = useState(false);
  const [focusAsked, setFocusAsked] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (focusAsked > 0) focusMissing(form.current);
  }, [focusAsked]);
  const cancel = useGameButton('sub', { small: true });
  const confirm = useGameButton(signup ? 'final' : 'ok', { small: true });
  const provider = status.pending ? PROVIDER_NAMES[status.pending.provider] : null;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    if (!ready) {
      setMissed(true);
      setFocusAsked((count) => count + 1);
      return;
    }
    setSending(true);
    setLine(null);
    try {
      await signUp(
        signup
          ? { termsVersion: status.termsVersion, ageConfirmed: true, displayName: name }
          : { termsVersion: status.termsVersion },
      );
      // A page load: the page the login started on, with the new session's cookies.
      goTo(back);
    } catch (error: unknown) {
      setSending(false);
      setLine(errorMessage(error));
      if (
        hasCode(error, 'termsVersionChanged') ||
        hasCode(error, 'noPendingIdentity') ||
        hasCode(error, 'signupClosed')
      ) {
        await onRefused();
      }
    }
  }

  // The agreement records the server's version, but the links show this bundle's text: agree to
  // nothing while they differ (a tab opened before a release).
  if (status.termsVersion !== TERMS_VERSION) {
    return (
      <>
        <p role="alert" className="login-failure">
          이 화면의 약관과 서버의 약관 버전이 달라요. 화면을 새로 고친 뒤 다시 시도해 주세요.
        </p>
        <p className="dialog-actions">
          <button
            type="button"
            className={cancel.className}
            style={cancel.style}
            onClick={onCancel}
            data-autofocus
          >
            취소
          </button>
        </p>
      </>
    );
  }

  return (
    <form ref={form} className="login-form" onSubmit={onSubmit}>
      {signup ? (
        <p className="login-lead">
          {provider ? `${provider} 계정으로 처음 오셨어요. ` : ''}닉네임을 정하고 약관에 동의하면
          가입돼요.
        </p>
      ) : (
        <p className="login-notice">
          약관이 바뀌어 다시 동의를 받아요. 바뀐 이용약관과 개인정보처리방침을 읽고 동의하면
          로그인돼요.
        </p>
      )}
      {line && (
        <p role="alert" className="login-failure">
          {line}
        </p>
      )}
      {signup && (
        <DisplayNameField
          label="닉네임"
          value={name}
          onChange={setName}
          readOnly={sending}
          invalid={missed && !hasDisplayNameLength(name)}
          focusFirst
        />
      )}
      <TermsAgreement
        changed={!signup}
        checked={agreed}
        locked={sending}
        onChange={setAgreed}
        autoFocus={!signup}
        invalid={missed && !agreed}
        describedBy={hintId}
      />
      {!signup && (
        <LeaveAtReconsent
          locked={sending}
          onLeft={onLeft}
          onExpired={(failure) => {
            // Nothing waits now: the popup asks again and falls back to step 1 with the line.
            setLine(errorMessage(failure));
            onRefused();
          }}
        />
      )}
      {signup && (
        <Check
          checked={adult}
          locked={sending}
          onChange={setAdult}
          invalid={missed && !adult}
          describedBy={hintId}
        >
          만 14세 이상입니다
        </Check>
      )}
      <p id={hintId} className={missed && !ready && !sending ? 'hint error' : 'hint'}>
        {signup
          ? '닉네임을 입력하고 두 항목에 체크하면 가입할 수 있어요.'
          : '동의에 체크하면 로그인할 수 있어요.'}
      </p>
      <p className="dialog-actions">
        <button type="button" className={cancel.className} style={cancel.style} onClick={onCancel}>
          취소
        </button>
        <button
          type="submit"
          className={confirm.className}
          style={confirm.style}
          aria-disabled={sending || undefined}
          aria-describedby={hintId}
        >
          {signup ? '가입하기' : '동의하고 로그인'}
        </button>
      </p>
    </form>
  );
}

/**
 * 탈퇴 under the re-consent check (direction.md 5.10a; spec 3.1, 2026-12-15): a member who does not
 * agree leaves here, through the withdrawal confirm of 5.10b over the popup.
 */
function LeaveAtReconsent({
  locked,
  onLeft,
  onExpired,
}: {
  locked: boolean;
  onLeft: () => void;
  onExpired: (failure: unknown) => void;
}) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <>
      <p className="login-leave">
        <button
          ref={opener}
          type="button"
          className="link-button text-link"
          aria-haspopup="dialog"
          aria-disabled={locked || undefined}
          onClick={() => {
            if (!locked) setOpen(true);
          }}
        >
          탈퇴
        </button>
      </p>
      {open && (
        <WithdrawDialog
          leave={withdrawAtReconsent}
          onLeft={onLeft}
          onFailure={(failure) => {
            if (!hasCode(failure, 'noPendingReconsent')) return false;
            onExpired(failure);
            return true;
          }}
          onClose={() => setOpen(false)}
          returnFocus={opener}
        />
      )}
    </>
  );
}

/** Sign-up is closed (spec 3.1): the notice and "닫기" only. */
function ClosedStep({ onClose }: { onClose: () => void }) {
  const close = useGameButton('sub', { small: true });
  return (
    <>
      <p className="login-lead">지금은 가입을 받지 않아요.</p>
      <p className="dialog-actions">
        <button
          type="button"
          className={close.className}
          style={close.style}
          onClick={onClose}
          data-autofocus
        >
          닫기
        </button>
      </p>
    </>
  );
}

/** A check box that ignores clicks while [locked], and stays in the tab order. */
function Check({
  checked,
  locked,
  onChange,
  autoFocus = false,
  invalid = false,
  describedBy,
  children,
}: {
  checked: boolean;
  locked: boolean;
  onChange: (checked: boolean) => void;
  autoFocus?: boolean;
  /** A press tried to go on without it (51.4): marked, [describedBy] saying why. */
  invalid?: boolean;
  describedBy?: string;
  children: ReactNode;
}) {
  return (
    <label className="check">
      <input
        type="checkbox"
        checked={checked}
        aria-disabled={locked || undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? describedBy : undefined}
        data-autofocus={autoFocus || undefined}
        onChange={(event) => {
          if (!locked) onChange(event.target.checked);
        }}
      />
      {children}
    </label>
  );
}

/**
 * The links open in a new tab, so the form keeps what was typed; each link is described by the
 * hint that says so (direction.md 5.3). The hint stays out of the label, where it would join the
 * check box's name.
 */
function TermsAgreement({
  changed,
  checked,
  locked,
  onChange,
  autoFocus,
  invalid,
  describedBy,
}: {
  /** New terms: "바뀐 …". */
  changed: boolean;
  checked: boolean;
  locked: boolean;
  onChange: (checked: boolean) => void;
  autoFocus: boolean;
  invalid: boolean;
  describedBy: string;
}) {
  const newTabHint = useId();
  return (
    <div className="agreement">
      <Check
        checked={checked}
        locked={locked}
        onChange={onChange}
        autoFocus={autoFocus}
        invalid={invalid}
        describedBy={describedBy}
      >
        {/* The terms are agreed to, the privacy policy acknowledged (spec 3.1, 2026-12-15). */}
        <span>
          {changed ? '바뀐 ' : ''}
          <a href="/terms" target="_blank" rel="noreferrer" aria-describedby={newTabHint}>
            <ExternalIcon />
            이용약관
          </a>
          에 동의하고, {changed ? '바뀐 ' : ''}
          <a href="/privacy" target="_blank" rel="noreferrer" aria-describedby={newTabHint}>
            <ExternalIcon />
            개인정보 처리방침
          </a>
          을 확인했습니다
        </span>
      </Check>
      <p id={newTabHint} className="hint">
        두 문서는 새 탭에서 열려요.
      </p>
    </div>
  );
}
