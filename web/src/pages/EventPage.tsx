import { type CSSProperties, Fragment, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useAccount } from '../account';
import {
  ApiError,
  type EventDetail,
  fetchEvent,
  fetchMyStudents,
  fetchStudents,
  type MyStudent,
  type Student,
} from '../api';
import { useGameButton } from '../components/GameButton';
import { GoHome } from '../components/Guards';
import { tableSaved } from '../components/mystudents/tableEdits';
import { usePicture } from '../components/StudentFace';
import { StudentPortrait, StudentPortraits } from '../components/StudentPortrait';
import { RunTag, Tag } from '../components/Tag';
import { bonusRates } from '../eventBonus';
import {
  bonusRows,
  bonusStudents,
  currencyTitle,
  drawnCurrencies,
  eventTitle,
  fullPeriodLabel,
  treasurePath,
} from '../events';
import { splitEventName } from '../forecast';
import { chapterLabel, mainStoryHref, mainStoryOpen } from '../mainStory';
import { ownedMap } from '../myStudents';
import { presetOf } from '../treasurePresets';
import { useArrivalFocusOnData } from '../useArrivalFocus';
import { useScrollPlace } from '../useScrollPlace';
import { BalancedParty, BonusTag, EventPickups, EventStages, PartyNotice } from './EventPageBlocks';
import type { StageBonus } from './EventStageDetails';
import { EventArt, EventsFailed } from './EventsPage';
import { EventVideos, useEventVideo } from './EventVideos';

/** A main name of this many characters or more is one size down in the h1 (design rules §6). */
const LONG_EVENT_NAME = 13;

/** The currency picture before its heading words (90.3), or the --fog square without one or once it fails. */
function CurrencyPicture({ url }: { url: string | null | undefined }) {
  const src = usePicture(url, 'background');
  const picture = src
    ? ({ '--currency-pic': `url(${JSON.stringify(src)})` } as CSSProperties)
    : undefined;
  return (
    <span
      className={src ? 'ev-currency-pic has-picture' : 'ev-currency-pic'}
      style={picture}
      aria-hidden="true"
    />
  );
}

type Answer =
  | {
      status: 'loaded';
      event: EventDetail;
      students: Student[];
      /** The member's 내 학생, or null for a guest or a failed read (no one marked, 90.3). */
      owned: ReadonlyMap<number, MyStudent> | null;
      /** How the member's 내 학생 read went; a guest's is ready (spec 7 「이벤트 보너스 적용」). */
      mine: StageBonus['mine'];
    }
  | { status: 'missing' }
  | { status: 'failed' };

/**
 * `/stories/events/{eventId}`, one event (direction.md 90.2, 90.3; beta): the picture, the name and
 * a line per run, 픽업 학생 (90.8), then 영상 (90.9), 보너스 학생 with one section per currency and a member's
 * 균형 파티 (90.4), then 스테이지. An unknown or unreadable
 * ID is the site's not-found answer (home with its notice). The student list gives the names and
 * pictures; without it each student is "학생 {ID}" with the drawn shape. An event with a 보물찾기
 * preset links its simulator under the head. For a member, 내 학생 marks the not-owned students
 * (90.3); the page waits for the account to know whether to ask for it.
 */
export function EventPage({ eventId }: { eventId: string }) {
  const id = /^\d{1,9}$/.test(eventId) ? Number(eventId) : null;
  const heading = useRef<HTMLHeadingElement>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  // Back from a student (the pickup portraits link there, 68.4) finds the page where it was.
  useScrollPlace(answer?.status === 'loaded');
  useArrivalFocusOnData(heading, answer?.status === 'loaded');
  const [reloads, setReloads] = useState(0);
  const treasureButton = useGameButton('sub', { small: true });
  const eventVideo = useEventVideo();
  const { account, setSessionEnded } = useAccount();
  const member = account.status === 'loading' ? null : account.status === 'member';
  // After 다시 불러오기 the focus waits on the h1 and moves to the event's own h1 once it is drawn.
  const retried = useRef(false);
  // The check's own read of 내 학생 (readMine), stopped with the page's read so a late answer
  // never lands on a page that changed hands (a logout) or went away.
  const mineRead = useRef<AbortController | null>(null);
  // A 401 from 내 학생 is a session that ended (as on the other pages), not a failed read: no
  // 내 학생 (null), as for a guest.
  const mineFailed = (error: unknown) => {
    if (!(error instanceof ApiError && error.status === 401)) return 'failed' as const;
    setSessionEnded();
    return null;
  };
  useEffect(() => {
    if (answer?.status !== 'loaded' || !retried.current) return;
    retried.current = false;
    heading.current?.focus();
  }, [answer]);

  // [reloads] is in the list to ask again after a failure.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    if (id === null || member === null) return;
    const controller = new AbortController();
    Promise.all([
      fetchEvent(id, controller.signal),
      fetchStudents(controller.signal).then(
        (list) => list.students,
        () => [],
      ),
      member
        ? tableSaved()
            .then(() => fetchMyStudents(controller.signal))
            .then((mine) => ownedMap(mine.students), mineFailed)
        : null,
    ])
      .then(([event, students, owned]) => {
        if (controller.signal.aborted) return;
        const failed = owned === 'failed';
        setAnswer({
          status: 'loaded',
          event,
          students,
          owned: failed ? null : owned,
          mine: failed ? 'failed' : 'ready',
        });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setAnswer({
          status: error instanceof ApiError && error.status === 404 ? 'missing' : 'failed',
        });
      });
    return () => {
      controller.abort();
      mineRead.current?.abort();
    };
  }, [id, reloads, member]);

  if (id === null || answer?.status === 'missing') return <GoHome notice="missing" />;
  if (answer?.status !== 'loaded')
    return (
      <div className="events">
        <title>이벤트 스토리 · 몰루 아카이브</title>
        <div className="ev-title">
          <h1 ref={heading} tabIndex={-1}>
            이벤트 스토리
          </h1>
          <Tag tone="info" look="soft" size="s">
            beta
          </Tag>
        </div>
        {answer === null ? (
          <p role="status">불러오는 중입니다.</p>
        ) : (
          <EventsFailed
            onRetry={() => {
              retried.current = true;
              heading.current?.focus();
              setAnswer(null);
              setReloads((count) => count + 1);
            }}
          />
        )}
      </div>
    );

  const { event, students, owned, mine } = answer;
  const name = eventTitle(event);
  const { main, subtitle } = splitEventName(name);
  const currencies = drawnCurrencies(event.currencies);
  // The check's 다시 불러오기 reads 내 학생 alone; the page stays as it is meanwhile.
  const readMine = () => {
    mineRead.current?.abort();
    const controller = new AbortController();
    mineRead.current = controller;
    const update = (changes: Partial<Extract<Answer, { status: 'loaded' }>>) => {
      if (controller.signal.aborted) return;
      setAnswer((now) => (now?.status === 'loaded' ? { ...now, ...changes } : now));
    };
    update({ mine: 'loading' });
    fetchMyStudents(controller.signal).then(
      (list) => update({ owned: ownedMap(list.students), mine: 'ready' }),
      (error) => {
        const failed = mineFailed(error);
        update(failed ? { mine: failed } : { owned: null, mine: 'ready' });
      },
    );
  };
  const bonus: StageBonus | null =
    // Without the student list no student has a role, so no rate could be worked out.
    currencies.length === 0 || students.length === 0
      ? null
      : {
          currencies,
          mine,
          rates: mine === 'ready' ? bonusRates(currencies, students, owned) : null,
          guest: mine === 'ready' && owned === null,
          // A forecast list until a run has started in Korea (90.3); `jp` alone is no forecast.
          forecast: !event.runs.some(
            (run) => run.global && Date.parse(run.global.startsAt) <= Date.now(),
          ),
          retry: readMine,
        };
  return (
    <div className="events ev-page">
      <title>{`${name} · 몰루 아카이브`}</title>
      <div className="ev-head">
        <EventArt event={event} />
        <div className="ev-head-text">
          <div className="ev-head-words">
            <div className="ev-title">
              {/* The main name; the subtitle is the line under the row (77: two lines, each one). */}
              <h1
                ref={heading}
                tabIndex={-1}
                className={[...main].length >= LONG_EVENT_NAME ? 'ev-line is-long' : 'ev-line'}
                title={name}
              >
                {main}
              </h1>
              <Tag tone="info" look="soft" size="s">
                beta
              </Tag>
            </div>
            {subtitle && (
              <p className="ev-line is-sub" title={name}>
                {subtitle}
              </p>
            )}
            <ul className="ev-runs">
              {/* The older Korean runs first, dates only, no run tag (90.8, plan 9). */}
              {event.olderRuns.map((run) => (
                <li key={`older-${run.startsAt}`} className="ev-run">
                  <span>{fullPeriodLabel(run)}</span>
                </li>
              ))}
              {event.runs.map((run) => (
                <li
                  key={`${run.runType}-${run.global?.startsAt ?? run.jp?.startsAt}`}
                  className="ev-run"
                >
                  <RunTag run={run.runType} size="m" />
                  {run.global ? (
                    <span>{fullPeriodLabel(run.global)}</span>
                  ) : (
                    run.jp && <span>일본 {fullPeriodLabel(run.jp)}</span>
                  )}
                </li>
              ))}
            </ul>
            <EventMainStoryLinks chapters={event.mainStoryChapters} />
            {/* Only for an event with a 보물찾기 preset (direction.md 90.2, 92.2). */}
            {presetOf(event.eventId) && (
              <p className="ev-treasure">
                <Link {...treasureButton} to={treasurePath(event.eventId)}>
                  보물찾기 시뮬레이터
                </Link>
              </p>
            )}
          </div>
          <EventPickups event={event} students={students} />
        </div>
      </div>
      <EventVideos event={event} eventVideo={eventVideo} />
      {/* One h2, a currency per h3 (90.8), then the 균형 파티 (90.4). */}
      <section className="ev-block is-first" aria-labelledby="ev-bonus-head">
        <h2 id="ev-bonus-head">보너스 학생</h2>
        {/* Without the student list there are no rates: one failed box, guest and member alike
            (no login notice), and 다시 불러오기 reads the page again. */}
        {currencies.length > 0 && students.length === 0 && (
          <div className="list-failed ev-party-notice">
            <p role="alert" className="error">
              학생 목록을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.
            </p>
            <p>
              <button
                type="button"
                className="text-action"
                onClick={() => {
                  retried.current = true;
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
        {bonus && (
          <PartyNotice
            bonus={bonus}
            ownsAny={(owned?.size ?? 0) > 0}
            // The pressed 다시 불러오기 goes away while 내 학생 loads: the h1 keeps the focus (90.7).
            onRetry={() => {
              heading.current?.focus();
              bonus.retry();
            }}
          />
        )}
        {currencies.length === 0 ? (
          <p className="ev-none">이 이벤트는 보너스 학생 정보가 없습니다.</p>
        ) : (
          currencies.map((currency) => (
            <section
              key={currency.itemId}
              className="ev-currency"
              aria-labelledby={`ev-currency-${currency.itemId}`}
            >
              <h3
                id={`ev-currency-${currency.itemId}`}
                className="ev-currency-head"
                title={currencyTitle(currency)}
              >
                <CurrencyPicture url={currency.pictureUrl} />
                <span className="ev-currency-name">{currencyTitle(currency)}</span>
              </h3>
              <StudentPortraits>
                {bonusRows(bonusStudents(currency, students), owned).map((student) => (
                  <Fragment key={student.id}>
                    {student.breakBefore && (
                      <li className="ev-missing-head" aria-hidden="true">
                        미보유
                      </li>
                    )}
                    <StudentPortrait
                      name={student.name}
                      collectionUrl={student.collectionUrl}
                      imageUrl={student.imageUrl}
                      size="list"
                      missing={student.missing}
                      caption={<BonusTag bonusBp={student.bonusBp} />}
                    />
                  </Fragment>
                ))}
              </StudentPortraits>
            </section>
          ))
        )}
        {bonus && <BalancedParty bonus={bonus} students={students} />}
      </section>
      <EventStages event={event} bonus={bonus} eventVideo={eventVideo} />
    </div>
  );
}

/**
 * The head's 「메인 스토리 · Ex. 데카그라마톤 편 3장」 under the runs (90.2, links plan 5), one line
 * per linked chapter, to its row on the 메인 스토리 page; nothing while that page is 준비 중.
 */
export function EventMainStoryLinks({
  chapters,
  linked = mainStoryOpen(),
}: {
  chapters: EventDetail['mainStoryChapters'];
  linked?: boolean;
}) {
  if (!linked || chapters.length === 0) return null;
  return (
    <ul className="ev-story-links">
      {chapters.map((chapter) => {
        // A prologue has no 「장」: 「메인 스토리 · 프롤로그」.
        const text = `메인 스토리 · ${[chapter.volume, chapterLabel(chapter)].filter(Boolean).join(' ')}`;
        return (
          <li key={text}>
            <Link to={mainStoryHref(chapter)} title={text}>
              {text}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
