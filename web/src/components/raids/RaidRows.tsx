import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { fetchRankingSeasons } from '../../api';
import { ARMOR_TYPE_LABELS } from '../../labels';
import { RaidCardView } from '../../pages/FuturePage';
import {
  bossPagePath,
  bossTacticsHref,
  groupRows,
  PAGE_SIZE,
  type RaidRow,
  type RunSpan,
  rowArmors,
  seasonDates,
} from '../../raids';
import { numberText } from '../../rankingCurve';
import { readSearch, searchAddress } from '../../rankingSearch';
import { statsFrom } from '../../statsOrigin';
import { bossPictures } from '../../tactic/editor/preview';
import { dateRangeText } from '../../tactic/format';
import { useEntryState } from '../../useScrollPlace';
import { useGameButton } from '../GameButton';
import { BossArmorIcon } from '../GameIcons';
import { KindWord } from '../KindWord';
import { ForecastTag, SoonTag, Tag } from '../Tag';
import { DifficultyWord } from './BossStats';

const GROUPS = [
  ['now', '진행 중'],
  ['soon', '예정'],
  ['past', '지난 시즌'],
] as const;

/**
 * The season rows of 시즌·보스 정보 (direction.md 88.2): 진행 중, 예정 and 지난 시즌, each under
 * a month-head style heading; a group with no row is not drawn; a lone 진행 중 row is the hero
 * card. 지난 시즌 shows 20 rows, then "더 보기" adds 20.
 */
export function RaidGroups({
  rows,
  cuts,
}: {
  rows: readonly RaidRow[];
  cuts: ReadonlyMap<number, number> | null;
}) {
  // Per history entry, so Back (or 보스 통계's 「‹ 시즌 정보」) finds the rows it showed (88.19).
  const [shown, setShown] = useEntryState('raids-shown', PAGE_SIZE);
  const more = useGameButton('sub');
  const groups = groupRows(rows);
  return (
    <>
      {GROUPS.map(([state, title]) => {
        const all = groups[state];
        if (all.length === 0) return null;
        const list = state === 'past' ? all.slice(0, shown) : all;
        return (
          <section key={state} className="raid-group" aria-label={title}>
            <h2 className="future-month">{title}</h2>
            <ul className={`raid-list${state === 'now' && list.length === 1 ? ' is-single' : ''}`}>
              {list.map((row) => (
                <RaidRowView key={row.season.id} row={row} cut={cuts?.get(row.season.id) ?? null} />
              ))}
            </ul>
            {list.length < all.length && (
              <p className="raid-more">
                <button
                  type="button"
                  className={more.className}
                  style={more.style}
                  onClick={() => setShown(shown + PAGE_SIZE)}
                >
                  더 보기
                </button>
                <span className="raid-count">
                  {list.length} / {all.length}
                </span>
              </p>
            )}
          </section>
        );
      })}
    </>
  );
}

/**
 * Each season's Japanese platinum cut by season id (88.13 "The season card"), the seasons with
 * ranking data (88.19): null until the answer comes, empty when it fails, as the line is extra on
 * the card.
 */
export function useRankingCuts(): ReadonlyMap<number, number> | null {
  const [cuts, setCuts] = useState<ReadonlyMap<number, number> | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetchRankingSeasons(controller.signal)
      .then((answer) => {
        if (controller.signal.aborted) return;
        setCuts(
          new Map(
            answer.seasons.flatMap((each) =>
              each.cut != null ? [[each.seasonId, each.cut] as const] : [],
            ),
          ),
        );
      })
      .catch(() => {
        if (!controller.signal.aborted) setCuts(new Map());
      });
    return () => controller.abort();
  }, []);
  return cuts;
}

function RaidRowView({ row, cut }: { row: RaidRow; cut: number | null }) {
  const { season, boss } = row;
  const grand = season.content === 'grand_assault';
  const pictures = bossPictures(boss, 'normal', season.terrain);
  const classes = ['raid-row', grand ? 'k-grand' : 'k-total', row.forecast && 'is-forecast'];
  const { jp, kr } = seasonDates(row);
  const text = (run: RunSpan) => dateRangeText(run.startsAt, run.endsAt);
  const location = useLocation();
  return (
    <li className={classes.filter(Boolean).join(' ')}>
      <p className="raid-kind">
        <KindWord content={season.content} />
        {row.state === 'now' && (
          <Tag tone="good" look="soft" size="s">
            진행 중
          </Tag>
        )}
        {row.state === 'soon' && <SoonTag size="s" />}
        <span className="raid-date">
          <span className="raid-muted">한국</span>
          <span>{text(kr)}</span>
          {kr.kind === 'forecast' && <ForecastTag />}
        </span>
      </p>
      {jp && <p className="raid-jp raid-muted">일본 {text(jp)}</p>}
      <RaidCardView
        card={{
          tone: 'boss',
          name: boss.name,
          season: row.display,
          armorTypes: rowArmors(row),
          subArmor: !grand,
          attackType: boss.attackTypeInsane ?? null,
          attackHint: '인세인 이상',
          terrain: season.terrain,
          ground: season.terrain,
          boss: {
            name: boss.name,
            portraitUrl: pictures.portraitUrl,
            lobbyBgUrl: pictures.lobbyBgUrl,
            portraitFace: pictures.portraitFace,
          },
          rules: [],
        }}
      />
      {grand && season.armorTypes.length > 0 && (
        <ul className="raid-open" aria-label="방어 타입별 열린 난이도">
          {season.armorTypes.map((each) => (
            <li key={each.armorType}>
              <BossArmorIcon armorType={each.armorType} />
              {ARMOR_TYPE_LABELS[each.armorType]}{' '}
              <b>
                <DifficultyWord difficulty={each.openDifficulty} />
              </b>
            </li>
          ))}
        </ul>
      )}
      <p className="raid-actions">
        <Link className="text-action" to={bossPagePath(boss.key)}>
          보스 정보
        </Link>
        {/* By boss only (88.6). */}
        <Link className="text-action" to={bossTacticsHref(boss.key)}>
          이 보스 택틱 보기
        </Link>
      </p>
      {/* The card's last row: its own Japanese run's cut (88.13) and the way into its statistics
          (88.19); none without a stored cut. */}
      {cut !== null && (
        <p className="raid-jpcut">
          <span className="raid-muted">일본 플래티넘 컷</span>
          <b>{numberText(cut)}점</b>
          <Link
            className="text-action raid-stats-card-link"
            to={searchAddress({ ...readSearch(''), boss: boss.key, season: season.id })}
            state={statsFrom(location)}
          >
            통계 보기{'\u00a0'}
            <span aria-hidden="true">›</span>
          </Link>
        </p>
      )}
    </li>
  );
}
