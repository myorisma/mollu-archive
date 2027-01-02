import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import {
  type Boss,
  type ForecastItem,
  fetchBosses,
  fetchForecast,
  fetchSeasons,
  type Season,
} from '../api';
import { BossPicker } from '../components/BossPicker';
import { Toggles } from '../components/list/FilterPanel';
import { RaidGroups, useRankingCuts } from '../components/raids/RaidRows';
import { Tag } from '../components/Tag';
import { CONTENT_LABELS } from '../labels';
import {
  bossPagePath,
  RAIDS_PATH,
  type RaidContent,
  type RaidFilter,
  raidFilterQuery,
  raidRows,
  readRaidFilter,
} from '../raids';
import { STATS_PATH } from '../rankingSearch';
import { statsFrom } from '../statsOrigin';
import { useArrivalFocus } from '../useArrivalFocus';
import { useScrollPlace } from '../useScrollPlace';

export type RaidData = { seasons: Season[]; bosses: Boss[]; forecast: ForecastItem[] };

type Answer = { status: 'loaded'; data: RaidData } | { status: 'failed' };

const CONTENTS = (Object.keys(CONTENT_LABELS) as RaidContent[]).map((value) => ({
  value,
  label: CONTENT_LABELS[value],
}));

/**
 * The seasons, the bosses and the 미래시's items (for the Korean runs of Japan-only seasons), asked
 * once per [reloads] (88.2: `GET /seasons` is one list). A
 * failure answers `failed`; [reloads] going up asks again.
 */
export function useRaidData(reloads: number): Answer | null {
  const [answer, setAnswer] = useState<Answer | null>(null);
  // [reloads] is in the list to ask again after a failure.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    const controller = new AbortController();
    setAnswer(null);
    Promise.all([
      fetchSeasons({}, controller.signal),
      fetchBosses(controller.signal),
      fetchForecast(controller.signal),
    ])
      .then(([seasons, bosses, forecast]) => {
        if (!controller.signal.aborted)
          setAnswer({
            status: 'loaded',
            data: { seasons: seasons.seasons, bosses: bosses.bosses, forecast: forecast.items },
          });
      })
      .catch(() => {
        if (!controller.signal.aborted) setAnswer({ status: 'failed' });
      });
    return () => controller.abort();
  }, [reloads]);
  return answer;
}

/** The load error panel of 88.2 (rules §12), with "다시 불러오기". */
export function RaidsFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="list-failed">
      <p role="alert" className="error">
        시즌 정보를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.
      </p>
      <p>
        <button type="button" className="text-action" onClick={onRetry}>
          다시 불러오기
        </button>
      </p>
    </div>
  );
}

/**
 * `/raids`, 시즌 정보 (spec 7, direction.md 88.2, 88.12; beta): every 총력전 and 대결전 season Korea
 * has or is predicted to have, in 진행 중, 예정 and 지난 시즌, filtered by 콘텐츠 and 보스 in the
 * address. Everyone sees it.
 */
export function RaidsPage() {
  const heading = useRef<HTMLHeadingElement>(null);
  useArrivalFocus(heading);
  const navigate = useNavigate();
  const location = useLocation();
  const filter = readRaidFilter(location.search);
  const [reloads, setReloads] = useState(0);
  const answer = useRaidData(reloads);
  const cuts = useRankingCuts();
  // Back from 보스 통계's 「‹ 시즌 정보」 or Back comes to the same place, once the cut lines are in.
  useScrollPlace(answer?.status === 'loaded' && cuts !== null);
  const set = (next: RaidFilter) =>
    navigate(`${RAIDS_PATH}${raidFilterQuery(next)}`, { replace: true });
  const reset = () => {
    heading.current?.focus();
    set({ content: null, boss: null });
  };
  const filtered = filter.content !== null || filter.boss !== null;
  const now = new Date();

  return (
    <div className="raids">
      <title>시즌 정보 · 몰루 아카이브</title>
      <div className="raid-title">
        <h1 ref={heading} tabIndex={-1}>
          시즌 정보
        </h1>
        {/* Every beta page: the soft info tag after the h1, as 보물찾기. */}
        <Tag tone="info" look="soft" size="s">
          beta
        </Tag>
        <StatsHeadLink />
      </div>
      <div className="filter-row raid-filters">
        <Toggles
          label="콘텐츠"
          value={filter.content}
          options={CONTENTS}
          onChange={(content) => set({ ...filter, content })}
        />
        <BossPicker
          className="mini-field filter-boss"
          label="보스"
          bosses={answer?.status === 'loaded' ? answer.data.bosses : []}
          value={filter.boss}
          onChange={(boss) => set({ ...filter, boss })}
          empty={answer === null ? '불러오는 중' : '전체'}
          emptyOption
          disabled={answer === null}
        />
        {filter.boss && answer?.status === 'loaded' && (
          <Link className="text-action" to={bossPagePath(filter.boss)}>
            보스 정보
          </Link>
        )}
        {filtered && (
          <button type="button" className="text-action raid-reset" onClick={reset}>
            초기화
          </button>
        )}
      </div>
      {answer === null && <p role="status">불러오는 중입니다.</p>}
      {answer?.status === 'failed' && <RaidsFailed onRetry={() => setReloads((n) => n + 1)} />}
      {answer?.status === 'loaded' && (
        <RaidList data={answer.data} filter={filter} now={now} onReset={reset} cuts={cuts} />
      )}
    </div>
  );
}

/**
 * 「보스 통계 ›」 at the h1 row's end on /raids and /bosses (direction.md 88.19): `/stats` with no
 * query, as the menu item was, remembering this page for its back link.
 */
export function StatsHeadLink() {
  const location = useLocation();
  return (
    <Link className="text-action raid-stats-link" to={STATS_PATH} state={statsFrom(location)}>
      보스 통계 ›
    </Link>
  );
}

function RaidList({
  data,
  filter,
  now,
  onReset,
  cuts,
}: {
  data: RaidData;
  filter: RaidFilter;
  now: Date;
  onReset: () => void;
  cuts: ReadonlyMap<number, number> | null;
}) {
  const all = raidRows(data.seasons, data.bosses, now, data.forecast);
  if (all.length === 0)
    return (
      <div className="list-empty">
        <p className="list-empty-title">아직 불러온 시즌이 없습니다.</p>
        <p className="list-empty-hint">시즌 정보는 하루 한 번 새로 불러옵니다.</p>
        <p>
          <Link className="text-action" to="/tactics">
            택틱 보기
          </Link>
        </p>
      </div>
    );
  const rows = all.filter(
    (row) =>
      (filter.content === null || row.season.content === filter.content) &&
      (filter.boss === null || row.boss.key === filter.boss),
  );
  if (rows.length === 0)
    return (
      <div className="list-empty">
        <p className="list-empty-title">조건에 맞는 시즌이 없습니다.</p>
        <p>
          <button type="button" className="text-action" onClick={onReset}>
            초기화
          </button>
        </p>
      </div>
    );
  // A new filter starts the paging over.
  return <RaidGroups key={raidFilterQuery(filter)} rows={rows} cuts={cuts} />;
}
