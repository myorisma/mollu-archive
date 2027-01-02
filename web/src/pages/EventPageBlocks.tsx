import { type MouseEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { EventCurrency, EventDetail, EventStageArmor, Student } from '../api';
import { RoleName, StageArmorIcon, TerrainIcon } from '../components/GameIcons';
import { InlineHelp } from '../components/InlineHelp';
import { useLoginPopup } from '../components/LoginPopup';
import { ForecastTag, RunTag, Tag } from '../components/Tag';
import { TogglePlate } from '../components/TogglePlate';
import { PreviewCard } from '../components/tactic/FormationCard';
import { partySlots } from '../eventBonus';
import {
  bonusLabel,
  bonusStep,
  type EventStage,
  fullPeriodLabel,
  type PickupPanel,
  pickupPanels,
  stageBox,
  stageGoal,
  stageNumberName,
  stageStartRun,
} from '../events';
import { STAGE_ARMOR_LABELS, TERRAIN_LABELS } from '../labels';
import { TacticNames } from '../tactic/names';
import {
  type StageBonus,
  type StageDetailState,
  StageDetails,
  type StageOpen,
  useStageDetail,
} from './EventStageDetails';
import { ChallengeGuides, type EventVideo } from './EventVideos';
import { PickupPortraits } from './FuturePage';

// The event page's blocks of direction.md 90.4, 90.8 and 90.9: the rate tags, the party, 픽업 학생
// and 스테이지.

/**
 * A bonus "+25%" in its step's tag (90.8 "Rate tags"): steps 1–3 soft, 4–5 solid; the number is the
 * meaning, the colour only adds emphasis. Steps 3 and 5 take their own colours in events.css.
 */
export function BonusTag({ bonusBp }: { bonusBp: number }) {
  const step = bonusStep(bonusBp);
  return (
    <span className={`ev-bonus is-step-${step}`}>
      <Tag tone={step === 1 ? 'muted' : 'regular'} look={step >= 4 ? 'solid' : 'soft'} size="s">
        {bonusLabel(bonusBp)}
      </Tag>
    </span>
  );
}

/**
 * Above the first currency (90.4): a guest's login notice; a member's load error with 다시
 * 불러오기 ([onRetry]); or, for a member with no party, one empty box (no 내 학생, or none of the
 * bonus students). Nothing while 내 학생 loads or once there is a party.
 */
export function PartyNotice({
  bonus,
  ownsAny,
  onRetry,
}: {
  bonus: StageBonus;
  ownsAny: boolean;
  onRetry: () => void;
}) {
  const openLogin = useLoginPopup();
  const login = useRef<HTMLButtonElement>(null);
  if (bonus.guest)
    return (
      <p role="note" className="read-notice ev-party-notice">
        로그인하면 내 학생으로 가장 높은 배율의 파티를 추천해 드려요.{' '}
        <button
          ref={login}
          type="button"
          className="link-button text-link"
          aria-haspopup="dialog"
          onClick={() => openLogin({ returnFocus: login })}
        >
          로그인
        </button>
      </p>
    );
  // Only a retry loads 내 학생 on a drawn page (the first read waits for the page).
  if (bonus.mine === 'loading')
    return (
      <p role="status" className="ev-party-notice">
        내 학생을 불러오는 중입니다.
      </p>
    );
  if (bonus.mine === 'failed')
    return (
      <div className="list-failed ev-party-notice">
        <p role="alert" className="error">
          내 학생을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.
        </p>
        <p>
          <button type="button" className="text-action" onClick={onRetry}>
            다시 불러오기
          </button>
        </p>
      </div>
    );
  if (bonus.rates?.basis !== 'max') return null;
  return (
    <div className="list-empty ev-party-notice">
      <p className="list-empty-title">
        {ownsAny
          ? '이 이벤트의 보너스 학생이 내 학생에 없습니다.'
          : '내 학생에 기록한 학생이 없습니다.'}
      </p>
      <p>
        <Link className="text-action" to="/me/students">
          내 학생 기록하기
        </Link>
      </p>
    </div>
  );
}

const BEST_PARTY_HELP = ['내 학생에 기록된 학생 중 이 재화의 보너스가 가장 높은 파티입니다.'];

/**
 * 내 최고 파티 (90.4, from 2027-01-03): under a currency's h3 or inside its tab, above its list, the
 * member's best party for that currency with its total, the stage check's rate (one function,
 * [bonusRates]); the formation board with nothing on the cards, each named in `title` and to a
 * screen reader with its rate, an empty slot the formation's EMPTY. A currency none of the owned
 * students raises has one line instead. Only a member with a party; never 「예상」 (design
 * direction 90.4).
 */
export function BestParty({
  bonus,
  currency,
  students,
}: {
  bonus: StageBonus;
  currency: EventCurrency;
  students: Student[];
}) {
  const rates = bonus.rates;
  if (rates?.basis !== 'party') return null;
  const members = rates.party.get(currency.itemId) ?? [];
  const { strikers, specials } = partySlots(members, students);
  const names = new TacticNames(students, []);
  const bonusOf = new Map(currency.students.map((each) => [each.studentId, each.bonusBp]));
  const head = `ev-best-${currency.itemId}`;
  return (
    <section className="ev-best" aria-labelledby={head}>
      <div className="ev-best-head has-help">
        <h4 id={head}>
          내 최고 파티
          {members.length > 0 && (
            <>
              {' '}
              <span className="ev-best-total">
                {bonusLabel(rates.rates.get(currency.itemId) ?? 0)}
              </span>
            </>
          )}
        </h4>
        <InlineHelp label="내 최고 파티" lines={BEST_PARTY_HELP} />
      </div>
      {members.length === 0 ? (
        <p className="ev-best-none">내 학생 중 이 재화 보너스 학생이 없습니다.</p>
      ) : (
        <>
          <div className="fboard ev-best-board">
            {(
              [
                ['striker', strikers],
                ['special', specials],
              ] as const
            ).map(([role, slots]) => (
              <div key={role} className={`fgroup is-${role}`}>
                <p id={`${head}-${role}`} className="fgroup-head">
                  <RoleName role={role} />
                </p>
                {/* biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it */}
                <ul className="fcards" role="list" aria-labelledby={`${head}-${role}`}>
                  {slots.map((student, index) => {
                    if (!student)
                      return (
                        // biome-ignore lint/suspicious/noArrayIndexKey: empty slots have nothing else to tell them apart
                        <li key={`empty-${index}`}>
                          <span className="fcard-empty">
                            <span className="fcard-empty-box" aria-hidden="true">
                              <span className="num" lang="en">
                                EMPTY
                              </span>
                            </span>
                            <span className="visually-hidden">빈 자리</span>
                          </span>
                        </li>
                      );
                    // Not a link: the list below links each student (90.4).
                    const named = names.student(student.id);
                    return (
                      <li key={student.id} title={named.label}>
                        <PreviewCard student={named} assist={false} pick={null} />
                        <span className="visually-hidden">
                          {`${named.label}, ${bonusLabel(bonusOf.get(student.id) ?? 0)}`}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
          <p className="ev-best-note">내 학생에 기록된 학생만 씁니다.</p>
        </>
      )}
    </section>
  );
}

/**
 * 픽업 학생 (90.8): the h2, then the 미래시's Pick Up! panel per run when the runs differ, each with
 * its dates over it; one panel when they are the same. Not drawn without a pickup. The older runs
 * of the event's own list follow closed in one fold, 「이전 픽업 N번」 (90.8, plan 9).
 */
export function EventPickups({ event, students }: { event: EventDetail; students: Student[] }) {
  const panels = pickupPanels(event, students);
  if (panels.length === 0) return null;
  const older = panels.filter((panel) => panel.older);
  return (
    <section className="ev-pickups" aria-labelledby="ev-pickups-head">
      <h2 id="ev-pickups-head">픽업 학생</h2>
      <PickupRuns panels={panels.filter((panel) => !panel.older)} />
      {older.length > 0 && (
        <details className="ev-older">
          <summary className="fold-summary">이전 픽업 {older.length}번</summary>
          <PickupRuns panels={older} />
        </details>
      )}
    </section>
  );
}

function PickupRuns({ panels }: { panels: PickupPanel[] }) {
  return (
    <ul className="ev-pickup-runs">
      {panels.map((panel) => (
        <li key={panel.key} className="ev-pickup-run">
          {(panel.forecast || panel.line?.period) && (
            <p className="ev-pickup-line">
              {panel.forecast ? (
                <>
                  <ForecastTag />
                  <span>일본 서버 기준</span>
                </>
              ) : (
                panel.line?.period && (
                  <>
                    <span>{fullPeriodLabel(panel.line.period)}</span>
                    {panel.line.runType !== 'first' && <RunTag run={panel.line.runType} size="s" />}
                  </>
                )
              )}
            </p>
          )}
          <PickupPortraits students={panel.students} />
        </li>
      ))}
    </ul>
  );
}

/** One stage's facts (90.8 "Row"): level, terrain, the enemies' armour, then the goal. */
function StageFacts({ stage }: { stage: StageRow }) {
  const goal = stageGoal(stage);
  return (
    <ul className="ev-facts">
      <li>
        <span className="visually-hidden">레벨 </span>Lv.{stage.level}
      </li>
      <li>
        <TerrainIcon terrain={stage.terrain} />
        <span className="visually-hidden">지형 </span>
        {TERRAIN_LABELS[stage.terrain]}
      </li>
      <StageArmors armorTypes={stage.armorTypes} />
      {goal && (
        <li className="ev-goal">
          <span className="visually-hidden">도전과제: </span>
          <span aria-hidden="true">도전과제&nbsp;</span>
          {goal}
        </li>
      )}
    </ul>
  );
}

/** The enemies' armour types as facts (90.8); the details' line under its h4 has only these. */
export function StageArmors({ armorTypes }: { armorTypes: readonly EventStageArmor[] }) {
  return armorTypes.map((armor) => (
    <li key={armor}>
      <StageArmorIcon armor={armor} />
      <span className="visually-hidden">적 방어 타입 </span>
      {STAGE_ARMOR_LABELS[armor]}
    </li>
  ));
}

/** A row's values: on 복각 the rerun's own ones where it has them (spec 7 "Stage details"). */
type StageRow = Pick<
  EventStage,
  'level' | 'terrain' | 'armorTypes' | 'seconds' | 'turns' | 'starSeconds'
>;

/**
 * The name box's props: one line with "…", the full name in `title`; 「퀘스트 3」 muted (is-number)
 * and no title while the names are taken down.
 */
function nameProps(stage: EventStage, className: string) {
  return {
    className: `${className}${stage.name ? '' : ' is-number'}`,
    title: stage.name ?? undefined,
  };
}

const RUN_PARTS = [
  { value: 'first', label: '원본' },
  { value: 'rerun', label: '복각' },
] as const;

/** The details place the stylesheet shows (both are drawn): beside the picker or under the row. */
const shownPlace = (body: HTMLElement | null) =>
  [...(body?.querySelectorAll<HTMLElement>('.ev-detail-place') ?? [])].find(
    (place) => getComputedStyle(place).display !== 'none',
  );

/**
 * 스테이지 (90.8, 90.9): h2, with 원본 | 복각 at its right on an event whose rerun differs; then
 * h3 퀘스트 and h3 챌린지 with their counts as the picker. A 퀘스트 is a row; a 챌린지 a card with
 * an h4, its ★ time at the head end when it has one, and its guide videos (or the "none yet"
 * line). Each row is a press (`aria-pressed`) over its whole box; the chosen stage's details
 * stand beside the picker from 60rem of content and under the chosen row below that. Both places
 * are drawn and the stylesheet shows one, so they share the press state here. The h2 stays with
 * one line when the event has no stage data.
 */
export function EventStages({
  event,
  bonus,
  eventVideo,
}: {
  event: Pick<EventDetail, 'eventId' | 'stages' | 'rerunDiffers' | 'runs'>;
  bonus: StageBonus | null;
  eventVideo: EventVideo;
}) {
  const [run, setRun] = useState(() => stageStartRun(event, new Date()));
  const [chosen, setChosen] = useState<number | null>(null);
  const [reloads, setReloads] = useState(0);
  const [open, setOpen] = useState<StageOpen>(null);
  const [allEnemies, setAllEnemies] = useState(false);
  const [bonusOn, setBonusOn] = useState(false);
  const [bonusAsked, setBonusAsked] = useState(false);
  const [overflows, setOverflows] = useState(false);
  const answer = useStageDetail(event.eventId, chosen, reloads);
  const body = useRef<HTMLDivElement>(null);
  const side = useRef<HTMLDivElement>(null);
  // 더 보기 removes itself: the focus goes to the first enemy it brought (59.1).
  const focusMore = useRef(false);
  // The pressed row and where it was on the screen, so the details closing above it cannot move it.
  const kept = useRef<{ row: HTMLElement; top: number } | null>(null);
  const stages = event.rerunDiffers
    ? event.stages.filter((stage) => stage.runs.includes(run))
    : event.stages;
  const quests = stages.filter((stage) => stage.kind === 'quest');
  const challenges = stages.filter((stage) => stage.kind === 'challenge');
  const chosenStage = stages.find((stage) => stage.stageId === chosen) ?? null;
  const row = (stage: EventStage): StageRow =>
    run === 'rerun' && stage.rerun ? { ...stage, ...stage.rerun } : stage;

  // [chosen] is in the list to run after each choice is drawn.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useLayoutEffect(() => {
    // A new stage starts at the top of the side panel.
    if (side.current) side.current.scrollTop = 0;
    const place = kept.current;
    kept.current = null;
    if (!place?.row.isConnected) return;
    const shift = place.row.getBoundingClientRect().top - place.top;
    if (Math.abs(shift) >= 1) window.scrollBy({ top: shift, behavior: 'instant' });
  }, [chosen]);

  // The side panel scrolls inside when it is taller than the window (90.9, docs 726); only then
  // is it a named, focusable region a keyboard can scroll. Measured after each drawing and resize.
  useLayoutEffect(() => {
    const measure = () => {
      const element = side.current;
      setOverflows(
        !!element &&
          getComputedStyle(element).display !== 'none' &&
          element.scrollHeight > element.clientHeight + 1,
      );
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  });

  // [allEnemies] is in the list to run once 더 보기 has drawn the enemies it brought.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    if (!focusMore.current) return;
    focusMore.current = false;
    shownPlace(body.current)
      ?.querySelector<HTMLElement>('.is-enemies > li:nth-child(13) button')
      ?.focus();
  }, [allEnemies]);

  const choose = (stageId: number | null, pressed?: HTMLElement) => {
    const li = pressed?.closest('li');
    kept.current = li ? { row: li, top: li.getBoundingClientRect().top } : null;
    setChosen(stageId);
    setOpen(null);
    setAllEnemies(false);
  };
  const state: StageDetailState = {
    open,
    setOpen,
    allEnemies,
    showAllEnemies: () => {
      focusMore.current = true;
      setAllEnemies(true);
    },
    bonusOn,
    setBonusOn,
    bonusAsked,
    askBonus: () => setBonusAsked(true),
  };
  const details = (place: 'side' | 'under') =>
    chosenStage && (
      <div className={`ev-detail-place is-${place}`}>
        <StageDetails
          stage={chosenStage}
          answer={answer}
          run={run}
          state={state}
          bonus={bonus}
          onRetry={() => {
            // 다시 불러오기 removes itself; the h4 stays through loading and a second failure.
            shownPlace(body.current)?.querySelector<HTMLElement>('.ev-detail-head')?.focus();
            setReloads((count) => count + 1);
          }}
        />
      </div>
    );
  const pick = (stage: EventStage) => ({
    className: 'ev-pick',
    'aria-pressed': stage.stageId === chosen,
    onClick: (press: MouseEvent<HTMLButtonElement>) =>
      choose(stage.stageId === chosen ? null : stage.stageId, press.currentTarget),
  });
  const chosenClass = (stage: EventStage) => (stage.stageId === chosen ? ' is-chosen' : '');
  return (
    <section className="ev-block" aria-labelledby="ev-stages-head">
      <div className="ev-stages-title">
        <h2 id="ev-stages-head">스테이지</h2>
        {event.rerunDiffers && (
          <TogglePlate
            role="group"
            aria-label="회차"
            parts={RUN_PARTS}
            isOn={(value) => value === run}
            onPress={(value) => {
              if (value === run) return;
              setRun(value);
              choose(null);
            }}
          />
        )}
      </div>
      {stages.length === 0 ? (
        <p className="ev-none is-lone">이 이벤트의 스테이지 정보가 아직 없어요.</p>
      ) : (
        <div className="ev-stages-body" ref={body}>
          <div className="ev-halves">
            <div className="ev-half">
              <h3>
                퀘스트 <span className="ev-count">{quests.length}개</span>
              </h3>
              {quests.length === 0 ? (
                <p className="ev-none">퀘스트가 없는 이벤트예요.</p>
              ) : (
                <ol className="ev-stage-list">
                  {quests.map((stage) => (
                    <li key={stage.stageId} className={`ev-stage${chosenClass(stage)}`}>
                      <span className="ev-stage-no" aria-hidden="true">
                        {stageBox(stage)}
                      </span>
                      <p {...nameProps(stage, 'ev-stage-name')}>
                        <button type="button" {...pick(stage)}>
                          {stage.name ?? stageNumberName(stage)}
                        </button>
                      </p>
                      <StageFacts stage={row(stage)} />
                      {stage.stageId === chosen && details('under')}
                    </li>
                  ))}
                </ol>
              )}
            </div>
            <div className="ev-half">
              <h3>
                챌린지 <span className="ev-count">{challenges.length}개</span>
              </h3>
              {challenges.length === 0 ? (
                <p className="ev-none">챌린지가 없는 이벤트예요.</p>
              ) : (
                <ol className="ev-challenges">
                  {challenges.map((stage) => {
                    const values = row(stage);
                    return (
                      <li key={stage.stageId} className={`ev-challenge${chosenClass(stage)}`}>
                        <div className="ev-challenge-head">
                          <span className="ev-stage-no" aria-hidden="true">
                            {stageBox(stage)}
                          </span>
                          <h4 {...nameProps(stage, 'ev-stage-title')}>
                            <button type="button" {...pick(stage)}>
                              {stage.name ?? stageNumberName(stage)}
                            </button>
                          </h4>
                          {values.starSeconds != null && (
                            <p className="ev-head-star">
                              <span className="visually-hidden">별 조건: </span>
                              <span aria-hidden="true">★&nbsp;</span>
                              {values.starSeconds}초
                            </p>
                          )}
                          <StageFacts stage={values} />
                        </div>
                        <ChallengeGuides
                          eventId={event.eventId}
                          stage={stage}
                          eventVideo={eventVideo}
                        />
                        {stage.stageId === chosen && details('under')}
                      </li>
                    );
                  })}
                </ol>
              )}
            </div>
          </div>
          <div
            ref={side}
            className="ev-detail-side"
            {...(overflows &&
              chosenStage && {
                role: 'region',
                tabIndex: 0,
                // The details inside are named by the stage; the scrolling box by what it holds.
                'aria-label': '스테이지 상세',
              })}
          >
            {details('side') ?? (
              <p className="ev-detail-hint">스테이지를 고르면 자세한 정보가 여기에 나와요.</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
