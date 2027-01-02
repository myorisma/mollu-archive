import { type CSSProperties, useLayoutEffect, useRef, useState } from 'react';
import type { ForecastItem } from '../api';
import { barLabel, kindTone, markLabel, shortName, timeline } from '../forecast';

// The 미래시's second view of the list (direction.md 43.5 item 5): one horizontal 8-week timeline at
// every width, between the intro and the list. A wide screen gets wider weeks, not more of them.

type Props = { items: ForecastItem[]; now: Date };

/**
 * "8주 일정" with its span on the right, in a --paper box: six lanes (이벤트, 모집 (리콜렉트·앙코르 only), 메인 스토리, 총력전·대결전, 종합전술시험, 제약해제결전; names in a sticky column),
 * the weeks as columns headed by their Monday (the month at a month's first week), the bars with
 * the item's name (and its kind and dates for a screen reader; one that began before the span is
 * drawn from the first day with a "‹"; each label stays right of the lane names while it scrolls).
 * A main story is a mark on its release day, its whole name beside it where there is room (measured
 * after each draw and resize). Under about 49rem of box it scrolls sideways inside itself; it starts
 * at this week.
 */
export function FutureTimeline({ items, now }: Props) {
  const lanesRef = useRef<HTMLDivElement>(null);
  // Each mark's drawn width with its whole name, as a share of the 8 weeks, by its read-aloud text.
  const [spans, setSpans] = useState<Record<string, number>>({});
  const { weeks, span, lanes } = timeline(items, now, (item) => spans[markLabel(item)] ?? 0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: new items draw new marks to measure
  useLayoutEffect(() => {
    const box = lanesRef.current;
    const track = box?.querySelector<HTMLElement>('.future-track');
    if (!box || !track) return;
    const measure = () => {
      const width = track.clientWidth;
      if (!width) return;
      const next: Record<string, number> = {};
      for (const mark of box.querySelectorAll<HTMLElement>('.future-mark')) {
        const name = mark.querySelector<HTMLElement>('.future-mark-label');
        const edges = mark.offsetWidth - mark.clientWidth + 8; // the tick and the 4px paddings
        next[mark.dataset.mark ?? ''] = Math.max(24, (name?.scrollWidth ?? 0) + edges) / width;
      }
      setSpans((before) =>
        Object.keys(next).length === Object.keys(before).length &&
        Object.entries(next).every(
          ([key, value]) => Math.abs((before[key] ?? -1) - value) * width < 0.5,
        )
          ? before
          : next,
      );
    };
    measure();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(track);
    document.fonts?.ready.then(measure);
    return () => observer?.disconnect();
  }, [items]);
  return (
    <div className="future-timeline">
      <div className="future-tl-head">
        <h2 id="future-timeline" className="future-tl-title">
          8주 일정
        </h2>
        <span className="future-tl-span">{span}</span>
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
          <div className="future-lanes" ref={lanesRef}>
            {lanes.map((lane) => (
              <div
                key={lane.key}
                className="future-lane"
                style={{ '--rows': lane.rows } as unknown as CSSProperties}
              >
                <span className="future-lane-name">{lane.label}</span>
                <div className="future-track">
                  {lane.bars.map((each, index) => (
                    <span
                      // biome-ignore lint/suspicious/noArrayIndexKey: the bars never move while the screen is open
                      key={index}
                      className={`future-bar k-${kindTone(each.item.kind)}${each.item.state === 'forecast' ? ' is-forecast' : ''}${each.before ? ' is-before' : ''}${each.after ? ' is-after' : ''}${each.open ? ' is-open' : ''}`}
                      style={
                        {
                          left: `${each.from * 100}%`,
                          // A permanent event stops 4px before the next bar of its sub-row (43.6).
                          width:
                            each.open && each.to < 1
                              ? `calc(${(each.to - each.from) * 100}% - 4px)`
                              : `${(each.to - each.from) * 100}%`,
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
                  {lane.marks.map((each) => (
                    <span
                      key={markLabel(each.item)}
                      data-mark={markLabel(each.item)}
                      className={`future-mark k-other${each.flip ? ' is-flip' : ''}${each.item.state === 'forecast' ? ' is-forecast' : ''}`}
                      style={
                        {
                          [each.flip ? 'right' : 'left']:
                            `${(each.flip ? 1 - each.at : each.at) * 100}%`,
                          maxWidth: `${each.room * 100}%`,
                          '--row': each.row,
                        } as unknown as CSSProperties
                      }
                    >
                      <span className="future-mark-label" aria-hidden="true">
                        {shortName(each.item)}
                      </span>
                      <span className="visually-hidden">{markLabel(each.item)}</span>
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
