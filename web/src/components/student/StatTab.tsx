import { useId } from 'react';
import type { EquipmentSlot, StudentDetail, StudentGear } from '../../api';
import { calculateStats, GAME_RULES, STAT_KEYS } from '../../student/statCalculator';
import {
  calculatorStudent,
  equipmentUncounted,
  isMaxGrowth,
  itemStatLine,
  type PageGrowth,
  POTENTIAL_HINT,
  potentialApplies,
  resolveGrowth,
  STAT_LABELS,
  slotLabel,
  statText,
  weaponStateLine,
} from '../../studentDetail';
import { TACTIC_LIMITS } from '../../tactic/limits';
import { Dropdown } from '../Dropdown';
import { StarGroup } from '../editor/StarPicker';
import { useGameButton } from '../GameButton';
import { useFace } from '../StudentFace';

// The student detail's 능력치 tab (direction.md 68.7): 성장 단계, 능력치 and 장비.

/** The line shown where the stats cannot be computed (A6a): no 다시 시도, the data is not there. */
export const NO_STATS = '이 학생의 능력치 정보가 아직 없습니다.';

export function StatTab({
  student,
  growth,
  setGrowth,
  reset,
  mine,
}: {
  student: StudentDetail;
  growth: PageGrowth;
  setGrowth: (next: PageGrowth) => void;
  reset: () => void;
  /** "내 학생 값", only for a member who owns the student. */
  mine: (() => void) | null;
}) {
  const calc = calculatorStudent(student);
  if (!calc) {
    return (
      <div className="sd-column">
        <p role="alert" className="error">
          {NO_STATS}
        </p>
      </div>
    );
  }
  const set = (part: Partial<PageGrowth>) => setGrowth(resolveGrowth(calc, { ...growth, ...part }));
  const { stats } = calculateStats(calc, growth);
  return (
    <div className="sd-column">
      <GrowthCard
        student={student}
        growth={growth}
        set={set}
        atMax={isMaxGrowth(calc, growth)}
        reset={reset}
        mine={mine}
      />
      <section className="sd-card" aria-labelledby="sd-stats-title">
        <h2 id="sd-stats-title">능력치</h2>
        <dl className="sd-stats">
          {STAT_KEYS.map((key, index) => (
            <div key={key} className={index < 4 ? 'sd-stats-large' : undefined}>
              <dt>{STAT_LABELS[key]}</dt>
              <dd>{statText(key, stats[key], student.stats?.ammoCost)}</dd>
            </div>
          ))}
        </dl>
      </section>
      {/* shortcut: the 장비 row's look waits for the next mocks; tiles as in 68.7 for now. */}
      <section className="sd-card" aria-labelledby="sd-equipment-title">
        <h2 id="sd-equipment-title">장비</h2>
        {equipmentUncounted(student) && (
          <p className="sd-muted">장비 수치가 없어 능력치에 넣지 않았습니다.</p>
        )}
        <ul className="sd-items">
          {student.equipment.map((slot, index) => (
            <EquipmentTile
              key={slot.category}
              slot={slot}
              tier={growth.equipmentTiers[index] ?? 1}
              onTier={(tier) =>
                set({
                  equipmentTiers: growth.equipmentTiers.map((each, i) =>
                    i === index ? tier : each,
                  ),
                })
              }
            />
          ))}
          {student.gear && (
            <GearTile
              gear={student.gear}
              tier={growth.gearTier}
              bond={growth.bond}
              onTier={(gearTier) => set({ gearTier })}
            />
          )}
        </ul>
      </section>
    </div>
  );
}

/**
 * 성장 단계 (68.7): 레벨, 성급, 인연, 능력 개방; "최대로" and "내 학생 값" at the head.
 * shortcut: the controls' look waits for the next mocks; plain steppers for now.
 */
function GrowthCard({
  student,
  growth,
  set,
  atMax,
  reset,
  mine,
}: {
  student: StudentDetail;
  growth: PageGrowth;
  set: (part: Partial<PageGrowth>) => void;
  atMax: boolean;
  reset: () => void;
  mine: (() => void) | null;
}) {
  const sub = useGameButton('sub', { small: true });
  const hintId = useId();
  const weaponLine = weaponStateLine(student.weapon != null, growth);
  const starValue = growth.weaponStar > 0 ? `w${growth.weaponStar}` : String(growth.star);
  const applies = potentialApplies(growth);
  return (
    <section className="sd-card" aria-labelledby="sd-growth-title">
      <div className="sd-card-head">
        <h2 id="sd-growth-title">성장 단계</h2>
        <span className="sd-card-actions">
          {mine && (
            <button type="button" className={sub.className} style={sub.style} onClick={mine}>
              내 학생 값
            </button>
          )}
          <button
            type="button"
            className={sub.className}
            style={sub.style}
            disabled={atMax}
            onClick={reset}
          >
            최대로
          </button>
        </span>
      </div>
      {mine && <p className="sd-muted">내 학생 값은 이 화면에만 적용되고 저장되지 않습니다.</p>}
      <div className="sd-growth">
        <Stepper
          label="레벨"
          value={growth.level}
          min={TACTIC_LIMITS.LEVEL_MIN}
          max={TACTIC_LIMITS.LEVEL_MAX}
          onChange={(level) => set({ level })}
        />
        <div className="sd-growth-stars">
          <span className="sd-field-label" aria-hidden="true">
            성급
          </span>
          <StarGroup
            label="성급"
            value={starValue}
            shut={false}
            invalid={false}
            focusKey="sd-star"
            onPick={(value) => {
              // The group's empty value (the lit last star pressed again) keeps the state.
              if (value === '') return;
              if (value.startsWith('w')) set({ star: 5, weaponStar: Number(value.slice(1)) });
              else set({ star: Number(value), weaponStar: 0 });
            }}
          />
          {weaponLine && <p className="sd-muted">{weaponLine}</p>}
        </div>
        <Stepper
          label="인연"
          value={growth.bond}
          min={TACTIC_LIMITS.BOND_RANK_MIN}
          max={GAME_RULES.BOND_STAT_MAX_RANK}
          onChange={(bond) => set({ bond })}
        />
        <fieldset className="sd-growth-potential">
          <legend className="sd-field-label">능력 개방</legend>
          {POTENTIAL_LABELS.map(([key, label]) => (
            <Stepper
              key={key}
              label={label}
              value={growth.potential[key]}
              min={TACTIC_LIMITS.POTENTIAL_MIN}
              max={TACTIC_LIMITS.POTENTIAL_MAX}
              onChange={(value) => set({ potential: { ...growth.potential, [key]: value } })}
              describedBy={applies ? undefined : hintId}
            />
          ))}
          {!applies && (
            <p className="sd-muted" id={hintId}>
              {POTENTIAL_HINT}
            </p>
          )}
        </fieldset>
      </div>
    </section>
  );
}

/** The three 능력 개방 levels, in the tactic growth order. */
const POTENTIAL_LABELS = [
  ['maxHp', '최대 체력'],
  ['attack', '공격력'],
  ['healing', '치유력'],
] as const;

/** − , the number, + in one 36px box (68.7); the number may be typed. */
function Stepper({
  label,
  value,
  min,
  max,
  onChange,
  describedBy,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  describedBy?: string;
}) {
  const id = useId();
  return (
    <div className="sd-stepper-row">
      <label className="sd-field-label" htmlFor={id}>
        {label}
      </label>
      <span className="sd-stepper">
        <button
          type="button"
          aria-label={`${label} 줄이기`}
          disabled={value <= min}
          onClick={() => onChange(value - 1)}
        >
          −
        </button>
        <input
          id={id}
          inputMode="numeric"
          value={value}
          aria-describedby={describedBy}
          onChange={(event) => {
            const digits = event.target.value.replace(/\D/g, '');
            if (digits !== '') onChange(Math.min(max, Math.max(min, Number(digits))));
          }}
        />
        <button
          type="button"
          aria-label={`${label} 늘리기`}
          disabled={value >= max}
          onClick={() => onChange(value + 1)}
        >
          +
        </button>
      </span>
    </div>
  );
}

/** An item's icon, or nothing (A6a: the name alone). */
function ItemIcon({ url }: { url: string | null | undefined }) {
  const face = useFace(url);
  if (!face.src) return null;
  return <img className="sd-item-icon" src={face.src} alt="" onError={face.fail} />;
}

/** An equipment slot (68.7): icon, slot name, T1–T10, the item's name and its stat lines. */
function EquipmentTile({
  slot,
  tier,
  onTier,
}: {
  slot: EquipmentSlot;
  tier: number;
  onTier: (tier: number) => void;
}) {
  const current = slot.tiers.find((each) => each.tier === tier);
  const lines = current
    ? current.statTypes.map((type, k) => itemStatLine(type, current.statValues[k]?.at(-1) ?? 0))
    : [];
  return (
    <li className="sd-item">
      <ItemIcon url={current?.iconUrl} />
      <div className="sd-item-text">
        <span className="sd-item-head">
          <Dropdown
            label={slotLabel(slot.category)}
            value={tier}
            options={slot.tiers.map((each) => ({ value: each.tier, label: `T${each.tier}` }))}
            onChange={(next) => next !== null && onTier(next)}
          />
        </span>
        {current?.name && <span className="sd-item-name">{current.name}</span>}
        {lines.map((line) => line && <span key={line}>{line}</span>)}
      </div>
    </li>
  );
}

const GEAR_TIERS = [1, 2].map((tier) => ({ value: tier, label: `T${tier}` }));

/** The 애용품 (68.7), only when the student has one: T1–T2 and "인연 Lv.N부터 적용". */
function GearTile({
  gear,
  tier,
  bond,
  onTier,
}: {
  gear: StudentGear;
  tier: number;
  bond: number;
  onTier: (tier: number) => void;
}) {
  const shownTier = Math.max(1, tier);
  const needs = gear.bondRanks[shownTier - 1] ?? 0;
  const lines = gear.statTypes.map((type, k) =>
    itemStatLine(type, gear.statValues[k]?.[shownTier - 1] ?? 0),
  );
  return (
    <li className="sd-item">
      <ItemIcon url={gear.iconUrl} />
      <div className="sd-item-text">
        <span className="sd-item-head">
          <Dropdown
            label="애용품"
            value={shownTier}
            options={GEAR_TIERS}
            onChange={(next) => next !== null && onTier(next)}
          />
        </span>
        {gear.name && <span className="sd-item-name">{gear.name}</span>}
        {lines.map((line) => line && <span key={line}>{line}</span>)}
        <span className={bond >= needs ? 'sd-gear-bond is-reached' : 'sd-gear-bond'}>
          인연 Lv.{needs}부터 적용
        </span>
      </div>
    </li>
  );
}
