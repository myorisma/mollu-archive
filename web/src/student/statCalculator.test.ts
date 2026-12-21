import { describe, expect, it } from 'vitest';
import {
  type CalculatorStudent,
  calculateStats,
  type GrowthState,
  levelValue,
  maxGrowthState,
  potentialBonus,
  resolveGrowthState,
} from './statCalculator';

type Stats = CalculatorStudent['stats'];
type Tier = CalculatorStudent['equipment'][number]['tiers'][number];

const NO_STATS: Stats = {
  maxHp1: null,
  maxHp100: null,
  attack1: null,
  attack100: null,
  defense1: null,
  defense100: null,
  heal1: null,
  heal100: null,
  accuracy: null,
  dodge: null,
  critical: null,
  criticalDamage: null,
  stability: null,
  range: null,
  regenCost: null,
  ammoCount: null,
  defensePenetration1: null,
  defensePenetration100: null,
  bondStatTypes: [],
  bondStatValues: [],
};

const NO_WEAPON_STATS = {
  adaptationTerrain: null,
  adaptationValue: null,
  attack1: 0,
  attack100: 0,
  maxHp1: 0,
  maxHp100: 0,
  heal1: 0,
  heal100: 0,
  levelUpType: null,
};

/** A made-up student: only what a case sets. */
function student(
  over: Omit<Partial<CalculatorStudent>, 'stats'> & { stats?: Partial<Stats> } = {},
) {
  return {
    weapon: null,
    gear: null,
    equipment: [],
    terrain: { street: 2, outdoor: 2, indoor: 2 },
    ...over,
    stats: { ...NO_STATS, ...over.stats },
  } satisfies CalculatorStudent;
}

function state(over: Partial<GrowthState> = {}): GrowthState {
  return {
    level: 90,
    star: 1,
    weaponStar: 0,
    bond: 1,
    potential: { maxHp: 0, attack: 0, healing: 0 },
    equipmentTiers: [],
    gearTier: 0,
    ...over,
  };
}

function slot(...tiers: Tier[]) {
  return { tiers };
}

describe('level line', () => {
  it('is the Lv1 value at 1 and the Lv100 value at 100', () => {
    expect(levelValue(100, 1100, 1)).toBe(100);
    expect(levelValue(100, 1100, 100)).toBe(1100);
  });

  it('rounds the step (level − 1) / 99 to 4 decimals before the value', () => {
    // Lv90: 89/99 = 0.89899… → 0.8990, so 100000 × 0.8990 = 89900 (not 89899).
    expect(levelValue(0, 100_000, 90)).toBe(89_900);
  });

  it('rounds the value half up', () => {
    // Lv2: 1/99 → 0.0101; 50 × 0.0101 = 0.505 → 1, and 49 × 0.0101 = 0.4949 → 0.
    expect(levelValue(0, 50, 2)).toBe(1);
    expect(levelValue(0, 49, 2)).toBe(0);
  });

  it('drives max HP, attack, defense, healing and defense penetration by level', () => {
    const s = student({
      stats: {
        maxHp1: 1000,
        maxHp100: 10_900,
        attack1: 100,
        attack100: 1090,
        defense1: 10,
        defense100: 109,
        heal1: 50,
        heal100: 545,
        defensePenetration1: 0,
        defensePenetration100: 99,
      },
    });
    // Lv50: 49/99 → 0.4949.
    const { stats } = calculateStats(s, state({ level: 50 }));
    expect(stats.maxHp).toBe(5_900); // 1000 + 9900 × 0.4949 = 5899.51
    expect(stats.attack).toBe(590); // 100 + 990 × 0.4949 = 589.95
    expect(stats.defense).toBe(59); // 10 + 99 × 0.4949 = 58.995
    expect(stats.heal).toBe(295); // 50 + 495 × 0.4949 = 294.98
    expect(stats.defensePenetration).toBe(49); // 99 × 0.4949 = 48.995
  });
});

describe('★', () => {
  const s = student({
    stats: {
      maxHp1: 1000,
      maxHp100: 1000,
      attack1: 101,
      attack100: 101,
      defense1: 100,
      defense100: 100,
      heal1: 1000,
      heal100: 1000,
    },
  });

  it('adds the summed ★ rates to max HP, attack and healing, rounded up', () => {
    expect(calculateStats(s, state({ star: 1 })).stats).toMatchObject({
      maxHp: 1000,
      attack: 101,
      heal: 1000,
    });
    // 3★: HP 5+7 = 12%, attack 10+12 = 22%, healing 7.5+10 = 17.5%.
    expect(calculateStats(s, state({ star: 3 })).stats).toMatchObject({
      maxHp: 1120,
      attack: 124, // 101 × 1.22 = 123.22 → 124
      heal: 1175,
    });
    // 5★: HP 35%, attack 53%, healing 44.5%; defense has no ★ rate.
    expect(calculateStats(s, state({ star: 5 })).stats).toMatchObject({
      maxHp: 1350,
      attack: 155, // 101 × 1.53 = 154.53 → 155
      defense: 100,
      heal: 1445,
    });
  });
});

describe('equipment', () => {
  const hat: Tier = { tier: 1, statTypes: ['AttackPower_Coefficient'], statValues: [[500, 1000]] };
  const hat2: Tier = {
    tier: 2,
    statTypes: ['AttackPower_Coefficient', 'CriticalPoint_Base'],
    statValues: [
      [1000, 2000],
      [10, 30],
    ],
  };
  const bag: Tier = {
    tier: 1,
    statTypes: ['AttackPower_Base', 'OppressionResist_Coefficient'],
    statValues: [
      [5, 100],
      [100, 2000],
    ],
  };
  const charm: Tier = {
    tier: 1,
    statTypes: ['HealEffectivenessRate_Base', 'CriticalChanceResistPoint_Base'],
    statValues: [
      [100, 1000],
      [50, 80],
    ],
  };
  const s = student({
    stats: { attack1: 1000, attack100: 1000, critical: 100 },
    equipment: [slot(hat, hat2), slot(bag), slot(charm)],
  });

  it('counts each tier at its top value, flat values first and coefficients on the sum', () => {
    const { stats } = calculateStats(s, state({ equipmentTiers: [2, 1, 1] }));
    expect(stats.attack).toBe(1320); // (1000 + 100) × 1.2
    expect(stats.critical).toBe(130);
    expect(stats.oppressionResist).toBe(120); // 100 × 1.2
    expect(stats.healEffectiveness).toBe(11_000);
    expect(calculateStats(s, state({ equipmentTiers: [1, 1, 1] })).stats.attack).toBe(1210);
  });

  it('opens slot 2 at Lv10 and slot 3 at Lv20', () => {
    const at = (level: number) =>
      calculateStats(s, state({ level, equipmentTiers: [1, 1, 1] })).stats;
    expect(at(9)).toMatchObject({ attack: 1100, healEffectiveness: 10_000 });
    expect(at(10)).toMatchObject({ attack: 1210, healEffectiveness: 10_000 });
    expect(at(20)).toMatchObject({ attack: 1210, healEffectiveness: 11_000 });
  });

  it('clamps a tier to the tiers the slot has', () => {
    expect(resolveGrowthState(s, state({ equipmentTiers: [99, 0, -3] })).equipmentTiers).toEqual([
      2, 1, 1,
    ]);
  });
});

describe('bond', () => {
  const s = student({
    stats: {
      defense1: 0,
      defense100: 0,
      bondStatTypes: ['DefensePower', 'MaxHP'],
      bondStatValues: [
        [1, 0],
        [2, 0],
        [3, 100],
        [4, 200],
        [5, 300],
        [6, 400],
        [7, 500],
      ],
    },
  });
  const defense = (bond: number) => calculateStats(s, state({ bond })).stats.defense;

  it('adds one row per step, by rank range', () => {
    expect(defense(1)).toBe(0);
    expect(defense(5)).toBe(4); // steps 1–4: row 1
    expect(defense(6)).toBe(6); // + step 5: row 2
    expect(defense(20)).toBe(4 + 10 + 15 + 20); // steps 1–19
    expect(defense(21)).toBe(49 + 5); // step 20: row 5
    expect(defense(50)).toBe(49 + 50 + 60 + 70); // steps 20–29, 30–39, 40–49
    expect(calculateStats(s, state({ bond: 50 })).stats.maxHp).toBe(
      500 + 1000 + 3000 + 4000 + 5000,
    );
  });

  it('stops at rank 50', () => {
    expect(defense(100)).toBe(defense(50));
    expect(resolveGrowthState(s, state({ bond: 100 })).bond).toBe(50);
  });

  it('adds the bond of each costume of the same student', () => {
    const alt = { bondStatTypes: ['AttackPower'], bondStatValues: [[10]], bond: 3 };
    const { stats } = calculateStats(s, state({ bond: 5 }), [alt, { ...alt, bond: 2 }]);
    expect(stats.defense).toBe(4);
    expect(stats.attack).toBe(20 + 10);
  });
});

describe('고유 무기', () => {
  const weapon = {
    ...NO_WEAPON_STATS,
    adaptationTerrain: 'outdoor' as const,
    adaptationValue: 1,
    attack1: 10,
    attack100: 1000,
    maxHp1: 100,
    maxHp100: 10_000,
  };
  const s = student({ weapon });

  it('adds its stats at the weapon level and needs 5★', () => {
    // Lv30 (★1 cap): 29/99 → 0.2929; 10 + 990 × 0.2929 = 299.97 → 300, 100 + 9900 × 0.2929 =
    // 2999.71 → 3000.
    expect(calculateStats(s, state({ star: 5, weaponStar: 1 })).stats).toMatchObject({
      attack: 300,
      maxHp: 3000,
    });
    expect(calculateStats(s, state({ star: 4, weaponStar: 1 })).stats.attack).toBe(0);
  });

  it('caps the weapon level at 20 + 10 × weapon ★ and takes the cap by default', () => {
    expect(resolveGrowthState(s, state({ star: 5, weaponStar: 1 })).weaponLevel).toBe(30);
    expect(
      resolveGrowthState(s, state({ star: 5, weaponStar: 2, weaponLevel: 99 })).weaponLevel,
    ).toBe(40);
    expect(resolveGrowthState(s, state({ star: 5, weaponStar: 4 })).weaponLevel).toBe(60);
    expect(resolveGrowthState(s, state({ star: 4, weaponStar: 4 }))).toMatchObject({
      weaponStar: 0,
      weaponLevel: 0,
    });
    expect(resolveGrowthState(student(), state({ star: 5, weaponStar: 4 })).weaponStar).toBe(0);
  });

  it('rounds the level step by its level-up type (히나 LateBloom weapon numbers)', () => {
    // Lv60: 59/99 = 0.595959…; attack 162 → 1621 (+1459).
    // Plain linear: 162 + 1459 × 0.595959 = 1031.505 → 1032; Standard, step 5960/10000: 1031.564
    // → 1032; LateBloom, step 8939/15000 (8939.39 → 8939): 162 + 869.4806 = 1031.4806 → 1031;
    // Premature, step 2980/5000 (2979.80 → 2980): 1031.564 → 1032.
    expect(levelValue(162, 1621, 60)).toBe(1032);
    expect(levelValue(162, 1621, 60, 'LateBloom')).toBe(1031);
    expect(levelValue(162, 1621, 60, 'Premature')).toBe(1032);
    // Premature at Lv2: step 1/99 → 51/5000 (50.505 → 51) against Standard's 101/10000, so
    // 0 → 50000 gives 510 against 505.
    expect(levelValue(0, 50_000, 2)).toBe(505);
    expect(levelValue(0, 50_000, 2, 'Premature')).toBe(510);
    const lateBloom = student({
      weapon: { ...NO_WEAPON_STATS, attack1: 162, attack100: 1621, levelUpType: 'LateBloom' },
    });
    expect(calculateStats(lateBloom, state({ star: 5, weaponStar: 4 })).stats.attack).toBe(1031);
  });

  it('raises its terrain from weapon ★3', () => {
    const terrain = (weaponStar: number) =>
      calculateStats(s, state({ star: 5, weaponStar })).terrain;
    expect(terrain(2)).toEqual({ street: 2, outdoor: 2, indoor: 2 });
    expect(terrain(3)).toEqual({ street: 2, outdoor: 3, indoor: 2 });
  });
});

describe('애용품', () => {
  const s = student({
    stats: { attack1: 1000, attack100: 1000 },
    gear: {
      statTypes: ['AttackPower_Base', 'AttackSpeed_Base'],
      statValues: [
        [100, 200],
        [500, 500],
      ],
      bondRanks: [15, 20],
    },
  });
  const attack = (gearTier: number, bond: number) =>
    calculateStats(s, state({ gearTier, bond })).stats.attack;

  it('adds the value of its tier once the bond reaches the rank of that tier', () => {
    expect(attack(0, 50)).toBe(1000);
    expect(attack(1, 14)).toBe(1000);
    expect(attack(1, 15)).toBe(1100);
    expect(attack(2, 19)).toBe(1000);
    expect(attack(2, 20)).toBe(1200);
  });
});

describe('defaults and clamps', () => {
  it('gives the stats the student file lacks their game defaults', () => {
    const { stats } = calculateStats(student(), state());
    expect(stats).toMatchObject({
      oppressionPower: 100,
      oppressionResist: 100,
      healEffectiveness: 10_000,
      maxHp: 0,
      range: 0,
    });
  });

  it('clamps each field to its limits', () => {
    const s = student({ weapon: NO_WEAPON_STATS, gear: null });
    expect(
      resolveGrowthState(
        s,
        state({
          level: 0,
          star: 9,
          weaponStar: 7,
          bond: -5,
          potential: { maxHp: 30, attack: -1, healing: 7 },
          gearTier: 2,
        }),
      ),
    ).toMatchObject({
      level: 1,
      star: 5,
      weaponStar: 4,
      bond: 1,
      potential: { maxHp: 25, attack: 0, healing: 7 },
      gearTier: 0,
    });
    expect(resolveGrowthState(s, state({ level: Number.NaN, star: 0 }))).toMatchObject({
      level: 1,
      star: 1,
    });
    expect(resolveGrowthState(s, state({ level: 95.7 })).level).toBe(90);
  });

  it('starts at the maximum', () => {
    const s = student({
      weapon: NO_WEAPON_STATS,
      gear: { statTypes: [], statValues: [], bondRanks: [15, 20] },
      equipment: [
        slot(
          { tier: 1, statTypes: [], statValues: [] },
          { tier: 10, statTypes: [], statValues: [] },
        ),
      ],
    });
    expect(maxGrowthState(s)).toEqual({
      level: 90,
      star: 5,
      weaponStar: 4,
      weaponLevel: 60,
      bond: 50,
      potential: { maxHp: 25, attack: 25, healing: 25 },
      equipmentTiers: [10],
      gearTier: 2,
    });
    expect(maxGrowthState(student())).toMatchObject({ weaponStar: 0, gearTier: 0 });
  });
});

describe('능력 개방', () => {
  /** A student with only the Lv1 and Lv100 HP, attack and healing, and a weapon with no stats. */
  const withBase = (hp: readonly number[], atk: readonly number[], heal: readonly number[]) =>
    student({
      stats: {
        maxHp1: hp[0],
        maxHp100: hp[1],
        attack1: atk[0],
        attack100: atk[1],
        heal1: heal[0],
        heal100: heal[1],
      },
      weapon: NO_WEAPON_STATS,
    });
  /** The bonus alone: the stats at `potential` less the stats at 0, at Lv90, 5★, weapon ★1. */
  const bonus = (s: CalculatorStudent, level: number) => {
    const potential = { maxHp: level, attack: level, healing: level };
    const on = calculateStats(s, state({ star: 5, weaponStar: 1, potential })).stats;
    const off = calculateStats(s, state({ star: 5, weaponStar: 1 })).stats;
    return [on.maxHp - off.maxHp, on.attack - off.attack, on.heal - off.heal];
  };

  // The level-25 values on 나무위키, checked by hand (Step 12 plan A5). Only the Lv1/Lv100 numbers
  // of each student are inputs.
  it.each([
    ['호시노 10005', [2924, 48880], [174, 1749], [1435, 4305], [2212, 80, 201]],
    ['시로코 10010', [2225, 22260], [278, 2788], [1414, 4244], [1012, 127, 198]],
    ['아즈사 10019', [2228, 22280], [189, 1894], [1413, 4240], [1013, 86, 198]],
  ] as const)('%s at 25 adds HP, attack and healing %j', (_, hp, atk, heal, expected) => {
    expect(bonus(withBase(hp, atk, heal), 25)).toEqual(expected);
  });

  it('takes the Lv90 value rounded, then rounds the bonus half up', () => {
    // 호시노 attack: 1590 × 5% = 79.5 → 80 (the unrounded 1589.925 would give 79.496 → 79).
    expect(potentialBonus(1590, 25)).toBe(80);
    expect(potentialBonus(20_255, 25)).toBe(1013); // 1012.75
    expect(potentialBonus(1722, 25)).toBe(86); // 86.1 (아즈사 attack; the post's ceil gives 87)
  });

  it('is 0.2% per level at a middle level', () => {
    // 호시노 10005 at 10: the Lv90 bases are 44238, 1590 and 4015 (step 0.8990);
    // × 2% = 884.76, 31.8 and 80.3.
    expect(bonus(withBase([2924, 48880], [174, 1749], [1435, 4305]), 10)).toEqual([885, 32, 80]);
  });

  it('counts only at Lv90 with a 고유 무기 (몰루로그’s condition)', () => {
    const s = withBase([2924, 48880], [174, 1749], [1435, 4305]);
    const hp = (level: number, weaponStar: number) =>
      calculateStats(
        s,
        state({ level, star: 5, weaponStar, potential: { maxHp: 25, attack: 25, healing: 25 } }),
      ).stats.maxHp;
    const plain = (level: number) =>
      calculateStats(s, state({ level, star: 5, weaponStar: 1 })).stats.maxHp;
    expect(hp(89, 1)).toBe(plain(89));
    expect(hp(90, 0)).toBe(calculateStats(s, state({ star: 5 })).stats.maxHp);
    expect(hp(90, 1) - plain(90)).toBe(2212);
  });

  it('raises HP, attack and healing each by its own level', () => {
    // 호시노 10005 at 25/0/10: HP 44238 × 5% = 2211.9 → 2212; attack 0; healing 4015 × 2% = 80.3 → 80.
    const s = withBase([2924, 48880], [174, 1749], [1435, 4305]);
    const potential = { maxHp: 25, attack: 0, healing: 10 };
    const on = calculateStats(s, state({ star: 5, weaponStar: 1, potential })).stats;
    const off = calculateStats(s, state({ star: 5, weaponStar: 1 })).stats;
    expect([on.maxHp - off.maxHp, on.attack - off.attack, on.heal - off.heal]).toEqual([
      2212, 0, 80,
    ]);
  });
});

// Real students, worked by hand from the student and equipment numbers (Step 12 plan A5). Only
// numbers are taken; the 애용품 stat of 히나 (explosive damage) is not one of the 16 and adds nothing.
describe('worked students', () => {
  const tier = (t: number, statTypes: string[], statValues: number[][]): Tier => ({
    tier: t,
    statTypes,
    statValues,
  });
  const hat = slot(
    tier(3, ['AttackPower_Coefficient'], [[1500, 1800]]),
    tier(
      5,
      ['AttackPower_Coefficient', 'CriticalDamageRate_Base'],
      [
        [2700, 3000],
        [900, 1200],
      ],
    ),
    tier(
      10,
      ['AttackPower_Coefficient', 'CriticalDamageRate_Base'],
      [
        [4900, 5000],
        [2000, 2000],
      ],
    ),
  );
  const watch = slot(
    tier(1, ['CriticalPoint_Base'], [[50, 80]]),
    tier(
      5,
      ['CriticalPoint_Base', 'CriticalDamageRate_Base', 'MaxHP_Coefficient'],
      [
        [260, 280],
        [1100, 1500],
        [250, 500],
      ],
    ),
    tier(
      10,
      ['CriticalPoint_Base', 'CriticalDamageRate_Base', 'MaxHP_Coefficient'],
      [
        [450, 480],
        [2550, 2600],
        [1300, 1500],
      ],
    ),
  );

  // 히나 10004: Hat, Hairpin, Watch; 고유 무기 on 시가지; 애용품.
  const hina = student({
    stats: {
      maxHp1: 2258,
      maxHp100: 19570,
      attack1: 254,
      attack100: 2545,
      defense1: 80,
      defense100: 481,
      heal1: 1394,
      heal100: 4184,
      accuracy: 99,
      dodge: 199,
      critical: 199,
      criticalDamage: 20000,
      stability: 1404,
      range: 750,
      regenCost: 700,
      ammoCount: 49,
      bondStatTypes: ['AttackPower', 'MaxHP'],
      bondStatValues: [
        [3, 0],
        [4, 0],
        [5, 49],
        [6, 59],
        [2, 10],
        [2, 15],
        [4, 26],
      ],
    },
    weapon: {
      ...NO_WEAPON_STATS,
      adaptationTerrain: 'street',
      adaptationValue: 1,
      attack1: 162,
      attack100: 1621,
      maxHp1: 821,
      maxHp100: 8205,
      levelUpType: 'LateBloom',
    },
    gear: {
      statTypes: ['EnhanceExplosionRate_Base'],
      statValues: [[2000, 2000]],
      bondRanks: [15, 20],
    },
    equipment: [
      hat,
      slot(
        tier(1, ['MaxHP_Base'], [[250, 400]]),
        tier(2, ['MaxHP_Base'], [[500, 650]]),
        tier(
          10,
          ['MaxHP_Base', 'OppressionResist_Coefficient', 'CriticalPoint_Base'],
          [
            [11500, 13000],
            [3500, 3600],
            [150, 150],
          ],
        ),
      ),
      watch,
    ],
    terrain: { street: 4, outdoor: 1, indoor: 1 },
  });

  it('히나 at the maximum', () => {
    // Lv90 step 0.8990: HP 2258 + 17312 × 0.899 = 17821.49 → 17821, × 1.35 = 24058.35 → 24059;
    // attack 2314 × 1.53 = 3540.42 → 3541; defense 440.499 → 440; healing 3902 × 1.445
    // = 5638.39 → 5639. Weapon (LateBloom) Lv60 step 8939/15000: attack 1031.48 → 1031, HP 5221.37 → 5221.
    // Bond 50: attack 4×3 + 5×4 + 5×5 + 5×6 + 10×2 + 10×2 + 10×4 = 167; HP 5×49 + 5×59 + 10×10 +
    // 10×15 + 10×26 = 1050. 능력 개방 25: HP 17821 × 5% = 891.05 → 891, attack 115.7 → 116,
    // healing 195.1 → 195. Equipment T10: HP (24059 + 13000 + 1050 + 5221 + 891) × 1.15 =
    // 50854.15 → 50854; attack (3541 + 167 + 1031 + 116) × 1.5 = 7282.5 → 7283; critical 199 + 150 + 480;
    // critical damage 20000 + 2000 + 2600; CC resist 100 × 1.36. Terrain 시가지 S → SS.
    expect(calculateStats(hina, maxGrowthState(hina))).toEqual({
      stats: {
        maxHp: 50854,
        attack: 7283,
        defense: 440,
        heal: 5834,
        accuracy: 99,
        dodge: 199,
        critical: 829,
        criticalDamage: 24600,
        stability: 1404,
        range: 750,
        regenCost: 700,
        ammoCount: 49,
        defensePenetration: 0,
        oppressionPower: 100,
        oppressionResist: 136,
        healEffectiveness: 10000,
      },
      terrain: { street: 5, outdoor: 1, indoor: 1 },
    });
  });

  it('히나 at Lv40, 3★, bond 10, T3/T2/T1', () => {
    // Lv40 step 0.3939: HP 9077.20 → 9077, × 1.12 = 10166.24 → 10167; attack 1156.42 → 1156,
    // × 1.22 = 1410.32 → 1411; defense 237.95 → 238; healing 2492.98 → 2493, × 1.175 = 2929.28
    // → 2930. No weapon below 5★; 능력 개방 needs one; the 애용품 needs bond 15.
    // Bond 10: attack 4×3 + 5×4 = 32. HP 10167 + 650; attack (1411 + 32) × 1.18 = 1702.74 → 1703.
    const low = {
      level: 40,
      star: 3,
      weaponStar: 0,
      bond: 10,
      potential: { maxHp: 25, attack: 25, healing: 25 },
      equipmentTiers: [3, 2, 1],
      gearTier: 2,
    };
    expect(calculateStats(hina, low)).toEqual({
      stats: {
        maxHp: 10817,
        attack: 1703,
        defense: 238,
        heal: 2930,
        accuracy: 99,
        dodge: 199,
        critical: 279,
        criticalDamage: 20000,
        stability: 1404,
        range: 750,
        regenCost: 700,
        ammoCount: 49,
        defensePenetration: 0,
        oppressionPower: 100,
        oppressionResist: 100,
        healEffectiveness: 10000,
      },
      terrain: { street: 4, outdoor: 1, indoor: 1 },
    });
  });

  // 호시노(무장) 10098, the first 폼 of a two-폼 student: Hat, Bag, Watch; 고유 무기 on 야외; no 애용품.
  const armed = student({
    stats: {
      maxHp1: 2992,
      maxHp100: 50020,
      attack1: 121,
      attack100: 1218,
      defense1: 179,
      defense100: 1077,
      heal1: 1122,
      heal100: 3367,
      accuracy: 601,
      dodge: 239,
      critical: 200,
      criticalDamage: 20000,
      stability: 1992,
      range: 350,
      regenCost: 700,
      ammoCount: 8,
      bondStatTypes: ['AttackPower', 'MaxHP'],
      bondStatValues: [
        [2, 0],
        [3, 0],
        [4, 83],
        [5, 100],
        [1, 16],
        [2, 25],
        [3, 41],
      ],
    },
    weapon: {
      ...NO_WEAPON_STATS,
      adaptationTerrain: 'outdoor',
      adaptationValue: 1,
      attack1: 54,
      attack100: 535,
      maxHp1: 1417,
      maxHp100: 14174,
    },
    equipment: [
      hat,
      slot(
        tier(
          5,
          ['MaxHP_Base', 'DefensePower_Base'],
          [
            [2500, 3500],
            [1000, 1100],
          ],
        ),
        tier(
          10,
          ['MaxHP_Base', 'DefensePower_Base', 'MaxHP_Coefficient'],
          [
            [12500, 14000],
            [1600, 1700],
            [500, 500],
          ],
        ),
      ),
      watch,
    ],
    terrain: { street: 3, outdoor: 4, indoor: 0 },
  });

  it('호시노(무장) at the maximum', () => {
    // Lv90: HP 45270.17 → 45270, × 1.35 = 61114.5 → 61115; attack 1107.20 → 1107, × 1.53 =
    // 1693.71 → 1694; defense 986.30 → 986; healing 3140.26 → 3140, × 1.445 = 4537.3 → 4538.
    // Weapon Lv60: attack 340.68 → 341, HP 9020.17 → 9020. Bond 50: attack 8 + 15 + 20 + 25 + 10
    // + 20 + 30 = 128, HP 415 + 500 + 160 + 250 + 410 = 1735. 능력 개방 25: HP 2263.5 → 2264
    // (half up), attack 55.35 → 55, healing 157. HP (61115 + 14000 + 1735 + 9020 + 2264) × 1.2 =
    // 105760.8 → 105761; attack (1694 + 128 + 341 + 55) × 1.5 = 3327; defense 986 + 1700.
    expect(calculateStats(armed, maxGrowthState(armed))).toEqual({
      stats: {
        maxHp: 105761,
        attack: 3327,
        defense: 2686,
        heal: 4695,
        accuracy: 601,
        dodge: 239,
        critical: 680,
        criticalDamage: 24600,
        stability: 1992,
        range: 350,
        regenCost: 700,
        ammoCount: 8,
        defensePenetration: 0,
        oppressionPower: 100,
        oppressionResist: 100,
        healEffectiveness: 10000,
      },
      terrain: { street: 3, outdoor: 5, indoor: 0 },
    });
  });

  it('호시노(무장) at Lv70, 무기 ★2 Lv25, bond 20, T5, with 호시노 10005 at bond 15', () => {
    // Lv70 step 0.6970: HP 35770.52 → 35771, × 1.35 = 48290.85 → 48291; attack 885.61 → 886,
    // × 1.53 = 1355.58 → 1356; defense 804.91 → 805; healing 2686.77 → 2687, × 1.445 = 3882.72
    // → 3883. Weapon Lv25 step 0.2424: attack 170.59 → 171, HP 4509.30 → 4509. Bond 20: attack
    // 8 + 15 + 20 + 25 = 68, HP 415 + 500 = 915. 호시노 bond 15 (defense, HP): defense 4 + 10 +
    // 10 = 24, HP 5 × 122 = 610. 능력 개방 needs Lv90. HP (48291 + 3500 + 915 + 610 + 4509) ×
    // 1.05 = 60716.25 → 60716; attack (1356 + 68 + 171) × 1.3 = 2073.5 → 2074; defense 805 + 1100
    // + 24. Weapon ★2: no terrain yet.
    const hoshinoBond = {
      bondStatTypes: ['DefensePower', 'MaxHP'],
      bondStatValues: [
        [1, 0],
        [2, 0],
        [2, 122],
        [3, 147],
        [1, 26],
        [1, 38],
        [2, 64],
      ],
      bond: 15,
    };
    const low = {
      level: 70,
      star: 5,
      weaponStar: 2,
      weaponLevel: 25,
      bond: 20,
      potential: { maxHp: 10, attack: 10, healing: 10 },
      equipmentTiers: [5, 5, 5],
      gearTier: 0,
    };
    expect(calculateStats(armed, low, [hoshinoBond])).toEqual({
      stats: {
        maxHp: 60716,
        attack: 2074,
        defense: 1929,
        heal: 3883,
        accuracy: 601,
        dodge: 239,
        critical: 480,
        criticalDamage: 22700,
        stability: 1992,
        range: 350,
        regenCost: 700,
        ammoCount: 8,
        defensePenetration: 0,
        oppressionPower: 100,
        oppressionResist: 100,
        healEffectiveness: 10000,
      },
      terrain: { street: 3, outdoor: 4, indoor: 0 },
    });
  });
});
