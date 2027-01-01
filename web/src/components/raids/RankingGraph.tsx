import { type KeyboardEvent, type PointerEvent, useId, useRef, useState } from 'react';
import type { RankingSeason } from '../../api';
import { DIFFICULTY_GAME_WORDS } from '../../labels';
import {
  axisFor,
  bandAt,
  bands,
  type Curve,
  canZoomIn,
  clampRange,
  lineThrough,
  manText,
  niceStep,
  numberText,
  type Pointer,
  pointerAt,
  type Range,
  rankTick,
  scoresIn,
  stepPointer,
  wholeRange,
  zoomIn,
} from '../../rankingCurve';
import { useGameButton } from '../GameButton';
import { TogglePlate } from '../TogglePlate';
import { PickHint, RANK_VIEWS, textWidth, useWidth } from './RankingDistribution';

/** A drag starts after this many pixels sideways (and more sideways than up or down). */
const DRAG_START = 6;
const RIGHT = 8;
const TOP = 30;
const BOTTOM = 26;
/** The round ranks on the scale after the cut and the last rank, by priority (88.13 "전체"). */
const RANK_MARKS = [100_000, 200_000, 50_000, 150_000, 250_000];

/** Sideways past [DRAG_START], and more sideways than up or down. */
const isDrag = (start: { x: number; y: number }, px: number, py: number) => {
  const [dx, dy] = [Math.abs(px - start.x), Math.abs(py - start.y)];
  return dx > DRAG_START && dx >= dy;
};

/** [hidden]: room kept for a word drawn elsewhere (「↑ 점수」), not drawn as a mark. */
type Mark = {
  x: number;
  text: string;
  anchor: 'start' | 'middle' | 'end';
  cut?: boolean;
  hidden?: boolean;
};

/**
 * Where a difficulty name stands over [under], the ranks below the whole word (88.13 "전체"):
 * 7px over the line's highest point there, clear of the rank scale's row under [top]; without that
 * room, inside the fill, 16px under the line's lowest point there and 4px over the foot [floor];
 * else nowhere (null). [inside] names get a halo, as the fill may be dark under them.
 */
export function nameBaseline(
  curve: Curve,
  under: Range,
  y: (score: number) => number,
  top: number,
  floor: number,
): { y: number; inside: boolean } | null {
  const { lo, hi } = scoresIn(curve, under);
  const over = y(hi) - 7;
  if (over >= top + 16) return { y: over, inside: false };
  const inside = y(lo) + 16;
  return inside <= floor - 4 ? { y: inside, inside: true } : null;
}

/**
 * 전체 of 일본 서버 순위 (direction.md 88.13 "전체"): the rank curve, rank across from 1위 to the last,
 * score up from 0, through the stored points; the 1위 side of the cut on the platinum ground. Reading
 * and zoom go by rank (plan 7): hover, a tap and the arrows take the nearest stored point into the
 * value line; a sideways drag or 「+」 zooms into ranks, 「−」 goes back a step. Without a cut there is
 * no switch, ground or cut line. Keyed by season by the caller, so a new season leaves the zoom.
 */
export function RankingGraph({
  season,
  curve,
  name,
  onPlatinum,
}: {
  season: RankingSeason;
  curve: Curve;
  name: string;
  /** Given, the switch shows and its 플래티넘 구간 calls this. */
  onPlatinum?: () => void;
}) {
  const [zoom, setZoom] = useState<Range | null>(null);
  // The ranges before each zoom, so 「−」 goes back one step at a time, a drag being one too.
  const [back, setBack] = useState<(Range | null)[]>([]);
  const [pointer, setPointer] = useState<(Pointer & { hover: boolean }) | null>(null);
  const [band, setBand] = useState<Range | null>(null);
  const drag = useRef<{ id: number; x: number; y: number; rank: number; on: boolean } | null>(null);
  const [plotBox, setPlotBox] = useState<HTMLDivElement | null>(null);
  const width = useWidth(plotBox);
  const id = `rank-${useId().replace(/[^\w-]/g, '')}`;
  const minus = useGameButton('sub', { small: true, className: 'rank-zoom-button' });
  const plus = useGameButton('sub', { small: true, className: 'rank-zoom-button' });

  const narrow = width < 560;
  const height = narrow ? 260 : 300;
  const base = wholeRange(curve);
  const range = zoom ?? base;
  const top = curve[0]?.[1] ?? 0;
  // Whole: from 0, lines every 1,000만 (2,000만 when narrow); zoomed: fitted to the shown part.
  const step = narrow ? 20_000_000 : 10_000_000;
  const axis = zoom
    ? axisFor(curve, range, season.platinumRank, false)
    : {
        lo: 0,
        hi: top * 1.06,
        ticks: Array.from({ length: Math.floor(top / step) + 1 }, (_, at) => at * step),
      };
  const tickText = (tick: number) => (tick === 0 ? '0' : manText(tick));
  // Room for the widest score label (「10,000만」 over 1억) and 「↑ 점수」, with some to spare for
  // the font's real widths.
  const left =
    Math.ceil(
      Math.max(textWidth('↑ 점수'), ...axis.ticks.map((tick) => textWidth(tickText(tick)))) * 1.1,
    ) + 10;
  const plot = {
    x: left,
    y: TOP,
    w: Math.max(0, width - left - RIGHT),
    h: height - TOP - BOTTOM,
  };
  const floor = plot.y + plot.h;
  const span = Math.max(1, range.to - range.from);
  const x = (rank: number) => plot.x + ((rank - range.from) / span) * plot.w;
  const y = (score: number) => floor - ((score - axis.lo) / (axis.hi - axis.lo)) * plot.h;
  const rankAtX = (px: number) =>
    Math.round(
      Math.min(range.to, Math.max(range.from, range.from + ((px - plot.x) / plot.w) * span)),
    );

  const shown = pointer && pointer.rank >= range.from && pointer.rank <= range.to ? pointer : null;
  const zoomTo = (next: Range | null, nextBack: (Range | null)[]) => {
    setZoom(next);
    setBack(nextBack);
    setPointer((now) => {
      if (!now || !next || now.rank < next.from || now.rank > next.to) return null;
      // A rounded point may have a stored one in the new view.
      return now.exact ? now : { ...pointerAt(curve, now.rank, next), hover: now.hover };
    });
  };

  const c = (value: number) => value.toFixed(1);
  const line = lineThrough(curve, range)
    .map((point, at) => `${at === 0 ? 'M' : 'L'}${c(x(point[0]))} ${c(y(point[1]))}`)
    .join('');
  const firstX = c(x(Math.max(range.from, curve[0]?.[0] ?? 1)));
  const area = `${line}L${c(x(range.to))} ${floor}L${firstX} ${floor}Z`;

  const hasCut = season.cut != null;
  const cutRank = season.platinumRank;
  const cutX = hasCut && cutRank >= range.from && cutRank <= range.to ? x(cutRank) : null;
  // The 1위 side of the cut: all of a zoom above it, none of one below it.
  const ground = !hasCut
    ? null
    : cutX !== null
      ? cutX
      : range.to < cutRank
        ? plot.x + plot.w
        : null;

  // The rank scale: the cut, the last rank, then the round ranks where they stand 12px clear of
  // each other and of 「↑ 점수」 on the same row.
  const marks: Mark[] = [{ x: plot.x - 6, text: '↑ 점수', anchor: 'end', hidden: true }];
  // The cut's words go first and may stand near 「↑ 점수」: only the marks drawn keep them out.
  const fits = (left: number, w: number, cut = false) =>
    left >= 0 &&
    left + w <= width &&
    !marks.some((mark) => {
      if (cut && mark.hidden) return false;
      const mw = textWidth(mark.text);
      const ml =
        mark.anchor === 'start' ? mark.x : mark.anchor === 'end' ? mark.x - mw : mark.x - mw / 2;
      return left < ml + mw + 12 && ml < left + w + 12;
    });
  const mark = (each: Mark) => {
    const w = textWidth(each.text);
    const l =
      each.anchor === 'start' ? each.x : each.anchor === 'end' ? each.x - w : each.x - w / 2;
    if (!fits(l, w, each.cut)) return false;
    marks.push(each);
    return true;
  };
  if (cutX !== null) {
    const text = narrow ? `${numberText(cutRank)}위` : `플래티넘 컷 ${numberText(cutRank)}위`;
    // Right of its line, or ending at it near the right end of a zoom.
    if (!mark({ x: cutX + 3, text, anchor: 'start', cut: true }))
      mark({ x: cutX - 3, text, anchor: 'end', cut: true });
  }
  mark({ x: plot.x + plot.w, text: rankTick(range.to), anchor: 'end' });
  const rounds = zoom
    ? (() => {
        const each = niceStep(span, Math.max(2, Math.floor(plot.w / 110)));
        const out: number[] = [];
        for (let rank = Math.ceil(range.from / each) * each; rank < range.to; rank += each)
          if (rank > range.from) out.push(rank);
        return out;
      })()
    : RANK_MARKS;
  for (const rank of rounds)
    if (rank > range.from && rank < range.to && rank !== cutRank)
      mark({ x: x(rank), text: rankTick(rank), anchor: 'middle' });

  // 총력전's names on their own step, where the word fits with 4px each side, clear of the cut.
  const names = (season.content === 'total_assault' ? bands(season) : []).flatMap((each) => {
    const from = Math.max(range.from, each.from);
    const to = Math.min(range.to, each.to);
    if (from >= to) return [];
    const [a, b] = [x(from), x(to)];
    const sides: [number, number][] =
      cutX !== null && a < cutX && b > cutX
        ? [
            [a, cutX],
            [cutX, b],
          ]
        : [[a, b]];
    const side = sides.sort((p, q) => q[1] - q[0] - (p[1] - p[0]))[0] as [number, number];
    const word = DIFFICULTY_GAME_WORDS[each.difficulty];
    if (side[1] - side[0] < textWidth(word) + 8) return [];
    const center = (side[0] + side[1]) / 2;
    const half = textWidth(word) / 2;
    const under = { from: rankAtX(center - half), to: rankAtX(center + half) };
    const baseline = nameBaseline(curve, under, y, plot.y, floor);
    return baseline === null ? [] : [{ word, x: center, ...baseline }];
  });

  const svgPoint = (event: PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { px: event.clientX - rect.left, py: event.clientY - rect.top };
  };
  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    // A second finger does not restart the drag.
    if (drag.current) return;
    const { px, py } = svgPoint(event);
    drag.current = { id: event.pointerId, x: px, y: py, rank: rankAtX(px), on: false };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const { px, py } = svgPoint(event);
    const now = drag.current;
    if (now) {
      if (event.pointerId !== now.id) return;
      if (!now.on && isDrag(now, px, py)) now.on = true;
      if (now.on) {
        const rank = rankAtX(px);
        setBand({ from: Math.min(now.rank, rank), to: Math.max(now.rank, rank) });
      }
      return;
    }
    if (event.pointerType === 'mouse')
      setPointer({ ...pointerAt(curve, rankAtX(px), range), hover: true });
  };
  const onPointerUp = (event: PointerEvent<SVGSVGElement>) => {
    const now = drag.current;
    if (!now || event.pointerId !== now.id) return;
    drag.current = null;
    setBand(null);
    // From the start and the release point: a quick flick may end before its last move is drawn.
    const { px, py } = svgPoint(event);
    if (now.on || isDrag(now, px, py)) {
      const picked = clampRange(now.rank, rankAtX(px), base);
      // A pick over the whole view, or over the shown range again, is no zoom.
      if (
        (picked.from > base.from || picked.to < base.to) &&
        (picked.from !== range.from || picked.to !== range.to)
      )
        zoomTo(picked, [...back, zoom]);
      return;
    }
    setPointer({ ...pointerAt(curve, rankAtX(px), range), hover: event.pointerType === 'mouse' });
  };
  const onPointerCancel = (event: PointerEvent<SVGSVGElement>) => {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    setBand(null);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Alt+← and → are the browser's back and forward.
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Escape') {
      if (pointer) event.preventDefault();
      setPointer(null);
      return;
    }
    const from =
      shown ?? pointerAt(curve, event.key === 'ArrowLeft' ? range.to : range.from, range);
    let next: Pointer | null = null;
    if (event.key === 'ArrowRight') next = shown ? stepPointer(curve, from, 1, range) : from;
    else if (event.key === 'ArrowLeft') next = shown ? stepPointer(curve, from, -1, range) : from;
    else if (event.key === 'Home') next = pointerAt(curve, range.from, range);
    else if (event.key === 'End') next = pointerAt(curve, range.to, range);
    if (!next) return;
    event.preventDefault();
    setPointer({ ...next, hover: false });
  };

  const difficulty =
    shown && season.content === 'total_assault' ? bandAt(season, shown.rank) : null;
  const split = ground ?? plot.x;

  return (
    <>
      <div className="rank-controls">
        {hasCut && onPlatinum && (
          <TogglePlate
            role="group"
            aria-label="그래프 범위"
            parts={RANK_VIEWS}
            isOn={(value) => value === 'whole'}
            onPress={(value) => value === 'platinum' && onPlatinum()}
          />
        )}
        <span className="rank-zoom">
          {zoom && (
            <span className="rank-zoom-range">
              {numberText(zoom.from)} ~ {numberText(zoom.to)}위
            </span>
          )}
          <span className="rank-zoom-in">
            <button
              type="button"
              {...minus}
              aria-label="축소"
              aria-disabled={zoom ? undefined : 'true'}
              onClick={() => zoom && zoomTo(back.at(-1) ?? null, back.slice(0, -1))}
            >
              −
            </button>
            <button
              type="button"
              {...plus}
              aria-label="확대"
              aria-disabled={canZoomIn(range) ? undefined : 'true'}
              onClick={() =>
                canZoomIn(range) &&
                zoomTo(zoomIn(range, shown?.rank ?? (range.from + range.to) / 2, base), [
                  ...back,
                  zoom,
                ])
              }
            >
              +
            </button>
          </span>
        </span>
      </div>
      <div className="rank-read">
        {shown ? (
          // Read by the live line below.
          <span className="rank-read-box" aria-hidden="true">
            <b>{numberText(shown.rank)}위</b>
            <span>
              {manText(shown.score)} 점{difficulty && ` · ${DIFFICULTY_GAME_WORDS[difficulty]}`}
            </span>
          </span>
        ) : (
          <PickHint width={width} />
        )}
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: the plot is one focusable group (88.13). */}
      <div
        ref={setPlotBox}
        className="rank-plot rank-dist"
        role="group"
        aria-label={name}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the one tab stop of the arrows (88.13).
        tabIndex={0}
        onKeyDown={onKeyDown}
      >
        {plot.w > 0 && (
          <svg
            aria-hidden="true"
            width={width}
            height={height}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
            onPointerLeave={() => setPointer((now) => (now?.hover && !drag.current ? null : now))}
          >
            <defs>
              <clipPath id={`${id}-plot`}>
                <rect x={plot.x} y={plot.y} width={plot.w} height={plot.h} />
              </clipPath>
              <clipPath id={`${id}-plat`}>
                <rect x={plot.x} y={plot.y} width={Math.max(0, split - plot.x)} height={plot.h} />
              </clipPath>
            </defs>
            {ground !== null && (
              <rect
                className="rank-ground"
                x={plot.x}
                y={plot.y}
                width={Math.max(0, ground - plot.x)}
                height={plot.h}
              />
            )}
            {axis.ticks.map((tick) => (
              <g key={tick}>
                <line
                  className="rank-scale"
                  x1={plot.x}
                  x2={plot.x + plot.w}
                  y1={y(tick)}
                  y2={y(tick)}
                />
                <text className="rank-label" x={plot.x - 6} y={y(tick) + 4} textAnchor="end">
                  {tickText(tick)}
                </text>
              </g>
            ))}
            <g clipPath={`url(#${id}-plot)`}>
              <path className="rank-area is-rest" d={area} />
              <path className="rank-area is-plat" d={area} clipPath={`url(#${id}-plat)`} />
            </g>
            {names.map((each) => (
              <text
                key={each.word}
                className={each.inside ? 'rank-label is-cut is-inside' : 'rank-label is-cut'}
                x={each.x}
                y={each.y}
                textAnchor="middle"
                lang="en"
              >
                {each.word}
              </text>
            ))}
            <line className="rank-scale" x1={plot.x} x2={plot.x + plot.w} y1={plot.y} y2={plot.y} />
            {marks
              .filter((each) => !each.hidden)
              .map((each) => {
                const at =
                  each.cut && cutX !== null
                    ? cutX
                    : each.anchor === 'end'
                      ? plot.x + plot.w
                      : each.x;
                return (
                  <g key={each.text}>
                    <line
                      className={each.cut ? 'rank-mark is-cut' : 'rank-mark'}
                      x1={at}
                      x2={at}
                      y1={plot.y - 6}
                      y2={plot.y}
                    />
                    <text
                      className={each.cut ? 'rank-label is-cut' : 'rank-label'}
                      x={each.x}
                      y={plot.y - 10}
                      textAnchor={each.anchor}
                    >
                      {each.text}
                    </text>
                  </g>
                );
              })}
            <text className="rank-label is-cut" x={plot.x - 6} y={plot.y - 10} textAnchor="end">
              ↑ 점수
            </text>
            <line className="rank-axis" x1={plot.x} x2={plot.x + plot.w} y1={floor} y2={floor} />
            <text className="rank-label" x={plot.x} y={floor + 18}>
              {rankTick(range.from)}
            </text>
            <text className="rank-label is-cut" x={plot.x + plot.w} y={floor + 18} textAnchor="end">
              순위 →
            </text>
            {cutX !== null && (
              <line className="rank-cut-dash" x1={cutX} x2={cutX} y1={plot.y} y2={floor} />
            )}
            {band && (
              <rect
                className="rank-pick-band"
                x={x(band.from)}
                y={plot.y}
                width={Math.max(1, x(band.to) - x(band.from))}
                height={plot.h}
              />
            )}
            {shown && !band && (
              <g className="rank-pick-at">
                <line
                  x1={x(shown.rank)}
                  x2={x(shown.rank)}
                  y1={Math.min(floor, y(shown.score))}
                  y2={floor}
                />
                <circle cx={x(shown.rank)} cy={Math.min(floor, y(shown.score))} r={5} />
              </g>
            )}
          </svg>
        )}
      </div>
      <p className="visually-hidden" aria-live="polite">
        {shown && `${manText(shown.score)} 점은 ${numberText(shown.rank)}위예요.`}
      </p>
    </>
  );
}
