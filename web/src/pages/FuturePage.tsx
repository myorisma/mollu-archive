import { useEffect, useRef, useState } from 'react';
import { type Forecast, type ForecastItem, fetchForecast } from '../api';
import { ArmorTypeName, TerrainName } from '../components/GameIcons';
import { useFace } from '../components/StudentFace';
import { StudentPortrait, StudentPortraits } from '../components/StudentPortrait';
import {
  BUNDLE_HINT,
  type DatePart,
  dateCell,
  eventName,
  eventTitle,
  groupForecast,
  INTRO,
  kindOnly,
  pickupHeadLine,
  STATE_LABELS,
  seoulYear,
  statusLine,
  studentName,
  UNDATED_NOTE,
} from '../forecast';
import { DUNGEON_LABELS, KIND_LABELS } from '../labels';
import { useArrivalFocus } from '../useArrivalFocus';

type Answer = { status: 'loaded'; forecast: Forecast } | { status: 'failed' };

/**
 * `/future`, the 미래시 (spec 7; docs/design/direction.md 5.14, mockup B4 가): what is open in
 * Korea now and what comes next, in three groups the server decides (진행 중, 다가오는 일정, 날짜
 * 예상 전), each in its order. Everyone sees it. It asks once per visit and does not refresh
 * while open.
 */
export function FuturePage() {
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [reloads, setReloads] = useState(0);

  // [reloads] is in the list to ask again after a failure.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    const controller = new AbortController();
    fetchForecast(controller.signal)
      .then((forecast) => {
        if (!controller.signal.aborted) setAnswer({ status: 'loaded', forecast });
      })
      .catch(() => {
        if (!controller.signal.aborted) setAnswer({ status: 'failed' });
      });
    return () => controller.abort();
  }, [reloads]);

  const year = seoulYear(new Date());
  const status = answer?.status === 'loaded' ? statusLine(answer.forecast, year) : null;

  return (
    <div className="future">
      <title>미래시 · 몰루 아카이브</title>
      <h1 ref={heading} tabIndex={-1}>
        미래시
      </h1>
      <p className="future-intro">{INTRO}</p>
      {status && <p className="future-status">{status}</p>}
      {answer === null && <p role="status">불러오는 중입니다.</p>}
      {answer?.status === 'failed' && (
        <div className="list-failed">
          <p role="alert" className="error">
            미래시를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.
          </p>
          <p>
            <button
              type="button"
              className="tool-button"
              onClick={() => {
                setAnswer(null);
                setReloads((count) => count + 1);
              }}
            >
              다시 불러오기
            </button>
          </p>
        </div>
      )}
      {answer?.status === 'loaded' && <ForecastGroupsView forecast={answer.forecast} year={year} />}
    </div>
  );
}

function ForecastGroupsView({ forecast, year }: { forecast: Forecast; year: number }) {
  const groups = groupForecast(forecast);
  const upcomingShown = groups.upcoming.length > 0 || groups.pending.length > 0;
  if (groups.ongoing.length === 0 && !upcomingShown && groups.undated.length === 0) {
    return (
      <div className="list-empty">
        <p className="list-empty-title">아직 보여 줄 일정이 없습니다.</p>
      </div>
    );
  }
  return (
    <>
      {groups.ongoing.length > 0 && (
        <section className="future-group" aria-labelledby="future-ongoing">
          <h2 id="future-ongoing" className="future-group-title">
            진행 중
          </h2>
          <ul className="future-list">
            {groups.ongoing.map((item, index) => (
              <ForecastRow key={rowKey(item, index)} item={item} year={year} />
            ))}
          </ul>
        </section>
      )}
      {upcomingShown && (
        <section className="future-group" aria-labelledby="future-upcoming">
          <h2 id="future-upcoming" className="future-group-title">
            다가오는 일정
          </h2>
          <ul className="future-list">
            {groups.upcoming.map((item, index) => (
              <ForecastRow key={rowKey(item, index)} item={item} year={year} />
            ))}
            {groups.pending.map((line) => (
              <li key={line} className="future-item future-pending">
                {line}
              </li>
            ))}
          </ul>
        </section>
      )}
      {groups.undated.length > 0 && (
        // A wide screen scrolls it inside (styles.css), so it takes the focus for the keyboard.
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must take the focus (axe scrollable-region-focusable)
        <section className="future-group" aria-labelledby="future-undated" tabIndex={0}>
          <h2 id="future-undated" className="future-group-title">
            날짜 미정
          </h2>
          <p className="future-note">{UNDATED_NOTE}</p>
          <ul className="future-list">
            {groups.undated.map((item, index) => (
              <ForecastRow key={rowKey(item, index)} item={item} year={year} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** The rows have no id of their own; the order never changes while the screen is open. */
function rowKey(item: ForecastItem, index: number): string {
  return `${item.kind}-${item.startsAt ?? item.jpStartsAt ?? ''}-${index}`;
}

function DateText({ part }: { part: DatePart }) {
  return (
    <>
      {part.before}
      {part.time ? <time dateTime={part.time}>{part.text}</time> : part.text}
      {part.after}
    </>
  );
}

/**
 * One row (direction.md 5.14 "Row", mockup B): the date cell, then the content (an event's
 * pictures, the kind tag, the name line), the state tag, and under them an event's pickups on a
 * rail or a forecast pickup's hint. The DOM keeps the reading order: date, kind, name, state, then
 * the sub-rows.
 */
function ForecastRow({ item, year }: { item: ForecastItem; year: number }) {
  const cell = dateCell(item, year);
  const noDate = cell.main === null && cell.lines.length === 0;
  const alone = kindOnly(item);
  const isEvent = item.kind === 'event' && item.event && !alone;
  const tail = rowTail(item, year);
  return (
    <li className={`future-item future-row${noDate ? ' no-date' : ''}`}>
      <div className="future-date">
        {cell.main && (
          <b>
            <DateText part={cell.main} />
          </b>
        )}
        {cell.lines.map((part) => (
          <small key={`${part.before ?? ''}${part.text}`}>
            <DateText part={part} />
          </small>
        ))}
      </div>
      <div className="future-head">
        {isEvent && item.event && <EventPictures event={item.event} />}
        <div className="future-line">
          <span className="tag">{KIND_LABELS[item.kind]}</span>
          {!alone && <NameLine item={item} />}
        </div>
      </div>
      <span className={`future-state${item.state === 'forecast' ? ' is-forecast' : ''}`}>
        {STATE_LABELS[item.state]}
      </span>
      {tail && <div className="future-tail">{tail}</div>}
    </li>
  );
}

/** What goes under the head: an event's pickup sub-rows, or a forecast pickup row's hint. */
function rowTail(item: ForecastItem, year: number) {
  if (item.kind === 'event' && item.pickups.length > 0)
    return item.pickups.map((pickup) => (
      <div className="future-sub" key={`${pickup.startsAt}-${pickup.students[0]?.id ?? ''}`}>
        <p className="future-sub-head">
          <span className="tag">픽업</span>
          <span className="future-with">{pickupHeadLine(item, pickup, year)}</span>
        </p>
        <Portraits students={pickup.students} />
        {pickup.state === 'forecast' && <p className="future-hint">{BUNDLE_HINT}</p>}
      </div>
    ));
  if (item.kind === 'pickup' && item.group !== 'undated' && item.state === 'forecast')
    return <p className="future-hint">{BUNDLE_HINT}</p>;
  return null;
}

function Portraits({ students }: { students: ForecastItem['students'] }) {
  return (
    <StudentPortraits>
      {students.map((student) => (
        <StudentPortrait
          key={student.id}
          name={studentName(student)}
          collectionUrl={student.collectionUrl}
          imageUrl={student.imageUrl}
          rerun={student.runType === 'rerun'}
          size="list"
        />
      ))}
    </StudentPortraits>
  );
}

/** The name line by kind (direction.md 5.14 "Content"). */
function NameLine({ item }: { item: ForecastItem }) {
  switch (item.kind) {
    case 'event':
      return item.event ? <span className="future-name">{eventName(item.event)}</span> : null;
    case 'total_assault':
    case 'grand_assault': {
      const assault = item.assault;
      if (!assault) return null;
      return (
        <span className="future-name">
          {assault.bossName && <span className="future-boss">{assault.bossName}</span>}
          <span className="future-meta">
            <TerrainName terrain={assault.terrain} />
            {assault.armorTypes.map((armor) => (
              <ArmorTypeName key={armor} armorType={armor} />
            ))}
          </span>
        </span>
      );
    }
    case 'time_attack': {
      const drill = item.timeAttack;
      if (!drill) return null;
      return (
        <span className="future-name">
          <span className="future-boss">{DUNGEON_LABELS[drill.dungeonType]}</span>
          <span className="future-meta">
            <TerrainName terrain={drill.terrain} />
            {drill.armorTypes.map((armor) => (
              <ArmorTypeName key={armor} armorType={armor} />
            ))}
          </span>
        </span>
      );
    }
    case 'multi_floor_raid': {
      const raid = item.multiFloorRaid;
      if (!raid) return null;
      return (
        <span className="future-name">
          <span className="future-boss">{raid.bossName}</span>
          <span className="future-meta">
            <TerrainName terrain={raid.terrain} />
            {raid.armorTypes.map((armor) => (
              <ArmorTypeName key={armor} armorType={armor} />
            ))}
          </span>
        </span>
      );
    }
    case 'main_story':
      return item.mainStory ? (
        <span className="future-name">{`Vol.${item.mainStory.volume} ${item.mainStory.chapter}장`}</span>
      ) : null;
    case 'pickup':
      return <Portraits students={item.students} />;
    case 'other':
      return <span className="future-name">{item.label}</span>;
  }
}

/**
 * An event row's pictures (direction.md 5.14 "Pictures", spec 11.1). With a banner, the in-game
 * banner alone, whole in a box of its ratio; the round picture is not drawn over it. With no banner
 * (missing or failed), a sky-to-fog card with the event's name in the banner's place, with the round
 * picture inside it on its left when there is one; with neither picture, the card alone. The
 * pictures are alt=""; the name under them says what they show.
 */
function EventPictures({ event }: { event: NonNullable<ForecastItem['event']> }) {
  const banner = useFace(event.bannerUrl);
  const round = useFace(banner.src === null ? event.enterUrl : null);
  if (banner.src !== null) {
    return (
      <div className="future-art">
        <img
          className="future-banner"
          src={banner.src}
          alt=""
          loading="lazy"
          onError={banner.fail}
        />
      </div>
    );
  }
  return (
    <div className="future-art">
      <span
        className={
          round.src !== null ? 'future-banner-fallback has-round' : 'future-banner-fallback'
        }
        aria-hidden="true"
      >
        {round.src !== null ? (
          <img
            className="future-round"
            src={round.src}
            alt=""
            loading="lazy"
            onError={round.fail}
          />
        ) : null}
        <span>{eventTitle(event)}</span>
      </span>
    </div>
  );
}
