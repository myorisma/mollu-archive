import {
  type KeyboardEvent,
  type PointerEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useState,
} from 'react';
import type { RankingSeason } from '../../api';
import { DIFFICULTY_GAME_WORDS } from '../../labels';
import {
  bandParts,
  barsIn,
  baseWindow,
  canZoomIn,
  clampWindow,
  curveAt,
  dropStrays,
  foldParts,
  holds,
  middleClear,
  type Part,
  PLATINUM_SHARE,
  partShares,
  rankAt,
  type ScoreBars,
  sampleCurve,
  scoreOfRank,
  splitFor,
  splitParts,
  type Tally,
  tally,
  trimTail,
  type Window,
  withClear,
  zoomIn,
} from '../../rankingBars';
import { bands, manDigits, manText, numberText } from '../../rankingCurve';
import { useGameButton } from '../GameButton';
import { TogglePlate } from '../TogglePlate';

export type RankView = 'platinum' | 'whole';

export const RANK_VIEWS = [
  { value: 'platinum' as const, label: '플래티넘 구간' },
  { value: 'whole' as const, label: '전체' },
];

/** The 「?」 beside the card's title while this view shows (design 2027-01-01 §10). */
export const DISTRIBUTION_HELP = [
  '위 눈금은 순위, 아래 눈금은 점수예요.',
  '곡선의 높이는 그 점수 근처에 기록이 얼마나 많은지예요.',
  '≈는 기록이 없거나 아주 드문 점수대를 줄인 곳이에요. 그 기록도 순위에는 들어가요.',
  '옆으로 끌면 그 점수 구간을 크게 봐요. −를 누르면 돌아가요.',
];

/** A drag starts after this many pixels sideways (and more sideways than up or down). */
const DRAG_START = 6;
/** Room left and right of the plot, and under it for the score labels. */
const SIDE = 6;
const BOTTOM = 26;
/**
 * The rank ticks after the cut, 1위 and the view's last rank, by priority (88.17 "Rank labels"), then
 * every 1,000위, which fill a zoom (88.13).
 */
const RANK_TICKS = [
  10_000,
  15_000,
  5_000,
  22_000,
  1_000,
  ...Array.from({ length: 23 }, (_, at) => (at + 1) * 1_000),
];
const SCORE_STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];

/** About how wide a Bold label is, to keep labels apart. */
export const textWidth = (text: string, size = 12) =>
  [...text].reduce(
    (sum, char) =>
      sum + (/[가-힣]/.test(char) ? size : /[0-9]/.test(char) ? size * 0.62 : size * 0.6),
    0,
  );

/** [cut]: the cut's, in ink; [word]: an axis word, in ink with no tick. */
type Label = { x: number; text: string; cut?: boolean; word?: boolean };
type Placed = Label & { anchor: 'start' | 'middle' | 'end'; textX: number };

/** Labels in the order of [items], each where it fits [gap] clear of those before; the rest go. */
export function placeLabels(
  items: readonly (Label | null)[],
  gap: number,
  right: number,
  narrow: boolean,
): Placed[] {
  const out: (Placed & { left: number; w: number })[] = [];
  for (const item of items) {
    if (!item) continue;
    const w = textWidth(item.text);
    const spots: ['start' | 'middle' | 'end', number][] =
      narrow && item.cut
        ? [
            ['start', item.x + 3],
            ['middle', item.x - w / 2],
            ['end', item.x - w - 3],
          ]
        : [
            ['middle', item.x - w / 2],
            ['start', item.x - 2],
            ['end', item.x - w + 2],
          ];
    const spot = spots.find(
      ([, left]) =>
        left >= 0 &&
        left + w <= right + 2 &&
        !out.some((o) => left < o.left + o.w + gap && o.left < left + w + gap),
    );
    if (!spot) continue;
    const [anchor, left] = spot;
    out.push({
      ...item,
      anchor,
      left,
      w,
      textX: anchor === 'middle' ? item.x : anchor === 'start' ? left : left + w,
    });
  }
  return out;
}

type Span = { part: Part; x: number; w: number };

/**
 * The difficulty names over the parts and their counts, centred on each part and kept inside the
 * plot. A folded part keeps 「이하」 unless it would run into the next name (88.13).
 */
export function nameWords(spans: readonly Span[], width: number) {
  const named = spans.filter((span) => span.part.name);
  const place = (span: Span, word: string) => {
    const count = `${numberText(span.part.runs)}개`;
    const half = Math.max(textWidth(word), textWidth(count, 11)) / 2;
    const middle = Math.min(Math.max(span.x + span.w / 2, SIDE + half), width - SIDE - half);
    return { x: span.x, word, count, middle, half };
  };
  const short = (span: Span) => place(span, (span.part.name ?? '').replace(/ 이하$/, ''));
  return named.map((span, at) => {
    const full = place(span, span.part.name ?? '');
    const [prev, next] = [named[at - 1], named[at + 1]].map((each) => each && short(each));
    const clear =
      (!prev || full.middle - full.half >= prev.middle + prev.half + 4) &&
      (!next || full.middle + full.half <= next.middle - next.half - 4);
    return clear ? full : short(span);
  });
}

const xIn = (span: Span, score: number) =>
  span.x + ((score - span.part.lo) / (span.part.hi - span.part.lo)) * span.w;

/** The drawing of the view at one zoom and width (design 2027-01-01 §2–6, §11). */
function draw(
  t: Tally,
  season: RankingSeason,
  top: number | null,
  zoom: Window | null,
  width: number,
  small: boolean,
) {
  const digits = manDigits(t.width);
  const limit = Math.min(t.total, Math.round(season.platinumRank * PLATINUM_SHARE));
  const base = baseWindow(t, limit);
  const win = zoom ?? base;
  const cut = season.cut ?? null;
  const counts = barsIn(t, win, limit);
  const seasonBands =
    season.content === 'total_assault'
      ? bands(season).flatMap((band) =>
          band.scoreFrom !== null && band.scoreTo !== null
            ? [
                {
                  name: DIFFICULTY_GAME_WORDS[band.difficulty],
                  scoreFrom: band.scoreFrom,
                  scoreTo: band.scoreTo,
                  runs: Math.max(0, Math.min(band.to, limit) - band.from + 1),
                },
              ]
            : [],
        )
      : [];
  let parts =
    seasonBands.length > 0
      ? bandParts(counts, win, t.width, seasonBands, zoom !== null)
      : splitParts(counts, win, t.width, splitFor(win));
  if (!zoom)
    parts = dropStrays(
      parts.map((part) => trimTail(part, cut, t.width)),
      [cut, top],
    );

  const narrow = width < 560;
  const height = narrow ? 230 : 260;
  const gap = narrow ? 16 : 24;
  const plotW = width - 2 * SIDE;
  parts = foldParts(parts, plotW, gap, t.width);
  const named = parts.some((part) => part.name);
  const top0 = named ? 64 : 30;
  const floor = height - BOTTOM;
  const plotH = floor - top0;
  const usable = plotW - gap * (parts.length - 1);
  const cutPart = parts.findIndex((part) => holds(part, cut));
  const main =
    cutPart >= 0
      ? cutPart
      : parts.reduce((best, part, at) => (part.runs > (parts[best]?.runs ?? 0) ? at : best), 0);
  const shares = partShares(parts, main, usable, zoom !== null || cut === null);

  let next = SIDE;
  const spans: Span[] = parts.map((part, at) => {
    const w = usable * (shares[at] ?? 0);
    const span = { part, x: next, w };
    next += w + gap;
    return span;
  });
  const samples = spans.map(({ part, w }) => sampleCurve(part.counts, w));
  const peak = Math.max(1e-9, ...samples.flatMap((each) => each.map((point) => point[1])));
  const y = (value: number) => top0 + plotH * (1 - value / (peak * 1.08));
  // One closed shape a part, straight down at its ends.
  const c = (value: number) => value.toFixed(1);
  const area = spans
    .map(({ part, x, w }, at) => {
      const line = (samples[at] ?? [])
        .map(([u, value]) => `${c(x + (u / part.counts.length) * w)} ${c(y(value))}`)
        .join('L');
      return `M${c(x)} ${floor}L${line}L${c(x + w)} ${floor}Z`;
    })
    .join('');
  const xOf = (score: number) => {
    const span = spans.find(({ part }) => score >= part.lo && score <= part.hi);
    return span ? xIn(span, score) : null;
  };
  const cutSpan = spans[cutPart];
  const cutX = cutSpan && cut !== null ? xIn(cutSpan, cut) : null;
  // The 플래티넘 ground: right of the cut; all of a window above it; none below it or with no cut.
  const groundFrom =
    cut === null ? null : cutX !== null ? cutX : cut < (parts[0]?.lo ?? 0) ? SIDE : null;

  const scoreTicks = spans.flatMap((span) => {
    const range = span.part.hi - span.part.lo;
    const step =
      t.width * (SCORE_STEPS.find((m) => ((t.width * m) / range) * span.w >= 64) ?? 2000);
    const ticks: Label[] = [];
    for (let v = Math.ceil(span.part.lo / step) * step; v <= span.part.hi; v += step)
      ticks.push({ x: xIn(span, v), text: manText(v, digits) });
    return ticks;
  });
  // 「점수 →」 at the axis's right end, placed after the cut and before every other score label.
  const arrow: Label = { x: width - SIDE - textWidth('점수 →') / 2, text: '점수 →', word: true };
  const scoreLabels = placeLabels(
    [
      cutX !== null && cut !== null ? { x: cutX, text: manText(cut, digits), cut: true } : null,
      arrow,
      ...scoreTicks,
    ],
    8,
    width - SIDE,
    narrow,
  );

  const last = spans.at(-1);
  // 1위 only where its score is drawn: not in a zoom below it.
  const topX = last && holds(last.part, top) && top !== null ? xIn(last, top) : null;
  const rank = (at: number): Label | null => {
    const x = xOf(scoreOfRank(t, at));
    return x === null ? null : { x, text: `${numberText(at)}위` };
  };
  const platinum = numberText(season.platinumRank);
  const rankLabels = placeLabels(
    [
      cutX !== null
        ? {
            x: cutX,
            text: small
              ? `컷 ${platinum}위`
              : narrow
                ? `${platinum}위`
                : `플래티넘 컷 ${platinum}위`,
            cut: true,
          }
        : null,
      topX !== null ? { x: topX, text: '1위' } : null,
      ...[...new Set([zoom ? 0 : limit, ...RANK_TICKS])]
        .filter((at) => at > 1 && at <= limit && at !== season.platinumRank)
        .map(rank),
    ],
    10,
    width - SIDE,
    narrow,
  );

  return {
    base,
    limit,
    win,
    height,
    top0,
    floor,
    gap,
    spans,
    yOf: y,
    // The difficulty of a bar's start (총력전): the highest whose scores reach into that bar.
    bandAt: (score: number) =>
      seasonBands.find(
        (band) => Math.floor(band.scoreFrom / t.width) * t.width <= score && score <= band.scoreTo,
      )?.name ?? null,
    area,
    cutX,
    groundFrom,
    scoreLabels,
    rankLabels,
    // The first part lost a thin low tail, with no ≈ of a gap before it.
    tail: !zoom && spans[0]?.part.trimmed ? spans[0].x + 1 : null,
    // The arrows' stops: every bar of every part.
    stops: spans.flatMap(({ part }) => part.counts.map((_, bar) => part.lo + bar * t.width)),
  };
}

/**
 * 플래티넘 구간 of 일본 서버 순위 as a score curve (design 2027-01-01): the clears at each score
 * filled under a smooth line, score across, the platinum cut as a dashed line on the platinum ground,
 * the rank scale on top. Hover, a tap or the arrows read the rank at a score into the line over the
 * plot; a sideways drag or 「+」 zooms into scores, 「−」 goes back a step. 전체 is the rank curve
 * ([onView]). Keyed by season by the caller, so a new season leaves the zoom and the pick. A [small]
 * graph (요약 · 종합's three types, 88.17) has no switch and no zoom: no buttons, no drag.
 */
export function RankingDistribution({
  season,
  scoreBars,
  top,
  name,
  onView,
  small = false,
}: {
  season: RankingSeason;
  scoreBars: ScoreBars | null;
  top: number | null;
  name: string;
  onView: (view: RankView) => void;
  small?: boolean;
}) {
  const [zoom, setZoom] = useState<Window | null>(null);
  // The windows before each zoom, so 「−」 goes back one step at a time.
  const [back, setBack] = useState<(Window | null)[]>([]);
  const [pick, setPick] = useState<{ score: number; hover: boolean } | null>(null);
  const [drag, setDrag] = useState<{
    id: number;
    x: number;
    y: number;
    to: number;
    on: boolean;
  } | null>(null);
  const [plotBox, setPlotBox] = useState<HTMLDivElement | null>(null);
  const width = useWidth(plotBox);
  const id = `rank-${useId().replace(/[^\w-]/g, '')}`;
  const t = useMemo(() => tally(scoreBars ?? { width: 10_000, bars: [] }), [scoreBars]);
  const zoomOut = useGameButton('sub', { small: true, className: 'rank-zoom-button' });
  const zoomIn_ = useGameButton('sub', { small: true, className: 'rank-zoom-button' });
  const limit = Math.min(t.total, Math.round(season.platinumRank * PLATINUM_SHARE));
  const digits = manDigits(t.width);
  const base = useMemo(() => baseWindow(t, limit), [t, limit]);
  const plot = useMemo(
    () => (t.total > 0 && width > 0 ? draw(t, season, top, zoom, width, small) : null),
    [t, season, top, zoom, width, small],
  );

  const zoomTo = (next: Window | null, nextBack: (Window | null)[]) => {
    setZoom(next);
    setBack(nextBack);
    setPick((now) => (now && next && now.score >= next.lo && now.score < next.hi ? now : null));
  };

  /** The part under [px], or the nearest across a gap, and how far along it [px] is. */
  const spanAt = (px: number) => {
    const off = (span: Span) => Math.max(span.x - px, px - (span.x + span.w), 0);
    const spans = plot?.spans ?? [];
    const span = spans.length
      ? spans.reduce((best, each) => (off(each) < off(best) ? each : best))
      : undefined;
    return span ? { span, share: Math.min(1, Math.max(0, (px - span.x) / span.w)) } : null;
  };
  /** The score under [px], along the scale: a drag's end. */
  const scoreAtX = (px: number) => {
    const at = spanAt(px);
    return at ? at.span.part.lo + at.share * (at.span.part.hi - at.span.part.lo) : 0;
  };
  /** The bar under [px]: its start, whose rank the line reads. */
  const barAtX = (px: number) => {
    const at = spanAt(px);
    if (!at) return 0;
    const bars = at.span.part.counts.length;
    return at.span.part.lo + Math.min(bars - 1, Math.floor(at.share * bars)) * t.width;
  };

  const pickSpan =
    plot && pick ? plot.spans.find(({ part }) => holds(part, pick.score)) : undefined;
  const shown =
    pickSpan && pick && plot
      ? {
          x: xIn(pickSpan, pick.score),
          y: plot.yOf(curveAt(pickSpan.part, pickSpan.w, pick.score, t.width)),
          rank: rankAt(t, pick.score),
          band: plot.bandAt(pick.score),
          score: pick.score,
        }
      : null;

  const svgPoint = (event: PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return { px: event.clientX - rect.left, py: event.clientY - rect.top };
  };
  const isDrag = (start: { x: number; y: number }, px: number, py: number) => {
    const [dx, dy] = [Math.abs(px - start.x), Math.abs(py - start.y)];
    return dx > DRAG_START && dx >= dy;
  };
  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    // A second finger does not restart the drag.
    if (drag) return;
    const { px, py } = svgPoint(event);
    setDrag({ id: event.pointerId, x: px, y: py, to: px, on: false });
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    const { px, py } = svgPoint(event);
    if (drag) {
      if (event.pointerId === drag.id)
        setDrag({ ...drag, to: px, on: !small && (drag.on || isDrag(drag, px, py)) });
      return;
    }
    if (event.pointerType === 'mouse') setPick({ score: barAtX(px), hover: true });
  };
  const onPointerUp = (event: PointerEvent<SVGSVGElement>) => {
    if (!drag || event.pointerId !== drag.id || !plot) return;
    setDrag(null);
    // From the start and the release point: a quick flick may end before its last move is drawn.
    const { px, py } = svgPoint(event);
    if (!small && (drag.on || isDrag(drag, px, py))) {
      const picked = withClear(
        t,
        clampWindow(scoreAtX(drag.x), scoreAtX(px), base, t.width),
        base,
        limit,
      );
      // A pick over the whole view, or over the shown window again, is no zoom.
      const now = zoom ?? base;
      if (
        (picked.lo > base.lo || picked.hi < base.hi) &&
        (picked.lo !== now.lo || picked.hi !== now.hi)
      )
        zoomTo(picked, [...back, zoom]);
      return;
    }
    setPick({ score: barAtX(px), hover: event.pointerType === 'mouse' });
  };
  const onPointerCancel = (event: PointerEvent<SVGSVGElement>) => {
    if (drag?.id === event.pointerId) setDrag(null);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Alt+← and → are the browser's back and forward.
    if (event.altKey || event.ctrlKey || event.metaKey || !plot) return;
    if (event.key === 'Escape') {
      if (pick) event.preventDefault();
      setPick(null);
      return;
    }
    const { stops } = plot;
    const at = shown ? stops.indexOf(shown.score) : -1;
    const step = event.shiftKey ? 10 : 1;
    let to: number | null = null;
    if (event.key === 'ArrowRight') to = at < 0 ? 0 : Math.min(stops.length - 1, at + step);
    else if (event.key === 'ArrowLeft') to = at < 0 ? stops.length - 1 : Math.max(0, at - step);
    else if (event.key === 'Home') to = 0;
    else if (event.key === 'End') to = stops.length - 1;
    const score = to === null ? undefined : stops[to];
    if (score === undefined) return;
    event.preventDefault();
    setPick({ score, hover: false });
  };

  const win = zoom ?? base;
  const zoomable = t.total > 0 && canZoomIn(win, t.width);
  const band = drag?.on ? ([Math.min(drag.x, drag.to), Math.max(drag.x, drag.to)] as const) : null;
  const split = plot?.groundFrom ?? width;

  return (
    <>
      <div className="rank-controls" hidden={small}>
        {season.cut != null && (
          <TogglePlate
            role="group"
            aria-label="그래프 범위"
            parts={RANK_VIEWS}
            isOn={(value) => value === 'platinum'}
            onPress={(value) => value === 'whole' && onView('whole')}
          />
        )}
        {scoreBars && (
          <span className="rank-zoom">
            {zoom && (
              <span className="rank-zoom-range">
                {manText(zoom.lo, digits)} ~ {manText(zoom.hi, digits)} 점
              </span>
            )}
            <span className="rank-zoom-in">
              <button
                type="button"
                {...zoomOut}
                aria-label="축소"
                aria-disabled={zoom ? undefined : 'true'}
                onClick={() => zoom && zoomTo(back.at(-1) ?? null, back.slice(0, -1))}
              >
                −
              </button>
              <button
                type="button"
                {...zoomIn_}
                aria-label="확대"
                aria-disabled={zoomable ? undefined : 'true'}
                onClick={() => {
                  if (!zoomable) return;
                  const around = shown?.score ?? middleClear(t, win, limit) + t.width / 2;
                  zoomTo(withClear(t, zoomIn(win, around, base, t.width), base, limit), [
                    ...back,
                    zoom,
                  ]);
                }}
              >
                +
              </button>
            </span>
          </span>
        )}
      </div>
      {!scoreBars ? (
        <div className="list-empty">
          <p className="list-empty-title">이 시즌은 점수 분포가 아직 없어요.</p>
          <p className="list-empty-hint">「전체」를 누르면 이 시즌의 순위 곡선을 볼 수 있어요.</p>
        </div>
      ) : (
        <>
          <div className="rank-read">
            {shown ? (
              // Read by the live line below.
              <span className="rank-read-box" aria-hidden="true">
                <b>{numberText(shown.rank)}위</b>
                <span>
                  {manText(shown.score, digits)} 점{shown.band && ` · ${shown.band}`}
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
            {plot && (
              <svg
                aria-hidden="true"
                width={width}
                height={plot.height}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerCancel}
                onPointerLeave={() => setPick((now) => (now?.hover && !drag ? null : now))}
              >
                <defs>
                  <clipPath id={`${id}-below`}>
                    <rect x={0} y={0} width={split} height={plot.height} />
                  </clipPath>
                  <clipPath id={`${id}-plat`}>
                    <rect x={split} y={0} width={Math.max(0, width - split)} height={plot.height} />
                  </clipPath>
                </defs>
                {plot.groundFrom !== null && (
                  <rect
                    className="rank-ground"
                    x={plot.groundFrom}
                    y={plot.top0}
                    width={Math.max(0, width - SIDE - plot.groundFrom)}
                    height={plot.floor - plot.top0}
                  />
                )}
                <path className="rank-area" d={plot.area} clipPath={`url(#${id}-below)`} />
                <path className="rank-area is-plat" d={plot.area} clipPath={`url(#${id}-plat)`} />
                <line
                  className="rank-axis"
                  x1={SIDE}
                  x2={width - SIDE}
                  y1={plot.floor}
                  y2={plot.floor}
                />
                {plot.scoreLabels.map((label) => (
                  <g key={`${label.text}-${label.x}`}>
                    {!label.word && (
                      <line
                        className="rank-axis"
                        x1={label.x}
                        x2={label.x}
                        y1={plot.floor}
                        y2={plot.floor + 4}
                      />
                    )}
                    <text
                      className={label.cut || label.word ? 'rank-label is-cut' : 'rank-label'}
                      x={label.textX}
                      y={plot.floor + 18}
                      textAnchor={label.anchor}
                    >
                      {label.text}
                    </text>
                  </g>
                ))}
                {[...plot.spans.slice(1).map((span) => span.x - plot.gap / 2), plot.tail].map(
                  (x) =>
                    x !== null && (
                      <text
                        key={x}
                        className="rank-gap"
                        x={x}
                        y={plot.floor + 5}
                        textAnchor="middle"
                      >
                        ≈
                      </text>
                    ),
                )}
                {nameWords(plot.spans, width).map(({ x, word, count, middle }) => {
                  return (
                    <g key={x}>
                      <text
                        className="rank-label is-cut"
                        x={middle}
                        y={plot.top0 - 46}
                        textAnchor="middle"
                        lang="en"
                      >
                        {word}
                      </text>
                      <text
                        className="rank-label is-count"
                        x={middle}
                        y={plot.top0 - 31}
                        textAnchor="middle"
                      >
                        {count}
                      </text>
                    </g>
                  );
                })}
                {plot.rankLabels.map((label) => (
                  <g key={`${label.text}-${label.x}`}>
                    <line
                      className={label.cut ? 'rank-mark is-cut' : 'rank-mark'}
                      x1={label.x}
                      x2={label.x}
                      y1={plot.top0 - 6}
                      y2={plot.top0}
                    />
                    <text
                      className={label.cut ? 'rank-label is-cut' : 'rank-label'}
                      x={label.textX}
                      y={plot.top0 - 10}
                      textAnchor={label.anchor}
                    >
                      {label.text}
                    </text>
                  </g>
                ))}
                <line
                  className="rank-scale"
                  x1={SIDE}
                  x2={width - SIDE}
                  y1={plot.top0}
                  y2={plot.top0}
                />
                {plot.cutX !== null && (
                  <line
                    className="rank-cut-dash"
                    x1={plot.cutX}
                    x2={plot.cutX}
                    y1={plot.top0}
                    y2={plot.floor}
                  />
                )}
                {band && (
                  <rect
                    className="rank-pick-band"
                    x={band[0]}
                    y={plot.top0}
                    width={Math.max(1, band[1] - band[0])}
                    height={plot.floor - plot.top0}
                  />
                )}
                {shown && !band && (
                  <g className="rank-pick-at">
                    <line x1={shown.x} x2={shown.x} y1={shown.y} y2={plot.floor} />
                    <circle cx={shown.x} cy={shown.y} r={5} />
                  </g>
                )}
              </svg>
            )}
          </div>
          <p className="visually-hidden" aria-live="polite">
            {shown && `${manText(shown.score, digits)} 점은 ${numberText(shown.rank)}위예요.`}
          </p>
        </>
      )}
    </>
  );
}

/** [element]'s width, followed as it changes; 0 until measured. */
export function useWidth(element: HTMLElement | null): number {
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

/** The value line before a pick; the short words on a plot under 300px (88.13). */
export function PickHint({ width }: { width: number }) {
  return (
    <span className="rank-read-hint">
      {width > 0 && width < 300
        ? '누르면 그 점수의 순위가 나와요.'
        : '누르거나 올려 두면 그 점수의 순위가 나와요.'}
    </span>
  );
}
