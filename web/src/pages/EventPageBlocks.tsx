import type { EventDetail, Student } from '../api';
import { StageArmorIcon, TerrainIcon } from '../components/GameIcons';
import { RunTag, Tag } from '../components/Tag';
import {
  bonusLabel,
  bonusStep,
  type EventStage,
  fullPeriodLabel,
  pickupPanels,
  stageBox,
  stageGoal,
  stageNumberName,
} from '../events';
import { STAGE_ARMOR_LABELS, TERRAIN_LABELS } from '../labels';
import { PickupPortraits } from './FuturePage';

// The event page's blocks of direction.md 90.8: the rate tags, 픽업 학생 and 스테이지.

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

/** One stage's facts (90.8 "Row"): level, terrain, the enemies' armour, then the goal. */
function StageFacts({ stage }: { stage: EventStage }) {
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

/**
 * 스테이지 (90.8): h2, then h3 퀘스트 and h3 챌린지 with their counts, side by side from 60rem of
 * content. A 퀘스트 is a row; a 챌린지 a card with an h4, its ★ time at the head end when it has one,
 * and, until the guides are picked, the "none yet" line. The h2 stays with one line when the event has no stage data.
 */
export function EventStages({ stages }: { stages: readonly EventStage[] }) {
  const quests = stages.filter((stage) => stage.kind === 'quest');
  const challenges = stages.filter((stage) => stage.kind === 'challenge');
  return (
    <section className="ev-block" aria-labelledby="ev-stages-head">
      <h2 id="ev-stages-head">스테이지</h2>
      {stages.length === 0 ? (
        <p className="ev-none is-lone">이 이벤트의 스테이지 정보가 아직 없어요.</p>
      ) : (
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
                  <li key={stage.stageId} className="ev-stage">
                    <span className="ev-stage-no" aria-hidden="true">
                      {stageBox(stage)}
                    </span>
                    <p {...nameProps(stage, 'ev-stage-name')}>
                      {stage.name ?? stageNumberName(stage)}
                    </p>
                    <StageFacts stage={stage} />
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
                  <li key={stage.stageId} className="ev-challenge">
                    <div className="ev-challenge-head">
                      <span className="ev-stage-no" aria-hidden="true">
                        {stageBox(stage)}
                      </span>
                      <h4 {...nameProps(stage, 'ev-stage-title')}>
                        {stage.name ?? stageNumberName(stage)}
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
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
