import { type RefObject, useCallback, useEffect, useId, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useAccount } from '../account';
import {
  ADMIN_CANNOT_WITHDRAW_LINE,
  ADMIN_IDENTITY_HINT,
  BOTH_ACCOUNTS_LINE,
  lastAccountHint,
  linkLine,
  linkStartFailed,
  otherProvider,
  PROVIDER_OFF_LINE,
  readLinkFlag,
  UNLINK_FAILED,
  unlinkDone,
  unlinkQuestion,
} from '../accountLinks';
import {
  fetchMe,
  fetchSignupStatus,
  type Me,
  offeredProviders,
  type Provider,
  startLink,
  unlinkProvider,
  withdraw,
} from '../api';
import { ASSIST_OPEN } from '../assist';
import { AssistProfile } from '../components/AssistProfile';
import { BasicInfo } from '../components/BasicInfo';
import { Dialog } from '../components/Dialog';
import { useGameButton } from '../components/GameButton';
import { VisitorGuide } from '../components/Guards';
import { DiscordMark, GoogleMark } from '../components/LoginMarks';
import { LogoutButton } from '../components/LogoutButton';
import { Namecard } from '../components/Namecard';
import { PasskeySection } from '../components/PasskeySection';
import { SuspensionNotice } from '../components/SuspensionNotice';
import { useToast } from '../components/Toast';
import { WithdrawDialog } from '../components/WithdrawDialog';
import { codeMessage, errorMessage, hasCode } from '../errorMessages';
import { PROVIDER_NAMES } from '../login';
import { goTo } from '../navigation';
import { useArrivalFocus } from '../useArrivalFocus';

/** The social rows, in the login popup's button order (direction.md 5.10b). */
const SOCIAL: readonly Provider[] = ['google', 'discord'];

/** The service is for the Korean players: the join date is the date in Korea. */
const joinDate = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'long', timeZone: 'Asia/Seoul' });

/**
 * `/me`, 내 정보: the account settings of spec 7 (step 13; direction.md 5.10b, 65, 97). The A form:
 * the 명함, 기본 정보 (닉네임 and the codes), 인증 및 보안 (연결된 계정 and 패스키), and the 계정
 * row (the join date, 로그아웃, 회원 탈퇴).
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
      {/* The A form (direction.md 97.2): one card from 80rem, the 명함 left and the settings right;
          under it one column, 기본 정보 inside the 명함 and 인증 및 보안 a card of its own. */}
      <div className="me-card">
        <div className="me-namecard">
          <Namecard me={me} />
          <BasicInfo me={me} />
        </div>
        {/* Until the board opens, the admin alone, to try it first (76.7). */}
        {(ASSIST_OPEN || me.role === 'admin') && <AssistProfile me={me} />}
        <SignInSecurity me={me} />
        <div className="me-account">
          <span className="me-joined">
            <time dateTime={me.joinedAt}>{joinDate.format(new Date(me.joinedAt))}</time> 가입
          </span>
          <LogoutButton className="quiet-action me-logout" />
          <Leave me={me} />
        </div>
      </div>
    </div>
  );
}

/**
 * "인증 및 보안" (direction.md 5.10b, 65.2): the area 연결된 계정, a block with a row per social
 * provider with 연결하기 or 연결 끊기, and the area 패스키. Results show as toasts (65.4); the focus
 * goes to the row's button once the screen has drawn a result, or to the area's heading when the
 * row has none.
 */
function SignInSecurity({ me }: { me: Me }) {
  const { setMe, setSessionEnded } = useAccount();
  const location = useLocation();
  const navigate = useNavigate();
  const titleId = useId();
  const accountsId = useId();
  const hintId = useId();
  const toast = useToast();
  // The providers that are on (`GET /signup` `providers`); null until the answer comes.
  const [offered, setOffered] = useState<readonly Provider[] | null>(null);
  const [starting, setStarting] = useState<Provider | null>(null);
  const [unlinking, setUnlinking] = useState<Provider | null>(null);
  const [unlinkBusy, setUnlinkBusy] = useState(false);
  const [unlinkError, setUnlinkError] = useState<string | null>(null);
  // The 연결 끊기 that opened the confirm, named because WebKit does not focus a clicked button.
  const unlinkOpener = useRef<HTMLElement | null>(null);
  // The row whose button takes the focus once the rows are drawn with the providers' answer, or
  // the 연결된 계정 heading (65.2).
  const [focus, setFocus] = useState<Provider | 'heading' | null>(null);
  const accountsHeading = useRef<HTMLHeadingElement>(null);
  const rowButtons = useRef(new Map<Provider, HTMLButtonElement>());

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

  // The `?link=` flag of a link's return says the result (spec 8), then leaves the address at
  // once, with a replace (as `?login=` does, direction.md 5.10a).
  useEffect(() => {
    const { present, rest, flag } = readLinkFlag(location.search);
    if (!present) return;
    if (flag) {
      const line = linkLine(flag.result, flag.provider);
      toast(line.kind === 'done' ? 'done' : 'error', line.text);
      setFocus(flag.provider);
    }
    navigate(
      { pathname: location.pathname, search: rest, hash: location.hash },
      { replace: true, state: location.state },
    );
  }, [location, navigate, toast]);

  useEffect(() => {
    if (focus === null || offered === null) return;
    const button = focus === 'heading' ? undefined : rowButtons.current.get(focus);
    (button ?? accountsHeading.current)?.focus();
    setFocus(null);
  }, [focus, offered]);

  /** `GET /me` again: the rows follow the server, not the screen's guess. */
  const reloadMe = useCallback(async () => {
    try {
      const fresh = await fetchMe();
      if (fresh) setMe(fresh);
      else setSessionEnded();
    } catch {
      // The toast already says what happened; the rows stay as they were.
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
        toast('error', codeMessage('providerAlreadyLinked'));
        await reloadMe();
        // The row's button is 연결 끊기 now, another element.
        setFocus(provider);
      } else if (hasCode(error, 'providerOff')) {
        toast('error', codeMessage('providerOff'));
        // The row loses its button: the focus goes to the area's heading.
        setFocus('heading');
        loadProviders();
      } else {
        toast('error', linkStartFailed(provider));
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
      toast('done', unlinkDone(provider));
      setFocus(provider);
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
        toast(code === 'identityNotFound' ? 'done' : 'error', codeMessage(code));
        await reloadMe();
        setFocus(provider);
      } else {
        setUnlinkError(UNLINK_FAILED);
      }
    } finally {
      setUnlinkBusy(false);
    }
  }

  /** Keeps the row's one button (연결하기 or 연결 끊기) for the focus. */
  const rowButton = (provider: Provider) => (element: HTMLButtonElement | null) => {
    if (element) rowButtons.current.set(provider, element);
    else rowButtons.current.delete(provider);
  };

  const linkedCount = SOCIAL.filter((provider) => linked.has(provider)).length;
  // While one is linked and the other provider is on: link both (spec 7).
  const lone = linkedCount === 1 ? SOCIAL.find((provider) => linked.has(provider)) : undefined;
  const guideBoth = lone !== undefined && isOn(otherProvider(lone));

  return (
    <section aria-labelledby={titleId} className="surface me-security">
      <h2 id={titleId}>인증 및 보안</h2>
      <section aria-labelledby={accountsId} className="me-area">
        <div className="me-area-head">
          <h3 id={accountsId} ref={accountsHeading} tabIndex={-1}>
            연결된 계정
          </h3>
          <span className="me-area-note">로그인에 쓰는 소셜 계정</span>
        </div>
        {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
        <ul className="me-block" role="list">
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
              <li key={provider} className="me-row account-row">
                <span className={`me-row-mark account-mark-${provider}`}>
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
                    ref={rowButton(provider)}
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
                    ref={rowButton(provider)}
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
      </section>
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
  // It removes something real: the red ig-danger, 취소 the white ig-sub (direction.md 5.2).
  const yes = useGameButton('danger', { small: true });
  const no = useGameButton('sub', { small: true });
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
          className={`${no.className} dialog-cancel`}
          style={no.style}
          onClick={onCancel}
        >
          취소
        </button>
        <button
          type="button"
          className={yes.className}
          style={yes.style}
          aria-disabled={busy || undefined}
          onClick={() => {
            if (!busy) onConfirm();
          }}
        >
          {busy ? '끊는 중' : '연결 끊기'}
        </button>
      </p>
    </Dialog>
  );
}

/**
 * 회원 탈퇴 (spec 6.6, direction.md 5.10b, 97.2): a small text action at the 계정 row's far end,
 * danger colours only under the pointer and the focus; the admin gets the reason instead.
 */
function Leave({ me }: { me: Me }) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);

  if (me.role === 'admin')
    return <span className="hint me-leave">{ADMIN_CANNOT_WITHDRAW_LINE}</span>;
  return (
    <span className="me-leave">
      <button
        ref={opener}
        type="button"
        className="quiet-action text-action-danger"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        회원 탈퇴
      </button>
      {open && (
        <WithdrawDialog leave={withdraw} onClose={() => setOpen(false)} returnFocus={opener} />
      )}
    </span>
  );
}
