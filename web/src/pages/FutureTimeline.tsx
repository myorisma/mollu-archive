import type { CSSProperties } from 'react';
import type { ForecastItem } from '../api';
import { barLabel, kindTone, shortName, timeline } from '../forecast';

// The 미래시's second view of the list (direction.md 43.5 item 5): one horizontal 8-week timeline at
// every width, between the intro and the list. A wide screen gets wider weeks, not more of them.

type Props = { items: ForecastItem[]; now: Date };

/**
 * "8주 일정" with its span on the right, in a --paper box: four lanes (names in a sticky column),
 * the weeks as columns headed by their Monday (the month at a month's first week), the bars with
 * the item's name (and its kind and dates for a screen reader; one that began before the span is
 * drawn from the first day with a "‹"; each label stays right of the lane names while it scrolls),
 * a 2px --focus line at today. Under about 48.5rem of box it
 * scrolls sideways inside itself; it starts at this week, so at today.
 */
export function FutureTimeline({ items, now }: Props) {
  const { weeks, span, today, lanes } = timeline(items, now);
  return (
    <div className="future-timeline">
      <div className="future-tl-head">
        <h2 id="future-timeline" className="future-tl-title">
          8주 일정
        </h2>
        <span className="future-tl-span">
          {span.from} ~ {span.to}
        </span>
      </div>
      {/* It scrolls sideways on a narrow screen, so it is a keyboard stop (axe scrollable-region-focusable). */}
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region must take the focus */}
      <section className="future-htl" aria-labelledby="future-timeline" tabIndex={0}>
        <div className="future-weeks">
          <div className="future-week-heads" aria-hidden="true">
            {weeks.map((week) => (
              <span key={week.monday}>
                {week.month && <b>{week.month}</b>}
                {week.monday}
              </span>
            ))}
          </div>
          <div className="future-lanes">
            {lanes.map((lane) => (
              <div
                key={lane.tone}
                className="future-lane"
                style={{ '--rows': lane.rows } as unknown as CSSProperties}
              >
                <span className="future-lane-name">{lane.label}</span>
                <div className="future-track">
                  {lane.bars.map((each, index) => (
                    <span
                      // biome-ignore lint/suspicious/noArrayIndexKey: the bars never move while the screen is open
                      key={index}
                      className={`future-bar k-${kindTone(each.item.kind)}${each.item.state === 'forecast' ? ' is-forecast' : ''}${each.before ? ' is-before' : ''}${each.after ? ' is-after' : ''}`}
                      style={
                        {
                          left: `${each.from * 100}%`,
                          width: `${(each.to - each.from) * 100}%`,
                          '--row': each.row,
                        } as unknown as CSSProperties
                      }
                    >
                      <span className="future-bar-label">
                        {each.before && <span aria-hidden="true">‹ </span>}
                        {shortName(each.item)}
                      </span>
                      <span className="visually-hidden"> ({barLabel(each.item)})</span>
                    </span>
                  ))}
                </div>
              </div>
            ))}
            <span
              className="future-today"
              aria-hidden="true"
              style={{ left: `calc(4.5rem + (100% - 4.5rem) * ${today})` }}
            />
          </div>
        </div>
      </section>
    </div>
  );
}
