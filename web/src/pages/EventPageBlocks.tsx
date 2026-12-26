import { useState } from 'react';
import type { EventDetail, Student } from '../api';
import { StageArmorIcon, TerrainIcon } from '../components/GameIcons';
import { RunTag, Tag } from '../components/Tag';
import { TogglePlate } from '../components/TogglePlate';
import {
  bonusLabel,
  bonusStep,
  type EventStage,
  fullPeriodLabel,
  pickupPanels,
  stageBox,
  stageGoal,
  stageNumberName,
  stageStartRun,
} from '../events';
import { STAGE_ARMOR_LABELS, TERRAIN_LABELS } from '../labels';
import {
  type StageDetailState,
  StageDetails,
  type StageOpen,
  useStageDetail,
} from './EventStageDetails';
import { PickupPortraits } from './FuturePage';

// The event page's blocks of direction.md 90.8 and 90.9: the rate tags, 픽업 학생 and 스테이지.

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
 * 픽업 학생 (90.8): the h2, then the 미래시's Pick Up! panel per run when the runs differ, each with
 * its dates over it; one panel when they are the same. Not drawn without a pickup.
 */
export function EventPickups({ event, students }: { event: EventDetail; students: Student[] }) {
  const panels = pickupPanels(event, students);
  if (panels.length === 0) return null;
  return (
    <section className="ev-pickups" aria-labelledby="ev-pickups-head">
      <h2 id="ev-pickups-head">픽업 학생</h2>
      <ul className="ev-pickup-runs">
        {panels.map((panel) => (
          <li key={panel.key} className="ev-pickup-run">
            {(panel.forecast || panel.line?.period) && (
              <p className="ev-pickup-line">
                {panel.forecast ? (
                  <>
                    <Tag tone="muted" look="soft" size="s">
                      예상
                    </Tag>
                    <span>일본 서버 기준</span>
                  </>
                ) : (
                  panel.line?.period && (
                    <>
                      {panel.line.runType !== 'first' && (
                        <RunTag run={panel.line.runType} size="s" />
                      )}
                      <span>{fullPeriodLabel(panel.line.period)}</span>
                    </>
                  )
                )}
              </p>
            )}
            <PickupPortraits students={panel.students} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * One stage's facts (90.8 "Row"): level, terrain, the enemies' armour, then the goal; the details
 * card leaves the goal to its ★ part ([goal] false, 90.9).
 */
export function StageFacts({
  stage,
  goal: withGoal = true,
}: {
  stage: Pick<EventStage, 'level' | 'terrain' | 'armorTypes' | 'seconds' | 'turns'>;
  goal?: boolean;
}) {
  const goal = withGoal ? stageGoal(stage) : null;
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
      {stage.armorTypes.map((armor) => (
        <li key={armor}>
          <StageArmorIcon armor={armor} />
          <span className="visually-hidden">적 방어 타입 </span>
          {STAGE_ARMOR_LABELS[armor]}
        </li>
      ))}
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

/**
 * 스테이지 (90.8, 90.9): h2, with 원본 | 복각 at its right on an event whose rerun differs; then
 * h3 퀘스트 and h3 챌린지 with their counts as the picker. A 퀘스트 is a row; a 챌린지 a card with
 * an h4, its ★ time at the head end when it has one, and, until the guides are picked, the "none
 * yet" line. Each row is a press (`aria-pressed`) over its whole box; the chosen stage's details
 * stand beside the picker from 60rem of content and under the chosen row below that. Both places
 * are drawn and the stylesheet shows one, so they share the press state here. The h2 stays with
 * one line when the event has no stage data.
 */
export function EventStages({
  event,
}: {
  event: Pick<EventDetail, 'eventId' | 'stages' | 'rerunDiffers' | 'runs'>;
}) {
  const [run, setRun] = useState(() => stageStartRun(event));
  const [chosen, setChosen] = useState<number | null>(null);
  const [reloads, setReloads] = useState(0);
  const [open, setOpen] = useState<StageOpen>(null);
  const [allEnemies, setAllEnemies] = useState(false);
  const answer = useStageDetail(event.eventId, chosen, reloads);
  const stages = event.rerunDiffers
    ? event.stages.filter((stage) => stage.runs.includes(run))
    : event.stages;
  const quests = stages.filter((stage) => stage.kind === 'quest');
  const challenges = stages.filter((stage) => stage.kind === 'challenge');
  const chosenStage = stages.find((stage) => stage.stageId === chosen) ?? null;
  const choose = (stageId: number | null) => {
    setChosen(stageId);
    setOpen(null);
    setAllEnemies(false);
  };
  const state: StageDetailState = {
    open,
    setOpen,
    allEnemies,
    showAllEnemies: () => setAllEnemies(true),
  };
  const details = (place: 'side' | 'under') =>
    chosenStage && (
      <div className={`ev-detail-place is-${place}`}>
        <StageDetails
          stage={chosenStage}
          answer={answer}
          run={run}
          state={state}
          onRetry={() => setReloads((count) => count + 1)}
        />
      </div>
    );
  const pick = (stage: EventStage) => ({
    className: 'ev-pick',
    'aria-pressed': stage.stageId === chosen,
    onClick: () => choose(stage.stageId === chosen ? null : stage.stageId),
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
              setRun(value);
              choose(null);
            }}
          />
        )}
      </div>
      {stages.length === 0 ? (
        <p className="ev-none is-lone">이 이벤트의 스테이지 정보가 아직 없어요.</p>
      ) : (
        <div className="ev-stages-body">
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
                      <StageFacts stage={stage} />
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
                  {challenges.map((stage) => (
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
                        {stage.starSeconds != null && (
                          <p className="ev-head-star">
                            <span className="visually-hidden">별 조건: </span>
                            <span aria-hidden="true">★&nbsp;</span>
                            {stage.starSeconds}초
                          </p>
                        )}
                        <StageFacts stage={stage} />
                      </div>
                      <p className="ev-guides-none">아직 고른 공략 영상이 없어요.</p>
                      {stage.stageId === chosen && details('under')}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
          <div className="ev-detail-side">
            {details('side') ?? (
              <p className="ev-detail-hint">스테이지를 고르면 자세한 정보가 여기에 나와요.</p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
