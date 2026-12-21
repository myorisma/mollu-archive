// The student stat calculator of the student detail (Step 12 plan A5; spec 11.2).
//
// Adapted from 몰루로그 (Mollulog), `app/domain/student-calculator.ts` at commit 31e60c1,
// https://github.com/dtrippers/mollulog, licensed under the Apache License, Version 2.0
// (http://www.apache.org/licenses/LICENSE-2.0). Changed by Mollu Archive: rewritten for our own
// student detail shape (no GraphQL types, no catalog data), with the formulas and game-rule numbers
// of GAME_RULES below in place of its interpolation tables; skills and the rest of that file are
// not taken.
//
// Pure and synchronous: the page passes the student's numbers (`GET /students/{id}`) and the growth
// state, and draws what comes back.

import { TACTIC_LIMITS } from '../tactic/limits';
import type { POTENTIAL_KEYS } from '../tactic/spec';

/**
 * The game-rule numbers, in one place. Rates are in 1/10000, as the game writes them.
 *
 * - SchaleDB game-rule numbers (https://schaledb.com/, entered by hand; no SchaleDB code is used).
 * - 능력 개방: arca.live/b/bluearchive/117016239 (2024-09-23) for the rate, checked by hand against
 *   the level-25 values on 나무위키.
 * - 몰루로그: the weapon level cap and the equipment slot levels, from its calculator.
 */
export const GAME_RULES = {
  /** SchaleDB game-rule numbers: the ★ rate added at each ★ (1★–5★), summed up to the chosen ★. */
  STAR_RATES: {
    attack: [0, 1000, 1200, 1400, 1700],
    maxHp: [0, 500, 700, 900, 1400],
    heal: [0, 750, 1000, 1200, 1500],
  },
  /** SchaleDB game-rule numbers: the stats every student starts from that the student file lacks. */
  DEFAULTS: { oppressionPower: 100, oppressionResist: 100, healEffectiveness: 10_000 },
  /** SchaleDB game-rule numbers: from this 고유 무기 ★ the weapon raises its terrain. */
  WEAPON_TERRAIN_STAR: 3,
  /**
   * SchaleDB game-rule numbers: the bond steps. Step t (rank t to t + 1) adds the student's
   * `FavorStatValue` row `BOND_ROW_FROM.findLastIndex(from => from <= t)`; the last rank that
   * still adds is BOND_STAT_MAX_RANK.
   */
  BOND_ROW_FROM: [1, 5, 10, 15, 20, 30, 40],
  /**
   * SchaleDB game-rule numbers: the level line's step (level − 1) / 99 is rounded to a multiple of
   * 1 / this, per `StatLevelUpType` (Standard: 4 decimals). Students are Standard.
   */
  LEVEL_STEPS: { Standard: 10_000, LateBloom: 15_000, Premature: 5_000 } as Record<string, number>,
  BOND_STAT_MAX_RANK: 50,
  /** SchaleDB game-rule numbers (config `StatLimit.Student`): the clamp of each total. */
  STAT_MIN_MAX: {
    maxHp: [0, 10_000_000],
    criticalDamage: [10_000, 1_000_000],
    regenCost: [0, 10_000],
    healEffectiveness: [2_000, 20_000],
  } as Partial<Record<StatKey, readonly [number, number]>>,
  /** The other stats' clamp in the same table (range and 장탄 수 have none there; this one is harmless). */
  STAT_MIN_MAX_OTHER: [0, 1_000_000] as const,
  /** SchaleDB game-rule numbers (config `StatLimit`): the clamp of the summed coefficients. */
  COEFFICIENT_MIN_MAX: [-8_000, 100_000] as const,
  /**
   * 능력 개방: each level adds 0.2% (2 per mille) of the 1★ Lv90 stat, rounded half up.
   * arca.live/b/bluearchive/117016239 (2024-09-23) and 나무위키, checked by hand.
   */
  POTENTIAL_PER_MILLE_PER_LEVEL: 2,
  /** 능력 개방 counts from this level (몰루로그's condition, kept: also 고유 무기 ★1 or more). */
  POTENTIAL_LEVEL: 90,
  /** 몰루로그: the 고유 무기 level cap is 20 + 10 × weapon ★. */
  WEAPON_LEVEL_CAP_BASE: 20,
  WEAPON_LEVEL_CAP_PER_STAR: 10,
  /** 몰루로그: equipment slot 1, 2 and 3 open at these student levels. */
  EQUIPMENT_SLOT_LEVELS: [1, 10, 20],
  /** The 애용품 tiers. */
  GEAR_TIER_MAX: TACTIC_LIMITS.UNIQUE_ITEM_TIER_MAX,
} as const;

/** The 16 stats of the 능력치 tab, in screen order (plan A2.2, the SchaleDB set). */
export const STAT_KEYS = [
  'maxHp',
  'attack',
  'defense',
  'heal',
  'accuracy',
  'dodge',
  'critical',
  'criticalDamage',
  'stability',
  'range',
  'regenCost',
  'ammoCount',
  'defensePenetration',
  'oppressionPower',
  'oppressionResist',
  'healEffectiveness',
] as const;
export type StatKey = (typeof STAT_KEYS)[number];
export type Stats = Record<StatKey, number>;

/** SchaleDB's stat names (before `_Base` / `_Coefficient`) of the 16; other stats are not shown. */
const SCHALEDB_STAT: Record<string, StatKey> = {
  MaxHP: 'maxHp',
  AttackPower: 'attack',
  DefensePower: 'defense',
  HealPower: 'heal',
  AccuracyPoint: 'accuracy',
  DodgePoint: 'dodge',
  CriticalPoint: 'critical',
  CriticalDamageRate: 'criticalDamage',
  StabilityPoint: 'stability',
  Range: 'range',
  RegenCost: 'regenCost',
  AmmoCount: 'ammoCount',
  DefensePenetration: 'defensePenetration',
  OppressionPower: 'oppressionPower',
  OppressionResist: 'oppressionResist',
  HealEffectivenessRate: 'healEffectiveness',
};

export type Terrain = 'street' | 'outdoor' | 'indoor';

/** The bond numbers of a student (`FavorStatType`, `FavorStatValue`). */
export type BondStats = {
  bondStatTypes: readonly string[];
  /** Per bond row, one value for each of bondStatTypes. */
  bondStatValues: readonly (readonly number[])[];
};

/**
 * The numbers the calculator reads, the same names as the server's `StudentDetail` (stats,
 * weapon, gear, equipment) plus the student's terrain aptitudes. A missing number counts as 0.
 */
export type CalculatorStudent = {
  stats: BondStats & {
    maxHp1: number | null;
    maxHp100: number | null;
    attack1: number | null;
    attack100: number | null;
    defense1: number | null;
    defense100: number | null;
    heal1: number | null;
    heal100: number | null;
    accuracy: number | null;
    dodge: number | null;
    critical: number | null;
    criticalDamage: number | null;
    stability: number | null;
    range: number | null;
    regenCost: number | null;
    ammoCount: number | null;
    defensePenetration1: number | null;
    defensePenetration100: number | null;
  };
  weapon: {
    adaptationTerrain: Terrain | null;
    adaptationValue: number | null;
    attack1: number | null;
    attack100: number | null;
    maxHp1: number | null;
    maxHp100: number | null;
    heal1: number | null;
    heal100: number | null;
    /** SchaleDB's `StatLevelUpType`; null or unknown counts as Standard (GAME_RULES.LEVEL_STEPS). */
    levelUpType: string | null;
  } | null;
  gear: {
    statTypes: readonly string[];
    /** Per stat of statTypes, one value per tier (T1, T2). */
    statValues: readonly (readonly number[])[];
    /** The bond rank each tier needs. */
    bondRanks: readonly number[];
  } | null;
  /** The three slots. */
  equipment: readonly {
    tiers: readonly {
      tier: number;
      statTypes: readonly string[];
      /** Per stat of statTypes, the value at level 1 and at the tier's top level. */
      statValues: readonly (readonly number[])[];
    }[];
  }[];
  /** The aptitude per terrain, 0 (D) to 5 (SS). */
  terrain: Record<Terrain, number>;
};

/** The growth state (plan A2.2). Every field is clamped (resolveGrowthState). */
export type GrowthState = {
  level: number;
  /** 1–5. */
  star: number;
  /** 0–4, and 0 below 5★ or without a 고유 무기. */
  weaponStar: number;
  /** Left out: the cap of the weapon ★ (the default, as the game raises it with the star). */
  weaponLevel?: number;
  bond: number;
  /** 능력 개방: a level of its own for 최대 체력, 공격력 and 치유력 (the tactic growth names). */
  potential: Potential;
  /** Per slot; each counts at its top level, as the growth state has no equipment level. */
  equipmentTiers: readonly number[];
  /** 0 (none) to 2. */
  gearTier: number;
};

export type Potential = Record<(typeof POTENTIAL_KEYS)[number], number>;

/** A costume of the same student (`FavorAlts`): its bond adds too. */
export type AltBond = BondStats & { bond: number };

export type CalculatedStats = {
  stats: Stats;
  terrain: Record<Terrain, number>;
};

/** The default state: the maximum (plan A2.2, "최대로"). */
export function maxGrowthState(student: CalculatorStudent): GrowthState {
  const weaponStar = student.weapon ? TACTIC_LIMITS.WEAPON_STAR_MAX : 0;
  return {
    level: TACTIC_LIMITS.LEVEL_MAX,
    star: TACTIC_LIMITS.STAR_MAX,
    weaponStar,
    weaponLevel: weaponLevelCap(weaponStar),
    bond: GAME_RULES.BOND_STAT_MAX_RANK,
    potential: {
      maxHp: TACTIC_LIMITS.POTENTIAL_MAX,
      attack: TACTIC_LIMITS.POTENTIAL_MAX,
      healing: TACTIC_LIMITS.POTENTIAL_MAX,
    },
    equipmentTiers: student.equipment.map(topTier),
    gearTier: student.gear ? GAME_RULES.GEAR_TIER_MAX : 0,
  };
}

/** The state clamped to the limits (spec 6.5) and to what the student has. */
export function resolveGrowthState(
  student: CalculatorStudent,
  state: GrowthState,
): Required<GrowthState> {
  const L = TACTIC_LIMITS;
  const star = clamp(state.star, L.STAR_MIN, L.STAR_MAX);
  const weaponStar =
    star === L.STAR_MAX && student.weapon ? clamp(state.weaponStar, 0, L.WEAPON_STAR_MAX) : 0;
  const cap = weaponLevelCap(weaponStar);
  return {
    level: clamp(state.level, L.LEVEL_MIN, L.LEVEL_MAX),
    star,
    weaponStar,
    weaponLevel: weaponStar === 0 ? 0 : clamp(state.weaponLevel ?? cap, 1, cap),
    bond: clamp(state.bond, L.BOND_RANK_MIN, GAME_RULES.BOND_STAT_MAX_RANK),
    potential: {
      maxHp: clamp(state.potential.maxHp, L.POTENTIAL_MIN, L.POTENTIAL_MAX),
      attack: clamp(state.potential.attack, L.POTENTIAL_MIN, L.POTENTIAL_MAX),
      healing: clamp(state.potential.healing, L.POTENTIAL_MIN, L.POTENTIAL_MAX),
    },
    equipmentTiers: student.equipment.map((slot, i) =>
      clamp(state.equipmentTiers[i] ?? 1, 1, Math.max(1, topTier(slot))),
    ),
    gearTier: student.gear ? clamp(state.gearTier, 0, GAME_RULES.GEAR_TIER_MAX) : 0,
  };
}

export function calculateStats(
  student: CalculatorStudent,
  input: GrowthState,
  alts: readonly AltBond[] = [],
): CalculatedStats {
  const state = resolveGrowthState(student, input);
  const s = student.stats;
  const n = (value: number | null | undefined) => value ?? 0;

  // The student's own numbers, before any bonus (SchaleDB's "base").
  const level = (v1: number | null, v100: number | null) => levelValue(n(v1), n(v100), state.level);
  const base: Stats = {
    maxHp: withStar(level(s.maxHp1, s.maxHp100), 'maxHp', state.star),
    attack: withStar(level(s.attack1, s.attack100), 'attack', state.star),
    defense: level(s.defense1, s.defense100),
    heal: withStar(level(s.heal1, s.heal100), 'heal', state.star),
    accuracy: n(s.accuracy),
    dodge: n(s.dodge),
    critical: n(s.critical),
    criticalDamage: n(s.criticalDamage),
    stability: n(s.stability),
    range: n(s.range),
    regenCost: n(s.regenCost),
    ammoCount: n(s.ammoCount),
    defensePenetration: level(s.defensePenetration1, s.defensePenetration100),
    ...GAME_RULES.DEFAULTS,
  };

  // Flat bonuses (`_Base`) and summed coefficients (`_Coefficient`), applied together at the end.
  const flat = zeroStats();
  const coefficient = zeroStats();
  const add = (schaleDbType: string, value: number) => {
    const [name, kind = 'Base'] = schaleDbType.split('_');
    const key = SCHALEDB_STAT[name];
    if (!key) return;
    if (kind === 'Coefficient') coefficient[key] += value;
    else flat[key] += value;
  };

  student.equipment.forEach((slot, i) => {
    if (state.level < (GAME_RULES.EQUIPMENT_SLOT_LEVELS[i] ?? 1)) return;
    const tier = slot.tiers.find((t) => t.tier === state.equipmentTiers[i]);
    if (!tier) return;
    tier.statTypes.forEach((type, k) => {
      add(type, n(tier.statValues[k]?.at(-1)));
    });
  });

  const gear = student.gear;
  if (gear && state.gearTier > 0 && state.bond >= n(gear.bondRanks[state.gearTier - 1])) {
    gear.statTypes.forEach((type, k) => {
      add(type, n(gear.statValues[k]?.[state.gearTier - 1]));
    });
  }

  for (const bond of [{ ...s, bond: state.bond }, ...alts]) {
    bondBonus(bond, clamp(bond.bond, 1, GAME_RULES.BOND_STAT_MAX_RANK)).forEach(([type, value]) => {
      add(type, value);
    });
  }

  const weapon = student.weapon;
  if (weapon && state.weaponStar > 0) {
    const weaponLevel = (v1: number | null, v100: number | null) =>
      levelValue(n(v1), n(v100), state.weaponLevel, weapon.levelUpType);
    flat.attack += weaponLevel(weapon.attack1, weapon.attack100);
    flat.maxHp += weaponLevel(weapon.maxHp1, weapon.maxHp100);
    flat.heal += weaponLevel(weapon.heal1, weapon.heal100);
  }

  // 능력 개방 counts only at Lv90 with a 고유 무기, as in 몰루로그 (the game opens it there).
  if (state.level >= GAME_RULES.POTENTIAL_LEVEL && state.weaponStar > 0) {
    const at90 = (v1: number | null, v100: number | null, level: number) =>
      potentialBonus(levelValue(n(v1), n(v100), GAME_RULES.POTENTIAL_LEVEL), level);
    flat.maxHp += at90(s.maxHp1, s.maxHp100, state.potential.maxHp);
    flat.attack += at90(s.attack1, s.attack100, state.potential.attack);
    flat.heal += at90(s.heal1, s.heal100, state.potential.healing);
  }

  const stats = zeroStats();
  for (const key of STAT_KEYS) {
    const [rateMin, rateMax] = GAME_RULES.COEFFICIENT_MIN_MAX;
    const rate = clamp(coefficient[key], rateMin, rateMax);
    const total = roundHalfUpDiv((base[key] + flat[key]) * (10_000 + rate), 10_000);
    const [min, max] = GAME_RULES.STAT_MIN_MAX[key] ?? GAME_RULES.STAT_MIN_MAX_OTHER;
    stats[key] = clamp(total, min, max);
  }

  const terrain = { ...student.terrain };
  if (weapon?.adaptationTerrain && state.weaponStar >= GAME_RULES.WEAPON_TERRAIN_STAR) {
    terrain[weapon.adaptationTerrain] += n(weapon.adaptationValue);
  }
  return { stats, terrain };
}

/**
 * The value at `level` on the line from the Lv1 to the Lv100 value: the step `(level − 1) / 99`
 * is rounded half up to the level-up type's steps (Standard: 4 decimals), the value half up. In
 * integers, so 0.5 never drifts.
 */
export function levelValue(
  v1: number,
  v100: number,
  level: number,
  levelUpType: string | null = 'Standard',
): number {
  const steps =
    GAME_RULES.LEVEL_STEPS[levelUpType ?? 'Standard'] ?? GAME_RULES.LEVEL_STEPS.Standard;
  const step = roundHalfUpDiv((level - 1) * steps, 99);
  return roundHalfUpDiv(v1 * steps + (v100 - v1) * step, steps);
}

/** The ★ bonus: the level value times (1 + the summed ★ rates), rounded up. */
function withStar(value: number, stat: keyof typeof GAME_RULES.STAR_RATES, star: number): number {
  const rate = GAME_RULES.STAR_RATES[stat].slice(0, star).reduce<number>((sum, r) => sum + r, 0);
  return Math.ceil((value * (10_000 + rate)) / 10_000);
}

/** 능력 개방: round half up of level × 0.2% × the 1★ Lv90 value. */
export function potentialBonus(lv90Value: number, potential: number): number {
  return roundHalfUpDiv(potential * GAME_RULES.POTENTIAL_PER_MILLE_PER_LEVEL * lv90Value, 1_000);
}

/** The bond's flat bonuses at `bond`, as [SchaleDB stat, value] pairs. */
function bondBonus(bond: BondStats, rank: number): [string, number][] {
  const sums = bond.bondStatTypes.map(() => 0);
  for (let step = 1; step < rank; step++) {
    const row = bond.bondStatValues[GAME_RULES.BOND_ROW_FROM.findLastIndex((from) => from <= step)];
    row?.forEach((value, k) => {
      if (k < sums.length) sums[k] += value;
    });
  }
  return bond.bondStatTypes.map((type, k) => [type, sums[k]]);
}

function weaponLevelCap(weaponStar: number): number {
  return weaponStar === 0
    ? 0
    : GAME_RULES.WEAPON_LEVEL_CAP_BASE + GAME_RULES.WEAPON_LEVEL_CAP_PER_STAR * weaponStar;
}

function topTier(slot: CalculatorStudent['equipment'][number]): number {
  return Math.max(0, ...slot.tiers.map((t) => t.tier));
}

function zeroStats(): Stats {
  return Object.fromEntries(STAT_KEYS.map((key) => [key, 0])) as Stats;
}

/** a / b rounded half up, for integers a and a positive integer b. */
function roundHalfUpDiv(a: number, b: number): number {
  return Math.floor((2 * a + b) / (2 * b));
}

function clamp(value: number, min: number, max: number): number {
  const whole = Number.isFinite(value) ? Math.trunc(value) : min;
  return Math.max(min, Math.min(max, whole));
}
