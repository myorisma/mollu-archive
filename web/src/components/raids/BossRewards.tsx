import { type CSSProperties, useEffect, useId, useRef, useState } from 'react';
import {
  ApiError,
  type Boss,
  fetchBossRewards,
  type RaidGrade,
  type BossRewards as Rewards,
} from '../../api';
import { CONTENT_LABELS } from '../../labels';
import { newestFirst, type RaidContent, type RaidRow } from '../../raids';
import { dateRangeText } from '../../tactic/format';
import { Dropdown } from '../Dropdown';
import { useGameButton } from '../GameButton';
import { KindWord } from '../KindWord';
import { usePicture } from '../StudentFace';

const GRADE_LABELS: Record<RaidGrade, string> = {
  platinum: '플래티넘',
  gold: '골드',
  silver: '실버',
  bronze: '브론즈',
};

/** The first tiers of 점수 보상 before 「모든 구간 보기」 (88.8). */
const FIRST_TIERS = 12;

const number = (value: number) => value.toLocaleString('ko-KR');

export type RewardsAnswer = {
  rewards: Rewards | 'failed' | null;
  retrying: boolean;
  retry: () => void;
};

/** The boss's rewards, asked by the page, which shows the 보상 tab only when there are some (88.16). */
export function useBossRewards(bossKey: string): RewardsAnswer {
  const [rewards, setRewards] = useState<Rewards | 'failed' | null>(null);
  const [reloads, setReloads] = useState(0);
  const [retrying, setRetrying] = useState(false);
  // [reloads] is in the list to ask again after a failure.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    const controller = new AbortController();
    // A retry keeps the failed panel, busy, until the answer comes (rules §12).
    setRewards((before) => (before === 'failed' ? before : null));
    fetchBossRewards(bossKey, controller.signal)
      .then((answer) => {
        if (controller.signal.aborted) return;
        setRewards(answer);
        setRetrying(false);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setRetrying(false);
        // An unknown boss is a 404: the page says so from the boss list, so nothing here.
        setRewards(
          error instanceof ApiError && error.status === 404
            ? { rankRewards: [], trophies: [], scoreRewards: [] }
            : 'failed',
        );
      });
    return () => controller.abort();
  }, [bossKey, reloads]);
  const retry = () => {
    if (retrying) return;
    setRetrying(true);
    setReloads((n) => n + 1);
  };
  return { rewards, retrying, retry };
}

/** Whether [rewards] has anything [BossRewards] draws: 순위 보상, or 점수 보상 of a Korean season. */
export function hasBossRewards(rewards: Rewards, rows: readonly RaidRow[]): boolean {
  const seasons = new Set(
    rewards.scoreRewards.filter((each) => each.region === 'global').map((each) => each.seasonId),
  );
  return rewards.rankRewards.length > 0 || rows.some((row) => seasons.has(row.season.id));
}

/**
 * The boss page's 순위 보상 and 점수 보상 (spec 4.1; direction.md 88.8 to 88.10), the 보상 tab's
 * surface (88.16). Not drawn while loading, for an unknown boss, or with nothing to show; a load error is the
 * panel with 다시 불러오기 (rules §12).
 */
export function BossRewards({
  boss,
  rows,
  answer,
}: {
  boss: Boss;
  rows: readonly RaidRow[];
  answer: RewardsAnswer;
}) {
  const { rewards, retrying } = answer;
  // A retry pressed from the keyboard's place: once the panel goes, the focus goes to the first h2.
  const refocus = useRef(false);
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!refocus.current || rewards === null || rewards === 'failed') return;
    refocus.current = false;
    section.current?.querySelector<HTMLElement>('h2')?.focus();
  }, [rewards]);
  if (rewards === null) return null;
  if (rewards === 'failed')
    return (
      <section className="surface raid-rewards" aria-busy={retrying || undefined}>
        <div className="list-failed">
          <p role="alert" className="error">
            보상 정보를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.
          </p>
          <p>
            <button
              type="button"
              className="text-action"
              onClick={(event) => {
                if (retrying) return;
                refocus.current = document.activeElement === event.currentTarget;
                answer.retry();
              }}
            >
              {retrying ? '불러오는 중' : '다시 불러오기'}
            </button>
          </p>
        </div>
      </section>
    );
  const ordered = newestFirst(rows);
  // Only the Korean (global) tiers: a Japan set may differ (AI pick).
  const tiersOf = new Map(
    rewards.scoreRewards
      .filter((each) => each.region === 'global')
      .map((each) => [each.seasonId, each.tiers]),
  );
  const hasScores = ordered.some((row) => tiersOf.has(row.season.id));
  if (rewards.rankRewards.length === 0 && !hasScores) return null;
  return (
    <section ref={section} className="surface raid-rewards">
      {rewards.rankRewards.length > 0 && (
        <RankRewards boss={boss} rewards={rewards} open={openKinds(ordered)} />
      )}
      {hasScores && <ScoreRewards rows={ordered} tiersOf={tiersOf} />}
    </section>
  );
}

/**
 * The kinds open at first (88.10): those of the boss's current or next season, else the kind of its
 * newest Korean season (forecasts counted, the season list's order), else 총력전.
 */
function openKinds(ordered: readonly RaidRow[]): Set<RaidContent> {
  const live = ordered.filter((row) => row.state === 'now' || row.state === 'soon');
  const picked = live.length > 0 ? live : ordered.slice(0, 1);
  return new Set(picked.length > 0 ? picked.map((row) => row.season.content) : ['total_assault']);
}

function RankRewards({
  boss,
  rewards,
  open,
}: {
  boss: Boss;
  rewards: Rewards;
  open: Set<RaidContent>;
}) {
  const korean = rewards.rankRewards.filter((table) => table.server === 'kr');
  const both = korean.length > 1;
  return (
    <>
      <h2 tabIndex={-1}>순위 보상</h2>
      <p className="raid-muted raid-rewards-note">모든 시즌 같음 · 트로피는 이 보스</p>
      {korean.map((table) => (
        <RankKind
          key={table.content}
          boss={boss}
          rewards={rewards}
          content={table.content}
          heading={both}
          folded={both && !open.has(table.content)}
        />
      ))}
    </>
  );
}

function RankKind({
  boss,
  rewards,
  content,
  heading,
  folded,
}: {
  boss: Boss;
  rewards: Rewards;
  content: RaidContent;
  heading: boolean;
  folded: boolean;
}) {
  const [shown, setShown] = useState(!folded);
  const id = useId();
  const fold = useGameButton('sub', { className: 'filter-detail-toggle' });
  const kr = rewards.rankRewards.find((each) => each.content === content && each.server === 'kr');
  const jp = rewards.rankRewards.find((each) => each.content === content && each.server === 'jp');
  if (!kr) return null;
  // Japan bands not known for the whole table: one note instead of a line per grade (88.10).
  const jpUnknown = jp?.grades.every((each) => each.fromRank == null) ?? false;
  const label = CONTENT_LABELS[content];
  return (
    <section className="raid-rank-part">
      {heading && (
        <h3>
          <KindWord content={content} piece />
        </h3>
      )}
      {folded && (
        <p className="raid-fold-row">
          <button
            type="button"
            {...fold}
            aria-expanded={shown}
            aria-controls={id}
            onClick={() => setShown(!shown)}
          >
            <span className="filter-detail-chevron" aria-hidden="true" />
            {label} 순위 보상 보기
          </button>
        </p>
      )}
      <div id={id} className="raid-rank-box" hidden={!shown}>
        {jpUnknown && <p className="raid-muted raid-rank-jp">일본 순위 구간은 확인 안 됨</p>}
        <div className="raid-rank-head" aria-hidden="true">
          <span>등급</span>
          <span>순위</span>
          <span>보상</span>
        </div>
        {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
        <ol className="raid-rank" role="list" aria-label={`${label} 순위 보상`}>
          {kr.grades.map((grade) => {
            const japan = jpUnknown ? undefined : jp?.grades.find((g) => g.grade === grade.grade);
            return (
              <li key={grade.grade}>
                <span className="raid-rank-grade">
                  <GradePicture url={grade.imageUrl} />
                  {GRADE_LABELS[grade.grade]}
                </span>
                <span className="raid-rank-bands">
                  <Band server="한국" from={grade.fromRank} to={grade.toRank} />
                  {japan && <Band server="일본" from={japan.fromRank} to={japan.toRank} />}
                </span>
                <span className="raid-rewards-items">
                  {grade.rewards.map((each, index) => (
                    <Reward
                      // biome-ignore lint/suspicious/noArrayIndexKey: the server's order is the key; a set may repeat a score or an item
                      key={`${index}-${each.kind}-${each.id}`}
                      name={each.name}
                      amount={each.amount}
                      url={each.imageUrl}
                      expires={each.expires}
                    />
                  ))}
                  {grade.trophies.map((trophy) => (
                    <Reward
                      key={`trophy-${trophy}`}
                      name={`${boss.name} ${GRADE_LABELS[trophy]} 트로피`}
                      amount={1}
                      url={trophyPicture(boss, rewards, trophy)}
                    />
                  ))}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

/** The trophy of the boss's first terrain, else of any terrain with a picture (AI pick). */
function trophyPicture(boss: Boss, rewards: Rewards, grade: RaidGrade): string | null {
  const ofGrade = rewards.trophies.filter((each) => each.grade === grade && each.imageUrl);
  return (
    (ofGrade.find((each) => each.terrain === boss.terrains[0]) ?? ofGrade[0])?.imageUrl ?? null
  );
}

/** A band line: 「한국 1~12,000위」, an open end 「100,001위~」, unknown 「확인 안 됨」. */
function Band({
  server,
  from,
  to,
}: {
  server: string;
  from: number | null | undefined;
  to: number | null | undefined;
}) {
  return (
    <span className="raid-rank-band">
      <span className="raid-rank-server">{server}</span>
      {from == null ? (
        <span className="raid-muted">확인 안 됨</span>
      ) : (
        `${number(from)}${to == null ? '위~' : `~${number(to)}위`}`
      )}
    </span>
  );
}

/**
 * 「{picture} {name} ×{amount}」 as one unit that never wraps inside (88.9). With the names taken
 * down, the picture and the amount alone (spec 11.1 "Takedown").
 */
function Reward({
  name,
  amount,
  url,
  expires = false,
}: {
  name: string | null | undefined;
  amount: number;
  url: string | null | undefined;
  expires?: boolean;
}) {
  const src = usePicture(url, 'background');
  // The picture as a CSS variable (rules §13); a missing one is the 24px square, same box.
  const picture = src
    ? ({ '--reward-picture': `url(${JSON.stringify(src)})` } as CSSProperties)
    : undefined;
  return (
    <span className="raid-reward">
      <span
        className={src ? 'raid-reward-picture has-picture' : 'raid-reward-picture'}
        style={picture}
        aria-hidden="true"
      />
      {name && (
        <span className="raid-reward-name" title={name}>
          {name}
        </span>
      )}
      <b>×{number(amount)}</b>
      {expires && <span className="raid-reward-expires">기한 있음</span>}
    </span>
  );
}

/** The grade picture before its word; none at all without one (88.10 "Grade pictures"). */
function GradePicture({ url }: { url: string | null | undefined }) {
  const src = usePicture(url, 'background');
  if (!src) return null;
  const picture = { '--grade-picture': `url(${JSON.stringify(src)})` } as CSSProperties;
  return <span className="raid-grade-picture has-picture" style={picture} aria-hidden="true" />;
}

function ScoreRewards({
  rows,
  tiersOf,
}: {
  rows: readonly RaidRow[];
  tiersOf: Map<number, Rewards['scoreRewards'][number]['tiers']>;
}) {
  // The season on now, else the newest one with tiers (88.8, AI pick for "newest").
  const first =
    rows.find((row) => row.state === 'now') ?? rows.find((row) => tiersOf.has(row.season.id));
  const [picked, setPicked] = useState(first?.season.id ?? null);
  const [all, setAll] = useState(false);
  const more = useGameButton('sub');
  const row = rows.find((each) => each.season.id === picked);
  const name = (each: RaidRow) =>
    `${CONTENT_LABELS[each.season.content]}${each.display ? ` 시즌 ${each.display}` : ''}`;
  const dates = (each: RaidRow) => dateRangeText(each.startsAt, each.endsAt);
  const tiers = (row && tiersOf.get(row.season.id)) ?? [];
  const shown = all ? tiers : tiers.slice(0, FIRST_TIERS);
  return (
    <>
      <h2 className="raid-score-title" tabIndex={-1}>
        점수 보상
      </h2>
      <div className="raid-score-picker">
        <Dropdown
          label="시즌"
          value={picked}
          options={rows.map((each) => ({
            value: each.season.id,
            // 「예상」 after a forecast, as the season list (88.6).
            label: `${name(each)} ${dates(each)}${each.forecast ? ' 예상' : ''}`,
            // Narrow (320, 88.8): the kind and 시즌 N, 예상 kept; the dates with the year on line 2.
            short: `${name(each)}${each.forecast ? ' 예상' : ''}`,
            detail: dates(each),
          }))}
          onChange={(value) => {
            setPicked(value);
            setAll(false);
          }}
        />
      </div>
      {row && tiers.length > 0 ? (
        <div className="raid-score-box">
          <div className="raid-score-head" aria-hidden="true">
            <span>점수</span>
            <span>보상</span>
            <span>점수</span>
            <span>보상</span>
          </div>
          {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
          <ol className="raid-scores" role="list" aria-label={`${name(row)} 점수 보상`}>
            {shown.map((tier, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: the server's order is the key; a set may repeat a score or an item
              <li key={`${index}-${tier.score}`}>
                <span className="raid-score">
                  {number(tier.score)}
                  <span className="visually-hidden">점 이상</span>
                </span>
                <span className="raid-rewards-items">
                  {tier.rewards.map((each, index) => (
                    <Reward
                      // biome-ignore lint/suspicious/noArrayIndexKey: the server's order is the key; a set may repeat a score or an item
                      key={`${index}-${each.kind}-${each.id}`}
                      name={each.name}
                      amount={each.amount}
                      url={each.imageUrl}
                    />
                  ))}
                </span>
              </li>
            ))}
          </ol>
          {tiers.length > FIRST_TIERS && (
            <p className="raid-more">
              <button
                type="button"
                className={more.className}
                style={more.style}
                onClick={() => setAll(!all)}
              >
                {all ? '접기' : '모든 구간 보기'}
              </button>
              {!all && (
                <span className="raid-count">
                  {FIRST_TIERS} / {tiers.length}
                </span>
              )}
            </p>
          )}
        </div>
      ) : (
        <p className="raid-muted">이 시즌의 점수 보상 정보가 없습니다.</p>
      )}
    </>
  );
}
