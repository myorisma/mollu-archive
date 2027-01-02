import { useEffect, useRef, useState } from 'react';
import {
  fetchRankingSeason,
  fetchRankingSeasons,
  type RankingSeason,
  type RankingSeasonDetail,
  type Season,
} from '../../api';
import type { RaidRow } from '../../raids';
import {
  approxText,
  bandAt,
  bands,
  type Curve,
  manText,
  numberText,
  scoreAt,
} from '../../rankingCurve';
import { dateRangeText, dateText } from '../../tactic/format';
import { Dropdown } from '../Dropdown';
import { InlineHelp } from '../InlineHelp';
import { TableScroll } from '../TableScroll';
import { DifficultyWord } from './BossStats';
import { DISTRIBUTION_HELP, RankingDistribution } from './RankingDistribution';
import { RankingGraph } from './RankingGraph';

/** The 「?」 on 전체 (88.13): the score curve's words do not fit the rank curve. */
const WHOLE_HELP = [
  '가로는 순위, 세로는 점수예요.',
  '평평한 곳은 점수가 비슷한 기록이 많은 곳이에요.',
  '옆으로 끌면 그 순위 구간을 크게 봐요. −를 누르면 돌아가요.',
];

/** Seasons that started before this have no ranking files (88.13 "No data"). */
const FIRST_FILES = Date.parse('2022-12-01T00:00:00+09:00');

/** 「일본 시즌 93」, 「일본 대결전 시즌 40」 (88.13 "Head"). */
export const japanSeasonName = (season: Season) =>
  `${season.content === 'grand_assault' ? '일본 대결전 시즌' : '일본 시즌'} ${season.jp?.display ?? ''}`;

/**
 * 「일본 서버 순위」 on the boss page (direction.md 88.13): a card under the tabs (88.16, until 보스
 * 통계 takes it), for a boss with at least one Japanese season in the ranking files. The season picker
 * lists the boss's Japanese seasons, newest first, and opens on the newest with data. Then the
 * numbers, the graph (or 표로 보기) and the past cuts of the same content.
 */
export function RankingCard({
  seasons,
  rows,
  list,
}: {
  seasons: readonly Season[];
  rows: readonly RaidRow[];
  list: ReadonlyMap<number, RankingSeason> | null;
}) {
  const japan = japanNewestFirst(seasons);
  const newest = japan.find((season) => list?.has(season.id));
  const [chosen, setChosen] = useState<number | null>(null);
  if (!list || !newest) return null;
  const picked = japan.find((season) => season.id === chosen) ?? newest;
  return (
    <RankingCardBody
      japan={japan}
      picked={picked}
      onPick={setChosen}
      list={list}
      row={rows.find((row) => row.season.id === picked.id) ?? null}
    />
  );
}

/**
 * The ranking files' seasons by season ID, asked once by the boss page for this card and its
 * 플래티넘 컷 card (88.16); null while loading or after a failure: both are extra on the page and
 * are then left out.
 */
export function useRankingList(): ReadonlyMap<number, RankingSeason> | null {
  const [list, setList] = useState<Map<number, RankingSeason> | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetchRankingSeasons(controller.signal)
      .then((answer) => {
        if (!controller.signal.aborted)
          setList(new Map(answer.seasons.map((each) => [each.seasonId, each])));
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  return list;
}

/** The boss's Japanese seasons, newest first (88.13). */
export const japanNewestFirst = (seasons: readonly Season[]) =>
  seasons
    .filter((season) => season.jp)
    .sort((a, b) => Date.parse(b.jp?.startsAt ?? '') - Date.parse(a.jp?.startsAt ?? ''));

/** The season's figures, with the season they belong to: a pick shows no other season's. */
type Detail =
  | { status: 'loading' }
  | { status: 'failed'; seasonId: number }
  | { status: 'loaded'; seasonId: number; data: RankingSeasonDetail };

function RankingCardBody({
  japan,
  picked,
  onPick,
  list,
  row,
}: {
  japan: readonly Season[];
  picked: Season;
  onPick: (id: number) => void;
  list: ReadonlyMap<number, RankingSeason>;
  row: RaidRow | null;
}) {
  const stats = list.get(picked.id) ?? null;
  const [reloads, setReloads] = useState(0);
  const [fetched, setFetched] = useState<Detail>({ status: 'loading' });
  const [asTable, setAsTable] = useState(false);
  // The view picked for a season: 전체 (the rank curve) or 플래티넘 구간 (the score curve).
  const [viewOf, setViewOf] = useState<{ seasonId: number; whole: boolean } | null>(null);
  // [reloads] is in the list to ask again after a failure.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    if (!stats) return;
    const controller = new AbortController();
    const { seasonId } = stats;
    setFetched({ status: 'loading' });
    fetchRankingSeason(seasonId, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setFetched({ status: 'loaded', seasonId, data });
      })
      .catch(() => {
        if (!controller.signal.aborted) setFetched({ status: 'failed', seasonId });
      });
    return () => controller.abort();
  }, [stats, reloads]);

  const detail: Detail =
    fetched.status !== 'loading' && fetched.seasonId === stats?.seasonId
      ? fetched
      : { status: 'loading' };
  const grand = picked.content === 'grand_assault';
  const loaded = stats && detail.status === 'loaded' ? detail.data : null;
  const curve = (loaded?.curve ?? []) as unknown as Curve;
  // Seasons stored before the bars have none (undefined from an older server, too).
  const scoreBars = loaded?.scoreBars ?? null;
  const hasCut = stats?.cut != null;
  // A season without score bars opens on 전체, which needs only the curve (88.13). Without a cut
  // there is one view: the score curve, or the rank curve without bars.
  const whole =
    stats !== null &&
    (hasCut ? (viewOf?.seasonId === stats.seasonId ? viewOf.whole : !scoreBars) : !scoreBars);
  // Each view draws its own switch, so a press unmounts the focused part: the new view's pressed
  // part takes the focus back.
  const section = useRef<HTMLElement>(null);
  const refocus = useRef(false);
  const pickView = (next: boolean) => {
    if (!stats) return;
    refocus.current = true;
    setViewOf({ seasonId: stats.seasonId, whole: next });
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the view changes
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    section.current?.querySelector<HTMLElement>('.rank-controls [aria-pressed="true"]')?.focus();
  }, [whole]);
  const help =
    asTable || !loaded ? null : whole ? WHOLE_HELP : scoreBars ? DISTRIBUTION_HELP : null;
  const graphName = (what: string) =>
    `${japanSeasonName(picked)} ${what}${
      stats?.cut != null
        ? `, 플래티넘 컷 ${numberText(stats.platinumRank)}위 ${numberText(stats.cut)}점`
        : ''
    }`;
  const base = `일본 서버 기준${grand ? ', 세 장갑 점수 합계' : ''}${
    row?.forecast ? ` (한국 예상 ${dateText(row.startsAt)})` : ''
  }`;

  return (
    <section ref={section} className="surface rank-card" aria-labelledby="rank-card-title">
      <div className={help ? 'raid-seasons-head has-help' : 'raid-seasons-head'}>
        <div className="rank-title">
          <h2 id="rank-card-title">일본 서버 순위</h2>
          {help && <InlineHelp label="일본 서버 순위" lines={help} />}
        </div>
        {loaded && curve.length > 0 && (
          <button type="button" className="text-action" onClick={() => setAsTable(!asTable)}>
            {asTable ? '그래프로 보기' : '표로 보기'}
          </button>
        )}
      </div>
      <p className="rank-base">{base}</p>
      <div className="rank-picker">
        <Dropdown
          label="시즌"
          value={picked.id}
          options={japan.map((season) => ({
            value: season.id,
            label: `${japanSeasonName(season)} · ${dateRangeText(season.jp?.startsAt ?? '', season.jp?.endsAt ?? null)}`,
            // Narrow (320): the name, the dates on line 2 of the row (as 점수 보상, 88.8).
            short: japanSeasonName(season),
            detail: dateRangeText(season.jp?.startsAt ?? '', season.jp?.endsAt ?? null),
          }))}
          onChange={(id) => id !== null && onPick(id)}
        />
      </div>
      {!stats ? (
        <NoData season={picked} />
      ) : detail.status === 'loading' ? (
        <p role="status">불러오는 중입니다.</p>
      ) : detail.status === 'failed' ? (
        <div className="list-failed">
          <p role="alert" className="error">
            순위 자료를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.
          </p>
          <p>
            <button type="button" className="text-action" onClick={() => setReloads((n) => n + 1)}>
              다시 불러오기
            </button>
          </p>
        </div>
      ) : (
        <>
          <Numbers season={stats} curve={curve} />
          {asTable ? (
            <RankTable season={stats} curve={curve} />
          ) : whole ? (
            <RankingGraph
              key={stats.seasonId}
              season={stats}
              curve={curve}
              name={graphName('순위별 점수')}
              onPlatinum={hasCut ? () => pickView(false) : undefined}
            />
          ) : (
            <RankingDistribution
              key={stats.seasonId}
              season={stats}
              scoreBars={scoreBars}
              top={curve[0]?.[1] ?? null}
              name={graphName('점수 분포')}
              onView={() => pickView(true)}
            />
          )}
          <PastCuts japan={japan} picked={picked} list={list} />
        </>
      )}
    </section>
  );
}

function NoData({ season }: { season: Season }) {
  const early = Date.parse(season.jp?.startsAt ?? '') < FIRST_FILES;
  return (
    <div className="list-empty">
      <p className="list-empty-title">
        {early ? '이 시즌은 순위 자료가 없어요' : '아직 집계 전이에요'}
      </p>
      <p className="list-empty-hint">
        {early ? '2022년 12월 이전 시즌은 자료가 없어요.' : '시즌이 끝나고 며칠 뒤에 올라와요.'}
      </p>
    </div>
  );
}

/** The `raid-details` cells (88.13 "Numbers"). */
function Numbers({ season, curve }: { season: RankingSeason; curve: Curve }) {
  const top = curve[0]?.[1] ?? null;
  const band = season.content === 'total_assault' ? bandAt(season, season.platinumRank) : null;
  return (
    <dl className="raid-detail-grid rank-numbers">
      <div>
        <dt>
          {season.cut != null
            ? `플래티넘 컷 (${numberText(season.platinumRank)}위)`
            : '플래티넘 컷'}
        </dt>
        <dd>
          {season.cut != null ? (
            `${numberText(season.cut)}점`
          ) : (
            <span className="rank-none">컷 자료가 없어요</span>
          )}
        </dd>
      </div>
      {season.cut != null && band && (
        <div>
          <dt>컷이 걸린 난이도</dt>
          <dd>
            <DifficultyWord difficulty={band} />
          </dd>
        </div>
      )}
      {season.cut != null && season.content === 'grand_assault' && top !== null && (
        <div>
          <dt>1위와 차이</dt>
          <dd>{numberText(top - season.cut)}점</dd>
        </div>
      )}
      <div>
        <dt>기록</dt>
        <dd>{numberText(season.runs)}개</dd>
      </div>
      {top !== null && (
        <div>
          <dt>1위</dt>
          <dd>{numberText(top)}점</dd>
        </div>
      )}
    </dl>
  );
}

/** 표로 보기 (88.13): the bands of a 총력전, or rank marks where there are none (대결전). */
export function RankTable({ season, curve }: { season: RankingSeason; curve: Curve }) {
  const list = season.content === 'total_assault' ? bands(season) : [];
  const cutRank = season.platinumRank;
  const hasCut = season.cut != null;
  const range = (from: number | null, to: number | null, text: (n: number) => string) =>
    from === null || to === null ? '—' : `${text(from)}~${text(to)}`;
  if (list.length > 0)
    return (
      <TableScroll className="raid-stat-scroll" label="순위 표" sticky="thead th">
        <table className="raid-stat-table rank-table">
          <caption className="visually-hidden">난이도별 순위와 점수</caption>
          <thead>
            <tr>
              <th scope="col">난이도</th>
              <th scope="col" className="rank-col">
                순위
              </th>
              <th scope="col">점수</th>
            </tr>
          </thead>
          {/* A tbody a row: the line between rows is the stat tables' tbody + tbody. */}
          {list.map((each) => {
            const cut = hasCut && each.from <= cutRank && cutRank <= each.to;
            return (
              <tbody key={each.difficulty}>
                <tr className={cut ? 'is-cut' : undefined}>
                  <th scope="row">
                    <span className="stat-word">
                      <DifficultyWord difficulty={each.difficulty} />
                    </span>
                    {cut && (
                      <span className="rank-cut-line">플래티넘 컷 {numberText(cutRank)}위</span>
                    )}
                    <span className="stat-level-line">
                      {range(each.from, each.to, numberText)}위
                    </span>
                  </th>
                  <td className="rank-col">{range(each.from, each.to, numberText)}</td>
                  <td>{range(each.scoreFrom, each.scoreTo, manText)}</td>
                </tr>
              </tbody>
            );
          })}
        </table>
      </TableScroll>
    );
  const last = curve.at(-1)?.[0] ?? 1;
  const marks = [...new Set([1, 5_000, 10_000, ...(hasCut ? [cutRank] : []), last])]
    .filter((rank) => rank <= last)
    .sort((a, b) => a - b);
  const stored = new Map(curve.map((point) => [point[0], point[1]]));
  return (
    <TableScroll className="raid-stat-scroll" label="순위 표" sticky="thead th">
      <table className="raid-stat-table rank-table">
        <caption className="visually-hidden">순위별 점수</caption>
        <thead>
          <tr>
            <th scope="col">순위</th>
            <th scope="col">점수</th>
          </tr>
        </thead>
        {marks.map((rank) => {
          const score = stored.get(rank);
          const cut = hasCut && rank === cutRank;
          return (
            <tbody key={rank}>
              <tr className={cut ? 'is-cut' : undefined}>
                <th scope="row">
                  {numberText(rank)}위{cut && ' (컷)'}
                </th>
                <td>
                  {score !== undefined
                    ? `${numberText(score)}점`
                    : approxText(scoreAt(curve, rank))}
                </td>
              </tr>
            </tbody>
          );
        })}
      </table>
    </TableScroll>
  );
}

/** 「같은 보스 지난 시즌 플래티넘 컷」 (88.13 "Past cuts"): left out with only the shown season. */
function PastCuts({
  japan,
  picked,
  list,
}: {
  japan: readonly Season[];
  picked: Season;
  list: ReadonlyMap<number, RankingSeason>;
}) {
  const cuts = japan.flatMap((season) => {
    const cut = list.get(season.id)?.cut;
    return season.content === picked.content && cut != null ? [{ season, cut }] : [];
  });
  if (cuts.length === 0 || (cuts.length === 1 && cuts[0]?.season.id === picked.id)) return null;
  return (
    <div className="raid-details rank-past">
      <h3 className="raid-detail-title">같은 보스 지난 시즌 플래티넘 컷</h3>
      <div className="raid-dated-head rank-past-head" aria-hidden="true">
        <span>시즌</span>
        <span>일본</span>
        <span>플래티넘 컷</span>
      </div>
      {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
      <ol className="raid-dated rank-past-list" role="list">
        {cuts.map(({ season, cut }) => (
          <li
            key={season.id}
            className={season.id === picked.id ? 'raid-dated-row is-shown' : 'raid-dated-row'}
            aria-current={season.id === picked.id ? 'true' : undefined}
          >
            <span className="raid-dated-season">{japanSeasonName(season)}</span>
            <span className="raid-dated-date">
              {dateRangeText(season.jp?.startsAt ?? '', season.jp?.endsAt ?? null)}
            </span>
            <span className="rank-past-cut">{numberText(cut)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
