import { useEffect, useState } from 'react';
import { fetchRankingSeasons, type RankingSeason, type Season } from '../../api';
import { approxText, bands, type Curve, manText, numberText, scoreAt } from '../../rankingCurve';
import { TableScroll } from '../TableScroll';
import { DifficultyWord } from './BossStats';

// The Japanese ranking seasons as the boss page and 보스 통계 read them (direction.md 88.13, 88.17).

/** 「일본 시즌 93」, 「일본 대결전 시즌 40」 (88.13 "Head"). */
export const japanSeasonName = (season: Season) =>
  `${season.content === 'grand_assault' ? '일본 대결전 시즌' : '일본 시즌'} ${season.jp?.display ?? ''}`;

/**
 * The ranking files' seasons by season ID, asked once by the boss page for its 플래티넘 컷 card (88.16);
 * null while loading or after a failure: the card is extra on the page and is then left out.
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

/** 표로 보기 of a ranking graph (88.13): the difficulty bands of a 총력전, or ranks and scores. */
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
