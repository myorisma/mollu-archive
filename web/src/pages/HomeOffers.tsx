import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { HomeOffer } from '../api';
import { CopyButton, useCopyText } from '../components/CopyButton';
import { RewardParts } from '../components/RewardParts';
import { COUPONS_PATH, codeLength, rewardLabel, untilLine } from '../coupons';
import { dateText } from '../tactic/format';

/** How often the box looks at the clock, so a row goes when its end passes (105). */
const TICK_MS = 30_000;

/**
 * The end (105): 「2027.01.08까지」, and on the last day 「오늘 23:59까지」 as on 쿠폰 (89.2); the day
 * of the last open minute, so an end at 00:00 reads as the day before.
 */
export function offerEnd(endsAt: string, now: Date): string {
  const until = untilLine(endsAt, now);
  return until.left === null && !until.ended
    ? until.text
    : `${dateText(Date.parse(endsAt) - 1)}까지`;
}

/**
 * 「쿠폰 · 접속 선물」 (design standard 105): the coupons and gifts open now, one row each, soonest
 * end first, at most three, with the link to 쿠폰. Drawn only while one is open; a row goes when its
 * end passes, and the box with the last one. The focus on a row that goes moves to the link; the
 * focus in the box, when the box goes, to the 픽업 학생 heading, or the page's h1 without one.
 */
export function HomeOffers({ offers, total }: { offers: HomeOffer[]; total: number }) {
  const [now, setNow] = useState(() => new Date());
  const box = useRef<HTMLElement>(null);
  const link = useRef<HTMLAnchorElement>(null);
  const lostFocus = useRef(false);
  useEffect(() => {
    const timer = setInterval(() => {
      const next = new Date();
      const focused = document.activeElement;
      if (focused && box.current?.contains(focused)) {
        const gone = (row: HTMLElement | null) =>
          row !== null && Date.parse(row.dataset.end ?? '') <= next.getTime();
        const rows = [...box.current.querySelectorAll<HTMLElement>('.home-offer')];
        if (gone(focused.closest<HTMLElement>('.home-offer')) || rows.every(gone))
          lostFocus.current = true;
      }
      setNow(next);
    }, TICK_MS);
    return () => clearInterval(timer);
  }, []);
  const open = offers.filter((offer) => Date.parse(offer.endsAt) > now.getTime());
  useLayoutEffect(() => {
    if (!lostFocus.current) return;
    lostFocus.current = false;
    (
      link.current ??
      document.getElementById('home-pickups') ??
      document.querySelector<HTMLElement>('h1')
    )?.focus();
  });
  if (open.length === 0) return null;
  const more = total - offers.length;
  return (
    <section ref={box} className="home-panel home-offers" aria-labelledby="home-offers">
      <div className="home-panel-head">
        <h3 id="home-offers">쿠폰 · 접속 선물</h3>
        <span className="home-panel-note">
          <Link ref={link} to={COUPONS_PATH}>
            {more > 0 ? `쿠폰 페이지 · 외 ${more}개 ›` : '쿠폰 페이지 ›'}
          </Link>
        </span>
      </div>
      <ul className="home-offers-rows">
        {open.map((offer, at) => (
          <Row key={rowKey(open, at)} offer={offer} now={now} />
        ))}
      </ul>
    </section>
  );
}

/** A row's key: two gifts may share a title and an end, so the nth of them counts too. */
function rowKey(offers: HomeOffer[], at: number): string {
  const base = (offer: HomeOffer) => `${offer.kind}-${offer.code ?? offer.title}-${offer.endsAt}`;
  const own = base(offers[at] as HomeOffer);
  return `${own}-${offers.slice(0, at).filter((each) => base(each) === own).length}`;
}

function Row({ offer, now }: { offer: HomeOffer; now: Date }) {
  const code = useRef<HTMLSpanElement>(null);
  const copyText = useCopyText();
  return (
    <li className="home-offer" data-end={offer.endsAt}>
      <span className="home-offer-label">{offer.kind === 'coupon' ? '쿠폰' : '접속 선물'}</span>
      <span className="home-offer-what">
        {offer.code ? (
          <span className="home-offer-code-row">
            <span ref={code} className={`home-offer-code num is-${codeLength(offer.code)}`}>
              {offer.code}
            </span>
            <CopyButton
              label="쿠폰 코드 복사"
              copy={() => copyText(offer.code ?? '', code.current, '쿠폰 코드를 복사했습니다.')}
            />
          </span>
        ) : (
          <span className="home-offer-title">{offer.title}</span>
        )}
        <span className="home-offer-rewards">
          {offer.rewards.map((reward, at) => (
            // A notice may list the same item twice; the list never changes order.
            // biome-ignore lint/suspicious/noArrayIndexKey: see above
            <span key={at} className="home-offer-reward" title={rewardLabel(reward)}>
              <RewardParts reward={reward} sep={at < offer.rewards.length - 1} />
            </span>
          ))}
        </span>
        <span className="home-offer-end">{offerEnd(offer.endsAt, now)}</span>
      </span>
    </li>
  );
}
