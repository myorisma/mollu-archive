import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useAccount } from '../account';
import { type Coupon, fetchCoupons, setCouponRedeemed } from '../api';
import { CopyButton, useCopyText } from '../components/CopyButton';
import { LoginButton } from '../components/Guards';
import { ExternalIcon } from '../components/icons';
import { useFace } from '../components/StudentFace';
import { Tag } from '../components/Tag';
import { useToast } from '../components/Toast';
import { TogglePlate } from '../components/TogglePlate';
import {
  COUPON_BOARD_URL,
  COUPON_PAGE_URL,
  codeLength,
  couponOrder,
  rewardLabel,
  untilLine,
} from '../coupons';
import { errorMessage } from '../errorMessages';
import { useArrivalFocus } from '../useArrivalFocus';

type Answer = { status: 'loaded'; coupons: Coupon[] } | { status: 'failed' };

/** The day the how-to's facts were last read from the official pages (89.5). */
const CHECKED = '2026년 12월 24일';

/** How often the page looks at the clock, so a coupon that ends shows it (89.2). */
const TICK_MS = 30_000;

/**
 * `/coupons`, 쿠폰 (spec 7, direction.md 89; beta): the coupons open now, read by hand from the
 * Korean official notices, each with its picture, code, rewards, until line and notice; a member's
 * own 등록했어요 mark; and how to redeem per platform. Everyone sees it.
 */
export function CouponsPage() {
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const { account } = useAccount();
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [reloads, setReloads] = useState(0);

  // [reloads] is in the list to ask again after a failure.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    const controller = new AbortController();
    fetchCoupons(controller.signal)
      .then((coupons) => {
        // Ordered once: a mark keeps the card where it is until the next load (AI pick).
        if (!controller.signal.aborted)
          setAnswer({ status: 'loaded', coupons: couponOrder(coupons) });
      })
      .catch(() => {
        if (!controller.signal.aborted) setAnswer({ status: 'failed' });
      });
    return () => controller.abort();
  }, [reloads]);

  const member = account.status === 'member';
  const guest = account.status === 'visitor';

  return (
    <div className="coupons">
      <title>쿠폰 · 몰루 아카이브</title>
      <div className="cp-title">
        <h1 ref={heading} tabIndex={-1}>
          쿠폰
        </h1>
        {/* Every beta page: the soft info tag after the h1 (86.3). */}
        <Tag tone="info" look="soft" size="s">
          beta
        </Tag>
      </div>
      <div className="cp-layout">
        <div className="cp-main">
          {guest && (
            <p className="cp-guest">
              <span>로그인하면 등록한 쿠폰을 표시해 둘 수 있어요.</span>
              <LoginButton />
            </p>
          )}
          {answer === null && <p role="status">불러오는 중</p>}
          {answer?.status === 'failed' && (
            <div className="list-failed">
              <p role="alert" className="error">
                쿠폰을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.
              </p>
              <p>
                <button
                  type="button"
                  className="text-action"
                  onClick={() => {
                    // The pressed button goes with the panel: the focus waits on the h1.
                    heading.current?.focus();
                    setAnswer(null);
                    setReloads((count) => count + 1);
                  }}
                >
                  다시 불러오기
                </button>
              </p>
            </div>
          )}
          {answer?.status === 'loaded' &&
            (answer.coupons.length === 0 ? (
              <div className="list-empty cp-empty">
                <p>지금 쓸 수 있는 쿠폰이 없습니다.</p>
                <p>
                  <ExternalLink href={COUPON_BOARD_URL}>공식 공지 보기</ExternalLink>
                </p>
              </div>
            ) : (
              <CouponList coupons={answer.coupons} member={member} />
            ))}
        </div>
        <HowTo memberCode={member ? (account.me.memberCode ?? null) : undefined} />
      </div>
    </div>
  );
}

/** The cards, with the clock they read; for a member the line that the mark is their own (89.3). */
function CouponList({ coupons, member }: { coupons: Coupon[]; member: boolean }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  return (
    <>
      <ul className="cp-grid">
        {coupons.map((coupon) => (
          <CouponCard key={coupon.code} coupon={coupon} member={member} now={now} />
        ))}
      </ul>
      {member && <p className="cp-note">등록 여부는 직접 표시한 것만 남습니다.</p>}
    </>
  );
}

function CouponCard({ coupon, member, now }: { coupon: Coupon; member: boolean; now: Date }) {
  const codeText = useRef<HTMLSpanElement>(null);
  const copyText = useCopyText();
  const toast = useToast();
  const [redeemed, setRedeemed] = useState(coupon.redeemed === true);
  // A ref, not state: a second press before the next render is turned away too.
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const ids = useId();
  const until = untilLine(coupon.endsAt, now);
  // An ended coupon can no longer be marked (the server refuses it), only unmarked: an unticked box
  // is off, with the reason in its description (rules §2 "Disabled"; main's pick between review and
  // design, AI pick).
  const off = until.ended && !redeemed;

  async function mark(next: boolean) {
    if (busy.current || (next && off)) return;
    busy.current = true;
    setSaving(true);
    setRedeemed(next);
    try {
      await setCouponRedeemed(coupon.code, next);
      toast('done', next ? '등록함으로 표시했습니다.' : '등록 표시를 지웠습니다.');
    } catch (error) {
      setRedeemed(!next);
      // A coupon that ended in the up to 30 s before the page saw it: 404 couponNotFound reads
      // "등록 표시를 저장하지 못했습니다. 기간이 끝난 쿠폰입니다."
      toast('error', errorMessage(error, '등록 표시를 저장하지 못했습니다.'));
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  return (
    <li className="cp-card">
      <CouponPicture url={coupon.pictureUrl} code={coupon.code} />
      <div className="cp-body">
        <p className="cp-code-row">
          <span
            ref={codeText}
            id={`${ids}-code`}
            className={`cp-code num is-${codeLength(coupon.code)}`}
          >
            {coupon.code}
          </span>
          <CopyButton
            label="쿠폰 코드 복사"
            copy={() => copyText(coupon.code, codeText.current, '쿠폰 코드를 복사했습니다.')}
          />
          {member && redeemed && (
            <Tag tone="muted" look="soft">
              등록함
            </Tag>
          )}
        </p>
        <ul className="cp-rewards" aria-label="보상">
          {coupon.rewards.map((reward, at) => (
            // A notice may list the same item twice; the list never changes order.
            // biome-ignore lint/suspicious/noArrayIndexKey: see above
            <li key={at} title={rewardLabel(reward)}>
              {rewardLabel(reward)}
            </li>
          ))}
        </ul>
        <p className={until.ended ? 'cp-until is-ended' : 'cp-until'}>
          {until.text}
          {until.left && (
            <>
              {' · '}
              <b>{until.left}</b>
            </>
          )}
          {until.ended && (
            <Tag tone="muted" look="soft">
              종료
            </Tag>
          )}
        </p>
      </div>
      <div className="cp-foot">
        {member && (
          <label className="check">
            <input
              type="checkbox"
              checked={redeemed}
              aria-busy={saving || undefined}
              aria-disabled={off || undefined}
              aria-describedby={off ? `${ids}-code ${ids}-off` : `${ids}-code`}
              onChange={(event) => mark(event.target.checked)}
            />
            <span>등록했어요</span>
          </label>
        )}
        {/* Outside the label, so it is the box's description and not its name. */}
        {member && off && (
          <span id={`${ids}-off`} className="visually-hidden">
            {' · 기간이 끝나 표시할 수 없어요'}
          </span>
        )}
        <ExternalLink href={coupon.sourceUrl} className="text-action cp-source">
          공지 보기
        </ExternalLink>
      </div>
    </li>
  );
}

/**
 * The notice's coupon picture, whole in its 39:22 box (89.2); without one, or once it fails, the
 * CSS card in the same box, for the eye only: the code line below says it.
 */
function CouponPicture({ url, code }: { url: string | null | undefined; code: string }) {
  const picture = useFace(url);
  return (
    <div className="cp-picture">
      {picture.src !== null ? (
        <img src={picture.src} alt="쿠폰 안내 그림" onError={picture.fail} />
      ) : (
        <div className="cp-fallback" aria-hidden="true">
          <span className="cp-fallback-word">쿠폰</span>
          <span className="cp-fallback-code num">{code}</span>
        </div>
      )}
    </div>
  );
}

/** A link to an official page in a new tab (rules §2: the icon first, "(새 탭)" in the name). */
function ExternalLink({
  href,
  className = 'text-action',
  children,
}: {
  href: string;
  className?: string;
  children: string;
}) {
  return (
    <a className={className} href={href} target="_blank" rel="noopener noreferrer">
      <ExternalIcon />
      {children} <span className="visually-hidden">(새 탭)</span>
    </a>
  );
}

type Platform = 'ios' | 'galaxy' | 'steam';

const PLATFORMS = [
  { value: 'ios', label: 'iOS' },
  { value: 'galaxy', label: '갤럭시' },
  { value: 'steam', label: '스팀(PC)' },
] as const;

/** The web page's steps (89.5), shared by every part. */
function WebSteps() {
  return (
    <ol className="cp-steps">
      <li>
        게임에서 회원 코드를 확인해요. 로비 오른쪽 위 아이콘 › 「메뉴 모음」 › 「계정」 ›
        「고객센터」에 있어요.
      </li>
      <li>
        <ExternalLink href={COUPON_PAGE_URL} className="cp-step-link">
          공식 쿠폰 등록 페이지
        </ExternalLink>
      </li>
      <li>서버를 한국으로 고르고, 회원 코드와 쿠폰 번호를 넣어요.</li>
      <li>보상은 게임의 우편함으로 와요.</li>
    </ol>
  );
}

/**
 * 쿠폰 등록 방법 (89.5): the member's own 회원 코드 (89.6; [memberCode] undefined for anyone else),
 * then one platform's steps at a time, iOS at load.
 */
function HowTo({ memberCode }: { memberCode: string | null | undefined }) {
  const [platform, setPlatform] = useState<Platform>('ios');
  return (
    <section className="cp-howto" aria-labelledby="cp-howto-title">
      <h2 id="cp-howto-title">쿠폰 등록 방법</h2>
      {memberCode !== undefined && <MemberCode code={memberCode} />}
      <TogglePlate
        role="group"
        aria-label="플랫폼"
        parts={PLATFORMS}
        isOn={(value) => value === platform}
        onPress={setPlatform}
      />
      <div className="cp-platform">
        {platform === 'galaxy' ? (
          <>
            <p className="cp-way">게임에서</p>
            <p className="cp-step">
              로비 오른쪽 위 › 「메뉴 모음」 › 「계정」 › 「쿠폰」에서 쿠폰 번호를 넣어요.
            </p>
            <p className="cp-way">웹 페이지에서</p>
            <WebSteps />
          </>
        ) : (
          <WebSteps />
        )}
        {platform === 'steam' && (
          <p className="cp-muted">게임 안에서 등록하는 경로는 공식 안내에서 확인하지 못했어요.</p>
        )}
      </div>
      <p className="cp-muted">
        안내는 넥슨 공식 쿠폰 페이지와 공지를 보고 정리했어요. {CHECKED} 확인
      </p>
    </section>
  );
}

/** 내 회원 코드 (89.6): owner-only, from GET /me; without one, the way to 내 정보. */
function MemberCode({ code }: { code: string | null }) {
  const text = useRef<HTMLSpanElement>(null);
  const copyText = useCopyText();
  if (!code)
    return (
      <p className="cp-member-code">
        <span>내 정보에 회원 코드를 저장하면 여기서 복사할 수 있어요.</span>
        <Link className="text-action" to="/me">
          내 정보로 가기
        </Link>
      </p>
    );
  return (
    <div className="cp-member-code">
      <span className="cp-member-label">내 회원 코드</span>
      <span className="cp-code-row">
        <span ref={text} className="cp-member-value num">
          {code}
        </span>
        <CopyButton
          label="회원 코드 복사"
          copy={() => copyText(code, text.current, '회원 코드를 복사했습니다.')}
        />
      </span>
    </div>
  );
}
