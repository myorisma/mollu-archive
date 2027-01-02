import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';
import type { RankingSeason, RankingSeasonDetail } from '../../api';
import type { Curve } from '../../rankingCurve';
import { InlineHelp } from '../InlineHelp';
import { DISTRIBUTION_HELP, RankingDistribution } from '../raids/RankingDistribution';
import { RankingGraph } from '../raids/RankingGraph';
import { RankTable } from '../raids/rankingSeasons';

type ScoreBars = NonNullable<RankingSeasonDetail['scoreBars']>;

/** The 「?」 on 전체 (88.13): the score curve's words do not fit the rank curve. */
const WHOLE_HELP = [
  '가로는 순위, 세로는 점수예요.',
  '평평한 곳은 점수가 비슷한 기록이 많은 곳이에요.',
  '옆으로 끌면 그 순위 구간을 크게 봐요. −를 누르면 돌아가요.',
];

/**
 * One graph of 보스 통계's 점수 분포 (direction.md 88.13, moved by 88.17): the score curve of
 * 플래티넘 구간 (from the finer bars `near` where there are), the rank curve of 「전체」, or 표로 보기.
 * [season] carries the cut and the platinum rank the graph draws (a type's own cut for a type).
 * A [small] graph (요약 · 종합's three types) has no switch and no zoom; its value line and 표로 보기
 * stay. [tone] is the type's colour token, for the curve and the ground above the cut.
 */
export function ScoreGraph({
  season,
  curve,
  scoreBars,
  name,
  title,
  helpLabel,
  small = false,
  tone,
}: {
  season: RankingSeason;
  curve: Curve;
  scoreBars: ScoreBars | null;
  /** The season and the graph, for screen readers: 「일본 시즌 93 · 경장」. */
  name: string;
  title: ReactNode;
  helpLabel: string;
  small?: boolean;
  tone?: string;
}) {
  const bars = scoreBars?.near ?? scoreBars ?? null;
  const hasCut = season.cut != null;
  const [asTable, setAsTable] = useState(false);
  const [picked, setPicked] = useState<boolean | null>(null);
  // A season without bars opens on 전체, which needs only the curve (88.13); without a cut, or in
  // a small graph, there is one view.
  const whole = !bars || (hasCut && !small && (picked ?? false));
  const box = useRef<HTMLDivElement>(null);
  const refocus = useRef(false);
  const pickView = (next: boolean) => {
    refocus.current = true;
    setPicked(next);
  };
  // Each view draws its own switch: the new view's pressed part takes the focus back.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the view changes
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    box.current?.querySelector<HTMLElement>('.rank-controls [aria-pressed="true"]')?.focus();
  }, [whole]);
  // A small graph has no drag and no 「−」: its help leaves that line out.
  const help = asTable
    ? null
    : whole
      ? WHOLE_HELP
      : small
        ? DISTRIBUTION_HELP.filter((line) => !line.includes('끌면'))
        : DISTRIBUTION_HELP;
  const cutText =
    season.cut != null
      ? `, 플래티넘 컷 ${season.platinumRank.toLocaleString('ko-KR')}위 ${season.cut.toLocaleString('ko-KR')}점`
      : '';
  const style = tone
    ? ({
        '--rank-tone': `var(${tone})`,
        '--rank-ground': `color-mix(in srgb, var(${tone}) 14%, transparent)`,
      } as CSSProperties)
    : undefined;
  return (
    <div ref={box} className={small ? 'stat-graph is-small' : 'stat-graph'} style={style}>
      <div className={help ? 'raid-seasons-head has-help' : 'raid-seasons-head'}>
        <div className="rank-title">
          {title}
          {help && <InlineHelp label={helpLabel} lines={help} />}
        </div>
        {curve.length > 0 && (
          <button type="button" className="text-action" onClick={() => setAsTable(!asTable)}>
            {asTable ? '그래프로 보기' : '표로 보기'}
          </button>
        )}
      </div>
      {asTable ? (
        <RankTable season={season} curve={curve} />
      ) : whole ? (
        <RankingGraph
          season={season}
          curve={curve}
          name={`${name} 순위별 점수${cutText}`}
          onPlatinum={hasCut && bars && !small ? () => pickView(false) : undefined}
        />
      ) : (
        <RankingDistribution
          season={season}
          scoreBars={bars}
          top={curve[0]?.[1] ?? null}
          name={`${name} 점수 분포${cutText}`}
          onView={() => pickView(true)}
          small={small}
        />
      )}
    </div>
  );
}
