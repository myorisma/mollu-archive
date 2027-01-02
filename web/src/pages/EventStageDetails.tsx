import { type CSSProperties, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import {
  type EventCurrency,
  type EventStageDetail,
  fetchEventStage,
  type StageReward,
  type StageRun,
} from '../api';
import { useGameButton } from '../components/GameButton';
import { TerrainIcon, useIcons } from '../components/GameIcons';
import { useLoginPopup } from '../components/LoginPopup';
import { usePicture } from '../components/StudentFace';
import { ForecastTag, Tag } from '../components/Tag';
import { type BonusRates, bonusAdded, isBonusReward } from '../eventBonus';
import {
  bonusLabel,
  chanceText,
  currencyTitle,
  type EventStage,
  rewardAmount,
  stageEnemies,
  stageGoal,
  stageNumberName,
} from '../events';
import {
  BOSS_ATTACK_COLORS,
  BOSS_ATTACK_LABELS,
  ENEMY_SIZE_LABELS,
  REWARD_KIND_LABELS,
  STAGE_ARMOR_COLORS,
  STAGE_ARMOR_LABELS,
  TERRAIN_LABELS,
} from '../labels';
import { StageArmors } from './EventPageBlocks';
import { TypeBadge } from './StudentDetailPage';

// The details of one chosen stage (direction.md 90.9; spec 7 "Stage details"). An enemy without a
// name (none stored, or taken down) is called by its place in the list (rules §13).
// A reward tile shows its picture, else its name's first letter, else its kind word.

export type StageAnswer =
  | { stageId: number; status: 'loading' }
  | { stageId: number; status: 'loaded'; detail: EventStageDetail }
  | { stageId: number; status: 'failed' };

/** The chosen stage's details, read again when [reloads] grows; null while no stage is chosen. */
export function useStageDetail(
  eventId: number,
  stageId: number | null,
  reloads: number,
): StageAnswer | null {
  const [answer, setAnswer] = useState<StageAnswer | null>(null);
  // [reloads] is in the list to ask again after a failure.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    if (stageId === null) return;
    const controller = new AbortController();
    setAnswer({ stageId, status: 'loading' });
    fetchEventStage(eventId, stageId, controller.signal).then(
      (detail) => {
        if (!controller.signal.aborted) setAnswer({ stageId, status: 'loaded', detail });
      },
      () => {
        if (!controller.signal.aborted) setAnswer({ stageId, status: 'failed' });
      },
    );
    return () => controller.abort();
  }, [eventId, stageId, reloads]);
  return stageId === null || answer?.stageId !== stageId ? null : answer;
}

/** What is pressed open inside the details (90.9): one enemy or one random reward, or nothing. */
export type StageOpen = { kind: 'enemy' | 'reward'; index: number } | null;

/** The press state the two places of the details share (beside the list and under the row). */
export type StageDetailState = {
  open: StageOpen;
  setOpen: (open: StageOpen) => void;
  allEnemies: boolean;
  showAllEnemies: () => void;
  bonusOn: boolean;
  setBonusOn: (on: boolean) => void;
  /** The check was pressed while it could not work: its reason shows. */
  bonusAsked: boolean;
  askBonus: () => void;
};

/**
 * What 「이벤트 보너스 적용」 works with (spec 7; 90.9): the page's currencies, how the member's 내
 * 학생 read went, and the rates once it is ready; [retry] reads 내 학생 again.
 */
export type StageBonus = {
  currencies: readonly EventCurrency[];
  mine: 'ready' | 'loading' | 'failed';
  rates: BonusRates | null;
  guest: boolean;
  /** No run has started in Korea yet: the list is the forecast one (「예상」). */
  forecast: boolean;
  retry: () => void;
};

const ENEMIES_FIRST = 12;
/** From this many letters the panel's enemy name is one size smaller (rules §6; design 2026-12-27). */
const LONG_ENEMY_NAME = 17;

/**
 * The details card (90.9): the h4 with the kind and number, the name and the facts line; the
 * 추천 레벨, 지형 and 입장 비용; the ★ conditions and the 도전과제; then 보상 and 적 정보.
 */
export function StageDetails({
  stage,
  answer,
  run,
  state,
  bonus,
  guide = null,
  onRetry,
}: {
  stage: EventStage;
  answer: StageAnswer | null;
  run: 'first' | 'rerun';
  state: StageDetailState;
  bonus: StageBonus | null;
  /** A challenge's written guide, drawn in the panel (90.8). */
  guide?: ReactNode;
  onRetry: () => void;
}) {
  const id = useId();
  return (
    <section className="ev-detail" aria-labelledby={`${id}-head`}>
      <h4 id={`${id}-head`} className="ev-detail-head" tabIndex={-1}>
        <span className="ev-detail-no">{stageNumberName(stage)}</span>{' '}
        {stage.name && (
          <span className="ev-detail-name" title={stage.name}>
            {stage.name}
          </span>
        )}
      </h4>
      {answer?.status === 'failed' ? (
        <>
          <p role="alert" className="error">
            스테이지 정보를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.
          </p>
          <p>
            <button type="button" className="text-action" onClick={onRetry}>
              다시 불러오기
            </button>
          </p>
        </>
      ) : answer?.status !== 'loaded' ? (
        <p role="status">불러오는 중입니다.</p>
      ) : (
        <>
          <RunFacts run={shownRun(answer.detail, run)} />
          {/* A challenge's guide (90.8): first, or from 44rem of panel the left column, 3fr to 2fr. */}
          <div className="ev-detail-body">
            <div className={guide ? 'ev-detail-cols' : undefined}>
              {guide}
              <div className="ev-detail-rest">
                <RunDetails run={shownRun(answer.detail, run)} state={state} bonus={bonus} />
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}

const shownRun = (detail: { runs: StageRun[] }, run: 'first' | 'rerun') =>
  detail.runs.find((each) => each.runType === run) ?? detail.runs[0] ?? null;

/** Under the h4 the enemies' armour, then 추천 레벨, 지형 and 입장 비용 (90.9). */
function RunFacts({ run }: { run: StageRun | null }) {
  if (!run) return null;
  return (
    <>
      {/* Under the h4 only the enemies' armour (docs 726); level, terrain and the goal are below. */}
      {run.armorTypes.length > 0 && (
        <ul className="ev-facts">
          <StageArmors armorTypes={run.armorTypes} />
        </ul>
      )}
      <dl className="ev-detail-facts">
        <div>
          <dt>추천 레벨</dt>
          <dd>Lv.{run.level}</dd>
        </div>
        <div>
          <dt>지형</dt>
          <dd className="icon-name">
            <TerrainIcon terrain={run.terrain} />
            {TERRAIN_LABELS[run.terrain]}
          </dd>
        </div>
        <div>
          <dt>입장 비용</dt>
          <dd className="ev-cost">{entryCost(run.entryCost)}</dd>
        </div>
      </dl>
    </>
  );
}

function RunDetails({
  run,
  state,
  bonus,
}: {
  run: StageRun | null;
  state: StageDetailState;
  bonus: StageBonus | null;
}) {
  const id = useId();
  const more = useGameButton('sub', { small: true });
  const icons = useIcons();
  const openLogin = useLoginPopup();
  const bonusBox = useRef<HTMLInputElement>(null);
  // A panel opens after the whole list: bring it into view when the press left it below (90.9).
  useEffect(() => {
    if (state.open) document.getElementById(`${id}-pop`)?.scrollIntoView?.({ block: 'nearest' });
  }, [state.open, id]);
  if (!run) return <p className="ev-detail-none">이 스테이지의 자세한 정보가 아직 없어요.</p>;
  const goal = stageGoal(run);
  const enemies = stageEnemies(run.enemies);
  const shown = state.allEnemies ? enemies : enemies.slice(0, ENEMIES_FIRST);
  const press = (kind: 'enemy' | 'reward', index: number) =>
    state.setOpen(state.open?.kind === kind && state.open.index === index ? null : { kind, index });
  const isOpen = (kind: 'enemy' | 'reward', index: number) =>
    state.open?.kind === kind && state.open.index === index;
  const openReward = state.open?.kind === 'reward' ? run.rewards[state.open.index] : undefined;
  const openEnemy = state.open?.kind === 'enemy' ? enemies[state.open.index] : undefined;
  const rewardHead = openReward && rewardLine(openReward);
  const currencyIds = new Set(bonus?.currencies.map((currency) => currency.itemId));
  const hasCheck =
    bonus !== null && run.rewards.some((reward) => isBonusReward(reward, currencyIds));
  const rates = bonus?.rates ?? null;
  // Two or more currencies raised here need a party each: one run may not give them all (spec 7).
  const bonusItems = new Set(
    run.rewards.filter((reward) => isBonusReward(reward, currencyIds)).map((each) => each.itemId),
  );
  // aria-disabled does not stop a native box: while 내 학생 is not ready the press only asks why.
  const bonusOn = state.bonusOn && rates !== null;
  return (
    <>
      {/* A map stage has no ★ part and no empty heading (plan 8.3); its 도전과제 keeps its line. */}
      {run.starSeconds != null && (
        <>
          <h5 className="ev-detail-part">★ 조건</h5>
          <ul className="ev-stars">
            <li>모든 적 격파</li>
            <li>모든 학생 생존</li>
            <li>{run.starSeconds}초 안에 클리어</li>
          </ul>
        </>
      )}
      {goal && (
        <p className="ev-detail-goal">
          <span className="visually-hidden">도전과제: </span>
          <span aria-hidden="true">도전과제&nbsp;</span>
          {goal}
        </p>
      )}
      <div className="ev-reward-head">
        <h5 className="ev-detail-part">
          보상 <span className="ev-count">{run.rewards.length}개</span>
        </h5>
        {hasCheck && (
          <label className="check">
            <input
              ref={bonusBox}
              type="checkbox"
              checked={bonusOn}
              aria-disabled={rates === null || undefined}
              aria-describedby={rates === null && state.bonusAsked ? `${id}-why` : undefined}
              onChange={(event) =>
                rates === null ? state.askBonus() : state.setBonusOn(event.target.checked)
              }
            />
            이벤트 보너스 적용
          </label>
        )}
      </div>
      {/* The status line waits on the page, empty, so a screen reader reads the reason it gets. */}
      {bonus && hasCheck && bonus.mine !== 'ready' && (
        <div className="ev-bonus-why">
          <p id={`${id}-why`} role="status">
            {!state.bonusAsked
              ? null
              : bonus.mine === 'loading'
                ? '내 학생을 불러오는 중이에요'
                : '내 학생을 불러오지 못했어요'}
          </p>
          {state.bonusAsked && bonus.mine === 'failed' && (
            <button
              type="button"
              className="text-action"
              onClick={() => {
                // 다시 불러오기 removes itself: the focus waits on the check box.
                bonusBox.current?.focus();
                bonus.retry();
              }}
            >
              다시 불러오기
            </button>
          )}
        </div>
      )}
      {bonus && rates && hasCheck && bonusOn && (
        <>
          <p className="ev-rates">
            <span className="ev-rates-basis">
              {bonus.forecast && <ForecastTag />}
              <Tag tone="muted" look="soft" size="s">
                {rates.basis === 'party' ? '재화별 최고 파티 기준' : '최대 배율 기준'}
              </Tag>
            </span>
            {bonus.currencies.map((currency) => (
              <span key={currency.itemId} className="ev-rate" title={currencyTitle(currency)}>
                <span className="ev-rate-name">{currencyTitle(currency)}</span>{' '}
                <span className="ev-rate-value">
                  {bonusLabel(rates.rates.get(currency.itemId) ?? 0)}
                </span>
              </span>
            ))}
          </p>
          {bonusItems.size > 1 && (
            <p className="ev-rates-note">재화마다 파티가 달라 한 번에 모두 얻지 못할 수 있어요.</p>
          )}
          {bonus.guest && (
            <p className="ev-bonus-login">
              <button type="button" className="text-action" onClick={() => openLogin()}>
                로그인하면 내 학생으로 계산해요
              </button>
            </p>
          )}
        </>
      )}
      {run.rewards.length === 0 ? (
        <p className="ev-detail-none">보상 정보가 없어요.</p>
      ) : (
        <ul className="ev-tiles">
          {run.rewards.map((reward, index) => (
            // The API's order is the reward's place: the list never changes while it is shown.
            // biome-ignore lint/suspicious/noArrayIndexKey: see above
            <li key={index}>
              {reward.kind === 'group' ? (
                <button
                  type="button"
                  className="ev-reward is-random"
                  aria-expanded={isOpen('reward', index)}
                  aria-controls={`${id}-pop`}
                  onClick={() => press('reward', index)}
                >
                  <span className="ev-tile" aria-hidden="true">
                    ?
                  </span>
                  <Tag tone="info" look="soft" size="s">
                    랜덤
                  </Tag>{' '}
                  <span className="visually-hidden">보상</span>
                  <RewardTags reward={reward} />
                </button>
              ) : (
                <span className="ev-reward" title={rewardTitle(reward)}>
                  <RewardFace kind={reward.kind} name={reward.name} url={reward.imageUrl} />
                  <span className="ev-amount">{rewardAmount(reward)}</span>
                  <BonusPlus added={rates && bonusOn ? bonusAdded(reward, rates.rates) : 0} />
                  {reward.chanceBp != null && (
                    <span className="ev-chance">{chanceText(reward.chanceBp)}</span>
                  )}
                  <RewardTags reward={reward} />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {openReward && (
        <div id={`${id}-pop`} className="ev-pop">
          {rewardHead && <p className="ev-pop-line is-head">{rewardHead}</p>}
          {openReward.groupItems == null ? (
            <p className="ev-detail-none">어떤 보상이 나오는지 아직 정보가 없어요.</p>
          ) : (
            <ul className="ev-tiles is-small">
              {openReward.groupItems.map((item, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a group's items keep their order
                <li key={index} className="ev-reward" title={rewardTitle(item)}>
                  <RewardFace kind={item.kind} name={item.name} url={item.imageUrl} nameShown />
                  <span className="ev-amount">
                    {rewardAmount({ amount: item.amountMin, ...item })}
                  </span>
                  {item.name && <span className="ev-reward-name">{item.name}</span>}
                  {item.chanceBp != null && (
                    <span className="ev-chance">{chanceText(item.chanceBp)}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <h5 className="ev-detail-part">
        적 정보 <span className="ev-count">{enemies.length}종</span>
      </h5>
      {enemies.length === 0 ? (
        <p className="ev-detail-none">적 정보가 없어요.</p>
      ) : (
        <ul className="ev-tiles is-enemies">
          {shown.map((enemy, index) => (
            <li key={`${enemy.enemyId}-${enemy.level}-${enemy.grade}`}>
              <button
                type="button"
                className="ev-enemy"
                aria-expanded={isOpen('enemy', index)}
                aria-controls={`${id}-pop`}
                onClick={() => press('enemy', index)}
              >
                <EnemyTile url={enemy.iconUrl} name={enemy.name} place={index + 1} />
                <span className="ev-enemy-line">Lv.{enemy.level}</span>{' '}
                <span className="ev-enemy-line" title={enemy.name ?? undefined}>
                  {enemyName(enemy.name, index)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {enemies.length > shown.length && (
        <p className="ev-more-enemies">
          <button type="button" {...more} onClick={state.showAllEnemies}>
            {enemies.length - shown.length}종 더 보기
          </button>
        </p>
      )}
      {openEnemy && state.open && (
        <div id={`${id}-pop`} className="ev-pop">
          <p
            className={
              Array.from(openEnemy.name ?? '').length >= LONG_ENEMY_NAME
                ? 'ev-pop-name is-long'
                : 'ev-pop-name'
            }
            title={openEnemy.name ?? undefined}
          >
            {enemyName(openEnemy.name, state.open.index)}
          </p>
          <p className="ev-pop-line">Lv.{openEnemy.level}</p>
          {(openEnemy.attackType || openEnemy.armorType) && (
            <ul className="ev-pop-types">
              {openEnemy.attackType && (
                <TypeBadge
                  color={BOSS_ATTACK_COLORS[openEnemy.attackType]}
                  icon={icons?.type.attack ?? null}
                  hidden="공격 타입 "
                  word={BOSS_ATTACK_LABELS[openEnemy.attackType]}
                />
              )}
              {openEnemy.armorType && (
                <TypeBadge
                  color={STAGE_ARMOR_COLORS[openEnemy.armorType]}
                  icon={icons?.type.defense ?? null}
                  hidden="방어 타입 "
                  word={STAGE_ARMOR_LABELS[openEnemy.armorType]}
                />
              )}
            </ul>
          )}
          {openEnemy.size && (
            <p className="ev-pop-line">
              <span className="visually-hidden">크기 </span>
              {ENEMY_SIZE_LABELS[openEnemy.size]}
            </p>
          )}
          <dl className="ev-stats">
            {(
              [
                ['체력', openEnemy.hp],
                ['공격력', openEnemy.attack],
                ['방어력', openEnemy.defense],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  {value == null ? (
                    <>
                      <span aria-hidden="true">—</span>
                      <span className="visually-hidden">없음</span>
                    </>
                  ) : (
                    STAT.format(value)
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </>
  );
}

const STAT = new Intl.NumberFormat('ko-KR');

/** 「+9」 under a reward's amount while the check is on (90.9); an added 0 is not drawn. */
function BonusPlus({ added }: { added: number }) {
  if (added === 0) return null;
  return (
    <span className="ev-plus">
      <span className="visually-hidden">보너스 </span>+{STAT.format(added)}
    </span>
  );
}

/** A 56px tile (90.9): [src] whole, or [text] in the same box when there is none or it fails. */
function Tile({ src, text }: { src: string | null; text: ReactNode }) {
  const picture = src
    ? ({ '--tile-picture': `url(${JSON.stringify(src)})` } as CSSProperties)
    : undefined;
  return (
    <span className={src ? 'ev-tile has-picture' : 'ev-tile'} style={picture} aria-hidden="true">
      {src ? null : text}
    </span>
  );
}

/** An enemy's name, else 「적 {n}」 by its place in the list (90.9; spec 11.1). */
function enemyName(name: string | null | undefined, index: number) {
  return name ?? `적 ${index + 1}`;
}

/**
 * An enemy's tile (90.9): its picture, else its name's first letter, else its place in the list
 * when it has neither or the picture fails.
 */
function EnemyTile({
  url,
  name,
  place,
}: {
  url: string | null | undefined;
  name: string | null | undefined;
  place: number;
}) {
  return <Tile src={usePicture(url, 'background')} text={name ? Array.from(name)[0] : place} />;
}

/** A reward's name, else its kind word (90.9). */
function rewardTitle(reward: { kind: StageReward['kind']; name?: string | null }) {
  return reward.name ?? REWARD_KIND_LABELS[reward.kind];
}

/**
 * A reward's tile (90.9): its picture, else its name's first letter, else its kind word. The name
 * (or the kind word under a picture) is read as hidden text; with [nameShown] the caller shows the name.
 */
function RewardFace({
  kind,
  name,
  url,
  nameShown = false,
}: {
  kind: StageReward['kind'];
  name: string | null | undefined;
  url: string | null | undefined;
  nameShown?: boolean;
}) {
  const src = usePicture(url, 'background');
  const word = REWARD_KIND_LABELS[kind];
  if (!src && !name) return <span className="ev-tile">{word}</span>;
  return (
    <>
      <Tile src={src} text={name ? Array.from(name)[0] : word} />
      {!(name && nameShown) && <span className="visually-hidden">{name ?? word}</span>}
    </>
  );
}

/** 「초회」 on a first clear reward (90.9); 「★3」 on a three-star one (AI pick), read in words. */
function RewardTags({ reward }: { reward: StageReward }) {
  if (reward.rewardType === 'first_clear')
    return (
      <Tag tone="info" look="soft" size="s">
        초회
      </Tag>
    );
  if (reward.rewardType === 'three_star')
    return (
      <Tag tone="info" look="soft" size="s">
        <span aria-hidden="true">★3</span>
        <span className="visually-hidden">별 3개 보상</span>
      </Tag>
    );
  return null;
}

/** 입장 비용 (90.9): AP (currency 5, spec 7) by its word, another cost by its name or kind; none 「—」. */
function entryCost(cost: StageRun['entryCost']) {
  if (!cost)
    return (
      <>
        <span aria-hidden="true">—</span>
        <span className="visually-hidden">없음</span>
      </>
    );
  const amount = STAT.format(cost.amount);
  if (cost.kind === 'currency' && cost.itemId === 5) return `AP ${amount}`;
  const name = cost.name ?? REWARD_KIND_LABELS[cost.kind];
  return (
    <>
      <span className="ev-cost-name" title={name}>
        {name}
      </span>{' '}
      {amount}개
    </>
  );
}

/** A random reward's own amount when it is not 1, and its chance when known, at its panel's top. */
function rewardLine(reward: StageReward): string | null {
  const parts = [
    reward.amount !== 1 ? `${STAT.format(reward.amount)}개` : null,
    reward.chanceBp != null ? chanceText(reward.chanceBp) : null,
  ].filter((part) => part !== null);
  return parts.length > 0 ? parts.join(', ') : null;
}
