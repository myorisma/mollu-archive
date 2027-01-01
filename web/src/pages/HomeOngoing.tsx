import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { ForecastItem, HomeCampaign } from '../api';
import { ExternalIcon } from '../components/icons';
import { isRaidContent, KindWord } from '../components/KindWord';
import { useFace } from '../components/StudentFace';
import { RunTag, Tag } from '../components/Tag';
import {
  dDay,
  eventName,
  homeEvents,
  homePickups,
  homeSlots,
  homeTactical,
  homeTacticQuery,
  kindTone,
  type MaintenanceLine,
  OPEN_SEASON,
  type PickupGroup,
  pickupRunLine,
  raidCard,
  recollectTitle,
  slotFromLabel,
  slotTbd,
  slotUntilLabel,
  timeLeft,
  untilLabel,
} from '../forecast';
import { CAMPAIGN_AREA_LABELS, KIND_LABELS } from '../labels';
import { scrollCue } from '../myStudents';
import { dateRangeText, dateText } from '../tactic/format';
import { splitStudentName } from '../tactic/studentName';
import { useEntryState } from '../useScrollPlace';
import { PickupPortraits, RaidCardView } from './FuturePage';

/** The maintenance line (50.2): news, not an error, so a plain note and no alert role. */
export function MaintenanceNote({ line }: { line: MaintenanceLine }) {
  const source = line.sourceUrl;
  return (
    <p className="home-maintenance">
      <b>{line.head}</b>
      <span aria-hidden="true"> · </span> <b>{line.when}</b>{' '}
      {!line.during && <small>게임에 접속할 수 없습니다</small>}{' '}
      {source && (
        <a className="home-maintenance-link" href={source} target="_blank" rel="noreferrer">
          <ExternalIcon />
          공식 공지 <span className="visually-hidden">(새 탭)</span>
        </a>
      )}
    </p>
  );
}

/** A panel of the home (design 62.7): the heading, a short note at the right, then the body. */
export function HomePanel({
  id,
  title,
  note,
  className = '',
  focusable = false,
  children,
}: {
  id: string;
  title: ReactNode;
  note?: ReactNode;
  className?: string;
  /** The heading takes the focus a block that goes leaves (105). */
  focusable?: boolean;
  children: ReactNode;
}) {
  return (
    <section className={`home-panel ${className}`} aria-labelledby={id}>
      <div className="home-panel-head">
        <h3 id={id} tabIndex={focusable ? -1 : undefined}>
          {title}
        </h3>
        {note && <span className="home-panel-note">{note}</span>}
      </div>
      {children}
    </section>
  );
}

/** "예상" after a kind tag or a title: the shared tag, soft, muted (design 79.4). */
function Guess() {
  return (
    <Tag tone="muted" look="soft" size="s">
      예상
    </Tag>
  );
}

/**
 * The running events (design 62.2), each its own hero: the key art whole with our text beside or
 * under it; else the main picture with the title logo and the text on it; else the banner; else the
 * text alone (spec 11.1 order). A picture that fails to load gives way to the next one. Not a link.
 */
export function HomeHeroes({ items, now }: { items: ForecastItem[]; now: Date }) {
  return (
    <>
      {homeEvents(items).map((item) => (
        <Hero key={`${item.startsAt}-${item.event?.eventId ?? ''}`} item={item} now={now} />
      ))}
    </>
  );
}

type HeroPicture = 'keyArt' | 'main' | 'banner';

function Hero({ item, now }: { item: ForecastItem; now: Date }) {
  const event = item.event;
  const [failed, setFailed] = useState<HeroPicture[]>([]);
  const [logoFailed, setLogoFailed] = useState(false);
  const urls: Record<HeroPicture, string | null | undefined> = {
    keyArt: event?.keyArtUrl,
    main: event?.mainUrl,
    banner: event?.bannerUrl,
  };
  const picture = (['keyArt', 'main', 'banner'] as const).find(
    (each) => urls[each] && !failed.includes(each),
  );
  const fail = (each: HeroPicture) => () => setFailed((list) => [...list, each]);
  const name = event ? eventName(event) : KIND_LABELS.event;

  if (picture === 'main') {
    return (
      <article className="home-hero is-scene">
        <img
          className="home-hero-scene"
          src={urls.main ?? undefined}
          alt=""
          onError={fail('main')}
        />
        {event?.logoUrl && !logoFailed && (
          <img
            className="home-hero-logo"
            src={event.logoUrl}
            alt=""
            onError={() => setLogoFailed(true)}
          />
        )}
        <div className="home-hero-text">
          <HeroTags run={event?.runType} />
          <h3 className="home-hero-name" title={name}>
            {name}
          </h3>
          {item.endsAt && (
            <p className="home-hero-run">
              <b>{untilLabel(item.endsAt)}</b> <span>{timeLeft(item.endsAt, now)}</span>
            </p>
          )}
        </div>
      </article>
    );
  }
  return (
    <article className={`home-hero is-${picture ?? 'text'}`}>
      {picture && (
        <div className="home-hero-art">
          <img src={urls[picture] ?? undefined} alt="" onError={fail(picture)} />
        </div>
      )}
      <div className="home-hero-panel">
        <HeroTags run={event?.runType} />
        <h3 className="home-hero-name" title={name}>
          {name}
        </h3>
        {item.startsAt && (
          <p className="home-hero-run">
            {item.endsAt
              ? dateRangeText(item.startsAt, item.endsAt)
              : `${dateText(item.startsAt)}부터`}
          </p>
        )}
        {item.endsAt && <p className="home-hero-left">{timeLeft(item.endsAt, now)}</p>}
      </div>
    </article>
  );
}

/** The hero's tag row (direction.md 77): 이벤트, then the run's tag. */
function HeroTags({ run }: { run: string | undefined }) {
  return (
    <p className="home-hero-tag">
      <Tag tone="info" look="soft" size="s">
        {KIND_LABELS.event}
      </Tag>
      <RunTag run={run} size="s" />
    </p>
  );
}

/** A pickup group's line (design 62.7 "Which event"): the event's name + " 픽업", then its run. */
function GroupLine({ group, now }: { group: PickupGroup; now: Date }) {
  const run = pickupRunLine(group, now);
  // A 리콜렉트·앙코르 run is titled from its mode (plan 4.8).
  const title = group.recollect
    ? recollectTitle(group.recollect)
    : group.eventName && `${group.eventName} 픽업`;
  return (
    <span className="home-pickup-line">
      {title && (
        <span className="home-pickup-name">
          <b title={title}>{title}</b>
          <RunTag run={group.eventRun} />
        </span>
      )}
      {run && <small>{run}</small>}
    </span>
  );
}

/** One student of a closed 다음 모집 예정 (design 62.3): the face and the name on one line; spans, as a summary holds phrasing only. */
function Chip({ student }: { student: ForecastItem['students'][number] }) {
  const face = useFace(student.collectionUrl ?? student.imageUrl);
  const name = student.name ?? `학생 ${student.id}`;
  const [base, costume] = splitStudentName(name);
  return (
    <span className="home-chip">
      {face.src ? (
        <img src={face.src} alt="" onError={face.fail} />
      ) : (
        <span className="home-chip-none" aria-hidden="true" />
      )}
      <b>{base}</b>
      {costume && <small>{costume}</small>}
    </span>
  );
}

/**
 * 현재 픽업's side scroll of the groups, named. A tab stop only while the groups overflow it
 * (axe scrollable-region-focusable): one group that fits has nothing to scroll. Measured again when
 * the box or a group resizes; a new set of groups mounts a new box.
 */
function PickupsScroll({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [cue, setCue] = useState({ overflows: false, start: false, end: false, bar: 0 });
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    // The wide tables' scroll cue (67.2): a shade at each side with hidden portraits, above the
    // scroll bar where it takes room. Only an overflowing band has a hidden side.
    const measure = () => {
      const next = {
        overflows: element.scrollWidth > element.clientWidth,
        ...scrollCue(element.scrollLeft, element.clientWidth, element.scrollWidth),
        bar: element.offsetHeight - element.clientHeight,
      };
      setCue((now) =>
        now.overflows === next.overflows &&
        now.start === next.start &&
        now.end === next.end &&
        now.bar === next.bar
          ? now
          : next,
      );
    };
    measure();
    element.addEventListener('scroll', measure, { passive: true });
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    for (const each of [element, ...element.children]) observer?.observe(each);
    return () => {
      element.removeEventListener('scroll', measure);
      observer?.disconnect();
    };
  }, []);
  return (
    <div
      className={['home-pickups-cue', cue.start && 'has-start', cue.end && 'has-end']
        .filter(Boolean)
        .join(' ')}
      style={{ '--bar': `${cue.bar}px` } as CSSProperties}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: a scroll box for the groups */}
      <div
        ref={box}
        className="home-pickups-scroll"
        role="group"
        aria-label="현재 픽업 목록"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the keyboard's way to scroll the groups
        tabIndex={cue.overflows ? 0 : undefined}
      >
        {children}
      </div>
    </div>
  );
}

const groupKey = (group: PickupGroup) => `${group.startsAt}-${group.students[0]?.id ?? ''}`;

/**
 * 픽업 학생 (design 62.7): 현재 픽업 always open in the 미래시 zone, one zone per group side by side;
 * 다음 모집 예정 folded (closed on load), its summary the group line and the face chips. Nothing
 * running or next draws no panel.
 */
export function HomePickups({ items, now }: { items: ForecastItem[]; now: Date }) {
  const { current, next } = homePickups(items, now);
  // Back from a student linked in the open fold finds it open (68.4).
  const [nextOpen, setNextOpen] = useEntryState('home-pickups-next', false);
  if (current.length === 0 && next.length === 0) return null;
  return (
    <HomePanel id="home-pickups" title="픽업 학생" className="home-pickups" focusable>
      <div className="home-pickups-cols">
        {current.length > 0 && (
          <div className="home-pickups-now">
            <p className="home-pickups-title">현재 픽업</p>
            <PickupsScroll key={current.map(groupKey).join(' ')}>
              {current.map((group) => (
                <div className="home-pickup-group" key={groupKey(group)}>
                  <GroupLine group={group} now={now} />
                  <PickupPortraits
                    students={group.students}
                    candidates={group.recollect !== null}
                  />
                </div>
              ))}
            </PickupsScroll>
          </div>
        )}
        {next.length > 0 && (
          <details
            className="home-pickups-next"
            open={nextOpen}
            onToggle={(event) => setNextOpen(event.currentTarget.open)}
          >
            <summary>
              <span className="home-pickups-title">
                다음 모집 예정
                {next.some((group) => group.state === 'forecast') && (
                  <>
                    {' '}
                    <Guess />
                  </>
                )}
              </span>
              {next.map((group) => (
                <span className="home-pickup-sum" key={groupKey(group)}>
                  <GroupLine group={group} now={now} />
                  <span className="home-chips">
                    {group.students.map((student) => (
                      <Chip key={student.id} student={student} />
                    ))}
                  </span>
                </span>
              ))}
            </summary>
            {next.map((group) => (
              <PickupPortraits
                key={groupKey(group)}
                students={group.students}
                candidates={group.recollect !== null}
              />
            ))}
          </details>
        )}
      </div>
    </HomePanel>
  );
}

/**
 * A slot's date line (design 62.5): a running item's end and the time left; a next one's start and
 * "D-11"; nothing for a next one with no Korean date yet or a late forecast.
 */
function SlotDate({ item, now }: { item: ForecastItem | null; now: Date }) {
  // A running 전술 대회 season always runs until the next one starts: no date, count or 예상
  // (spec 4.1, design 81.2); its start is said, as one phrase.
  if (item?.group === 'ongoing' && item.kind === 'tactical_challenge')
    return (
      <p className="home-slot-date">
        <b>{item.startsAt ? `${slotFromLabel(item.startsAt)} ${OPEN_SEASON}` : '진행 중'}</b>
      </p>
    );
  if (item?.group === 'ongoing' && item.endsAt)
    return (
      <p className="home-slot-date">
        {/* A predicted end has no known hour. */}
        <b>{slotUntilLabel(item.endsAt, !item.tacticalChallenge?.endForecast)}</b>{' '}
        {item.tacticalChallenge?.endForecast && (
          <>
            <Guess />{' '}
          </>
        )}
        <small className="is-now">{timeLeft(item.endsAt, now)}</small>
      </p>
    );
  if (item?.group === 'upcoming' && item.startsAt && !item.late)
    return (
      <p className="home-slot-date">
        <b>{slotFromLabel(item.startsAt)}</b>{' '}
        <small className="is-now">{dDay(item.startsAt, now)}</small>
      </p>
    );
  // The empty line keeps the slot as tall as the dated ones (62.7).
  return <p className="home-slot-date" aria-hidden="true" />;
}

/** A slot's kind: 총력전 and 대결전 as their kind word (direction.md 88.7), the rest the shared tag. */
function SlotKind({ kind }: { kind: ForecastItem['kind'] }) {
  return isRaidContent(kind) ? (
    <KindWord content={kind} />
  ) : (
    <Tag tone="info" look="soft" size="s">
      {KIND_LABELS[kind]}
    </Tag>
  );
}

/**
 * One fixed slot (design 62.7): the date line, the kind tag ("예상" when not confirmed) and the
 * 미래시 card; 총력전 and 대결전 link to their filtered tactic list. With nothing running or next, a
 * dashed "일정 없음" card keeps the slot.
 */
function Slot({
  kind,
  item,
  now,
}: {
  kind: ForecastItem['kind'];
  item: ForecastItem | null;
  now: Date;
}) {
  const tone = `home-slot k-${kindTone(kind)}`;
  if (!item)
    return (
      <li className={`${tone} is-empty`}>
        <SlotDate item={null} now={now} />
        <p className="future-kind">
          <SlotKind kind={kind} />
        </p>
        <p className="home-slot-none">일정 없음</p>
      </li>
    );
  const card = raidCard(item, { home: true });
  const query = homeTacticQuery(item);
  return (
    <li className={tone}>
      <SlotDate item={item} now={now} />
      <p className="future-kind">
        <SlotKind kind={kind} />
        {item.state === 'forecast' && <Guess />}
      </p>
      {!card && <SlotTbdBox item={item} />}
      {card &&
        (query ? (
          <Link className="home-slot-link" to={`/tactics?${query}`}>
            <RaidCardView card={card} />
            <span className="visually-hidden"> 택틱 보기</span>
          </Link>
        ) : (
          <RaidCardView card={card} />
        ))}
    </li>
  );
}

/**
 * A slot with an item but no card (design 62.7 "An item with no card"): the same dashed box as
 * "일정 없음", left-aligned, with the item's name or the missing part, and "한국 날짜 계산 전" with no
 * Korean date. Not a link.
 */
function SlotTbdBox({ item }: { item: ForecastItem }) {
  const { name, missing, noDate } = slotTbd(item);
  return (
    <div className="home-slot-none is-tbd">
      {name ? (
        <b className="home-slot-tbd-name" title={name}>
          {name}
        </b>
      ) : (
        <b className="home-slot-tbd-missing">{missing}</b>
      )}
      {noDate && <small>한국 날짜 계산 전</small>}
    </div>
  );
}

/** 전투 콘텐츠 (design 62.7): four fixed slots, 2 × 2 from 60rem. */
export function HomeBattle({ items, now }: { items: ForecastItem[]; now: Date }) {
  return (
    <HomePanel id="home-battle" title="전투 콘텐츠" note="진행 중이거나 다음 일정">
      <ul className="home-slots">
        {homeSlots(items).map((slot) => (
          <Slot key={slot.kind} kind={slot.kind} item={slot.item} now={now} />
        ))}
      </ul>
    </HomePanel>
  );
}

/** 전술 대회 (design 81.2): one slot, the running season only. */
export function HomeTactical({ items, now }: { items: ForecastItem[]; now: Date }) {
  return (
    <HomePanel id="home-tactical" title="전술 대회" note="진행 중인 시즌">
      <ul className="home-slots is-one">
        <Slot kind="tactical_challenge" item={homeTactical(items)} now={now} />
      </ul>
    </HomePanel>
  );
}

/**
 * A campaign's run as whole days, "2026.12.22 ~" and "12.29" (design 81.3, 102); one day is one
 * date, "2026.12.22".
 */
function campaignDays(row: HomeCampaign): string[] {
  return dateRangeText(row.startsAt, row.endsAt).split(' ~ ');
}

/**
 * 캠페인 (design 81.3): the rows of `GET /home` in its order (running, then the next to start), at
 * most 3; one dashed "일정 없음" card when there are none. Not links. While `GET /home` loads
 * ([campaigns] null) the same box says "불러오는 중", so the row does not halve later.
 */
export function HomeCampaigns({ campaigns, now }: { campaigns: HomeCampaign[] | null; now: Date }) {
  const rows = campaigns?.slice(0, 3) ?? [];
  return (
    <HomePanel id="home-campaigns" title="캠페인" note="보상 배수" className="home-campaigns">
      {!campaigns ? (
        <p className="home-slot-none" aria-busy="true">
          불러오는 중
        </p>
      ) : rows.length === 0 ? (
        <p className="home-slot-none">일정 없음</p>
      ) : (
        <ul className="home-camps">
          {rows.map((row) => {
            const area = row.areas.map((each) => CAMPAIGN_AREA_LABELS[each]).join(' · ');
            const running = new Date(row.startsAt).getTime() <= now.getTime();
            const [from, to] = campaignDays(row);
            return (
              <li key={`${row.areas.join()}-${row.startsAt}`} className="home-camp">
                <b className="home-camp-x slant">{row.multiplier}배</b>
                <span className="home-camp-what">
                  <b className="home-camp-area" title={area}>
                    {area}
                  </b>
                  {/* Each day whole; a narrow row breaks after "~" (design review, 320). */}
                  <small className="home-camp-run">
                    {to ? (
                      <>
                        <span className="home-camp-day">{from} ~</span>{' '}
                        <span className="home-camp-day">{to}</span>
                      </>
                    ) : (
                      <span className="home-camp-day">{from}</span>
                    )}
                  </small>
                </span>
                <small className="home-camp-left">
                  {running ? timeLeft(row.endsAt, now) : dDay(row.startsAt, now)}
                </small>
              </li>
            );
          })}
        </ul>
      )}
    </HomePanel>
  );
}
