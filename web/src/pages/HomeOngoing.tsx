import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { type ForecastItem, fetchForecast, fetchHome, type HomeUpdateNote } from '../api';
import { useFace } from '../components/StudentFace';
import {
  asOfLabel,
  daysLeft,
  eventName,
  homeOngoing,
  homeTacticQuery,
  kindTone,
  type MaintenanceLine,
  maintenanceLine,
  pickupHeadLine,
  raidCard,
  seoulYear,
  untilLabel,
  WITH_EVENT,
} from '../forecast';
import { KIND_LABELS } from '../labels';
import { PickupPortraits, RaidCardView } from './FuturePage';

type Loaded = { items: ForecastItem[]; notes: HomeUpdateNote[] };

/**
 * The home's 지금 진행 중 (direction.md 50.1–50.4, home plan 2): the maintenance line, the event as
 * the largest block, then the raid rows (총력전 and 대결전 each one link to their filtered tactic
 * list) and the pickups of their own. Confirmed items only; nothing open draws no block. The notes
 * of `GET /home` only give the maintenance line its notice link; a failed answer leaves it out.
 */
export function HomeOngoing() {
  const [loaded, setLoaded] = useState<Loaded | 'failed' | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const notes = fetchHome(controller.signal)
      .then((home) => home.updateNotes)
      .catch(() => []);
    fetchForecast(controller.signal)
      .then(async (forecast) => {
        const found = await notes;
        if (!controller.signal.aborted) setLoaded({ items: forecast.items, notes: found });
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoaded('failed');
      });
    return () => controller.abort();
  }, []);

  if (loaded === null) return null;
  if (loaded === 'failed') {
    return (
      <section className="home-block" aria-labelledby="home-ongoing">
        <h2 id="home-ongoing">지금 진행 중</h2>
        {/* A quiet line, no alert: the visitor came for the home, not this block (AI pick). */}
        <p className="home-failed">
          진행 중인 일정을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.
        </p>
      </section>
    );
  }
  const now = new Date();
  const { events, rows } = homeOngoing(loaded.items);
  const maintenance = maintenanceLine(loaded.items, now);
  if (!maintenance && events.length === 0 && rows.length === 0) return null;
  return (
    <section className="home-block" aria-labelledby="home-ongoing">
      <h2 id="home-ongoing" className="home-ongoing-head">
        지금 진행 중 <small>{asOfLabel(now)}</small>
      </h2>
      {maintenance && (
        <MaintenanceNote line={maintenance} source={sourceOf(loaded.notes, maintenance)} />
      )}
      {events.map((event) => (
        <EventBlock
          key={`${event.startsAt}-${event.event?.eventId ?? ''}`}
          item={event}
          now={now}
        />
      ))}
      {rows.length > 0 && (
        <ul className="future-list home-rows">
          {rows.map((item, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the rows have no id; the order never changes while shown.
            <HomeRow key={`${item.kind}-${item.startsAt}-${index}`} item={item} now={now} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** The notice that announced the maintenance: the note with a maintenance entry at its start. */
function sourceOf(notes: HomeUpdateNote[], line: MaintenanceLine): string | null {
  const start = new Date(line.startsAt).getTime();
  const note = notes.find((each) =>
    each.entries.some(
      (entry) => entry.kind === 'maintenance' && new Date(entry.startsAt).getTime() === start,
    ),
  );
  return note?.sourceUrl ?? null;
}

/** The maintenance line (50.2): news, not an error, so a plain note and no alert role. */
function MaintenanceNote({ line, source }: { line: MaintenanceLine; source: string | null }) {
  return (
    <p className="home-maintenance">
      <b>{line.head}</b>
      <span aria-hidden="true"> · </span> <b>{line.when}</b>{' '}
      {!line.during && <small>게임에 접속할 수 없습니다</small>}{' '}
      {source && (
        <a className="home-maintenance-link" href={source} target="_blank" rel="noreferrer">
          공식 공지 ↗<span className="visually-hidden"> (새 탭)</span>
        </a>
      )}
    </p>
  );
}

/**
 * The event (50.3), the largest block: its main picture with the logo, else the banner on --fog,
 * else no picture (the text card); then the tag, the name, the date line and the pickup zone. The
 * pictures are decoration; the name is the text. The main picture and logo come with the event
 * picture kinds of home plan 2a; until the forecast carries them the banner stands in.
 */
function EventBlock({ item, now }: { item: ForecastItem; now: Date }) {
  const event = item.event;
  const students = [...item.welfareStudents, ...item.pickups.flatMap((pickup) => pickup.students)];
  return (
    <article className="home-event">
      {event?.bannerUrl && <EventBanner src={event.bannerUrl} />}
      <div className="home-event-body">
        <p className="future-kind">
          <span className="future-k">{KIND_LABELS.event}</span>
        </p>
        <h3 className="home-event-name">{event ? eventName(event) : KIND_LABELS.event}</h3>
        {item.endsAt && (
          <p className="home-event-date">
            <b>{untilLabel(item.endsAt, now, false)}</b> <small>{daysLeft(item.endsAt, now)}</small>
          </p>
        )}
        {item.pickups.map((pickup) => (
          <p
            className="home-event-pickup"
            key={`${pickup.startsAt}-${pickup.students[0]?.id ?? ''}`}
          >
            <span className="future-k">{KIND_LABELS.pickup}</span>{' '}
            {pickupHeadLine(item, pickup, seoulYear(now)) === WITH_EVENT
              ? '이벤트와 같이'
              : pickupHeadLine(item, pickup, seoulYear(now))}
            {pickup.endsAt && ` · ${untilLabel(pickup.endsAt, now, false)}`}
          </p>
        ))}
        {students.length > 0 && <PickupPortraits students={students} />}
      </div>
    </article>
  );
}

/** The banner on --fog, whole at its own height; gone when it fails (the text card stays). */
function EventBanner({ src }: { src: string }) {
  const banner = useFace(src);
  if (banner.src === null) return null;
  return (
    <div className="home-event-banner">
      <img src={banner.src} alt="" onError={banner.fail} />
    </div>
  );
}

/**
 * A row (50.4): the date cell, the kind tag and the 미래시 card. 총력전 and 대결전 are one link to
 * their filtered tactic list, named by the row's own text and a hidden " 택틱 보기".
 */
function HomeRow({ item, now }: { item: ForecastItem; now: Date }) {
  const card = raidCard(item);
  const query = homeTacticQuery(item);
  const body = (
    <>
      <div className="future-date">
        {item.endsAt && (
          <>
            <b>{untilLabel(item.endsAt, now, true)}</b>{' '}
            <small className="is-now">{daysLeft(item.endsAt, now)}</small>
          </>
        )}
      </div>{' '}
      <div className="future-main">
        <p className="future-kind">
          <span className="future-k">{KIND_LABELS[item.kind]}</span>
        </p>{' '}
        {card && <RaidCardView card={card} />}
        {item.kind === 'pickup' && <PickupPortraits students={item.students} />}
      </div>
      {query && (
        <>
          <span className="visually-hidden"> 택틱 보기</span>
          <span className="home-row-go" aria-hidden="true">
            ›
          </span>
        </>
      )}
    </>
  );
  const tone = `future-row home-row k-${kindTone(item.kind)}`;
  return (
    <li className="home-row-item">
      {query ? (
        <Link className={`${tone} is-link`} to={`/tactics?${query}`}>
          {body}
        </Link>
      ) : (
        <div className={tone}>{body}</div>
      )}
    </li>
  );
}
