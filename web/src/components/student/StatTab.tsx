import { type CSSProperties, useId } from 'react';
import type { EquipmentSlot, StudentDetail, StudentGear } from '../../api';
import { calculateStats, GAME_RULES, STAT_KEYS } from '../../student/statCalculator';
import {
  calculatorStudent,
  equipmentUncounted,
  isMaxGrowth,
  itemStat,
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
import { StarGroup } from '../editor/StarPicker';
import { useGameButton } from '../GameButton';
import { useFace } from '../StudentFace';
import { GrowthField } from './GrowthField';

// The student detail's 능력치 tab (direction.md 68.7, 68.18): 성장 단계, 능력치 and 장비.

/** The two values that lead the 능력치 card, large (68.18, user: 최대 체력 and 공격력). */
const LEAD_STATS: ReadonlySet<string> = new Set(['maxHp', 'attack']);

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
        {[true, false].map((lead) => (
          <dl key={String(lead)} className={lead ? 'sd-stats is-lead' : 'sd-stats'}>
            {STAT_KEYS.filter((key) => LEAD_STATS.has(key) === lead).map((key) => (
              <div key={key}>
                <dt>{STAT_LABELS[key]}</dt>
                <dd>{statText(key, stats[key], student.stats?.ammoCost)}</dd>
              </div>
            ))}
          </dl>
        ))}
      </section>
      <section className="sd-card sd-equipment" aria-labelledby="sd-equipment-title">
        <h2 id="sd-equipment-title">장비</h2>
        {equipmentUncounted(student) && (
          <p className="sd-muted">장비 수치가 없어 능력치에 넣지 않았습니다.</p>
        )}
        <ul
          className="sd-items"
          style={{ '--items': student.equipment.length + (student.gear ? 1 : 0) } as CSSProperties}
        >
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
 * 성장 단계 (68.18, compact): row 1 레벨 · 인연 · 성급 (one line of stars), row 2 under a dotted
 * hairline 능력 개방's three; "최대로" and "내 학생 값" at the head. The weapon line is read only.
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
            aria-disabled={atMax}
            onClick={() => atMax || reset()}
          >
            최대로
          </button>
        </span>
      </div>
      {mine && <p className="sd-muted">내 학생 값은 이 화면에만 적용되고 저장되지 않습니다.</p>}
      <div className="sd-growth">
        <GrowthField
          label="레벨"
          value={growth.level}
          min={TACTIC_LIMITS.LEVEL_MIN}
          max={TACTIC_LIMITS.LEVEL_MAX}
          onChange={(level) => set({ level })}
        />
        <GrowthField
          label="인연"
          value={growth.bond}
          min={TACTIC_LIMITS.BOND_RANK_MIN}
          max={GAME_RULES.BOND_STAT_MAX_RANK}
          onChange={(bond) => set({ bond })}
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
              // A star change makes the weapon level follow the star again.
              if (value.startsWith('w')) {
                set({ star: 5, weaponStar: Number(value.slice(1)), weaponLevel: undefined });
              } else set({ star: Number(value), weaponStar: 0, weaponLevel: undefined });
            }}
          />
          {weaponLine && <p className="visually-hidden">{weaponLine}</p>}
        </div>
        {/* The div is the grid item: WebKit counts the legend twice in a grid-item fieldset's
            height, and `align-items: end` then lifted the row into row 1. */}
        <div className="sd-growth-potential">
          <fieldset>
            <legend className="sd-potential-label">능력 개방</legend>
            <span className="sd-potential-row">
              {POTENTIAL_LABELS.map(([key, label]) => (
                <GrowthField
                  key={key}
                  label={label}
                  value={growth.potential[key]}
                  min={TACTIC_LIMITS.POTENTIAL_MIN}
                  max={TACTIC_LIMITS.POTENTIAL_MAX}
                  small
                  onChange={(value) => set({ potential: { ...growth.potential, [key]: value } })}
                  describedBy={applies ? undefined : hintId}
                />
              ))}
            </span>
            {!applies && (
              <p className="sd-muted" id={hintId}>
                {POTENTIAL_HINT}
              </p>
            )}
          </fieldset>
        </div>
      </div>
    </section>
  );
}

/** The three 능력 개방 levels, in the tactic growth order. */
const POTENTIAL_LABELS = [
  ['maxHp', '체력'],
  ['attack', '공격력'],
  ['healing', '치유력'],
] as const;

/** An item's icon, or an empty square (A6a: the name alone). */
function ItemIcon({ url }: { url: string | null | undefined }) {
  const face = useFace(url);
  return (
    <span className="sd-item-pic">
      {face.src && <img src={face.src} alt="" onError={face.fail} />}
    </span>
  );
}

/** An item's own bonuses (68.18), stacked under its name: each stat's name above its value. */
function StatLines({ lines }: { lines: ({ name: string; value: string } | null)[] }) {
  const shown = lines.filter((line) => line !== null);
  if (shown.length === 0) return null;
  return (
    <span className="sd-item-stats">
      {shown.map((line) => (
        <span key={line.name} className="sd-item-stat">
          {line.name} <b>{line.value}</b>
        </span>
      ))}
    </span>
  );
}

/** An equipment tile (68.18): picture, slot, "− T10 +", the item's name on one line, its bonuses. */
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
  const tiers = slot.tiers.map((each) => each.tier);
  const label = slotLabel(slot.category);
  return (
    <li className="sd-item">
      <ItemIcon url={current?.iconUrl} />
      <div className="sd-item-text">
        <span className="sd-item-head">
          <span className="sd-item-slot" aria-hidden="true">
            {label}
          </span>
          {/* A slot without tiers (no data) has nothing to step. */}
          {tiers.length > 0 && (
            <GrowthField
              label={label}
              labelHidden
              inner="T"
              small
              value={tier}
              min={Math.min(...tiers)}
              max={Math.max(...tiers)}
              onChange={onTier}
            />
          )}
        </span>
        {current?.name && (
          <span className="sd-item-name" title={current.name}>
            {current.name}
          </span>
        )}
        <StatLines
          lines={
            current
              ? current.statTypes.map((type, k) =>
                  itemStat(type, current.statValues[k]?.at(-1) ?? 0),
                )
              : []
          }
        />
      </div>
    </li>
  );
}

/** The 애용품 (68.12), only when the student has one: T1–T2 and "인연 Lv.N부터 적용". */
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
  return (
    <li className="sd-item">
      <ItemIcon url={gear.iconUrl} />
      <div className="sd-item-text">
        <span className="sd-item-head">
          <span className="sd-item-slot" aria-hidden="true">
            애용품
          </span>
          <GrowthField
            label="애용품"
            labelHidden
            inner="T"
            small
            value={shownTier}
            min={1}
            max={GAME_RULES.GEAR_TIER_MAX}
            onChange={onTier}
          />
        </span>
        {gear.name && (
          <span className="sd-item-name" title={gear.name}>
            {gear.name}
          </span>
        )}
        <StatLines
          lines={gear.statTypes.map((type, k) =>
            itemStat(type, gear.statValues[k]?.[shownTier - 1] ?? 0),
          )}
        />
        <span className={bond >= needs ? 'sd-gear-bond is-reached' : 'sd-gear-bond'}>
          인연 Lv.{needs}부터 적용
        </span>
      </div>
    </li>
  );
}
