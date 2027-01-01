import {
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Link } from 'react-router';
import { type Forecast, type ForecastItem, fetchForecast } from '../api';
import { useIcons } from '../components/GameIcons';
import { HelpButton } from '../components/HelpButton';
import { isRaidContent, KindWord } from '../components/KindWord';
import { useFace } from '../components/StudentFace';
import { StudentPortrait, StudentPortraits } from '../components/StudentPortrait';
import { RunTag, Tag } from '../components/Tag';
import { BandArt, BandWhere } from '../components/tactic/ArtBand';
import { useToggletip } from '../components/useToggletip';
import type { PanelStudent } from '../events';
import {
  byMonth,
  type DatePart,
  dateCell,
  eventName,
  FALLBACK_NOTE,
  groupForecast,
  INTRO,
  INTRO_KEEP,
  isNewPickup,
  kindOnly,
  kindTone,
  nextOf,
  pickupBand,
  pickupHeadLine,
  pickupOrder,
  type RaidCard,
  raidCard,
  recollectTitle,
  rimOf,
  STATE_LABELS,
  splitEventName,
  statusLine,
  studentName,
  tacticQuery,
  WITH_EVENT,
} from '../forecast';
import { DRILL_NAMES, KIND_LABELS } from '../labels';
import { mainStoryLabel } from '../scheduleText';
import { portraitHref } from '../studentDetail';
import { useArrivalFocus } from '../useArrivalFocus';
import { useScrollPlace } from '../useScrollPlace';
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
  // Back from a student the pickups link to finds the list where it was (68.4).
  useScrollPlace(answer !== null);

  const now = new Date();
  const status = answer?.status === 'loaded' ? statusLine(answer.forecast) : null;

  return (
    <div className="future">
      <title>미래시 · 몰루 아카이브</title>
      <FutureTitle>
        <h1 ref={heading} tabIndex={-1}>
          미래시
        </h1>
      </FutureTitle>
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
              className="text-action"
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

function ForecastGroupsView({ forecast: all, now }: { forecast: Forecast; now: Date }) {
  // No maintenance row or bar: the home has the maintenance line (spec 4.1, 2026-12-15). No
  // 전술 대회 either: its seasons are long, and the home's 전술 대회 panel shows them (plan 5, 2026-12-22).
  const forecast = {
    ...all,
    items: all.items.filter(
      (item) => item.kind !== 'maintenance' && item.kind !== 'tactical_challenge',
    ),
  };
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
          <MonthSection id="future-ongoing" head="진행 중" ongoing>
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

/**
 * 진행 중's own height as `--ongoing-h` (52.5 "A column taller than the window"): one observer on the
 * column's border box, one style write per size change, gone with the column.
 */
function measureColumn(column: HTMLElement | null) {
  // No observer, no measure: --ongoing-h falls back to 0, the top to --space-6 (52.5).
  if (!column || typeof ResizeObserver !== 'function') return;
  const observer = new ResizeObserver(([entry]) => {
    const height = entry.borderBoxSize?.[0]?.blockSize ?? column.offsetHeight;
    column.style.setProperty('--ongoing-h', `${height}px`);
  });
  observer.observe(column);
  return () => observer.disconnect();
}

/**
 * A month head (43.1): an sm Bold h2 with a rule to the right end, and its rows. 진행 중 is marked
 * for the wide page's right column (52.5).
 */
function MonthSection({
  id,
  head,
  ongoing,
  children,
}: {
  id: string;
  head: string;
  ongoing?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      ref={ongoing ? measureColumn : undefined}
      className={ongoing ? 'future-group is-ongoing' : 'future-group'}
      aria-labelledby={id}
    >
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

export function DateText({ part }: { part: DatePart }) {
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
  const card = raidCard(item);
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
          {isRaidContent(item.kind) ? (
            <KindWord content={item.kind} />
          ) : (
            <Tag tone="info" look="soft" size="s">
              {/* A run says 리콜렉트 or 앙코르 in its title (plan 4.8). */}
              {KIND_LABELS[item.kind === 'recollect' ? 'pickup' : item.kind]}
            </Tag>
          )}
          {forecast ? (
            <span className="visually-hidden">{STATE_LABELS.forecast}</span>
          ) : (
            <Tag tone="good" look="soft" glyph="check" size="s">
              {STATE_LABELS.confirmed}
            </Tag>
          )}
          <RunTag run={item.kind === 'event' ? item.event?.runType : null} size="s" />
          {next && (
            <Tag tone="info" look="soft" glyph="up" size="s">
              다음 {KIND_LABELS[item.kind]}
            </Tag>
          )}
        </p>
        {item.kind === 'event' && item.event?.bannerUrl && !alone && (
          <Banner src={item.event.bannerUrl} />
        )}
        {card ? <RaidCardView card={card} /> : !alone && <NameLine item={item} />}
        {item.assault && <TacticsLink query={tacticQuery(item)} />}
        {item.kind === 'event' &&
          item.pickups.map((pickup) => {
            const head = pickupHeadLine(item, pickup, item.group === 'ongoing');
            return head === WITH_EVENT ? null : (
              <p className="future-hint" key={`${pickup.startsAt}-${pickup.students[0]?.id ?? ''}`}>
                픽업 {head}
              </p>
            );
          })}
        {students.length > 0 && (
          <PickupPortraits students={students} candidates={item.kind === 'recollect'} />
        )}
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
 * A raid row's card (direction.md 52.1): the My tactics card's band (BandArt) at 8rem, line 1 the
 * name and "시즌 N", line 2 the terrain and the types, and a drill's rule icons under them. The
 * pictures are decoration; the words say name, season, terrain and types in that order.
 */
export function RaidCardView({ card }: { card: RaidCard }) {
  // The square art's face point and scale, and a drill's shared ground (52.3).
  const square = card.squareArt;
  const style = {
    ...(square && { '--sq-fx': square.fx, '--sq-fy': square.fy, '--sq-k': square.k }),
    ...(card.drillGround && { '--drill-ground': `url(${JSON.stringify(card.drillGround)})` }),
  } as CSSProperties;
  return (
    <div
      className={`future-card is-${card.tone}${square ? ' is-square-art' : ''}`}
      style={square || card.drillGround ? style : undefined}
    >
      <BandArt
        boss={card.boss ?? { name: card.name, lobbyBgUrl: card.background }}
        terrain={card.ground}
      />
      <div className="ig-text">
        <p className="ig-top">
          <span className="ig-boss-name" title={card.name}>
            {card.name}
          </span>
          {card.season !== null && <span className="future-season">시즌 {card.season}</span>}
        </p>
        {(card.armorTypes.length > 0 || card.terrain) && (
          <p className="ig-meta">
            <BandWhere
              armorTypes={card.armorTypes}
              sub={card.subArmor}
              attackType={card.attackType}
              attackHint={card.attackHint}
              terrain={card.terrain}
            />
          </p>
        )}
        {card.rules.length > 0 && (
          <div className="future-rules">
            {card.rules.map((rule, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: two rules may share a name, and a card's list never reorders.
              <RuleTile key={index} name={rule.name} url={rule.iconUrl} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** A rule's 30px white tile with its icon (52.3); without one, or once it fails, the empty shape. */
function RuleTile({ name, url }: { name: string; url: string | null | undefined }) {
  const { src, fail } = useFace(url);
  return (
    <span
      className={src ? 'future-rule' : 'future-rule is-empty'}
      role="img"
      aria-label={name}
      title={name}
    >
      {src && <img src={src} alt="" onError={fail} />}
    </span>
  );
}

/**
 * The pickups (43.5 item 6) in their zone (design standard 55): a pink panel labelled "Pick Up!",
 * list portraits 72px wide wrapping 8px apart, each with its band, 신규 first with the "New" sticker.
 * A 리콜렉트·앙코르 run's [candidates] keep the notice's order, each band the kind alone, with no
 * sticker (plan 4.8). Each portrait links to its student (68.4), except one the base data lacks.
 */
export function PickupPortraits({
  students,
  candidates = false,
}: {
  students: readonly PanelStudent[];
  candidates?: boolean;
}) {
  const gacha = useIcons()?.gacha;
  const tab = useFace(gacha?.pickup);
  const sticker = useFace(gacha?.new);
  return (
    <div className="future-pickups">
      {/* The zone's label, read before the list; its text stands in for a missing picture. */}
      {tab.src ? (
        <img className="pickup-tab" src={tab.src} alt="Pick Up!" onError={tab.fail} />
      ) : (
        <span className="pickup-tab is-text pickup-word slant">Pick Up!</span>
      )}
      <StudentPortraits>
        {(candidates ? students : pickupOrder(students)).map((student) => (
          <StudentPortrait
            key={student.id}
            name={studentName(student)}
            collectionUrl={student.collectionUrl}
            imageUrl={student.imageUrl}
            band={pickupBand(student, candidates) || null}
            rim={rimOf(student.kind)}
            size="list"
            to={portraitHref(student)}
            // Silent: the band already says 신규.
            sticker={
              !candidates &&
              isNewPickup(student) &&
              (sticker.src ? (
                <img
                  className="pickup-new"
                  src={sticker.src}
                  alt=""
                  aria-hidden="true"
                  onError={sticker.fail}
                />
              ) : (
                <span className="pickup-new is-text slant" aria-hidden="true">
                  New
                </span>
              ))
            }
          />
        ))}
      </StudentPortraits>
    </div>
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
      return item.event ? <EventName event={item.event} /> : null;
    case 'time_attack':
      // A fallback line names its drills on one line (43.4); a dated drill is a card (52.1).
      return item.startsBy ? (
        <FitName text={item.timeAttacks.map((each) => DRILL_NAMES[each.dungeonType]).join(' · ')} />
      ) : null;
    case 'main_story':
      return item.mainStory ? <FitName text={mainStoryLabel(item.mainStory)} /> : null;
    case 'other':
      return <FitName text={item.label ?? ''} />;
    case 'recollect': {
      if (!item.recollect) return null;
      const title = recollectTitle(item.recollect.mode);
      return (
        <>
          <span className="future-name">
            <span className="future-line" title={title}>
              {title}
            </span>
          </span>
          <p className="future-hint">이 중 한 명을 골라 픽업합니다.</p>
        </>
      );
    }
    default:
      // The raid kinds draw a card (52.1); a pickup row has its portraits.
      return null;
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
  useMeasure(name, text, fitStep);
  return (
    <span ref={name} className="future-name future-fit">
      {text}
    </span>
  );
}

/**
 * An event's name on two lines (direction.md 77): the main name, then the subtitle; each line one line, cut with "…", the whole name in `title` while a line is cut.
 */
function EventName({ event }: { event: NonNullable<ForecastItem['event']> }) {
  const name = useRef<HTMLSpanElement>(null);
  const whole = eventName(event);
  const { main, subtitle } = splitEventName(whole);
  useMeasure(name, whole, titleIfCut);
  return (
    <span ref={name} className="future-name">
      <span className="future-line">{main}</span>
      {subtitle && <span className="future-line is-sub">{subtitle}</span>}
    </span>
  );
}

function fitStep(element: HTMLElement, text: string) {
  element.classList.remove('is-step');
  if (element.scrollWidth > element.clientWidth) element.classList.add('is-step');
  if (element.scrollWidth > element.clientWidth) element.title = text;
  else element.removeAttribute('title');
}

function titleIfCut(element: HTMLElement, whole: string) {
  const cut = [...element.children].some((line) => line.scrollWidth > line.clientWidth);
  if (cut) element.title = whole;
  else element.removeAttribute('title');
}

/** Runs [step] on mount, on a size change and once the fonts load, again when [text] changes. */
function useMeasure(
  ref: RefObject<HTMLElement | null>,
  text: string,
  step: (element: HTMLElement, text: string) => void,
) {
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const run = () => step(element, text);
    run();
    // A font that arrives after this measure changes the width but not the box: measure again.
    let live = true;
    const fonts = typeof document.fonts === 'object' ? document.fonts : null;
    fonts?.ready.then(() => {
      if (live) run();
    });
    fonts?.addEventListener('loadingdone', run);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(run) : null;
    observer?.observe(element);
    return () => {
      live = false;
      fonts?.removeEventListener('loadingdone', run);
      observer?.disconnect();
    };
  }, [ref, text, step]);
}

/**
 * The title row: the h1, then the intro behind a "?", a toggletip (direction.md 52.8,
 * useToggletip): only a press opens and closes it (user 2026-12-23); Esc and a press anywhere but
 * the "?" and the bubble close it. The bubble is in the DOM only while open.
 */
function FutureTitle({ children }: { children: ReactNode }) {
  const { open, toggle, button, id } = useToggletip();

  return (
    <div className="future-title">
      {children}
      <HelpButton
        kind="page"
        ref={button}
        label="미래시 도움말"
        expanded={open}
        aria-controls={id}
        onClick={toggle}
      />
      {open && (
        <div id={id} role="note" className="future-help">
          {INTRO.map((sentence) => {
            const [before, after] = sentence.split(INTRO_KEEP);
            return (
              <p key={sentence}>
                {after === undefined ? (
                  sentence
                ) : (
                  <>
                    {before}
                    <span className="future-intro-keep">{INTRO_KEEP}</span>
                    {after}
                  </>
                )}
              </p>
            );
          })}
        </div>
      )}
    </div>
  );
}
