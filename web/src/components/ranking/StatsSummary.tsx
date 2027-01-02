import { type CSSProperties, type ReactNode, useEffect, useState } from 'react';
import {
  ApiError,
  type ArmorType,
  fetchRankingArmor,
  fetchRankingCompositions,
  fetchRankingSeason,
  fetchRankingStudents,
  type RankingArmor,
  type RankingCompositions,
  type RankingQuery,
  type RankingSeason,
  type RankingSeasonDetail,
  type RankingStudents,
  type Season,
} from '../../api';
import { ARMOR_TYPE_LABELS, TYPE_COLORS } from '../../labels';
import type { Curve } from '../../rankingCurve';
import { percent, type SeasonChoice } from '../../rankingSearch';
import {
  belowTorment,
  clearCount,
  hasDifficulties,
  type PartyBand,
  partyBands,
  pastCuts,
  teamsLeftOut,
  topDifficulty,
  typeCut,
} from '../../rankingStats';
import { portraitHref } from '../../studentDetail';
import { copulaOf } from '../../tactic/particles';
import { InlineHelp } from '../InlineHelp';
import { LoadFailed } from '../LoadFailed';
import { None } from '../raids/BossSeasons';
import { DifficultyWord } from '../raids/BossStats';
import { StudentChip } from '../StudentChip';
import { StudentPortrait, StudentPortraits } from '../StudentPortrait';
import { CompositionCard, type HandedParty, type ResultNames } from './RankingResults';
import { ScoreGraph } from './ScoreGraph';

const count = (value: number) => value.toLocaleString('ko-KR');

/** The 「?」 of a type's cut (88.17; spec 11.2: no grade of the game). */
const typeCutHelp = (rank: number) =>
  `그 타입 점수만으로 줄 세웠을 때 ${count(rank)}위의 점수예요. 게임의 등급은 아니고, 총합 컷과 순위가 다를 수 있어요.`;

/** The type colours of 88.17 "Colours"; 종합 is `--link`. */
const TONE = (armor: ArmorType | null) => (armor ? `--type-${TYPE_COLORS[armor]}` : '--link');

type Load<T> = T | 'loading' | 'failed';

/**
 * One answer per [key]; a new key starts loading again, an old answer never lands on it. The
 * second value asks again, for 다시 불러오기 (rules 12).
 */
function useLoad<T>(
  key: string,
  load: ((signal: AbortSignal) => Promise<T>) | null,
): [Load<T>, Retry] {
  const [answer, setAnswer] = useState<{ key: string; value: Load<T>; retrying?: boolean }>({
    key,
    value: 'loading',
  });
  const [loads, setLoads] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key names the load; loads asks again
  useEffect(() => {
    if (!load) return;
    const controller = new AbortController();
    // Asked again after a failure, the failure stays up, 「불러오는 중」 (rules 12).
    setAnswer((now) =>
      now.key === key && now.value === 'failed'
        ? { ...now, retrying: true }
        : { key, value: 'loading' },
    );
    load(controller.signal)
      .then((value) => setAnswer({ key, value }))
      .catch(() => {
        if (!controller.signal.aborted) setAnswer({ key, value: 'failed' });
      });
    return () => controller.abort();
  }, [key, loads]);
  const shown = answer.key === key;
  return [
    shown ? answer.value : 'loading',
    { run: () => setLoads((count) => count + 1), retrying: shown && answer.retrying === true },
  ];
}

type Retry = { run: () => void; retrying: boolean };

/** A card's load error (rules 12): the focus goes to the card's heading when it is answered. */
function CardFailed({ retry, heading }: { retry: Retry; heading: string }) {
  return (
    <LoadFailed
      message="통계를 불러오지 못했어요."
      retrying={retry.retrying}
      onRetry={retry.run}
      after={() => document.getElementById(heading)}
    />
  );
}

/** What the 요약 cards count: 플래티넘 안, or the difficulty with the most clears (88.17). */
export type SummaryBase = {
  query: Omit<RankingQuery, 'page'>;
  /** 「플래티넘 안 · 20,000위까지 · N개 기준」, or the difficulty's own line. */
  line: ReactNode;
  /** The clears the line names: the shares' base. */
  clears: number;
  platinum: boolean;
};

export type SummaryProps = {
  choice: SeasonChoice & { ranking: RankingSeason };
  choices: readonly SeasonChoice[];
  armor: ArmorType | null;
  /** The 요약 cards' base for one type or 총력전; null for 대결전 · 종합. */
  base: SummaryBase | null;
  names: ResultNames;
  students: ReadonlyMap<
    number,
    { name: string; collectionUrl?: string | null; imageUrl?: string | null }
  >;
  foot: (parties: HandedParty[]) => ReactNode;
  seeAll: (tab: 'comps' | 'usage') => void;
  openSeason: (seasonId: number) => void;
};

/**
 * 요약 (direction.md 88.17): 대결전 · 종합, 대결전 · one type, or 총력전, each from the season's
 * own answers. Each card loads by itself, so one slow answer holds no other card.
 */
export function StatsSummary(props: SummaryProps) {
  const { choice, armor } = props;
  const seasonId = choice.season.id;
  const [detail, reloadDetail] = useLoad(`${seasonId}`, (signal) =>
    fetchRankingSeason(seasonId, signal),
  );
  if (choice.season.content === 'grand_assault' && armor === null)
    return <GrandWhole {...props} detail={detail} reloadDetail={reloadDetail} />;
  return <OneBase {...props} detail={detail} reloadDetail={reloadDetail} />;
}

type DetailProps = { detail: Load<RankingSeasonDetail>; reloadDetail: Retry };

// 대결전 · 종합 -----------------------------------------------------------------------------------

function GrandWhole({
  choice,
  choices,
  detail,
  reloadDetail,
  students,
  openSeason,
}: SummaryProps & DetailProps) {
  const { ranking, season } = choice;
  const armors = season.armorTypes.map((each) => each.armorType);
  return (
    <>
      <section className="surface stat-card" aria-labelledby="stat-summary">
        <CardHead
          id="stat-summary"
          title="시즌 요약"
          base={`일본 서버 · 대결전 시즌 ${season.jp?.display ?? ''}`}
        />
        <div className="stat-cuts">
          <div className="stat-cut-lead">
            <p className="stat-cell-title">
              총합 플래티넘 컷 <span className="stat-muted">총점 기준</span>
            </p>
            <Cut rank={ranking.platinumRank} score={ranking.cut ?? null} />
          </div>
          <div className="stat-cut-types">
            <p className="stat-cell-title">
              타입별 플래티넘 컷 <span className="stat-muted">그 타입 점수 기준</span>
              <InlineHelp label="타입별 플래티넘 컷" lines={[typeCutHelp(ranking.platinumRank)]} />
            </p>
            <ul className="stat-type-cuts">
              {armors.map((armor) => {
                const cut = typeCut(ranking, armor);
                return (
                  <li key={armor} className="stat-type-cut">
                    <TypeName armor={armor} />
                    {cut === 'pending' ? (
                      <span className="stat-pending">자료 준비 중</span>
                    ) : (
                      <span className="stat-score">{cut === null ? '—' : count(cut)}</span>
                    )}
                  </li>
                );
              })}
            </ul>
            {ranking.armorCuts.length === 0 && <Later />}
          </div>
        </div>
        <Facts ranking={ranking} armors={armors} />
      </section>
      <section className="surface stat-card" aria-labelledby="stat-graphs">
        <CardHead
          id="stat-graphs"
          title="점수 분포"
          base="플래티넘 구간 · 각 그래프는 그 점수로 줄 세운 순위"
        />
        {detail === 'loading' ? (
          <p role="status">불러오는 중입니다.</p>
        ) : detail === 'failed' ? (
          <CardFailed retry={reloadDetail} heading="stat-graphs" />
        ) : (
          <ScoreGraph
            season={ranking}
            curve={detail.curve as unknown as Curve}
            scoreBars={detail.scoreBars ?? null}
            name={`일본 대결전 시즌 ${season.jp?.display ?? ''} 종합`}
            helpLabel="종합 점수 분포"
            title={
              <h3 className="stat-graph-title">
                <TypeName armor={null} />
                <span className="stat-muted">세 타입 점수 합계 · {count(ranking.runs)}개</span>
              </h3>
            }
          />
        )}
        <div className="stat-type-graphs">
          {armors.map((armor) => (
            <TypeGraph key={armor} season={season} ranking={ranking} armor={armor} small />
          ))}
        </div>
      </section>
      <section className="surface stat-card" aria-labelledby="stat-faces">
        <CardHead
          id="stat-faces"
          title="타입별 대표 학생"
          base={`총점 ${count(ranking.platinumRank)}위 안에서 출전율 높은 6명 · 조력 포함`}
        />
        <div className="stat-face-types">
          {armors.map((armor) => (
            <div key={armor} className="stat-face-type">
              <h3 className="stat-graph-title">
                <TypeName armor={armor} />
              </h3>
              <Faces season={season} ranking={ranking} armor={armor} students={students} />
            </div>
          ))}
        </div>
      </section>
      <PastCuts choice={choice} choices={choices} openSeason={openSeason} />
    </>
  );
}

// 대결전 · one type, and 총력전 --------------------------------------------------------------------

function OneBase(props: SummaryProps & DetailProps) {
  const { choice, choices, armor, base, detail, reloadDetail, names, students, foot, seeAll } =
    props;
  const { openSeason } = props;
  const { ranking, season } = choice;
  const grand = season.content === 'grand_assault';
  const left = teamsLeftOut(ranking);
  const bands =
    detail === 'loading' || detail === 'failed'
      ? detail
      : partyBands(detail.rankPartyCounts, armor);
  return (
    <>
      {!grand && <TotalCells ranking={ranking} />}
      <section className="surface stat-card" aria-labelledby="stat-graphs">
        <CardHead
          id="stat-graphs"
          title="점수 분포"
          base={
            grand && armor ? (
              <>
                {ARMOR_TYPE_LABELS[armor]} 점수로 줄 세운 순위
                <InlineHelp
                  label={`${ARMOR_TYPE_LABELS[armor]} 플래티넘 컷`}
                  lines={[typeCutHelp(ranking.platinumRank)]}
                />
              </>
            ) : undefined
          }
        />
        {grand && armor ? (
          <TypeGraph season={season} ranking={ranking} armor={armor} />
        ) : detail === 'loading' ? (
          <p role="status">불러오는 중입니다.</p>
        ) : detail === 'failed' ? (
          <CardFailed retry={reloadDetail} heading="stat-graphs" />
        ) : (
          <ScoreGraph
            season={ranking}
            curve={detail.curve as unknown as Curve}
            scoreBars={detail.scoreBars ?? null}
            name={`일본 시즌 ${season.jp?.display ?? ''}`}
            helpLabel="점수 분포"
            title={<span className="stat-muted">일본 서버 · 시즌 {season.jp?.display}</span>}
          />
        )}
      </section>
      <div className="stat-pair">
        <section className="surface stat-card" aria-labelledby="stat-faces">
          <CardHead
            id="stat-faces"
            title="대표 학생"
            base={`${grand ? '총점 ' : ''}${count(ranking.platinumRank)}위 안 · ${grand ? '그 타입 ' : ''}출전율 높은 6명`}
          />
          <Faces season={season} ranking={ranking} armor={armor} students={students} />
        </section>
        <section className="surface stat-card" aria-labelledby="stat-bands">
          <CardHead
            id="stat-bands"
            title="순위별 파티 수"
            base={grand ? '총점 1위부터 그 순위까지' : '1위부터 그 순위까지'}
          />
          {bands === 'loading' ? (
            <p role="status">불러오는 중입니다.</p>
          ) : bands === 'failed' ? (
            <CardFailed retry={reloadDetail} heading="stat-bands" />
          ) : (
            <Bands bands={bands} noTeams={left} />
          )}
        </section>
      </div>
      <div className="stat-pair">
        {left ? (
          <NoTeamsCard id="stat-comps" title="많이 쓴 편성" />
        ) : base ? (
          <TopCompositions choice={choice} base={base} names={names} foot={foot} seeAll={seeAll} />
        ) : (
          <NoClears id="stat-comps" title="많이 쓴 편성" />
        )}
        {left ? (
          <NoTeamsCard id="stat-usage" title="학생 사용률" />
        ) : base ? (
          <TopUsage choice={choice} base={base} names={names} seeAll={seeAll} />
        ) : (
          <NoClears id="stat-usage" title="학생 사용률" />
        )}
      </div>
      <PastCuts choice={choice} choices={choices} openSeason={openSeason} />
    </>
  );
}

/** A card with no clears to count: 88.14's empty state (88.17 "Without 플래티넘 안 rows"). */
function NoClears({ id, title }: { id: string; title: string }) {
  return (
    <section className="surface stat-card" aria-labelledby={id}>
      <CardHead id={id} title={title} />
      <div className="list-empty">
        <p className="list-empty-title">조건에 맞는 클리어가 없어요</p>
      </div>
    </section>
  );
}

function NoTeamsCard({ id, title }: { id: string; title: string }) {
  return (
    <section className="surface stat-card" aria-labelledby={id}>
      <CardHead id={id} title={title} />
      <NoTeams />
    </section>
  );
}

/** 「자료 없음」 with its reason, for a season without teams (88.17). No promise of an update. */
export function NoTeams() {
  return (
    <div className="list-empty">
      <p className="list-empty-title">자료 없음</p>
      <p className="list-empty-hint">이 시즌에는 쓸 수 있는 편성이 없습니다.</p>
    </div>
  );
}

/** 총력전's 시즌 요약: four cells of one size (88.17). */
function TotalCells({ ranking }: { ranking: RankingSeason }) {
  const shown = hasDifficulties(ranking);
  const clears = (difficulty: 'lunatic' | 'torment') => {
    const found = shown ? clearCount(ranking, null, difficulty) : null;
    return found ? `${count(found.count)}명${found.atLeast ? ' 이상' : ''}` : '—';
  };
  const cells: { title: ReactNode; value: string; rank?: number }[] = [
    {
      title: (
        <>
          <DifficultyWord difficulty="lunatic" /> 클리어
        </>
      ),
      value: clears('lunatic'),
    },
    {
      title: <>플래티넘 컷 · {count(ranking.platinumRank)}위</>,
      value: ranking.cut == null ? '—' : count(ranking.cut),
    },
    {
      title: (
        <>
          <DifficultyWord difficulty="torment" /> 클리어
        </>
      ),
      value: clears('torment'),
    },
    { title: '기록', value: `${count(ranking.runs)}개` },
  ];
  return (
    <section className="surface stat-card" aria-label="시즌 요약">
      <dl className="stat-cells">
        {cells.map((cell, at) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: four fixed cells
          <div key={at} className="stat-cell">
            <dt className="stat-cell-title">{cell.title}</dt>
            <dd className="stat-score">{cell.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

// Parts --------------------------------------------------------------------------------------------

function CardHead({ id, title, base }: { id: string; title: string; base?: ReactNode }) {
  return (
    <div className="stat-card-head">
      <h2 id={id} tabIndex={-1}>
        {title}
      </h2>
      {base && <p className="rank-base">{base}</p>}
    </div>
  );
}

function TypeName({ armor }: { armor: ArmorType | null }) {
  const tone = { '--stat-tone': `var(${TONE(armor)})` } as CSSProperties;
  return (
    <span className="stat-type" style={tone}>
      <span className="stat-dot" aria-hidden="true" />
      {armor ? ARMOR_TYPE_LABELS[armor] : '종합'}
    </span>
  );
}

function Cut({ rank, score }: { rank: number; score: number | null }) {
  return (
    <p className="stat-cut">
      <span className="stat-cut-rank">{count(rank)}위</span>
      <span className="stat-cut-score">{score == null ? '—' : count(score)}</span>
    </p>
  );
}

const Later = () => <p className="stat-muted stat-later">다음 자료 갱신 뒤에 보입니다.</p>;

/**
 * 대결전's line of facts (88.17): 「기록 N개」, the TORMENT clears per type, a type that stops below as
 * 「특수는 INSANE까지」, and that 대결전 has no LUNATIC; a season without difficulties has no counts.
 */
function Facts({ ranking, armors }: { ranking: RankingSeason; armors: ArmorType[] }) {
  const shown = hasDifficulties(ranking);
  const torment = armors.flatMap((armor) => {
    const found = shown ? clearCount(ranking, armor, 'torment') : null;
    return found
      ? [`${ARMOR_TYPE_LABELS[armor]} ${count(found.count)}명${found.atLeast ? ' 이상' : ''}`]
      : [];
  });
  const lower = armors.flatMap((armor) => {
    const top = shown ? topDifficulty(ranking, armor) : null;
    return top && belowTorment(top) ? [{ armor, top }] : [];
  });
  return (
    <p className="stat-facts">
      <span>
        기록 <b>{count(ranking.runs)}개</b>
      </span>
      {torment.length > 0 && (
        <span>
          <DifficultyWord difficulty="torment" /> 클리어 <b>{torment.join(' · ')}</b>
        </span>
      )}
      {lower.map(({ armor, top }) => (
        <span key={armor}>
          {copulaOf(ARMOR_TYPE_LABELS[armor], '은', '는')}{' '}
          <b>
            <DifficultyWord difficulty={top} />
          </b>
          까지
        </span>
      ))}
      {shown && (
        <span>
          대결전에는 <DifficultyWord difficulty="lunatic" /> 난이도가 없습니다
        </span>
      )}
    </p>
  );
}

/** One type's graph by its own scores and cut; 「자료 준비 중」 before the re-read. */
function TypeGraph({
  season,
  ranking,
  armor,
  small = false,
}: {
  season: Season;
  ranking: RankingSeason;
  armor: ArmorType;
  small?: boolean;
}) {
  const [answer, reload] = useLoad<RankingArmor | 'none'>(`${season.id} ${armor}`, (signal) =>
    fetchRankingArmor(season.id, armor, signal).catch((error) => {
      if (error instanceof ApiError && error.status === 404) return 'none';
      throw error;
    }),
  );
  const title = (
    <h3 className="stat-graph-title">
      <TypeName armor={armor} />
      {answer !== 'loading' && answer !== 'failed' && answer !== 'none' && (
        <span className="stat-muted">그 타입을 한 기록 {count(answer.runs)}개</span>
      )}
    </h3>
  );
  const box = (body: ReactNode) => (
    <div className={small ? 'stat-type-graph is-small' : 'stat-type-graph'}>{body}</div>
  );
  if (answer === 'loading')
    return box(
      <>
        {title}
        <p role="status">불러오는 중입니다.</p>
      </>,
    );
  if (answer === 'failed')
    return box(
      <>
        {title}
        <CardFailed retry={reload} heading="stat-graphs" />
      </>,
    );
  if (answer === 'none')
    return box(
      <>
        {title}
        <p className="stat-pending">자료 준비 중</p>
        <Later />
      </>,
    );
  return box(
    <ScoreGraph
      season={{ ...ranking, cut: answer.cut ?? null }}
      curve={answer.curve as unknown as Curve}
      scoreBars={answer.scoreBars}
      name={`일본 대결전 시즌 ${season.jp?.display ?? ''} ${ARMOR_TYPE_LABELS[armor]}`}
      helpLabel={`${ARMOR_TYPE_LABELS[armor]} 점수 분포`}
      title={title}
      small={small}
      tone={TONE(armor)}
    />,
  );
}

/** 대표 학생 (88.17): the six most used inside platinum, with their 조력 share; 「자료 준비 중」 without. */
function Faces({
  season,
  ranking,
  armor,
  students,
}: {
  season: Season;
  ranking: RankingSeason;
  armor: ArmorType | null;
  students: SummaryProps['students'];
}) {
  const within = ranking.platinumTeamClears.some(
    (each) => (each.armorType ?? null) === armor && each.clears > 0,
  );
  const [answer, reload] = useLoad<RankingStudents>(
    `${season.id} ${armor} faces`,
    within
      ? (signal) =>
          fetchRankingStudents(
            season.id,
            { armorType: armor ?? undefined, within: 'platinum' },
            signal,
          )
      : null,
  );
  // Teams left out: nothing will come with the next update.
  if (!within && teamsLeftOut(ranking)) return <p className="stat-pending">자료 없음</p>;
  if (!within)
    return (
      <div className="stat-faces-pending">
        <p className="stat-pending">자료 준비 중</p>
        <Later />
      </div>
    );
  if (answer === 'loading') return <p role="status">불러오는 중입니다.</p>;
  if (answer === 'failed') return <CardFailed retry={reload} heading="stat-faces" />;
  return (
    <div className="stat-faces">
      <StudentPortraits>
        {answer.students.slice(0, 6).map((usage) => {
          const student = students.get(usage.studentId);
          return (
            <StudentPortrait
              key={usage.studentId}
              name={student?.name ?? `학생 ${usage.studentId}`}
              collectionUrl={student?.collectionUrl}
              imageUrl={student?.imageUrl}
              size="small"
              to={portraitHref({ id: usage.studentId, name: student?.name })}
              caption={
                <>
                  <span className="stat-face-share">{percent(usage.clears, answer.clears)}</span>
                  <span className="stat-face-assist">
                    조력 {percent(usage.assistClears, answer.clears)}
                  </span>
                </>
              }
            />
          );
        })}
      </StudentPortraits>
    </div>
  );
}

const BAND_PARTS = ['1파티', '2파티', '3파티 이상'];

/** 순위별 파티 수 (88.17): a stacked bar and three shares per band, the legend under them. */
function Bands({ bands, noTeams }: { bands: PartyBand[]; noTeams: boolean }) {
  return (
    <div className="stat-bands">
      {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
      <ul className="stat-band-rows" role="list">
        {bands.map((band) => (
          <li key={band.rankTo} className="stat-band">
            <span className="stat-band-label">{count(band.rankTo)}위</span>
            {band.state === 'shown' ? (
              <>
                <span className="stat-band-bar" aria-hidden="true">
                  {band.widths.map((width, at) => {
                    const part = { '--part': `${width}%` } as CSSProperties;
                    return (
                      <span
                        key={BAND_PARTS[at]}
                        className={`stat-band-part is-${at + 1}`}
                        style={part}
                      />
                    );
                  })}
                </span>
                <span className="stat-band-shares">
                  {band.shares.map((share, at) => (
                    <span key={BAND_PARTS[at]}>
                      <span className="visually-hidden">{BAND_PARTS[at]} </span>
                      {share}
                    </span>
                  ))}
                </span>
              </>
            ) : (
              <span className="stat-pending stat-band-none">
                {band.state === 'pending' && !noTeams ? '자료 준비 중' : '자료 없음'}
              </span>
            )}
          </li>
        ))}
      </ul>
      <p className="stat-band-legend" aria-hidden="true">
        {BAND_PARTS.map((part, at) => (
          <span key={part}>
            <span className={`stat-band-key is-${at + 1}`} />
            {part}
          </span>
        ))}
      </p>
    </div>
  );
}

function TopCompositions({
  choice,
  base,
  names,
  foot,
  seeAll,
}: Pick<SummaryProps, 'names' | 'foot' | 'seeAll'> & {
  choice: SummaryProps['choice'];
  base: SummaryBase;
}) {
  const seasonId = choice.season.id;
  const [answer, reload] = useLoad<RankingCompositions>(
    `${seasonId} ${JSON.stringify(base.query)} comps`,
    (signal) => fetchRankingCompositions(seasonId, { ...base.query, page: 1 }, signal),
  );
  return (
    <section className="surface stat-card" aria-labelledby="stat-comps">
      <CardHead
        id="stat-comps"
        title={base.platinum ? '플래티넘 안 많이 쓴 편성' : '많이 쓴 편성'}
        base={base.line}
      />
      {answer === 'loading' ? (
        <p role="status">불러오는 중입니다.</p>
      ) : answer === 'failed' ? (
        <CardFailed retry={reload} heading="stat-comps" />
      ) : answer.items.length === 0 ? (
        <p className="stat-pending">조건에 맞는 클리어가 없어요</p>
      ) : (
        <>
          {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
          <ol className="rank-items" role="list">
            {answer.items.slice(0, 3).map((composition, at) => (
              <CompositionCard
                // biome-ignore lint/suspicious/noArrayIndexKey: a place on one answer is its key
                key={at}
                place={at + 1}
                composition={composition}
                base={base.clears}
                names={names}
                foot={foot}
              />
            ))}
          </ol>
          <p className="stat-more">
            <button type="button" className="text-action" onClick={() => seeAll('comps')}>
              많이 쓴 편성 모두 보기 ›
            </button>
          </p>
        </>
      )}
    </section>
  );
}

function TopUsage({
  choice,
  base,
  names,
  seeAll,
}: Pick<SummaryProps, 'names' | 'seeAll'> & { choice: SummaryProps['choice']; base: SummaryBase }) {
  const seasonId = choice.season.id;
  const [answer, reload] = useLoad<RankingStudents>(
    `${seasonId} ${JSON.stringify(base.query)} usage`,
    (signal) => fetchRankingStudents(seasonId, base.query, signal),
  );
  return (
    <section className="surface stat-card" aria-labelledby="stat-usage">
      <CardHead
        id="stat-usage"
        title={base.platinum ? '플래티넘 안 학생 사용률' : '학생 사용률'}
        base={base.line}
      />
      {answer === 'loading' ? (
        <p role="status">불러오는 중입니다.</p>
      ) : answer === 'failed' ? (
        <CardFailed retry={reload} heading="stat-usage" />
      ) : answer.clears === 0 ? (
        <p className="stat-pending">조건에 맞는 클리어가 없어요</p>
      ) : (
        <>
          {/* The list's own width folds the bar under the name, as 학생 사용률 (88.14). */}
          <div className="rank-usage-list">
            {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
            <ul className="rank-usage-rows stat-usage-rows" role="list">
              {answer.students.slice(0, 6).map((usage) => {
                const student = names.student(usage.studentId);
                const share = percent(usage.clears, answer.clears);
                const bar = { '--share': share } as CSSProperties;
                return (
                  <li key={usage.studentId} className="rank-usage-row">
                    <span className="rank-usage-who">
                      <StudentChip student={student} tacticRole={student.role} />
                    </span>
                    <span className="rank-usage-bar" style={bar} />
                    <span className="rank-usage-share">{share}</span>
                    <span />
                  </li>
                );
              })}
            </ul>
          </div>
          <p className="stat-more">
            <button type="button" className="text-action" onClick={() => seeAll('usage')}>
              학생 사용률 모두 보기 ›
            </button>
          </p>
        </>
      )}
    </section>
  );
}

/**
 * 「이 보스의 지난 플래티넘 컷」 (대결전) or 「이 보스의 지난 시즌」 (총력전), 88.17: one row per season
 * with ranking data, newest first, the shown one marked; a row opens its season.
 */
function PastCuts({
  choice,
  choices,
  openSeason,
}: Pick<SummaryProps, 'choice' | 'choices' | 'openSeason'>) {
  const content = choice.season.content;
  const grand = content === 'grand_assault';
  const { rank, armors, rows } = pastCuts(choices, content);
  const rankMark = (other: number | null) =>
    other === null ? null : <span className="stat-muted"> ({count(other)}위)</span>;
  const clears = (ranking: RankingSeason, difficulty: 'lunatic' | 'torment') => {
    const found = hasDifficulties(ranking) ? clearCount(ranking, null, difficulty) : null;
    return found ? `${count(found.count)}명${found.atLeast ? ' 이상' : ''}` : <None />;
  };
  const heads = grand
    ? ['시즌', `총합 · ${count(rank)}위`, ...armors.map((armor) => ARMOR_TYPE_LABELS[armor])]
    : ['시즌', `플래티넘 컷 · ${count(rank)}위`, 'LUNATIC', 'TORMENT'];
  const title = grand ? '이 보스의 지난 플래티넘 컷' : '이 보스의 지난 시즌';
  return (
    <section className="surface stat-card" aria-labelledby="stat-past">
      <CardHead id="stat-past" title={title} />
      <table className={grand ? 'stat-past is-grand' : 'stat-past'}>
        <thead>
          <tr>
            {heads.map((head, at) => (
              <th key={head} scope="col">
                {at >= 2 && !grand ? (
                  <DifficultyWord difficulty={at === 2 ? 'lunatic' : 'torment'} />
                ) : (
                  head
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ choice: row, otherRank, cuts }) => {
            const current = row.season.id === choice.season.id;
            const cells: ReactNode[] = grand
              ? [
                  <>
                    {row.ranking.cut == null ? <None /> : count(row.ranking.cut)}
                    {rankMark(otherRank)}
                  </>,
                  ...armors.map((armor, at) => {
                    const cut = cuts[at];
                    if (cut === undefined)
                      return (
                        <span key={armor}>
                          <None />
                        </span>
                      );
                    return cut === 'pending' ? (
                      <span key={armor} className="stat-muted">
                        준비 중
                      </span>
                    ) : (
                      <span key={armor}>
                        {cut === null ? <None /> : count(cut)}
                        {rankMark(otherRank)}
                      </span>
                    );
                  }),
                ]
              : [
                  <>
                    {row.ranking.cut == null ? <None /> : count(row.ranking.cut)}
                    {rankMark(otherRank)}
                  </>,
                  clears(row.ranking, 'lunatic'),
                  clears(row.ranking, 'torment'),
                ];
            return (
              <tr
                key={row.season.id}
                className={current ? 'is-current' : undefined}
                onClick={() => openSeason(row.season.id)}
              >
                <th scope="row" data-l={heads[0]}>
                  <button
                    type="button"
                    className="text-action stat-past-season"
                    aria-current={current ? 'true' : undefined}
                    onClick={(event) => {
                      event.stopPropagation();
                      openSeason(row.season.id);
                    }}
                  >
                    {row.short}
                  </button>
                </th>
                {cells.map((cell, at) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: the columns are fixed
                  <td key={at} data-l={heads[at + 1]}>
                    {cell}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
