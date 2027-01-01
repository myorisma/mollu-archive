import type { StudentDetail } from '../../api';
import {
  describeSkill,
  growthSummary,
  type PageGrowth,
  paragraphs,
  SKILL_KIND_LABELS,
  type SkillLevels,
  type SkillRow,
  skillCost,
  skillRows,
  weaponBonusLine,
  weaponUnlocks,
} from '../../studentDetail';
import { TACTIC_LIMITS } from '../../tactic/limits';
import { useFace } from '../StudentFace';
import { GrowthField } from './GrowthField';
import { NO_STATS } from './StatTab';

// The student detail's 스킬 and 고유 무기 tabs (direction.md 68.7).

/**
 * The growth line (68.7): the state in one row and "능력치에서 바꾸기 ›"; none on a wide screen,
 * where 능력치 is beside the tab (as the wide mocks).
 */
export function GrowthLine({
  growth,
  openStat,
}: {
  growth: PageGrowth;
  /** Null on a wide screen, where 능력치 is beside the tab. */
  openStat: (() => void) | null;
}) {
  if (!openStat) return null;
  return (
    <p className="sd-growth-line">
      <span>
        성장 단계 <b>{growthSummary(growth)}</b>
      </span>
      <button type="button" className="text-action" onClick={openStat}>
        능력치에서 바꾸기<span aria-hidden="true"> ›</span>
      </button>
    </p>
  );
}

const LEVEL_KEYS: Partial<Record<SkillRow['kind'], keyof SkillLevels>> = {
  ex: 'ex',
  basic: 'basic',
  enhanced: 'enhanced',
  sub: 'sub',
};

export function SkillTab({
  student,
  growth,
  setSkills,
  openStat,
}: {
  student: StudentDetail;
  growth: PageGrowth;
  setSkills: (skills: SkillLevels) => void;
  openStat: (() => void) | null;
}) {
  const rows = skillRows(student, growth);
  return (
    <div className="sd-narrow">
      <GrowthLine growth={growth} openStat={openStat} />
      <section className="sd-card" aria-labelledby="sd-skills-title">
        <h2 id="sd-skills-title">스킬</h2>
        {rows.length === 0 ? (
          <p role="alert" className="error">
            {NO_STATS}
          </p>
        ) : (
          <ul className="sd-skills">
            {rows.map((row) => {
              const key = LEVEL_KEYS[row.kind];
              return (
                <SkillItem
                  key={row.kind}
                  row={row}
                  student={student}
                  level={key ? growth.skills[key] : null}
                  onLevel={key ? (level) => setSkills({ ...growth.skills, [key]: level }) : null}
                />
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

/** A skill row (68.7): icon, kind (and cost and range), name, description at the level, level stepper. */
function SkillItem({
  row,
  student,
  level,
  onLevel,
}: {
  row: SkillRow;
  student: StudentDetail;
  level: number | null;
  onLevel: ((level: number) => void) | null;
}) {
  const icon = useFace(row.skill.iconUrl);
  const max = row.kind === 'ex' ? TACTIC_LIMITS.EX_SKILL_MAX : TACTIC_LIMITS.SKILL_MAX;
  const cost = row.kind === 'ex' && level !== null ? skillCost(row.skill, level) : null;
  const kindLabel = SKILL_KIND_LABELS[row.kind];
  // The normal attack's line below already says its 사거리.
  const range = row.kind === 'normal' ? null : row.skill.range;
  return (
    <li className="sd-skill">
      {row.kind === 'normal' ? (
        <span className="sd-skill-icon is-text">{student.weaponType ?? kindLabel}</span>
      ) : icon.src ? (
        <img className="sd-skill-icon" src={icon.src} alt="" onError={icon.fail} />
      ) : (
        // A missing icon is a drawn box with the skill kind's first word, "EX" or "강화" (A6a),
        // short enough for the 56px box.
        <span className="sd-skill-icon is-text" aria-hidden="true">
          {kindLabel.split(' ')[0]}
        </span>
      )}
      <div className="sd-skill-text">
        <p className="sd-skill-kind">
          {kindLabel}
          {cost !== null && <span className="sd-skill-fact sd-skill-cost">코스트 {cost}</span>}
          {range != null && <span className="sd-skill-fact">사거리 {range}</span>}
          {row.plus && <span className="sd-skill-plus">{row.plus}</span>}
        </p>
        {row.skill.name && <h3 className="sd-skill-name">{row.skill.name}</h3>}
        {row.kind === 'normal' ? (
          <p className="sd-skill-desc">
            {[
              student.stats?.range != null ? `사거리 ${student.stats.range}` : null,
              student.stats?.ammoCount != null ? `장탄 ${student.stats.ammoCount}발` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        ) : (
          row.skill.description && (
            <p className="sd-skill-desc">
              {describeSkill(row.skill.description, row.skill.parameters, level ?? 1).map(
                (part, index) =>
                  part.kind === 'text' ? (
                    part.text
                  ) : (
                    // The parts have no id; their place in the text is what they are.
                    // biome-ignore lint/suspicious/noArrayIndexKey: see above
                    <b key={index} className={`sd-desc-${part.kind}`}>
                      {part.text}
                    </b>
                  ),
              )}
            </p>
          )
        )}
        {level !== null && onLevel && (
          // "Lv. − 5 + M" (68.12): the growth stepper, the M mark at the maximum.
          <p className="sd-skill-level">
            <span aria-hidden="true">Lv.</span>
            <GrowthField
              label={`${row.skill.name ?? kindLabel} 레벨`}
              labelHidden
              value={level}
              min={1}
              max={max}
              onChange={onLevel}
            />
            {level >= max && (
              <span className="sd-skill-max" aria-hidden="true">
                M
              </span>
            )}
          </p>
        )}
      </div>
    </li>
  );
}

/** 고유 무기 (68.7): picture, name, kind, ★/Lv, the bonus, the description, ★2–★4. */
export function WeaponTab({
  student,
  growth,
  openStat,
}: {
  student: StudentDetail;
  growth: PageGrowth;
  openStat: (() => void) | null;
}) {
  const weapon = student.weapon;
  const picture = useFace(weapon?.imageUrl);
  if (!weapon) {
    return (
      <div className="sd-narrow">
        <GrowthLine growth={growth} openStat={openStat} />
        <p className="sd-muted">이 학생은 고유 무기 정보가 없습니다.</p>
      </div>
    );
  }
  const type = weapon.type ?? student.weaponType ?? '';
  const state = growth.weaponStar > 0 ? `★${growth.weaponStar} Lv.${growth.weaponLevel}` : '미개방';
  const bonus = weaponBonusLine(student, growth);
  return (
    <div className="sd-narrow">
      <GrowthLine growth={growth} openStat={openStat} />
      <section className="sd-card" aria-labelledby="sd-weapon-title">
        <h2 id="sd-weapon-title">고유 무기</h2>
        <div className="sd-weapon">
          {picture.src ? (
            <img className="sd-weapon-picture" src={picture.src} alt="" onError={picture.fail} />
          ) : (
            // Missing: the weapon type as text (A6a, the mock).
            <span className="sd-weapon-picture is-text" aria-hidden="true">
              {type}
            </span>
          )}
          <div className="sd-weapon-text">
            {weapon.name && <h3 className="sd-weapon-name">{weapon.name}</h3>}
            <p className="sd-weapon-meta">
              고유 무기 · {type} · {state}
            </p>
            {bonus && <p className="sd-weapon-bonus">{bonus}</p>}
            {weapon.description &&
              paragraphs(weapon.description).map((paragraph) => (
                <p key={paragraph} className="sd-weapon-desc">
                  {paragraph}
                </p>
              ))}
          </div>
        </div>
        <ul className="sd-unlocks">
          {weaponUnlocks(student).map((unlock) => (
            <li
              key={unlock.star}
              className={growth.weaponStar >= unlock.star ? 'is-reached' : undefined}
            >
              <span className="sd-unlock-star">★{unlock.star}</span> {unlock.text}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
