import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { Link } from 'react-router';
import { useAccount } from '../account';
import {
  type Coupon,
  type CouponReward,
  fetchCoupons,
  fetchLoginGifts,
  type LoginGift,
  setCouponRedeemed,
} from '../api';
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

/** A list's answer; 'loading' is a retry after a failure, the first ask is null. */
type Answer<T> = { status: 'loaded'; items: T[] } | { status: 'failed' } | { status: 'loading' };

/** The day the how-to's facts were last read from the official pages (89.5). */
const CHECKED = '2026년 12월 24일';

/** How often the page looks at the clock, so a coupon that ends shows it (89.2). */
const TICK_MS = 30_000;

/** One list's answer (null while it first loads) and the way to ask again after a failure. */
function useList<T>(load: (signal: AbortSignal) => Promise<T[]>) {
  const [answer, setAnswer] = useState<Answer<T> | null>(null);
  const [reloads, setReloads] = useState(0);
  // [reloads] is in the list to ask again after a failure; [load] is read once per ask.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) setAnswer({ status: 'loaded', items });
      })
      .catch(() => {
        if (!controller.signal.aborted) setAnswer({ status: 'failed' });
      });
    return () => controller.abort();
  }, [reloads]);
  const reload = useCallback(() => {
    setAnswer({ status: 'loading' });
    setReloads((count) => count + 1);
  }, []);
  return [answer, reload] as const;
}

/**
 * `/coupons`, 쿠폰 (spec 7, direction.md 89; beta): the coupons open now, read by hand from the
 * Korean official notices, each with its picture, code, rewards, until line and notice; a member's
 * own 등록했어요 mark; the 접속 선물 open now beside them (89.11); and how to redeem per platform.
 * Everyone sees it.
 */
export function CouponsPage() {
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const { account } = useAccount();
  // Ordered once: a mark keeps the card where it is until the next load (AI pick).
  const [coupons, reloadCoupons] = useList((signal) => fetchCoupons(signal).then(couponOrder));
  const [gifts, reloadGifts] = useList(fetchLoginGifts);
  // The marks made on this page, so a card drawn again (a retry that changes the layout) keeps them.
  const marks = useRef(new Map<string, boolean>()).current;

  const member = account.status === 'member';
  const guest = account.status === 'visitor';
  // The pressed button goes with its panel: the focus waits on the h1.
  const again = (reload: () => void) => () => {
    heading.current?.focus();
    reload();
  };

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
          {/* One 「불러오는 중」 until both lists have first answered (89.11); a retry waits in its own place. */}
          {coupons === null || gifts === null ? (
            <p role="status">불러오는 중</p>
          ) : (
            <Offers
              coupons={coupons}
              gifts={gifts}
              member={member}
              marks={marks}
              reloadCoupons={again(reloadCoupons)}
              reloadGifts={again(reloadGifts)}
            />
          )}
        </div>
        <HowTo memberCode={member ? (account.me.memberCode ?? null) : undefined} />
      </div>
    </div>
  );
}

/** The clock the cards read, so one that ends while the page is open shows it (89.2). */
function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** A list that did not load, with its own 「다시 불러오기」 (89.9). */
function Failed({ words, onReload }: { words: string; onReload: () => void }) {
  return (
    <div className="list-failed cp-box">
      <p role="alert" className="error">
        {words}
      </p>
      <p>
        <button type="button" className="text-action" onClick={onReload}>
          다시 불러오기
        </button>
      </p>
    </div>
  );
}

function Loading() {
  return (
    <p role="status" className="cp-box">
      불러오는 중
    </p>
  );
}

const COUPONS_FAILED = '쿠폰을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.';
const GIFTS_FAILED = '접속 선물을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.';

/**
 * The coupons and the gifts (89.11). With no gift the page is as before, without section heads.
 * Otherwise two sections, 쿠폰 first (접속 선물 first when there is no coupon), side by side where
 * two cards fit, the nth cards of both in one row of equal height; a failed list shows its own
 * error panel and is never drawn as empty.
 */
function Offers({
  coupons,
  gifts,
  member,
  marks,
  reloadCoupons,
  reloadGifts,
}: {
  coupons: Answer<Coupon>;
  gifts: Answer<LoginGift>;
  member: boolean;
  marks: Map<string, boolean>;
  reloadCoupons: () => void;
  reloadGifts: () => void;
}) {
  const now = useNow();
  const couponItems = coupons.status === 'loaded' ? coupons.items : null;
  const giftItems = gifts.status === 'loaded' ? gifts.items : null;
  const note = member && couponItems !== null && couponItems.length > 0 && (
    <p className="cp-note">등록 여부는 직접 표시한 것만 남습니다.</p>
  );
  const couponCards = couponItems?.map((coupon) => (
    <CouponCard key={coupon.code} coupon={coupon} member={member} marks={marks} now={now} />
  ));

  if (giftItems?.length === 0)
    return (
      <>
        {coupons.status === 'loading' ? (
          <Loading />
        ) : couponItems === null ? (
          <Failed words={COUPONS_FAILED} onReload={reloadCoupons} />
        ) : couponItems.length === 0 ? (
          <div className="list-empty cp-empty">
            <p>지금 쓸 수 있는 쿠폰이 없습니다.</p>
            <p>
              <ExternalLink href={COUPON_BOARD_URL}>공식 공지 보기</ExternalLink>
            </p>
          </div>
        ) : (
          <ul className="cp-grid">{couponCards}</ul>
        )}
        {note}
      </>
    );

  const couponSection = (
    <OfferSection key="coupons" title="쿠폰">
      {coupons.status === 'loading' ? (
        <Loading />
      ) : couponItems === null ? (
        <Failed words={COUPONS_FAILED} onReload={reloadCoupons} />
      ) : couponItems.length === 0 ? (
        <div className="list-empty cp-empty cp-box">
          <p>지금 쓸 수 있는 쿠폰이 없습니다.</p>
        </div>
      ) : (
        <ul className="cp-stack">{couponCards}</ul>
      )}
    </OfferSection>
  );
  const giftSection = (
    <OfferSection key="gifts" title="접속 선물">
      {gifts.status === 'loading' ? (
        <Loading />
      ) : giftItems === null ? (
        <Failed words={GIFTS_FAILED} onReload={reloadGifts} />
      ) : (
        <ul className="cp-stack">
          {giftItems.map((gift) => (
            <GiftCard key={gift.sourceUrl} gift={gift} now={now} />
          ))}
        </ul>
      )}
    </OfferSection>
  );
  // A panel or an empty box takes one row.
  const rows = Math.max(couponItems?.length || 1, giftItems?.length || 1);
  const grid = { '--cp-cards': rows, '--cp-rows': rows + 1 } as CSSProperties;
  return (
    <>
      <div className="cp-sections" style={grid}>
        {couponItems?.length === 0 ? [giftSection, couponSection] : [couponSection, giftSection]}
      </div>
      {note}
    </>
  );
}

function OfferSection({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="cp-section" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

/** A 접속 선물 card (89.11): the coupon card with the title for the code, and no mark. */
function GiftCard({ gift, now }: { gift: LoginGift; now: Date }) {
  const until = untilLine(gift.endsAt, now);
  return (
    <li className="cp-card">
      <CouponPicture
        url={gift.pictureUrl}
        alt="접속 선물 안내 그림"
        word="선물"
        line={gift.title}
      />
      <div className="cp-body">
        <p className="cp-gift-title">{gift.title}</p>
        <Rewards rewards={gift.rewards} />
        <Until until={until} />
        <p className="cp-gift-note">기간 안에 한 번 접속하면 우편으로 와요.</p>
      </div>
      <div className="cp-foot">
        <ExternalLink href={gift.sourceUrl} className="text-action cp-source">
          공지 보기
        </ExternalLink>
      </div>
    </li>
  );
}

/** Side by side, breaking only between rewards (89.2). */
function Rewards({ rewards }: { rewards: CouponReward[] }) {
  return (
    <ul className="cp-rewards" aria-label="보상">
      {rewards.map((reward, at) => (
        // A notice may list the same item twice; the list never changes order.
        // biome-ignore lint/suspicious/noArrayIndexKey: see above
        <li key={at} title={rewardLabel(reward)}>
          {rewardLabel(reward)}
        </li>
      ))}
    </ul>
  );
}

/** The until line (89.2): the end, the days left in Bold, and 「종료」 once it has passed. */
function Until({ until }: { until: ReturnType<typeof untilLine> }) {
  return (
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
  );
}

function CouponCard({
  coupon,
  member,
  marks,
  now,
}: {
  coupon: Coupon;
  member: boolean;
  marks: Map<string, boolean>;
  now: Date;
}) {
  const codeText = useRef<HTMLSpanElement>(null);
  const copyText = useCopyText();
  const toast = useToast();
  const [redeemed, setRedeemed] = useState(
    () => marks.get(coupon.code) ?? coupon.redeemed === true,
  );
  const show = (value: boolean) => {
    marks.set(coupon.code, value);
    setRedeemed(value);
  };
  const [saving, setSaving] = useState(false);
  const ids = useId();
  const until = untilLine(coupon.endsAt, now);
  // An ended coupon can no longer be marked (the server refuses it), only unmarked: an unticked box
  // is off, with the reason in its description (rules §2 "Disabled"; main's pick between review and
  // design, AI pick).
  const off = until.ended && !redeemed;

  async function mark(next: boolean) {
    if (saving || (next && off)) return;
    setSaving(true);
    show(next);
    try {
      await setCouponRedeemed(coupon.code, next);
      toast('done', next ? '등록함으로 표시했습니다.' : '등록 표시를 지웠습니다.');
    } catch (error) {
      show(!next);
      // A coupon that ended in the up to 30 s before the page saw it: 404 couponNotFound reads
      // "등록 표시를 저장하지 못했습니다. 기간이 끝난 쿠폰입니다."
      toast('error', errorMessage(error, '등록 표시를 저장하지 못했습니다.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <li className="cp-card">
      <CouponPicture
        url={coupon.pictureUrl}
        alt="쿠폰 안내 그림"
        word="쿠폰"
        line={coupon.code}
        code
      />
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
        <Rewards rewards={coupon.rewards} />
        <Until until={until} />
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
 * The notice's picture, whole in its 39:22 box (89.2, 89.11); without one, or once it fails, the
 * CSS card in the same box with [word] and [line] (the code, or a gift's title), for the eye only:
 * the card's own lines say it.
 */
function CouponPicture({
  url,
  alt,
  word,
  line,
  code = false,
}: {
  url: string | null | undefined;
  alt: string;
  word: string;
  line: string;
  /** [line] is a code, in figures. */
  code?: boolean;
}) {
  const picture = useFace(url);
  return (
    <div className="cp-picture">
      {picture.src !== null ? (
        <img src={picture.src} alt={alt} onError={picture.fail} />
      ) : (
        <div className="cp-fallback" aria-hidden="true">
          <span className="cp-fallback-word">{word}</span>
          <span className={code ? 'cp-fallback-code num' : 'cp-fallback-code'}>{line}</span>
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
        안내는 넥슨 공식 쿠폰 페이지와 공지를 보고 정리했어요.{' '}
        <span className="nowrap">{CHECKED}</span> 확인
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
