import { Fragment, type MouseEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import type { EventDetail, EventStageArmor, Student } from '../api';
import { StageArmorIcon, TerrainIcon } from '../components/GameIcons';
import { useLoginPopup } from '../components/LoginPopup';
import { StudentFace, useFace } from '../components/StudentFace';
import { PortraitName } from '../components/StudentPortrait';
import { ForecastTag, RunTag, Tag } from '../components/Tag';
import { TogglePlate } from '../components/TogglePlate';
import { partySlots } from '../eventBonus';
import {
  bonusLabel,
  bonusStep,
  currencyTitle,
  type EventStage,
  fullPeriodLabel,
  type PickupPanel,
  pickupPanels,
  type StageTab,
  stageBox,
  stageGoal,
  stageNumberName,
  stageStartRun,
  stageTab,
} from '../events';
import { challengeGuides } from '../eventVideos';
import { studentName } from '../forecast';
import { ROLE_LABELS, STAGE_ARMOR_LABELS, TERRAIN_LABELS } from '../labels';
import { detailHref } from '../studentDetail';
import {
  type StageBonus,
  type StageDetailState,
  StageDetails,
  type StageOpen,
  useStageDetail,
} from './EventStageDetails';
import { ChallengeGuides, type EventVideo } from './EventVideos';
import { PickupPortraits } from './FuturePage';
import { TabList } from './StudentDetailPage';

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

/**
 * 균형 파티 (90.4, 90.9), above the currency tabs or list of 재화 보너스 학생 (90.10): the totals
 * line, the rates of the stage check's 「균형 파티 기준」 (one function, [bonusRates]), then 4
 * striker and 2 special slots with the face and the name only, an empty slot dashed, and the
 * note. Only a member with a party.
 */
export function BalancedParty({ bonus, students }: { bonus: StageBonus; students: Student[] }) {
  const rates = bonus.rates;
  if (rates?.basis !== 'party') return null;
  const { strikers, specials } = partySlots(rates.party, students);
  return (
    <section className="ev-currency ev-party" aria-labelledby="ev-party-head">
      <h3 id="ev-party-head">균형 파티</h3>
      <p className="ev-party-total">
        {bonus.forecast && <ForecastTag />}
        {/* The check's rate form: a long name ends in "…", the rate stays whole, and the line
            breaks only between currencies (the comma stays with the rate before it). */}
        {bonus.currencies.map((currency, index) => (
          <Fragment key={currency.itemId}>
            {index > 0 && ' '}
            <span className="ev-rate" title={currencyTitle(currency)}>
              <span className="ev-rate-name">{currencyTitle(currency)}</span>{' '}
              <span className="ev-rate-value">
                {bonusLabel(rates.rates.get(currency.itemId) ?? 0)}
              </span>
              {index < bonus.currencies.length - 1 && <span className="ev-party-comma">,</span>}
            </span>
          </Fragment>
        ))}
      </p>
      <div className="ev-party-slots">
        <PartySlots kind="striker" members={strikers} />
        <PartySlots kind="special" members={specials} />
      </div>
      <p className="ev-party-note">내 학생에 기록된 학생만 씁니다.</p>
    </section>
  );
}

/** One row of slots with its label, 「스트라이커」 or 「스페셜」, naming the list. */
function PartySlots({ kind, members }: { kind: Student['role']; members: (Student | null)[] }) {
  const id = `ev-party-${kind}`;
  return (
    <div className={`ev-party-group is-${kind}`}>
      <p id={id} className="ev-party-role">
        {ROLE_LABELS[kind]}
      </p>
      <ul className={`ev-slots is-${kind}`} aria-labelledby={id}>
        {members.map((student, index) =>
          student ? (
            <PartySlot key={student.id} student={student} />
          ) : (
            // biome-ignore lint/suspicious/noArrayIndexKey: empty slots have nothing else to tell them apart
            <li key={`empty-${index}`} className="ev-slot is-empty">
              <span className="visually-hidden">빈 자리</span>
            </li>
          ),
        )}
      </ul>
    </div>
  );
}

/** A filled slot: a link to the student (rules 2), the face, then the base name and the costume. */
function PartySlot({ student }: { student: Student }) {
  const face = useFace(student.imageUrl);
  return (
    <li className="ev-slot">
      <Link className="ev-slot-link" to={detailHref(student.id, 'stat')}>
        {face.src ? (
          <StudentFace face={face} size={40} className="student-face" />
        ) : (
          // No face (or it failed): the face's frame, empty, so the names line up (rules 13).
          <span className="student-face ev-slot-face" aria-hidden="true" />
        )}
        <PortraitName name={studentName(student)} />
      </Link>
    </li>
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
 * the tabs 퀘스트 | 챌린지 with their counts (`?stage`, see `stageTab`) over the picker, or the
 * h3s 퀘스트 and 챌린지 with their counts when the event has one kind only. A 퀘스트 is a row; a
 * 챌린지 a card with an h4, its ★ time at the head end when it has one, and its guide videos (or
 * the "none yet" line). Each row is a press (`aria-pressed`) over its whole box; the chosen
 * stage's details stand beside the picker from 60rem of content and under the chosen row below
 * that. Both places are drawn and the stylesheet shows one, so they share the press state here.
 * The h2 stays with one line when the event has no stage data.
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
  const [query, setQuery] = useSearchParams();
  const location = useLocation();
  const tab = stageTab(
    query,
    { quests: quests.length, challenges: challenges.length },
    challenges.some((stage) => challengeGuides(event.eventId, stage).length > 0),
  );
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
      {tab && (
        <TabList<StageTab>
          tabs={[
            {
              value: 'quest',
              label: (
                <>
                  퀘스트 <span className="ev-count">{quests.length}개</span>
                </>
              ),
            },
            {
              value: 'challenge',
              label: (
                <>
                  챌린지 <span className="ev-count">{challenges.length}개</span>
                </>
              ),
            },
          ]}
          tab={tab}
          // With replace, as 학생 상세's tabs; the entry's state stays. A stage of the other tab
          // is put down, as on a run switch.
          onSelect={(next) => {
            if (next === tab) return;
            setQuery({ stage: next }, { replace: true, state: location.state });
            choose(null);
          }}
          panelId="ev-stage-panel"
          label="스테이지 종류"
          idPrefix="ev-stage-tab"
        />
      )}
      {stages.length === 0 ? (
        <p className="ev-none is-lone">이 이벤트의 스테이지 정보가 아직 없어요.</p>
      ) : (
        <div className="ev-stages-body" ref={body}>
          <div
            className="ev-halves"
            {...(tab && {
              role: 'tabpanel',
              id: 'ev-stage-panel',
              'aria-labelledby': `ev-stage-tab-${tab}`,
            })}
          >
            {tab !== 'challenge' && (
              <div className="ev-half">
                {/* With the tabs, the open tab's word for screen readers alone, as the currency tabs. */}
                {tab ? (
                  <h3 className="visually-hidden">퀘스트</h3>
                ) : (
                  <h3>
                    퀘스트 <span className="ev-count">{quests.length}개</span>
                  </h3>
                )}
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
            )}
            {tab !== 'quest' && (
              <div className="ev-half">
                {tab ? (
                  <h3 className="visually-hidden">챌린지</h3>
                ) : (
                  <h3>
                    챌린지 <span className="ev-count">{challenges.length}개</span>
                  </h3>
                )}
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
            )}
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
