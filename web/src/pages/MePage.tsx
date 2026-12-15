import { type RefObject, useCallback, useEffect, useId, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useAccount } from '../account';
import {
  ADMIN_CANNOT_WITHDRAW_LINE,
  ADMIN_IDENTITY_HINT,
  BOTH_ACCOUNTS_LINE,
  type LinkLine,
  lastAccountHint,
  linkLine,
  linkStartFailed,
  otherProvider,
  PROVIDER_OFF_LINE,
  readLinkFlag,
  UNLINK_FAILED,
  unlinkDone,
  unlinkQuestion,
  WITHDRAW_FAILED,
} from '../accountLinks';
import {
  ApiError,
  fetchMe,
  fetchSignupStatus,
  type Me,
  offeredProviders,
  type Provider,
  startLink,
  unlinkProvider,
  withdraw,
} from '../api';
import { Dialog } from '../components/Dialog';
import { VisitorGuide } from '../components/Guards';
import { DiscordMark, GoogleMark } from '../components/LoginMarks';
import { Namecard } from '../components/Namecard';
import { PasskeySection } from '../components/PasskeySection';
import { SuspensionNotice } from '../components/SuspensionNotice';
import { codeMessage, errorMessage, hasCode } from '../errorMessages';
import { PROVIDER_NAMES } from '../login';
import { goTo } from '../navigation';
import { useArrivalFocus } from '../useArrivalFocus';

/** The social rows, in the login popup's button order (direction.md 5.10b). */
const SOCIAL: readonly Provider[] = ['google', 'discord'];

/**
 * `/me`, 내 정보: the account settings of spec 7 (step 13; direction.md 5.10b "The 명함
 * restructure", 51.3). One column: the 명함 (the member's own card, with 로그아웃 at its foot),
 * 로그인 방법 (the social rows and the passkeys), and 회원 탈퇴 as small text under them.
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

function MemberInfo({ me }: { me: Me }) {
  // A menu item here takes the focus to the heading (a member's: the menu shows the item to one).
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);

  return (
    <div className="me">
      <title>내 정보 · 몰루 아카이브</title>
      <h1 ref={heading} tabIndex={-1}>
        내 정보
      </h1>
      <SuspensionNotice />
      <Namecard me={me} />
      <LoginMethods me={me} />
      <Leave me={me} />
    </div>
  );
}

/** Where the focus goes once the screen has drawn a result (after a dialog gave it back). */
type FocusTarget = { to: 'line' } | { to: 'link'; provider: Provider } | null;

/**
 * "로그인 방법" (direction.md 5.10b): a row per social provider with 연결하기 or 연결 끊기, the one
 * result line of the section, and the passkeys.
 */
function LoginMethods({ me }: { me: Me }) {
  const { setMe, setSessionEnded } = useAccount();
  const location = useLocation();
  const navigate = useNavigate();
  const titleId = useId();
  const hintId = useId();
  // The providers that are on (`GET /signup` `providers`); null until the answer comes.
  const [offered, setOffered] = useState<readonly Provider[] | null>(null);
  // The `?link=` flag of a link's return picks the first line (spec 8).
  const [line, setLine] = useState<LinkLine | null>(() => {
    const { flag } = readLinkFlag(location.search);
    return flag ? linkLine(flag.result, flag.provider) : null;
  });
  const [starting, setStarting] = useState<Provider | null>(null);
  const [unlinking, setUnlinking] = useState<Provider | null>(null);
  const [unlinkBusy, setUnlinkBusy] = useState(false);
  const [unlinkError, setUnlinkError] = useState<string | null>(null);
  // The 연결 끊기 that opened the confirm, named because WebKit does not focus a clicked button.
  const unlinkOpener = useRef<HTMLElement | null>(null);
  const [focus, setFocus] = useState<FocusTarget>(() =>
    readLinkFlag(location.search).flag ? { to: 'line' } : null,
  );
  const lineRef = useRef<HTMLParagraphElement>(null);
  const linkButtons = useRef(new Map<Provider, HTMLButtonElement>());

  const loadProviders = useCallback((signal?: AbortSignal) => {
    fetchSignupStatus(signal)
      .then((status) => setOffered(offeredProviders(status)))
      .catch(() => {
        // Without the answer, what the popup assumes then: Google alone (AI proposal).
        if (!signal?.aborted) setOffered(offeredProviders(null));
      });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadProviders(controller.signal);
    return () => controller.abort();
  }, [loadProviders]);

  // The flag leaves the address at once, with a replace (as `?login=` does, direction.md 5.10a).
  useEffect(() => {
    const { present, rest } = readLinkFlag(location.search);
    if (!present) return;
    navigate(
      { pathname: location.pathname, search: rest, hash: location.hash },
      { replace: true, state: location.state },
    );
  }, [location, navigate]);

  useEffect(() => {
    if (focus === null) return;
    const button = focus.to === 'link' ? linkButtons.current.get(focus.provider) : undefined;
    (button ?? lineRef.current)?.focus();
    setFocus(null);
  }, [focus]);

  /** `GET /me` again: the rows follow the server, not the screen's guess. */
  const reloadMe = useCallback(async () => {
    try {
      const fresh = await fetchMe();
      if (fresh) setMe(fresh);
      else setSessionEnded();
    } catch {
      // The line already says what happened; the rows stay as they were.
    }
  }, [setMe, setSessionEnded]);

  const linked = new Set(me.identities.map((identity) => identity.provider));
  // The provider that designates the admin stays (spec 3.1, 8); absent for a member.
  const adminProvider = me.adminProvider ?? null;
  const isOn = (provider: Provider) => offered?.includes(provider) ?? false;

  // Back from the provider's page through the back-forward cache: the start is over.
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) setStarting(null);
    };
    window.addEventListener('pageshow', restored);
    return () => window.removeEventListener('pageshow', restored);
  }, []);

  async function link(provider: Provider) {
    if (starting !== null) return;
    setStarting(provider);
    try {
      const { location: start } = await startLink(provider);
      // The provider's page in this tab; the button reads "연결하는 중" until it goes.
      goTo(start);
    } catch (error: unknown) {
      setStarting(null);
      if (hasCode(error, 'unauthenticated')) {
        setSessionEnded();
      } else if (hasCode(error, 'providerAlreadyLinked')) {
        setLine({ kind: 'failed', text: codeMessage('providerAlreadyLinked') });
        // The row's button turns into 연결 끊기, another element: the focus goes to the line.
        setFocus({ to: 'line' });
        await reloadMe();
      } else if (hasCode(error, 'providerOff')) {
        setLine({ kind: 'failed', text: codeMessage('providerOff') });
        // The row loses its button: the focus goes to the line (AI proposal).
        setFocus({ to: 'line' });
        loadProviders();
      } else {
        setLine({ kind: 'failed', text: linkStartFailed(provider) });
      }
    }
  }

  async function unlink(provider: Provider) {
    if (unlinkBusy) return;
    setUnlinkBusy(true);
    setUnlinkError(null);
    try {
      await unlinkProvider(provider);
      setUnlinking(null);
      setMe({ ...me, identities: me.identities.filter((each) => each.provider !== provider) });
      setLine({ kind: 'done', text: unlinkDone(provider) });
      setFocus({ to: 'link', provider });
    } catch (error: unknown) {
      if (hasCode(error, 'unauthenticated')) {
        setUnlinking(null);
        setSessionEnded();
      } else if (
        hasCode(error, 'lastSocialAccount') ||
        hasCode(error, 'adminIdentity') ||
        hasCode(error, 'identityNotFound')
      ) {
        // Another tab was first, or the settings changed: what was asked is refused (409) or
        // already true (404).
        setUnlinking(null);
        const code = hasCode(error, 'lastSocialAccount')
          ? 'lastSocialAccount'
          : hasCode(error, 'adminIdentity')
            ? 'adminIdentity'
            : 'identityNotFound';
        setLine({ kind: code === 'identityNotFound' ? 'done' : 'failed', text: codeMessage(code) });
        setFocus({ to: 'line' });
        await reloadMe();
      } else {
        setUnlinkError(UNLINK_FAILED);
      }
    } finally {
      setUnlinkBusy(false);
    }
  }

  const linkedCount = SOCIAL.filter((provider) => linked.has(provider)).length;
  // While one is linked and the other provider is on: link both (spec 7).
  const lone = linkedCount === 1 ? SOCIAL.find((provider) => linked.has(provider)) : undefined;
  const guideBoth = lone !== undefined && isOn(otherProvider(lone));

  return (
    // The result line goes away at the next press in the section.
    <section aria-labelledby={titleId} className="surface" onClickCapture={() => setLine(null)}>
      <h2 id={titleId}>로그인 방법</h2>
      {line && (
        <p
          ref={lineRef}
          tabIndex={-1}
          role={line.kind === 'done' ? 'status' : 'alert'}
          className={line.kind === 'done' ? 'done account-line' : 'error account-line'}
        >
          {line.text}
        </p>
      )}
      {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
      <ul className="account-rows" role="list">
        {SOCIAL.map((provider) => {
          const isLinked = linked.has(provider);
          const last = isLinked && linkedCount === 1;
          const admin = isLinked && provider === adminProvider;
          // The admin's reason first: linking another login does not lift it (AI proposal).
          const hint = admin
            ? ADMIN_IDENTITY_HINT
            : last
              ? lastAccountHint(offered === null || isOn(otherProvider(provider)))
              : null;
          const kept = hint !== null;
          const rowHintId = `${hintId}-${provider}`;
          return (
            <li key={provider} className="account-row">
              <span className={`account-mark account-mark-${provider}`}>
                {provider === 'google' ? <GoogleMark /> : <DiscordMark />}
              </span>
              <span className="account-label">
                <span className="account-name">{PROVIDER_NAMES[provider]}</span>
                <span className={isLinked ? 'account-state is-linked' : 'account-state'}>
                  {isLinked ? '연결됨' : '연결 안 됨'}
                </span>
              </span>
              {isLinked && (
                <button
                  type="button"
                  className="text-action text-action-danger account-action"
                  aria-disabled={kept || undefined}
                  aria-describedby={kept ? rowHintId : undefined}
                  aria-haspopup={kept ? undefined : 'dialog'}
                  onClick={(event) => {
                    // The last sign-in cannot go: the press moves the focus to the reason (51.4).
                    if (kept) {
                      document.getElementById(rowHintId)?.focus();
                      return;
                    }
                    unlinkOpener.current = event.currentTarget;
                    setUnlinkError(null);
                    setUnlinking(provider);
                  }}
                >
                  연결 끊기
                </button>
              )}
              {!isLinked && offered !== null && !isOn(provider) && (
                <span className="account-off">{PROVIDER_OFF_LINE}</span>
              )}
              {!isLinked && isOn(provider) && (
                <button
                  ref={(element) => {
                    if (element) linkButtons.current.set(provider, element);
                    else linkButtons.current.delete(provider);
                  }}
                  type="button"
                  className="text-action account-action"
                  aria-disabled={starting !== null || undefined}
                  onClick={() => link(provider)}
                >
                  {starting === provider ? '연결하는 중' : '연결하기'}
                </button>
              )}
              {kept && (
                <p id={rowHintId} className="hint account-hint" tabIndex={-1}>
                  {hint}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {guideBoth && <p className="hint account-both">{BOTH_ACCOUNTS_LINE}</p>}
      <PasskeySection />
      {unlinking && (
        <UnlinkDialog
          provider={unlinking}
          busy={unlinkBusy}
          error={unlinkError}
          onConfirm={() => unlink(unlinking)}
          onCancel={() => {
            if (!unlinkBusy) setUnlinking(null);
          }}
          returnFocus={unlinkOpener}
        />
      )}
    </section>
  );
}

/** The unlink confirm (direction.md 5.8 dialog, 5.10b). */
function UnlinkDialog({
  provider,
  busy,
  error,
  onConfirm,
  onCancel,
  returnFocus,
}: {
  provider: Provider;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
  returnFocus: RefObject<HTMLElement | null>;
}) {
  return (
    <Dialog
      title={`${PROVIDER_NAMES[provider]} 연결 끊기`}
      onClose={onCancel}
      initialFocus=".dialog-cancel"
      returnFocus={returnFocus}
    >
      <div className="dialog-body">
        <p>{unlinkQuestion(provider)}</p>
      </div>
      {error && (
        <p role="alert" className="error dialog-error">
          {error}
        </p>
      )}
      <p className="dialog-actions">
        <button
          type="button"
          className="tool-button danger"
          aria-disabled={busy || undefined}
          onClick={() => {
            if (!busy) onConfirm();
          }}
        >
          {busy ? '끊는 중' : '연결 끊기'}
        </button>
        <button type="button" className="button dialog-cancel" onClick={onCancel}>
          취소
        </button>
      </p>
    </Dialog>
  );
}

/**
 * 회원 탈퇴 (spec 6.6, direction.md 5.10b): a small text action on the ground under the last
 * surface, danger colours only under the pointer and the focus; the admin gets the reason instead.
 */
function Leave({ me }: { me: Me }) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);

  if (me.role === 'admin') return <p className="hint me-leave">{ADMIN_CANNOT_WITHDRAW_LINE}</p>;
  return (
    <>
      <p className="me-leave">
        <button
          ref={opener}
          type="button"
          className="quiet-action text-action-danger"
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        >
          회원 탈퇴
        </button>
      </p>
      {open && <WithdrawDialog onClose={() => setOpen(false)} returnFocus={opener} />}
    </>
  );
}

/** The withdrawal confirm (direction.md 5.8 dialog at 32rem, 5.10b). */
function WithdrawDialog({
  onClose,
  returnFocus,
}: {
  onClose: () => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}) {
  const { setSessionEnded, setWithdrawn } = useAccount();
  const hintId = useId();
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const checkRef = useRef<HTMLInputElement>(null);
  // A press without the check moves the focus to it, its hint its error (51.4).
  const [missed, setMissed] = useState(false);

  async function onConfirm() {
    if (busy) return;
    if (!confirmed) {
      setMissed(true);
      checkRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await withdraw();
      // A guest now: 내 정보 sends them home with "탈퇴했습니다." (VisitorGuide).
      setWithdrawn();
    } catch (failure: unknown) {
      setBusy(false);
      if (hasCode(failure, 'unauthenticated')) {
        onClose();
        setSessionEnded();
        return;
      }
      // The code's message when the server gave one (spec 8), else the dialog's own line.
      setError(
        failure instanceof ApiError && failure.code !== null
          ? errorMessage(failure)
          : WITHDRAW_FAILED,
      );
    }
  }

  const close = () => {
    if (!busy) onClose();
  };

  return (
    <Dialog
      title="탈퇴할까요?"
      onClose={close}
      initialFocus=".dialog-cancel"
      returnFocus={returnFocus}
      className="withdraw-dialog"
    >
      <div className="dialog-body">
        <p>탈퇴하면 아래 내용이 바로 삭제되고 되돌릴 수 없습니다.</p>
        <ul>
          <li>내가 쓴 택틱 모두(비공개·링크 공유·전체 공개, 임시저장본 포함)</li>
          <li>내 좋아요</li>
          <li>연결한 로그인 방법과 패스키</li>
        </ul>
        <p>
          다른 회원이 복제해 간 택틱은 그 회원의 것으로 남고, 내가 보낸 신고와 기믹 제안은 이름 없이
          남습니다. 같은 로그인 방법으로 다시 가입할 수 있습니다.
        </p>
        <label className="check">
          <input
            ref={checkRef}
            type="checkbox"
            checked={confirmed}
            aria-invalid={(missed && !confirmed) || undefined}
            aria-describedby={hintId}
            aria-disabled={busy || undefined}
            onChange={(event) => {
              if (!busy) setConfirmed(event.target.checked);
            }}
          />
          되돌릴 수 없다는 것을 확인했습니다
        </label>
        <p id={hintId} className={missed && !confirmed ? 'hint error' : 'hint'}>
          확인에 체크하면 탈퇴할 수 있습니다.
        </p>
      </div>
      {error && (
        <p role="alert" className="error dialog-error">
          {error}
        </p>
      )}
      <p className="dialog-actions">
        <button
          type="button"
          className="tool-button danger"
          aria-disabled={busy || undefined}
          aria-describedby={hintId}
          onClick={onConfirm}
        >
          {busy ? '탈퇴하는 중' : '탈퇴하기'}
        </button>
        <button type="button" className="button dialog-cancel" onClick={close}>
          취소
        </button>
      </p>
    </Dialog>
  );
}
