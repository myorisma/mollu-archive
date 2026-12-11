import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { type Forecast, type ForecastItem, fetchForecast, fetchPublicTactics } from '../api';
import { ArmorTypeName, TerrainName } from '../components/GameIcons';
import { useFace } from '../components/StudentFace';
import { StudentPortrait, StudentPortraits } from '../components/StudentPortrait';
import {
  BUNDLE_HINT,
  byMonth,
  type DatePart,
  dateCell,
  eventName,
  FALLBACK_NOTE,
  groupForecast,
  INTRO,
  kindOnly,
  kindTone,
  pickupHeadLine,
  STATE_LABELS,
  seoulYear,
  statusLine,
  studentName,
  WITH_EVENT,
} from '../forecast';
import { DUNGEON_LABELS, KIND_LABELS } from '../labels';
import { useArrivalFocus } from '../useArrivalFocus';
import { FutureBand, FuturePanel } from './FutureTimeline';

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
  const counts = useTacticCounts(forecast.items);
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
      <FutureBand items={forecast.items} now={now} counts={counts} />
      <div className="future-rows">
        {groups.ongoing.length > 0 && (
          <MonthSection id="future-ongoing" head="진행 중">
            {groups.ongoing.map((item, index) => (
              <ForecastRow key={rowKey(item, index)} item={item} now={now} counts={counts} />
            ))}
          </MonthSection>
        )}
        {months.map((month, index) => (
          <MonthSection key={month.head} id={`future-month-${index}`} head={month.head}>
            {month.items.map((item, index) => (
              <ForecastRow key={rowKey(item, index)} item={item} now={now} counts={counts} />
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
      <FuturePanel items={forecast.items} now={now} counts={counts} />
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

/**
 * How many public tactics each boss of an assault row has (43.1 "이 보스 택틱 N개"), from the
 * tactic list's own count, so the number is what the link shows. A boss that fails stays unknown.
 */
function useTacticCounts(items: ForecastItem[]): Map<string, number> {
  const keys = [...new Set(items.flatMap((item) => (item.assault ? [item.assault.bossKey] : [])))];
  const joined = keys.join(',');
  const [counts, setCounts] = useState(new Map<string, number>());
  // [joined] stands for [keys]: the same bosses ask nothing again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    const controller = new AbortController();
    for (const key of keys)
      fetchPublicTactics(`boss=${encodeURIComponent(key)}`, controller.signal)
        .then((list) => setCounts((before) => new Map(before).set(key, list.totalCount)))
        .catch(() => {});
    return () => controller.abort();
  }, [joined]);
  return counts;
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
 * One row (direction.md 43.1): a card with the kind strip, the date cell, an event's small banner,
 * then the content: the kind, the 확정 badge (a forecast has none: its dashed border says it, and
 * hidden text says "예상"), the name line, an assault's tactics link, the notes, and the compact
 * pickups (at the row end where the list is 48rem, else under the name). The DOM keeps the reading
 * order: date, kind, state, name, the pickups, then the note.
 */
function ForecastRow({
  item,
  now,
  counts,
}: {
  item: ForecastItem;
  now: Date;
  counts: Map<string, number>;
}) {
  const cell = dateCell(item, now);
  const alone = kindOnly(item);
  const forecast = item.state === 'forecast';
  const students =
    item.kind === 'event' ? item.pickups.flatMap((pickup) => pickup.students) : item.students;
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
      {item.kind === 'event' && item.event?.bannerUrl && !alone && (
        <Banner src={item.event.bannerUrl} />
      )}
      <div className="future-main">
        <p className="future-kind">
          <span className="future-k">{KIND_LABELS[item.kind]}</span>
          {forecast ? (
            <span className="visually-hidden">{STATE_LABELS.forecast}</span>
          ) : (
            <span className="future-confirmed">{STATE_LABELS.confirmed}</span>
          )}
        </p>
        {!alone && item.kind !== 'pickup' && <NameLine item={item} />}
        {item.assault && (
          <TacticsLink bossKey={item.assault.bossKey} count={counts.get(item.assault.bossKey)} />
        )}
        {item.kind === 'event' &&
          item.pickups.map((pickup) => {
            const head = pickupHeadLine(item, pickup, seoulYear(now));
            return head === WITH_EVENT ? null : (
              <p className="future-hint" key={`${pickup.startsAt}-${pickup.students[0]?.id ?? ''}`}>
                픽업 {head}
              </p>
            );
          })}
        {students.length > 0 && <CompactPortraits students={students} />}
        {rowNote(item) && <p className="future-hint">{rowNote(item)}</p>}
      </div>
    </li>
  );
}

/** The note under the content: a fallback line's, or a forecast pickup's bundle hint. */
function rowNote(item: ForecastItem): string | null {
  if (item.startsBy) return FALLBACK_NOTE;
  const forecastPickup =
    (item.kind === 'pickup' && item.state === 'forecast') ||
    item.pickups.some((pickup) => pickup.state === 'forecast');
  return forecastPickup ? BUNDLE_HINT : null;
}

/** "이 보스 택틱 N개 ›", or with none "아직 택틱 없음 · 첫 택틱 쓰기 ›" (43.1); nothing until known. */
function TacticsLink({ bossKey, count }: { bossKey: string; count: number | undefined }) {
  if (count === undefined) return null;
  if (count === 0)
    return (
      <Link className="future-link" to="/tactics/new">
        아직 택틱 없음 · 첫 택틱 쓰기
      </Link>
    );
  return (
    <Link className="future-link" to={`/tactics?boss=${encodeURIComponent(bossKey)}`}>
      이 보스 택틱 {count}개
    </Link>
  );
}

/** The compact pickups (43.1): 40px portraits in fixed 4.5rem cells on one line. */
function CompactPortraits({ students }: { students: ForecastItem['students'] }) {
  return (
    <StudentPortraits>
      {students.map((student) => (
        <StudentPortrait
          key={student.id}
          name={studentName(student)}
          collectionUrl={student.collectionUrl}
          imageUrl={student.imageUrl}
          rerun={student.runType === 'rerun'}
          size="compact"
        />
      ))}
    </StudentPortraits>
  );
}

/** An event's banner, small and cropped to the middle (43.1); gone when it fails. alt="". */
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
            {item.timeAttacks.map((each) => DUNGEON_LABELS[each.dungeonType]).join(' · ')}
          </span>
        );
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
      return null;
    case 'other':
      return <span className="future-name">{item.label}</span>;
  }
}
