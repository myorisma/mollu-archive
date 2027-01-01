import {
  type KeyboardEvent,
  type PointerEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { RankingSeason } from '../../api';
import { DIFFICULTY_GAME_WORDS, DIFFICULTY_LABELS } from '../../labels';
import {
  axisFor,
  type Box,
  bandAt,
  bands,
  type Curve,
  canZoomIn,
  clampRange,
  lineThrough,
  manText,
  numberText,
  overlaps,
  type Pointer,
  placeBox,
  platinumAxis,
  platinumRange,
  pointerAt,
  pointerScoreText,
  type Range,
  rankTick,
  rankTicks,
  stepPointer,
  wholeRange,
  zoomIn,
  zoomOut,
} from '../../rankingCurve';
import { TogglePlate } from '../TogglePlate';

type RankView = 'platinum' | 'whole';

const VIEWS = [
  { value: 'platinum' as const, label: '플래티넘 구간' },
  { value: 'whole' as const, label: '전체' },
];

/** Room around the plot: the score ticks at the left, the band words above, the rank ticks below. */
const MARGIN = { left: 64, right: 12, top: 26, bottom: 28 };
const HEIGHT: Record<RankView, number> = { platinum: 230, whole: 250 };
/** A drag starts after this many pixels sideways (and more sideways than up or down). */
const DRAG_START = 6;
/** The value box's dot radius. */
const DOT = 5;

/** About how wide a 12px Bold word or a 14px line is, to place words and the value box. */
const wordWidth = (text: string, size: number) =>
  [...text].reduce((sum, char) => sum + (/[가-힣]/.test(char) ? size : size * 0.6), 0);

/** Sideways past [DRAG_START], and more sideways than up or down. */
const isDrag = (start: { x: number; y: number }, px: number, py: number) => {
  const [dx, dy] = [Math.abs(px - start.x), Math.abs(py - start.y)];
  return dx > DRAG_START && dx >= dy;
};

const rangeText = (range: Range) => `${numberText(range.from)}~${numberText(range.to)}위`;

/**
 * The rank curve of 일본 서버 순위 (direction.md 88.13): the view switch with the zoom's buttons, the
 * plot (one tab stop) and the hint or zoom line. A sideways drag picks ranks to zoom into; hover, tap
 * and the arrows read a stored point. Without a cut only 전체 shows, with no tint, no dashed line and
 * no switch. Keyed by season by the caller, so a new season leaves the zoom.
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
  /** Given, this is 전체 alone and 플래티넘 구간 is the score curve: its segment calls this. */
  onPlatinum?: () => void;
}) {
  const hasCut = season.cut != null;
  const [view, setView] = useState<RankView>(hasCut && !onPlatinum ? 'platinum' : 'whole');
  const [zoom, setZoom] = useState<Range | null>(null);
  // The ranges each 「+」 left, so 「−」 goes back through them exactly: halving and doubling
  // rounded ranks drifts, and n 「−」 after n 「+」 could stop short of the whole view.
  const [back, setBack] = useState<(Range | null)[]>([]);
  const [pointer, setPointer] = useState<(Pointer & { hover: boolean }) | null>(null);
  const [band, setBand] = useState<Range | null>(null);
  const drag = useRef<{ id: number; x: number; y: number; rank: number; on: boolean } | null>(null);
  const [plotBox, setPlotBox] = useState<HTMLDivElement | null>(null);
  const width = useWidth(plotBox);
  const clip = `rank-clip-${useId().replace(/[^\w-]/g, '')}`;

  const base = view === 'platinum' ? platinumRange(season, curve) : wholeRange(curve);
  const range = zoom ?? base;
  const top = curve[0]?.[1];
  const axis =
    // 대결전 only (88.13): a 총력전 keeps the axis of its cut's band.
    season.content === 'grand_assault' &&
    view === 'platinum' &&
    !zoom &&
    season.cut != null &&
    top !== undefined
      ? platinumAxis(top, season.cut)
      : axisFor(curve, range, season.platinumRank, view === 'whole' && !zoom);
  const plot: Box = {
    x: MARGIN.left,
    y: MARGIN.top,
    w: Math.max(0, width - MARGIN.left - MARGIN.right),
    h: HEIGHT[view],
  };
  const span = Math.max(1, range.to - range.from);
  const x = (rank: number) => plot.x + ((rank - range.from) / span) * plot.w;
  const y = (score: number) => plot.y + plot.h - ((score - axis.lo) / (axis.hi - axis.lo)) * plot.h;
  const rankAtX = (px: number) =>
    Math.round(
      Math.min(range.to, Math.max(range.from, range.from + ((px - plot.x) / plot.w) * span)),
    );

  const shown = pointer && pointer.rank >= range.from && pointer.rank <= range.to ? pointer : null;
  const show = (next: Range | null, nextView = view, nextBack: (Range | null)[] = []) => {
    setView(nextView);
    setZoom(next);
    setBack(nextBack);
    setPointer((now) => {
      if (!now || !next || now.rank < next.from || now.rank > next.to) return null;
      // A rounded point may have a stored one in the new view.
      return now.exact ? now : { ...pointerAt(curve, now.rank, next), hover: now.hover };
    });
  };

  const line = lineThrough(curve, range).map((point) => [x(point[0]), y(point[1])] as const);
  const path = line
    .map(([px, py], at) => `${at === 0 ? 'M' : 'L'}${px.toFixed(1)} ${py.toFixed(1)}`)
    .join('');

  const cutRank = season.platinumRank;
  const cutShown = hasCut && cutRank >= range.from && cutRank <= range.to;
  const cutX = x(cutRank);
  const cutWords = ['플래티넘 컷', `${numberText(cutRank)}위, ${manText(season.cut ?? 0)}`];
  const cutWidth = Math.max(...cutWords.map((word) => wordWidth(word, 12)));
  const cutLeft = cutX + 6 + cutWidth > plot.x + plot.w;
  const cutLabel: Box = {
    x: cutLeft ? cutX - 6 - cutWidth : cutX + 6,
    y: plot.y + 2,
    w: cutWidth,
    h: 30,
  };
  const cutLine: Box = { x: cutX - 1, y: plot.y, w: 2, h: plot.h };

  const seasonBands = season.content === 'total_assault' ? bands(season) : [];
  const shownBands = seasonBands.filter((each) => each.to >= range.from && each.from <= range.to);

  const bandOf = (rank: number) => (seasonBands.length > 0 ? bandAt(season, rank) : null);
  const box = shown && !band && plot.w > 0 ? valueBox(shown, bandOf(shown.rank)) : null;
  const place = box?.place;
  // The box with no clear spot on the plot goes to the zoom row (88.13).
  const outside = box && !place ? box : null;
  function valueBox(at: Pointer, difficulty: ReturnType<typeof bandOf>) {
    // A score under the 플래티넘 구간 axis: the dot sits whole on the plot's bottom edge at its rank,
    // with no drop line; the box keeps the real rank and score (88.13).
    const under = y(at.score) > plot.y + plot.h;
    const point = [x(at.rank), under ? plot.y + plot.h - DOT : y(at.score)] as const;
    const blocks = cutShown ? [cutLine, cutLabel] : [];
    const lines = [`${numberText(at.rank)}위`, pointerScoreText(at)];
    const sized = (words: string[]) => ({
      w: Math.ceil(Math.max(...words.map((word) => wordWidth(word, 14)))) + 20,
      h: words.length * 18 + 12,
    });
    const full = difficulty ? [...lines, DIFFICULTY_GAME_WORDS[difficulty]] : lines;
    // Without room for three lines, the band line goes and the spots are tried again (88.13).
    for (const words of difficulty ? [full, lines] : [lines]) {
      const placed = placeBox(sized(words), point, plot, line, blocks);
      if (placed) return { place: placed, words, point, under };
    }
    const small = sized(lines);
    // Narrow: a spot that may touch the line but never the cut line or its labels (88.13), the
    // plot's lower right corner last.
    const lowerRight = {
      x: plot.x + plot.w - small.w - 4,
      y: plot.y + plot.h - small.h - 4,
      ...small,
    };
    const clearOfCut =
      placeBox(small, point, plot, [], blocks) ??
      (blocks.some((block) => overlaps(block, lowerRight)) ? null : lowerRight);
    // With no spot clear of the cut either (320), the box leaves the plot for the zoom row.
    return { place: clearOfCut, words: lines, point, under };
  }

  const svgPoint = (event: PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { px: event.clientX - rect.left, py: event.clientY - rect.top };
  };
  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    // A second finger does not restart the drag (pinch zoom is the page's).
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
    // From the start and the release point, not the band drawn last: a quick flick may end before
    // its last move is drawn.
    const { px, py } = svgPoint(event);
    if (now.on || isDrag(now, px, py)) {
      const picked = clampRange(now.rank, rankAtX(px), base);
      // A pick over the whole view is no zoom.
      show(picked.from <= base.from && picked.to >= base.to ? null : picked);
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

  const scoreTicks = axis.ticks;
  const ranks = rankTicks(range, Math.max(2, Math.floor(plot.w / 110)));
  const pointerBand = shown ? bandOf(shown.rank) : null;

  return (
    <>
      <div className="rank-controls">
        {hasCut && (
          <TogglePlate
            role="group"
            aria-label="그래프 범위"
            parts={VIEWS}
            isOn={(value) => value === view}
            onPress={(value) =>
              value === 'platinum' && onPlatinum ? onPlatinum() : show(null, value)
            }
          />
        )}
        <span className="rank-zoom">
          <span className={zoom ? 'rank-zoom-in is-zoomed' : 'rank-zoom-in'}>
            {/* Zoomed, an empty one keeps the box's line on a narrow row, so nothing moves. */}
            {(zoom || outside) && (
              // Read by the live region below, as the plot's box is.
              <span
                className={outside ? 'rank-zoom-value' : 'rank-zoom-value is-empty'}
                aria-hidden="true"
              >
                {outside && (
                  <>
                    {/* Wrapped, the 「 · 」 ends the first line. */}
                    <span>
                      <b>{outside.words[0]}</b> ·{' '}
                    </span>
                    <span>{outside.words[1]}</span>
                  </>
                )}
              </span>
            )}
            {zoom && (
              <button
                type="button"
                className="text-action"
                onClick={() => {
                  show(null);
                  // The button goes with the zoom; focus goes to the plot, not to the page.
                  plotBox?.focus();
                }}
              >
                처음으로
              </button>
            )}
            <button
              type="button"
              className="card-move-button rank-zoom-button"
              aria-label="축소"
              aria-disabled={zoom ? undefined : 'true'}
              onClick={() => {
                if (!zoom) return;
                // After a drag there is no way back stored: twice the shown ranks.
                if (back.length === 0) show(zoomOut(zoom, base));
                else show(back[back.length - 1] ?? null, view, back.slice(0, -1));
              }}
            >
              −
            </button>
            <button
              type="button"
              className="card-move-button rank-zoom-button"
              aria-label="확대"
              aria-disabled={canZoomIn(range) ? undefined : 'true'}
              onClick={() =>
                canZoomIn(range) &&
                show(zoomIn(range, shown?.rank ?? (range.from + range.to) / 2, base), view, [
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
      {/* biome-ignore lint/a11y/useSemanticElements: the plot is one focusable group (88.13). */}
      <div
        ref={setPlotBox}
        className="rank-plot"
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
            height={plot.y + plot.h + MARGIN.bottom}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
            onPointerLeave={() => setPointer((now) => (now?.hover && !drag.current ? null : now))}
          >
            <defs>
              <clipPath id={clip}>
                <rect x={plot.x} y={plot.y} width={plot.w} height={plot.h} />
              </clipPath>
            </defs>
            {cutShown && (
              <rect
                className="rank-cut-tint"
                x={plot.x}
                y={plot.y}
                width={Math.max(0, cutX - plot.x)}
                height={plot.h}
              />
            )}
            {scoreTicks.map((tick) => (
              <g key={tick}>
                <line
                  className="rank-grid"
                  x1={plot.x}
                  x2={plot.x + plot.w}
                  y1={y(tick)}
                  y2={y(tick)}
                />
                <text
                  className="rank-tick"
                  x={plot.x - 6}
                  y={y(tick)}
                  textAnchor="end"
                  dominantBaseline="middle"
                >
                  {manText(tick)}
                </text>
              </g>
            ))}
            {zoom && (
              <text className="rank-fit" x={plot.x - 6} y={plot.y - 12} textAnchor="end">
                축 맞춤
              </text>
            )}
            {ranks.map((tick, at) => (
              <text
                key={tick}
                className="rank-tick"
                x={x(tick)}
                y={plot.y + plot.h + 18}
                textAnchor={at === 0 ? 'start' : at === ranks.length - 1 ? 'end' : 'middle'}
              >
                {rankTick(tick)}
              </text>
            ))}
            {shownBands.map((each) => {
              const left = x(Math.max(range.from, each.from));
              const right = x(Math.min(range.to, each.to));
              const word = DIFFICULTY_GAME_WORDS[each.difficulty];
              return (
                <g key={each.difficulty}>
                  {each.to < range.to && (
                    <line
                      className="rank-border"
                      x1={right}
                      x2={right}
                      y1={plot.y}
                      y2={plot.y + plot.h}
                    />
                  )}
                  {right - left >= wordWidth(word, 12) + 6 && (
                    <text
                      className="rank-band"
                      x={(left + right) / 2}
                      y={plot.y - 8}
                      textAnchor="middle"
                      lang="en"
                    >
                      {word}
                    </text>
                  )}
                </g>
              );
            })}
            <path className="rank-line" d={path} clipPath={`url(#${clip})`} />
            {cutShown && (
              <g>
                <line className="rank-cut" x1={cutX} x2={cutX} y1={plot.y} y2={plot.y + plot.h} />
                <text
                  className="rank-cut-name"
                  x={cutLeft ? cutX - 6 : cutX + 6}
                  y={plot.y + 14}
                  textAnchor={cutLeft ? 'end' : 'start'}
                >
                  {cutWords[0]}
                </text>
                <text
                  className="rank-cut-value"
                  x={cutLeft ? cutX - 6 : cutX + 6}
                  y={plot.y + 29}
                  textAnchor={cutLeft ? 'end' : 'start'}
                >
                  {cutWords[1]}
                </text>
              </g>
            )}
            {band && (
              <g className="rank-pick">
                <rect
                  x={x(band.from)}
                  y={plot.y}
                  width={Math.max(1, x(band.to) - x(band.from))}
                  height={plot.h}
                />
                <line x1={x(band.from)} x2={x(band.from)} y1={plot.y} y2={plot.y + plot.h} />
                <line x1={x(band.to)} x2={x(band.to)} y1={plot.y} y2={plot.y + plot.h} />
                <PickLabel
                  text={rangeText(band)}
                  middle={(x(band.from) + x(band.to)) / 2}
                  plot={plot}
                />
              </g>
            )}
            {box && (
              <g className="rank-pointer">
                {!box.under && (
                  <line
                    x1={box.point[0]}
                    x2={box.point[0]}
                    y1={box.point[1]}
                    y2={plot.y + plot.h}
                  />
                )}
                <circle cx={box.point[0]} cy={box.point[1]} r={DOT} />
                {place && (
                  <>
                    <rect
                      className="rank-box"
                      x={place.x}
                      y={place.y}
                      width={place.w}
                      height={place.h}
                      rx={4}
                    />
                    {box.words.map((word, at) => (
                      <text
                        key={word}
                        className={at === 0 ? 'rank-box-rank' : 'rank-box-line'}
                        x={place.x + 10}
                        y={place.y + 6 + 18 * at + 13}
                        lang={at === 2 ? 'en' : undefined}
                      >
                        {word}
                      </text>
                    ))}
                  </>
                )}
              </g>
            )}
          </svg>
        )}
      </div>
      <div className="rank-live" aria-live="polite">
        {shown && (
          <span className="visually-hidden">
            {numberText(shown.rank)}위, {pointerScoreText(shown)}
            {pointerBand && `, ${DIFFICULTY_LABELS[pointerBand]}`}
          </span>
        )}
        <p className="filter-note">
          {zoom
            ? `${rangeText(zoom)}를 크게 보는 중이에요. 점수 축도 이 구간에 맞췄어요.`
            : '그래프를 옆으로 끌면 그 구간을 크게 볼 수 있어요.'}
        </p>
      </div>
    </>
  );
}

/** 「2,000~12,000위」 at the top of the picked band, kept inside the plot. */
function PickLabel({ text, middle, plot }: { text: string; middle: number; plot: Box }) {
  const w = wordWidth(text, 12) + 12;
  const left = Math.min(plot.x + plot.w - w, Math.max(plot.x, middle - w / 2));
  return (
    <g className="rank-pick-label">
      <rect x={left} y={plot.y + 4} width={w} height={20} rx={4} />
      <text x={left + w / 2} y={plot.y + 18} textAnchor="middle">
        {text}
      </text>
    </g>
  );
}

/** [element]'s width, followed as it changes; 0 until measured. */
function useWidth(element: HTMLElement | null): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    if (!element) return;
    const measure = () => setWidth(element.clientWidth);
    measure();
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element]);
  return width;
}
