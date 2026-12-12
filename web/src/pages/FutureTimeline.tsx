import type { CSSProperties } from 'react';
import { Link } from 'react-router';
import type { ForecastItem } from '../api';
import {
  type Bar,
  barLabel,
  daysLeft,
  dDay,
  kindTone,
  nextOf,
  shortName,
  tacticQuery,
  timeline,
} from '../forecast';
import { KIND_LABELS } from '../labels';

// The 미래시's second view of the list (direction.md 43.2, 43.3): on a wide page a sticky right
// panel ("지금과 다음" and a vertical 12-week timeline), on a narrow one an open band above the
// list (the next assaults in one line and the 12 weeks laid sideways). The page's container query
// shows one of them; the other is display: none, so it is neither read nor a Tab stop.

type Props = { items: ForecastItem[]; now: Date; counts: Map<string, number> };

/** D-N to the start; a late forecast is past its day, so it says so instead (AI pick). */
function untilStart(item: ForecastItem, now: Date): string {
  return item.late ? '늦어지는 중' : dDay(item.startsAt as string, now);
}

/** The next Total and Grand Assault (43.2, 43.3). */
function nextAssaults(items: ForecastItem[]): ForecastItem[] {
  return [nextOf(items, 'total_assault'), nextOf(items, 'grand_assault')].filter(
    (item): item is ForecastItem => item !== undefined,
  );
}

/** "택틱 N개 ›" to the boss's tactics; nothing until the count is known. */
function TacticCount({ item, counts }: { item: ForecastItem; counts: Map<string, number> }) {
  const key = tacticQuery(item);
  const count = key === null ? undefined : counts.get(key);
  if (key === null || count === undefined) return null;
  return (
    <Link className="future-link" to={`/tactics?${key}`}>
      택틱 {count}개
    </Link>
  );
}

/** 43.2: "지금과 다음" and "12주 한눈에", the right column of a wide page. */
export function FuturePanel({ items, now, counts }: Props) {
  const cards = [...items.filter((item) => item.group === 'ongoing'), ...nextAssaults(items)];
  return (
    // It scrolls inside itself where the window is short, so it is a keyboard stop (axe scrollable-region-focusable).
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must take the focus
    <aside className="future-panel" aria-labelledby="future-now" tabIndex={0}>
      <h2 id="future-now" className="future-panel-title">
        지금과 다음
      </h2>
      <ul className="future-next">
        {cards.map((item) => (
          <li
            key={`${item.kind}-${item.startsAt}-${shortName(item)}`}
            className={`k-${kindTone(item.kind)}`}
          >
            <span className="future-k">{KIND_LABELS[item.kind]}</span>
            <b>{shortName(item)}</b>
            <span className={item.group === 'ongoing' ? 'future-when is-now' : 'future-when'}>
              {item.group === 'ongoing'
                ? item.endsAt && daysLeft(item.endsAt, now)
                : untilStart(item, now)}
            </span>
            <TacticCount item={item} counts={counts} />
          </li>
        ))}
      </ul>
      {/* The bars carry no text; the list says it all, so the timeline is not read (43.2). */}
      <div className="future-vtl" aria-hidden="true">
        <h2 className="future-panel-title">12주 한눈에</h2>
        <Weeks items={items} now={now} vertical />
      </div>
    </aside>
  );
}

/** 43.3: the band above the list on a narrow page, open. */
export function FutureBand({ items, now, counts }: Props) {
  return (
    <div className="future-band">
      <p className="future-band-head">
        {nextAssaults(items).map((item) => (
          <span key={item.kind}>
            다음 {KIND_LABELS[item.kind]} <b>{untilStart(item, now)}</b> {shortName(item)}{' '}
            <TacticCount item={item} counts={counts} />
          </span>
        ))}
      </p>
      {/* It scrolls sideways on a phone, so it is a keyboard stop (axe scrollable-region-focusable). */}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must take the focus */}
      <section className="future-htl" aria-label="12주 일정" tabIndex={0}>
        <Weeks items={items} now={now} />
      </section>
    </div>
  );
}

/**
 * The 12 weeks: four lanes, the month at the first week of each month, a 2px --focus line at
 * today. Upright in the panel (weeks as rows, bars without text); sideways in the band (weeks as
 * columns, bars with the item's name, lane names that stay put while it scrolls).
 */
function Weeks({ items, now, vertical = false }: Omit<Props, 'counts'> & { vertical?: boolean }) {
  const { weeks, today, lanes } = timeline(items, now);
  const at = (from: number, to: number) =>
    vertical
      ? { top: `${from * 100}%`, height: `${(to - from) * 100}%` }
      : { left: `${from * 100}%`, width: `${(to - from) * 100}%` };
  // Upright, a lane is a quarter of the width, shared by its sub-rows (--cols); [lane] says which.
  const bar = (each: Bar, index: number, lane = 0, cols = 1) => (
    <span
      key={`${lane}-${index}`}
      className={`future-bar k-${kindTone(each.item.kind)}${each.item.state === 'forecast' ? ' is-forecast' : ''}`}
      style={
        {
          ...at(each.from, each.to),
          '--row': each.row,
          ...(vertical
            ? { '--cols': cols, left: `calc(${lane * 25}% + ${each.row} * 25% / ${cols})` }
            : {}),
        } as unknown as CSSProperties
      }
    >
      {vertical ? null : (
        <>
          {shortName(each.item)}
          <span className="visually-hidden"> ({barLabel(each.item)})</span>
        </>
      )}
    </span>
  );
  return (
    <div className={vertical ? 'future-weeks is-vertical' : 'future-weeks'}>
      <div className="future-week-heads" aria-hidden="true">
        {weeks.map((week, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the twelve weeks never move
          <span key={index}>{week.month}</span>
        ))}
      </div>
      {vertical ? (
        <>
          <div className="future-lane-heads">
            {lanes.map((lane) => (
              <span key={lane.tone}>{lane.label}</span>
            ))}
          </div>
          <div className="future-track">
            {lanes.flatMap((lane, which) =>
              lane.bars.map((each, index) => bar(each, index, which, lane.rows)),
            )}
            <span className="future-today" style={{ top: `${today * 100}%` }} />
          </div>
        </>
      ) : (
        <div className="future-lanes">
          {lanes.map((lane) => (
            <div
              key={lane.tone}
              className="future-lane"
              style={{ '--rows': lane.rows } as unknown as CSSProperties}
            >
              <span className="future-lane-name">{lane.label}</span>
              <div className="future-track">{lane.bars.map((each, index) => bar(each, index))}</div>
            </div>
          ))}
          <span
            className="future-today"
            aria-hidden="true"
            style={{ left: `calc(3.5rem + (100% - 3.5rem) * ${today})` }}
          />
        </div>
      )}
    </div>
  );
}
