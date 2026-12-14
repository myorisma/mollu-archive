import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { type Forecast, type ForecastItem, fetchForecast } from '../api';
import { ArmorTypeName, TerrainName } from '../components/GameIcons';
import { useFace, usePicture } from '../components/StudentFace';
import { StudentPortrait, StudentPortraits } from '../components/StudentPortrait';
import {
  byMonth,
  type DatePart,
  dateCell,
  eventName,
  FALLBACK_NOTE,
  groupForecast,
  INTRO,
  kindOnly,
  kindTone,
  mainStoryLabel,
  nextOf,
  pickupBand,
  pickupHeadLine,
  STATE_LABELS,
  seoulYear,
  statusLine,
  studentName,
  tacticQuery,
  WITH_EVENT,
} from '../forecast';
import { DRILL_NAMES, KIND_LABELS } from '../labels';
import { useArrivalFocus } from '../useArrivalFocus';
import { FutureTimeline } from './FutureTimeline';

type Answer = { status: 'loaded'; forecast: Forecast } | { status: 'failed' };

/**
 * `/future`, the 미래시 (spec 7; docs/design/direction.md 5.14 and 43): what is open in Korea now
 * under "진행 중", then what comes next under month heads, in the server's order. Everyone sees
 * it. It asks once per visit and does not refresh while open.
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

  const now = new Date();
  const status = answer?.status === 'loaded' ? statusLine(answer.forecast, seoulYear(now)) : null;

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
      {answer?.status === 'loaded' && <ForecastGroupsView forecast={answer.forecast} now={now} />}
    </div>
  );
}

function ForecastGroupsView({ forecast, now }: { forecast: Forecast; now: Date }) {
  const groups = groupForecast(forecast);
  // The next Total and Grand Assault carry a badge in their own rows (43.5 item 1).
  const next = new Set(
    [nextOf(forecast.items, 'total_assault'), nextOf(forecast.items, 'grand_assault')].filter(
      (item) => item !== undefined,
    ),
  );
  if (groups.ongoing.length === 0 && groups.upcoming.length === 0 && groups.pending.length === 0) {
    return (
      <div className="list-empty">
        <p className="list-empty-title">아직 보여 줄 일정이 없습니다.</p>
      </div>
    );
  }
  const months = byMonth(groups.upcoming);
  return (
    <div className="future-body">
      <FutureTimeline items={forecast.items} now={now} />
      <div className="future-rows">
        {groups.ongoing.length > 0 && (
          <MonthSection id="future-ongoing" head="진행 중">
            {groups.ongoing.map((item, index) => (
              <ForecastRow key={rowKey(item, index)} item={item} now={now} next={next.has(item)} />
            ))}
          </MonthSection>
        )}
        {months.map((month, index) => (
          <MonthSection key={month.head} id={`future-month-${index}`} head={month.head}>
            {month.items.map((item, index) => (
              <ForecastRow key={rowKey(item, index)} item={item} now={now} next={next.has(item)} />
            ))}
          </MonthSection>
        ))}
        {groups.pending.length > 0 && (
          <ul className="future-list future-pendings">
            {groups.pending.map((line) => (
              <li key={line} className="future-pending">
                {line}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** A month head (43.1): an sm Bold h2 with a rule to the right end, and its rows. */
function MonthSection({ id, head, children }: { id: string; head: string; children: ReactNode }) {
  return (
    <section className="future-group" aria-labelledby={id}>
      <h2 id={id} className="future-month">
        {head}
      </h2>
      <ul className="future-list">{children}</ul>
    </section>
  );
}

/** The rows have no id of their own; the order never changes while the screen is open. */
function rowKey(item: ForecastItem, index: number): string {
  return `${item.kind}-${item.startsAt ?? item.startsBy ?? ''}-${index}`;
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
 * One row (direction.md 43.1, 43.5): a card with the kind strip, the date cell, then the content,
 * stacked: the kind, the 확정 badge (a forecast has none: its dashed border says it, and hidden
 * text says "예상") and the next assault's badge, an event's banner, the name line, an assault's
 * boss picture and its tactics link, the pickups, then the notes. The DOM keeps the reading order.
 */
function ForecastRow({ item, now, next }: { item: ForecastItem; now: Date; next: boolean }) {
  const cell = dateCell(item, now);
  const alone = kindOnly(item);
  const forecast = item.state === 'forecast';
  const boss = item.assault ?? item.multiFloorRaid;
  // An event's free (배포) students come first, in the same line as its pickups (43.5 item 6).
  const students =
    item.kind === 'event'
      ? [...item.welfareStudents, ...item.pickups.flatMap((pickup) => pickup.students)]
      : item.students;
  return (
    <li
      className={`future-row k-${kindTone(item.kind)}${forecast ? ' is-forecast' : ''}${item.startsBy ? ' is-fallback' : ''}`}
    >
      <div className="future-date">
        <b>
          {cell.main.map((part, index) => (
            <span key={part.text}>
              {index > 0 && ' ~ '}
              <DateText part={part} />
            </span>
          ))}
        </b>
        {cell.lines.map((part) => (
          <small
            key={`${part.before ?? ''}${part.text}`}
            className={part.now ? 'is-now' : undefined}
          >
            <DateText part={part} />
          </small>
        ))}
      </div>
      <div className="future-main">
        <p className="future-kind">
          <span className="future-k">{KIND_LABELS[item.kind]}</span>
          {forecast ? (
            <span className="visually-hidden">{STATE_LABELS.forecast}</span>
          ) : (
            <span className="future-confirmed">{STATE_LABELS.confirmed}</span>
          )}
          {next && <span className="future-next-badge">다음 {KIND_LABELS[item.kind]}</span>}
        </p>
        {item.kind === 'event' && item.event?.bannerUrl && !alone && (
          <Banner src={item.event.bannerUrl} />
        )}
        {!alone && item.kind !== 'pickup' && <NameLine item={item} />}
        {boss && <BossArt boss={boss} />}
        {item.assault && <TacticsLink query={tacticQuery(item)} />}
        {item.kind === 'event' &&
          item.pickups.map((pickup) => {
            const head = pickupHeadLine(item, pickup, seoulYear(now));
            return head === WITH_EVENT ? null : (
              <p className="future-hint" key={`${pickup.startsAt}-${pickup.students[0]?.id ?? ''}`}>
                픽업 {head}
              </p>
            );
          })}
        {students.length > 0 && <PickupPortraits students={students} />}
        {rowNote(item) && <p className="future-hint">{rowNote(item)}</p>}
      </div>
    </li>
  );
}

/** The note under the content: only a fallback line's (the other notices are in the intro, 5.14). */
function rowNote(item: ForecastItem): string | null {
  return item.startsBy ? FALLBACK_NOTE : null;
}

/** "이 보스 택틱 보기 ›", the quiet text action to the boss's tactic list; no count (43.5 item 1). */
function TacticsLink({ query }: { query: string | null }) {
  if (query === null) return null;
  return (
    <Link className="text-action future-tactics" to={`/tactics?${query}`}>
      이 보스 택틱 보기
    </Link>
  );
}

/**
 * The boss (43.5 item 2): its lobby picture over the lobby background of the season's terrain, the
 * My tactics card's pair, whole at their 923:284; without a picture, or when one fails, the
 * terrain's gradient. Decoration for the eye (the name line says the boss): `aria-hidden`, `alt=""`.
 * A 제약해제결전 row draws the same way; its boss has no pictures yet, so it shows the gradient.
 */
function BossArt({ boss }: { boss: Boss }) {
  const background = usePicture(boss.lobbyBgUrl);
  const portrait = useFace(boss.portraitUrl);
  const face = boss.portraitFace;
  return (
    <span className="future-boss-art" aria-hidden="true">
      <span
        key={background ?? ''}
        className={background ? 'future-boss-bg' : `future-boss-bg is-fallback is-${boss.terrain}`}
        style={background ? { backgroundImage: `url(${JSON.stringify(background)})` } : undefined}
      />
      {portrait.src && (
        <img
          key={portrait.src}
          className="future-boss-pic"
          src={portrait.src}
          alt=""
          style={{ objectPosition: `${face.x}% ${face.y}%` }}
          onError={portrait.fail}
        />
      )}
    </span>
  );
}

type Boss = NonNullable<ForecastItem['assault'] | ForecastItem['multiFloorRaid']>;

/** The pickups (43.5 item 6): list portraits, 72px cells wrapping 8px apart, each with its band. */
function PickupPortraits({ students }: { students: ForecastItem['students'] }) {
  return (
    <StudentPortraits>
      {students.map((student) => (
        <StudentPortrait
          key={student.id}
          name={studentName(student)}
          collectionUrl={student.collectionUrl}
          imageUrl={student.imageUrl}
          band={pickupBand(student)}
          size="list"
        />
      ))}
    </StudentPortraits>
  );
}

/** An event's banner, whole at its own ratio, at most 22rem (43.5 item 3); gone when it fails. alt="". */
function Banner({ src }: { src: string }) {
  const banner = useFace(src);
  if (banner.src === null) return null;
  return (
    <img className="future-banner" src={banner.src} alt="" loading="lazy" onError={banner.fail} />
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
      // A fallback line names its drills on one line (43.4).
      if (item.startsBy)
        return (
          <span className="future-name">
            {item.timeAttacks.map((each) => DRILL_NAMES[each.dungeonType]).join(' · ')}
          </span>
        );
      const drill = item.timeAttack;
      if (!drill) return null;
      return (
        <span className="future-name">
          {/* The game's drill icon is not read yet: a CSS stand-in with the first syllable (43.5 item 4). */}
          <span className="future-drill-icon" aria-hidden="true">
            {DRILL_NAMES[drill.dungeonType].charAt(0)}
          </span>
          <span className="future-boss">{DRILL_NAMES[drill.dungeonType]}</span>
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
      return item.mainStory ? <FitName text={mainStoryLabel(item.mainStory)} /> : null;
    case 'pickup':
      return null;
    case 'other':
      return <span className="future-name">{item.label}</span>;
  }
}

/**
 * A name on one line (direction.md 5.14, the names rule): 18px, one step down to 16px when it does
 * not fit, then cut with "…" and the whole name in `title` (the text itself stays whole for screen
 * readers). Each measure starts again from 18px; it runs on mount, on a size change and once the
 * fonts load.
 */
function FitName({ text }: { text: string }) {
  const name = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const element = name.current;
    if (!element) return;
    const step = () => {
      element.classList.remove('is-step');
      if (element.scrollWidth > element.clientWidth) element.classList.add('is-step');
      if (element.scrollWidth > element.clientWidth) element.title = text;
      else element.removeAttribute('title');
    };
    step();
    // A font that arrives after this measure changes the width but not the box: measure again.
    let live = true;
    const fonts = typeof document.fonts === 'object' ? document.fonts : null;
    fonts?.ready.then(() => {
      if (live) step();
    });
    fonts?.addEventListener('loadingdone', step);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(step) : null;
    observer?.observe(element);
    return () => {
      live = false;
      fonts?.removeEventListener('loadingdone', step);
      observer?.disconnect();
    };
  }, [text]);
  return (
    <span ref={name} className="future-name future-fit">
      {text}
    </span>
  );
}
