import type { CSSProperties } from 'react';
import type { ForecastItem } from '../api';
import { type Bar, barLabel, kindTone, shortName, timeline } from '../forecast';

// The 미래시's second view of the list (direction.md 43.2, 43.3): on a wide page a sticky right
// panel (a vertical 12-week timeline), on a narrow one a band above the list (the 12 weeks laid
// sideways). The page's container query shows one of them; the other is display: none, so it is
// neither read nor a Tab stop.

type Props = { items: ForecastItem[]; now: Date };

/**
 * 43.2: "12주 한눈에", the right column of a wide page. The "지금과 다음" cards went with 43.5 item 1
 * (the next assaults are badged in their rows); the next PR puts one 8-week timeline above the list.
 * The bars carry no text; the list says it all, so it is not read.
 */
export function FuturePanel({ items, now }: Props) {
  return (
    <div className="future-panel" aria-hidden="true">
      <div className="future-vtl">
        <h2 className="future-panel-title">12주 한눈에</h2>
        <Weeks items={items} now={now} vertical />
      </div>
    </div>
  );
}

/** 43.3: the 12 weeks above the list on a narrow page; the head line went with 43.5 item 1. */
export function FutureBand({ items, now }: Props) {
  return (
    <div className="future-band">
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
function Weeks({ items, now, vertical = false }: Props & { vertical?: boolean }) {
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
