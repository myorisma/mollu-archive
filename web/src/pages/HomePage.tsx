import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router';
import { useAccount } from '../account';
import { type ForecastItem, fetchForecast, fetchHome, type Home } from '../api';
import { LoginButton } from '../components/Guards';
import { useToast } from '../components/Toast';
import { asOfLabel, maintenanceLine } from '../forecast';
import { useBattleGrowth, useSideBySide } from '../homeGrowth';
import {
  HOME_NOTICES,
  homeNoticeBackOf,
  homeNoticeOf,
  WITHDRAWN_NOTICE,
  withdrawnOf,
} from '../login';
import { useArrivalFocus } from '../useArrivalFocus';
import { useScrollPlace } from '../useScrollPlace';
import { HomeBirthdays, HomeLinks, HomeMainStory, HomeNews, HomeUpdates } from './HomeMonth';
import { HomeOffers } from './HomeOffers';
import {
  HomeBattle,
  HomeCampaigns,
  HomeHeroes,
  HomePickups,
  HomeTactical,
  MaintenanceNote,
} from './HomeOngoing';

/**
 * `/` (direction.md 5.7 "홈", 50, 62, spec 7): a hidden h1, then 지금 진행 중 (the visible title
 * and the notice left on 2026-12-23; the notice stays in the footer): the maintenance line, the
 * event hero (62.2) and 쿠폰 · 접속 선물 (105), then the panels in the order of 71.1: 픽업 학생; the battle row (전투 콘텐츠
 * and 전술 대회 left, 메인 스토리, 몰루 아카이브 소식 and 업데이트 소식 right, 71.2); the bottom
 * row (이번 달 생일 left, 공식 링크 right, on the battle row's two columns, 71.3). The open items
 * come from `GET /forecast`, 소식 from the bundled files, the rest from `GET /home`. 캠페인 waits
 * for its schedule kind and is not drawn yet.
 * Writing starts from the tactic list's "작성" (direction.md 5.9), not here.
 *
 * An address the site does not serve comes here with one of two notices in its history entry
 * (spec 7): "로그인하면 볼 수 있는 페이지예요" with 로그인 for a member's page, "없는 주소라 홈으로
 * 왔어요" for anything else. A member has nothing to log in to, so the first is not shown to one.
 */
export function HomePage() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const [notice, setNotice] = useState(() => homeNoticeOf(location.state));
  // The member page the 로그인 notice came from: signing in from it returns there (spec 7,
  // 2026-12-04). It leaves the entry with the notice, so after a refresh 로그인 returns home.
  const [back, setBack] = useState(() => homeNoticeBackOf(location.state));
  // After leaving the service on 내 정보: "탈퇴했습니다." as a done toast (direction.md 5.10b,
  // 65.5), shown once in the same way.
  const toast = useToast();
  const { account, setWithdrawnShown } = useAccount();
  // `GET /home`, once: null while it loads; a failed answer leaves its blocks out (AI pick).
  const [home, setHome] = useState<Home | 'failed' | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetchHome(controller.signal)
      .then((answer) => {
        if (!controller.signal.aborted) setHome(answer);
      })
      .catch(() => {
        if (!controller.signal.aborted) setHome('failed');
      });
    return () => controller.abort();
  }, []);
  // `GET /forecast`, once: the hero, the pickups and the battle panels (null while it loads).
  const [forecast, setForecast] = useState<ForecastItem[] | 'failed' | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetchForecast(controller.signal)
      .then((answer) => {
        if (!controller.signal.aborted) setForecast(answer.items);
      })
      .catch(() => {
        if (!controller.signal.aborted) setForecast('failed');
      });
    return () => controller.abort();
  }, []);
  // Back from a student a portrait links to finds the home where it was (68.4).
  useScrollPlace(home !== null && forecast !== null);
  // A guard's way here replaces the entry: the notice is read as a status, the focus stays.
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);

  // Shown once: the notice leaves the history entry at once, as the `?login` flag leaves the
  // address, so a refresh or coming back does not show it again. Replacing the entry keeps the
  // notice on screen; going anywhere else (a link, back or forward) drops it.
  useEffect(() => {
    const incoming = homeNoticeOf(location.state);
    const left = withdrawnOf(location.state);
    if (incoming !== null || left) {
      setNotice(incoming);
      setBack(homeNoticeBackOf(location.state));
      if (left) {
        toast('done', WITHDRAWN_NOTICE);
        // Once is once: back to a member page later goes home without it.
        setWithdrawnShown();
      }
      navigate(
        { pathname: location.pathname, search: location.search, hash: location.hash },
        { replace: true, state: null },
      );
    } else if (navigationType !== 'REPLACE') {
      setNotice(null);
      setBack(null);
    }
  }, [location, navigationType, navigate, setWithdrawnShown, toast]);

  const member = account.status === 'member';
  const shown = notice === 'login' && member ? null : notice;

  return (
    <div className="home">
      <title>몰루 아카이브</title>
      {shown && (
        <div className="home-alert">
          <p role="status" className="home-alert-line">
            {HOME_NOTICES[shown]}
          </p>
          {shown === 'login' && <LoginButton back={back ?? undefined} />}
        </div>
      )}
      {/* For screen readers only: the content starts with 지금 진행 중, and the unofficial fan site
          notice is the footer's (user 2026-12-23). */}
      <h1 ref={heading} tabIndex={-1} className="home-title visually-hidden">
        몰루 아카이브
      </h1>
      {(home !== null || forecast !== null) && (
        <HomeBody
          home={home === 'failed' ? null : home}
          homeLoading={home === null}
          items={forecast === 'failed' ? null : forecast}
          failed={forecast === 'failed'}
          now={new Date()}
        />
      )}
    </div>
  );
}

/**
 * Everything under the notice (62.1, 62.7), from the first answer in: each panel draws once its own
 * answer is (null while it loads). A failed forecast leaves a quiet line where the open items go; a
 * failed `GET /home` leaves its panels out (AI pick).
 */
function HomeBody({
  home,
  homeLoading,
  items,
  failed,
  now,
}: {
  home: Home | null;
  /** `GET /home` has not answered yet (a failed one is not loading). */
  homeLoading: boolean;
  items: ForecastItem[] | null;
  failed: boolean;
  now: Date;
}) {
  const maintenance = items && maintenanceLine(items, now);
  // The left column grows with a taller right stack (71.2).
  const battleRow = useRef<HTMLDivElement>(null);
  // 이번 달 생일 follows the columns as seen (79.6 from 2027-01-02): side by side after the left
  // column, in one column after the stack (71.1), so the reading order is the screen's in both.
  const sideBySide = useSideBySide(battleRow);
  // The panel is drawn anew in its other place: a 생일 link with the focus gets it back there, as
  // the links and toggles that stay in place keep theirs. Which one is read as the change renders.
  const lastSideBySide = useRef(sideBySide);
  const focusedBirthday = useRef(-1);
  if (lastSideBySide.current !== sideBySide) {
    lastSideBySide.current = sideBySide;
    focusedBirthday.current = [...document.querySelectorAll('.home-birthdays a')].indexOf(
      document.activeElement as Element,
    );
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: run when the panel has moved
  useLayoutEffect(() => {
    const at = focusedBirthday.current;
    focusedBirthday.current = -1;
    const link = document.querySelectorAll<HTMLElement>('.home-birthdays a')[at];
    link?.focus({ preventScroll: true });
  }, [sideBySide]);
  useBattleGrowth(battleRow, [items, home, sideBySide]);
  const birthdays = home && <HomeBirthdays birthdays={home.birthdays} now={now} />;
  return (
    <>
      <section className="home-now" aria-labelledby="home-ongoing">
        <h2 id="home-ongoing" className="home-ongoing-head">
          지금 진행 중 <small>{asOfLabel(now)}</small>
        </h2>
        {failed && (
          // A quiet line, no alert: the visitor came for the home, not this block (AI pick).
          <p className="home-failed">
            진행 중인 일정을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.
          </p>
        )}
        {maintenance && <MaintenanceNote line={maintenance} />}
        {items && <HomeHeroes items={items} now={now} />}
        {/* 쿠폰 · 접속 선물 (105): under the hero, above 픽업 학생, only while one is open. */}
        {home && <HomeOffers offers={home.openOffers} total={home.openOffersTotal} />}
      </section>
      <div className="home-grid">
        {items && <HomePickups items={items} now={now} />}
        <div className="home-battle-row" ref={battleRow}>
          {items && (
            <div className="home-left">
              <HomeBattle items={items} now={now} />
              {/* 전술 대회 and 캠페인 side by side (design 81.1); 캠페인 needs `GET /home`. */}
              <div className="home-tac-row">
                <HomeTactical items={items} now={now} />
                {(home || homeLoading) && (
                  <HomeCampaigns campaigns={home?.campaigns ?? null} now={now} />
                )}
              </div>
            </div>
          )}
          {sideBySide && birthdays}
          {/* 몰루 아카이브 소식 is bundled: it stays when `GET /home` fails. */}
          <div className="home-stack">
            {home && <HomeMainStory story={home.mainStory} now={now} />}
            <HomeNews />
            {home && <HomeUpdates news={home.updateNews} />}
          </div>
          {/* Side by side 공식 링크 ends the stack (79.6 from 2027-01-02). */}
          <div className="home-bottom-row" aria-busy={homeLoading || undefined}>
            {!sideBySide && birthdays}
            <HomeLinks marks={home?.officialMarks} />
          </div>
        </div>
      </div>
    </>
  );
}
