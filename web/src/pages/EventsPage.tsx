import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  type EventItem,
  type EventRun,
  type ForecastItem,
  fetchEvents,
  fetchForecast,
} from '../api';
import { useGameButton } from '../components/GameButton';
import { HelpButton } from '../components/HelpButton';
import { useFace } from '../components/StudentFace';
import { RunTag, SoonTag, Tag } from '../components/Tag';
import { useToggletip } from '../components/useToggletip';
import {
  type EventCard,
  eventCards,
  eventPath,
  eventTitle,
  periodLabel,
  treasurePath,
} from '../events';
import { dayLabel, seoulYear, splitEventName } from '../forecast';
import { TREASURE_PRESETS } from '../treasurePresets';
import { useArrivalFocus } from '../useArrivalFocus';

/** The foot link's event: the newest with a 보물찾기 preset (none: no link). */
const newestPreset = TREASURE_PRESETS.at(0);

type Answer =
  | { status: 'loaded'; events: EventItem[]; forecast: ForecastItem[] }
  | { status: 'failed' };

/** 지난 이벤트 shows 12 cards, then "더 보기" adds 12 (90.1). */
const PAGE_SIZE = 12;

const HELP =
  '보너스 학생과 배율은 SchaleDB 자료예요. 한국 서버 목록이 없는 재화는 일본 서버 목록에서 한국에 나온 학생만 보여 줘요.';

/**
 * `/stories/events`, 이벤트 스토리 (spec 7, direction.md 90.1; beta): one card per run in 진행 중,
 * 예정 and 지난 이벤트 by the Korean dates. The 미래시 is asked too, for a Japan-only run's predicted
 * Korean date; without it the card shows its Japan dates alone. Everyone sees it.
 */
export function EventsPage() {
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [reloads, setReloads] = useState(0);

  // [reloads] is in the list to ask again after a failure.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      fetchEvents(controller.signal),
      fetchForecast(controller.signal).then(
        (forecast) => forecast.items,
        () => [],
      ),
    ])
      .then(([list, forecast]) => {
        if (!controller.signal.aborted)
          setAnswer({ status: 'loaded', events: list.events, forecast });
      })
      .catch(() => {
        if (!controller.signal.aborted) setAnswer({ status: 'failed' });
      });
    return () => controller.abort();
  }, [reloads]);

  return (
    <div className="events">
      <title>이벤트 스토리 · 몰루 아카이브</title>
      <EventsTitle>
        <h1 ref={heading} tabIndex={-1}>
          이벤트 스토리
        </h1>
      </EventsTitle>
      {answer === null && <p role="status">불러오는 중입니다.</p>}
      {answer?.status === 'failed' && (
        <EventsFailed
          onRetry={() => {
            // The pressed button goes with the panel: the focus waits on the h1 (rules §12).
            heading.current?.focus();
            setAnswer(null);
            setReloads((count) => count + 1);
          }}
        />
      )}
      {answer?.status === 'loaded' && (
        <EventSections events={answer.events} forecast={answer.forecast} now={new Date()} />
      )}
      {newestPreset && (
        <p className="ev-foot">
          <Link className="text-action" to={treasurePath(newestPreset.eventId)}>
            보물찾기 시뮬레이터
          </Link>
        </p>
      )}
    </div>
  );
}

/** The load error panel (rules §12), with "다시 불러오기". */
export function EventsFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="list-failed">
      <p role="alert" className="error">
        이벤트를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.
      </p>
      <p>
        <button type="button" className="text-action" onClick={onRetry}>
          다시 불러오기
        </button>
      </p>
    </div>
  );
}

/** The h1, the beta tag right after it (86.3), and the page help (70, 90.1). */
function EventsTitle({ children }: { children: ReactNode }) {
  const { open, toggle, button, id } = useToggletip();
  return (
    <div className="ev-title">
      {children}
      <Tag tone="info" look="soft" size="s">
        beta
      </Tag>
      <HelpButton
        kind="page"
        ref={button}
        label="이벤트 스토리 도움말"
        expanded={open}
        aria-controls={id}
        onClick={toggle}
      />
      {open && (
        <div id={id} role="note" className="future-help">
          <p>{HELP}</p>
        </div>
      )}
    </div>
  );
}

const SECTIONS = [
  ['now', '진행 중'],
  ['soon', '예정'],
  ['past', '지난 이벤트'],
] as const;

function EventSections({
  events,
  forecast,
  now,
}: {
  events: EventItem[];
  forecast: ForecastItem[];
  now: Date;
}) {
  const [shown, setShown] = useState(PAGE_SIZE);
  const more = useGameButton('sub', { small: true });
  // 더 보기 takes the focus to the first card it brought (59.1): the last press removes the button.
  const pastList = useRef<HTMLUListElement>(null);
  const focusFrom = useRef<number | null>(null);
  // [shown] is in the list to run after each press has drawn its cards.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    const from = focusFrom.current;
    if (from === null) return;
    focusFrom.current = null;
    pastList.current?.querySelectorAll<HTMLElement>('.ev-card-link')[from]?.focus();
  }, [shown]);
  const groups = eventCards(events, forecast, now);
  if (SECTIONS.every(([state]) => groups[state].length === 0))
    return (
      <div className="list-empty">
        <p className="list-empty-title">아직 불러온 이벤트가 없습니다.</p>
        <p className="list-empty-hint">이벤트 일정은 하루 한 번 새로 불러옵니다.</p>
        <p>
          <Link className="text-action" to="/future">
            미래시 보기
          </Link>
        </p>
      </div>
    );
  const year = seoulYear(now);
  return (
    <>
      {SECTIONS.map(([state, head]) => {
        const all = groups[state];
        if (all.length === 0) return null;
        const list = state === 'past' ? all.slice(0, shown) : all;
        const lone = state === 'now' && all.length === 1;
        return (
          <section key={state} className="ev-section" aria-labelledby={`ev-${state}`}>
            <h2 id={`ev-${state}`} className="future-month">
              {head}
            </h2>
            <ul
              ref={state === 'past' ? pastList : undefined}
              className={lone ? 'ev-grid is-lone' : 'ev-grid'}
            >
              {list.map((card) => (
                <EventCardView
                  key={`${card.event.eventId}-${card.run.runType}-${card.run.global?.startsAt ?? card.run.jp?.startsAt}`}
                  card={card}
                  year={year}
                />
              ))}
            </ul>
            {list.length < all.length && (
              <p className="ev-more">
                <button
                  type="button"
                  className={more.className}
                  style={more.style}
                  onClick={() => {
                    focusFrom.current = shown;
                    setShown(shown + PAGE_SIZE);
                  }}
                >
                  더 보기
                </button>
              </p>
            )}
          </section>
        );
      })}
    </>
  );
}

/**
 * One card (90.1): the picture box, the name on two lines at most, the run's tag and its period;
 * a Japan-only run says 예정, its Japan start and the predicted Korean period with 예상. The whole
 * card is the link to the event page.
 */
function EventCardView({ card, year }: { card: EventCard; year: number }) {
  const { event, run } = card;
  return (
    <li className="ev-card">
      <Link className="ev-card-link" to={eventPath(event.eventId)}>
        <EventArt event={event} />
        <span className="ev-card-text">
          <EventNameLines name={eventTitle(event)} />
          <RunDates run={run} predicted={card.predicted} year={year} />
        </span>
      </Link>
    </li>
  );
}

/** The run's tag and its dates, as the list writes them (90.1). */
function RunDates({
  run,
  predicted,
  year,
}: {
  run: EventRun;
  predicted: EventCard['predicted'];
  year: number;
}) {
  if (run.global)
    return (
      <span className="ev-run">
        <RunTag run={run.runType} size="s" />
        <span>{periodLabel(run.global, year)}</span>
      </span>
    );
  return (
    <>
      <span className="ev-run">
        <SoonTag size="s" />
        <RunTag run={run.runType} size="s" />
        {run.jp && <span>일본 {dayLabel(run.jp.startsAt, year)} 시작</span>}
      </span>
      {predicted && (
        <span className="ev-run">
          <span>한국 {periodLabel(predicted, year)}</span>
          <Tag tone="muted" look="soft" size="s">
            예상
          </Tag>
        </span>
      )}
    </>
  );
}

/**
 * An event's name on two lines (77): the main name, then the "~…~" subtitle; each line one line,
 * cut with "…"; the whole name in `title`.
 */
export function EventNameLines({ name }: { name: string }) {
  const { main, subtitle } = splitEventName(name);
  return (
    <span className="ev-name" title={name}>
      <span className="ev-line">{main}</span>
      {subtitle && <span className="ev-line is-sub">{subtitle}</span>}
    </span>
  );
}

type Picture = 'keyArt' | 'banner';

/**
 * The picture box (90.1): one 16:9 box for every card; the key art fills it, else the banner whole
 * on `--fog`, else the fallback card of 5.14 (the round picture inside it when the event has one).
 * A picture that fails gives way to the next. Pictures are alt=""; the name is text beside them.
 */
export function EventArt({ event }: { event: EventItem }) {
  const [failed, setFailed] = useState<Picture[]>([]);
  const urls: Record<Picture, string | null | undefined> = {
    keyArt: event.keyArtUrl,
    banner: event.bannerUrl,
  };
  const picture = (['keyArt', 'banner'] as const).find(
    (each) => urls[each] && !failed.includes(each),
  );
  if (picture)
    return (
      <span className={`ev-art is-${picture}`}>
        <img
          src={urls[picture] ?? undefined}
          alt=""
          loading="lazy"
          onError={() => setFailed((list) => [...list, picture])}
        />
      </span>
    );
  return (
    <span className="ev-art is-fallback">
      <EventFallback event={event} />
    </span>
  );
}

function EventFallback({ event }: { event: EventItem }) {
  const enter = useFace(event.enterUrl);
  return (
    <span className={enter.src ? 'ev-fallback has-enter' : 'ev-fallback'} aria-hidden="true">
      {enter.src && <img className="ev-enter" src={enter.src} alt="" onError={enter.fail} />}
      <span className="ev-fallback-name">{splitEventName(eventTitle(event)).main}</span>
    </span>
  );
}
