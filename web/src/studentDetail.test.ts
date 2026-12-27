import { describe, expect, it } from 'vitest';
import {
  aliasLine,
  allTacticsHref,
  calculatorStudent,
  clubShown,
  costumeFaces,
  describeSkill,
  detailHref,
  equipmentUncounted,
  formParts,
  fullName,
  giftLabel,
  giftsInOrder,
  growthFromMyStudent,
  growthSummary,
  isMaxGrowth,
  itemStat,
  maxGrowth,
  parseStudentId,
  parseTab,
  potentialApplies,
  resolveGrowth,
  schoolColour,
  skillRows,
  soonDate,
  statText,
  weaponBonusLine,
  weaponStateLine,
  weaponUnlocks,
} from './studentDetail';
import { detailStudent } from './testing/studentDetail';

// The student detail's data shaping (Step 12 plan A2.2, A6a; direction.md 68.6–68.8). Made-up
// students.

describe('address', () => {
  it('reads the student id and the tab, 능력치 by default', () => {
    expect(parseStudentId('10098')).toBe(10098);
    expect(parseStudentId('0')).toBeNull();
    expect(parseStudentId('12a')).toBeNull();
    expect(parseTab(new URLSearchParams('tab=weapon'))).toBe('weapon');
    expect(parseTab(new URLSearchParams('tab=voice'))).toBe('stat');
    // The tactic numbers left the page (2026-12-22): an old ?tab=tactics opens 능력치.
    expect(parseTab(new URLSearchParams('tab=tactics'))).toBe('stat');
    expect(parseTab(new URLSearchParams(''))).toBe('stat');
    expect(detailHref(5, 'stat')).toBe('/students/5');
    expect(detailHref(5, 'profile')).toBe('/students/5?tab=profile');
  });
});

describe('tactic link', () => {
  it('links to the tactic list with the student included', () => {
    expect(allTacticsHref(7)).toBe('/tactics?include=7');
  });
});

describe('header', () => {
  it('shows eight aliases, then "외 N개"', () => {
    expect(aliasLine([])).toBeNull();
    const line = aliasLine(Array.from({ length: 10 }, (_, i) => `별${i}`));
    expect(line?.shown).toHaveLength(8);
    expect(line?.more).toBe(2);
  });

  it('joins the family name and the name for the h1 (68.21)', () => {
    expect(fullName({ name: '가나(수영복)', familyName: '다라' })).toBe('다라 가나(수영복)');
    // No family name: the name alone (a student without one, or before the import has it).
    expect(fullName({ name: '마바', familyName: null })).toBe('마바');
    expect(fullName({ name: '마바' })).toBe('마바');
    // A name that already holds the family name is not doubled.
    expect(fullName({ name: '사아 자차', familyName: '사아' })).toBe('사아 자차');
  });

  it('writes the 예정 day with its year, none without a stored day (68.21, 102)', () => {
    expect(soonDate('2027-01-14')).toBe('2027.01.14');
    expect(soonDate('2027-11-03')).toBe('2027.11.03');
    expect(soonDate(null)).toBeNull();
    expect(soonDate(undefined)).toBeNull();
  });

  it('shows no club for a missing name or the data\'s "없음"', () => {
    expect(clubShown('가짜 동아리')).toBe('가짜 동아리');
    expect(clubShown('없음')).toBeNull();
    expect(clubShown(null)).toBeNull();
  });

  it("gives each school its colour token, ETC's for any other code (68.17)", () => {
    expect(schoolColour('Abydos')).toBe('var(--school-abydos)');
    expect(schoolColour('RedWinter')).toBe('var(--school-redwinter)');
    expect(schoolColour('ETC')).toBe('var(--school-etc)');
    expect(schoolColour('MadeUp')).toBe('var(--school-etc)');
    expect(schoolColour(null)).toBe('var(--school-etc)');
  });

  it('labels the 폼 parts "폼 1 | 폼 2" in 폼 order with their roles', () => {
    const one = detailStudent(11, '가(무장)', { formNo: 1, tacticRole: 'tanker' });
    const two = detailStudent(10, '가(무장)', { formNo: 2, tacticRole: 'dealer' });
    expect(formParts(two, one)).toEqual([
      { id: 11, label: '폼 1', tacticRole: 'tanker' },
      { id: 10, label: '폼 2', tacticRole: 'dealer' },
    ]);
  });

  it('lists every costume with the current one, in id order; none without costumes', () => {
    expect(costumeFaces(detailStudent(5, '가'))).toEqual([]);
    const faces = costumeFaces(
      detailStudent(5, '가', {
        alts: [
          { id: 9, name: '가(수영복)', imageUrl: null },
          { id: 3, name: '가(정월)', imageUrl: '/i/3.webp' },
        ],
      }),
    );
    expect(faces.map((face) => face.id)).toEqual([3, 5, 9]);
  });
});

describe('growth state', () => {
  const student = detailStudent(1, '가');
  const calc = calculatorStudent(student);

  it('starts at the maximum: Lv90, ★5, weapon ★4 Lv60, bond 50, each potential 25, top tiers', () => {
    const max = maxGrowth(calc);
    expect(max).toMatchObject({
      level: 90,
      star: 5,
      weaponStar: 4,
      weaponLevel: 60,
      bond: 50,
      potential: { maxHp: 25, attack: 25, healing: 25 },
      equipmentTiers: [2, 1, 1],
      gearTier: 0,
      skills: { ex: 5, basic: 10, enhanced: 10, sub: 10 },
    });
    expect(isMaxGrowth(calc, max)).toBe(true);
    expect(isMaxGrowth(calc, { ...max, bond: 49 })).toBe(false);
  });

  it('has no stats for a student the import has not filled', () => {
    expect(calculatorStudent(detailStudent(1, '가', { stats: null }))).toBeNull();
    expect(maxGrowth(null).weaponStar).toBe(0);
  });

  it('keeps the potential while it does not count, below Lv90 or without weapon ★1', () => {
    const max = maxGrowth(calc);
    const low = resolveGrowth(calc, { ...max, level: 80 });
    expect(low.potential).toEqual({ maxHp: 25, attack: 25, healing: 25 });
    expect(potentialApplies(low)).toBe(false);
    expect(potentialApplies(resolveGrowth(calc, { ...max, weaponStar: 0 }))).toBe(false);
    expect(potentialApplies(max)).toBe(true);
  });

  it('lets the weapon level follow the weapon star', () => {
    const max = maxGrowth(calc);
    expect(resolveGrowth(calc, { ...max, weaponStar: 2 }).weaponLevel).toBe(40);
    expect(weaponStateLine(true, max)).toBe('고유 무기 ★4 · Lv.60');
    expect(weaponStateLine(true, resolveGrowth(calc, { ...max, weaponStar: 0 }))).toBe(
      '고유 무기 미개방',
    );
    expect(weaponStateLine(true, resolveGrowth(calc, { ...max, star: 4 }))).toBe(
      '고유 무기는 ★5부터',
    );
    expect(weaponStateLine(false, max)).toBeNull();
    expect(growthSummary(max)).toBe('Lv.90 · ★5 · 고유 무기 ★4 · 인연 50');
    expect(growthSummary(resolveGrowth(calc, { ...max, star: 3 }))).toBe('Lv.90 · ★3 · 인연 50');
  });

  it('takes "내 학생 값" column by column and keeps the current value for an empty one', () => {
    const max = maxGrowth(calc);
    const mine = growthFromMyStudent(calc, max, {
      level: 70,
      star: 5,
      weaponStar: 2,
      bondRank: 20,
      equipmentTiers: [1],
      potential: { maxHp: 3, attack: 7 },
      skills: { ex: 3 },
    });
    expect(mine).toMatchObject({
      level: 70,
      star: 5,
      weaponStar: 2,
      weaponLevel: 40,
      bond: 20,
      // Each 능력 개방 column on its own; the empty 치유력 keeps the current value.
      potential: { maxHp: 3, attack: 7, healing: 25 },
      equipmentTiers: [1, 1, 1],
      skills: { ex: 3, basic: 10, enhanced: 10, sub: 10 },
    });
    // A row with a star below 5 closes the weapon.
    expect(growthFromMyStudent(calc, max, { star: 3 }).weaponStar).toBe(0);
  });

  it('takes the member weapon level with "내 학생 값"; a star change makes it follow the star again', () => {
    const max = maxGrowth(calc);
    const mine = growthFromMyStudent(calc, max, { star: 5, weaponStar: 3, weaponLevel: 35 });
    expect(mine.weaponLevel).toBe(35);
    expect(weaponStateLine(true, mine)).toBe('고유 무기 ★3 · Lv.35');
    // Another control keeps it; a star change goes back to the star's cap.
    expect(resolveGrowth(calc, { ...mine, level: 80 }).weaponLevel).toBe(35);
    expect(
      resolveGrowth(calc, { ...mine, weaponStar: 4, weaponLevel: undefined }).weaponLevel,
    ).toBe(60);
    // Without a weapon level the star's cap, as before.
    expect(growthFromMyStudent(calc, max, { star: 5, weaponStar: 3 }).weaponLevel).toBe(50);
  });
});

describe('stats and items', () => {
  it('writes the stat values', () => {
    expect(statText('maxHp', 79079)).toBe('79,079');
    expect(statText('criticalDamage', 24600)).toBe('246%');
    expect(statText('healEffectiveness', 10000)).toBe('100%');
    expect(statText('ammoCount', 8, 1)).toBe('8 (1)');
  });

  it('writes an item stat line, a coefficient as a percent', () => {
    // Two columns (68.12): the name, the value.
    expect(itemStat('AttackPower_Coefficient', 5000)).toEqual({ name: '공격력', value: '+50%' });
    expect(itemStat('MaxHP_Base', 14000)).toEqual({ name: '최대 체력', value: '+14,000' });
    expect(itemStat('CriticalDamageRate_Base', 2600)).toEqual({
      name: '치명 대미지',
      value: '+26%',
    });
    expect(itemStat('Unknown_Base', 1)).toBeNull();
  });

  it('says when the equipment has no numbers', () => {
    expect(equipmentUncounted(detailStudent(1, '가'))).toBe(false);
    const bare = detailStudent(1, '가').equipment.map((slot) => ({
      ...slot,
      tiers: slot.tiers.map((tier) => ({ ...tier, statTypes: [], statValues: [] })),
    }));
    expect(equipmentUncounted(detailStudent(1, '가', { equipment: bare }))).toBe(true);
  });

  it('orders the gifts in one row best → love → like, each with its grade word', () => {
    const gift = (id: number, grade: 'best' | 'love' | 'like') => ({
      id,
      name: `선물${id}`,
      grade,
    });
    expect(
      giftsInOrder([gift(1, 'like'), gift(2, 'best'), gift(3, 'love'), gift(4, 'best')]).map(
        (each) => [each.id, giftLabel(each.grade)],
      ),
    ).toEqual([
      [2, '가장 좋아함'],
      [4, '가장 좋아함'],
      [3, '아주 좋아함'],
      [1, '좋아함'],
    ]);
  });
});

describe('skills', () => {
  const student = detailStudent(1, '가');
  const max = maxGrowth(calculatorStudent(student));

  it('lists the five rows, 강화 as its "+" from weapon ★2', () => {
    expect(skillRows(student, max).map((each) => [each.kind, each.skill.name, each.plus])).toEqual([
      ['normal', '일반 공격', null],
      ['ex', '가짜 EX', null],
      ['basic', '가짜 기본', null],
      ['enhanced', '가짜 강화+', '고유 무기 ★2'],
      ['sub', '가짜 서브', null],
    ]);
    const one = resolveGrowth(calculatorStudent(student), { ...max, weaponStar: 1 });
    expect(skillRows(student, one)[3].skill.name).toBe('가짜 강화');
  });

  it('fills the numbers for the level and marks the buff words', () => {
    expect(describeSkill('<b:Atk> <?1> 증가', [['10%', '20%', '30%']], 2)).toEqual([
      { kind: 'buff', text: 'Atk' },
      { kind: 'text', text: ' ' },
      { kind: 'number', text: '20%' },
      { kind: 'text', text: ' 증가' },
    ]);
    // A level past the list's end takes its last value.
    expect(describeSkill('<?1>', [['1', '2']], 10)).toEqual([{ kind: 'number', text: '2' }]);
    expect(describeSkill('<d:Def><s:Mark><c:Stun>', null, 1).map((each) => each.kind)).toEqual([
      'debuff',
      'special',
      'debuff',
    ]);
  });
});

describe('고유 무기', () => {
  const student = detailStudent(1, '가');
  const calc = calculatorStudent(student);

  it('shows its bonus at the weapon level, none when 미개방', () => {
    expect(weaponBonusLine(student, maxGrowth(calc))).toBe('공격력 +600 · 최대 체력 +6,000');
    expect(
      weaponBonusLine(student, resolveGrowth(calc, { ...maxGrowth(calc), weaponStar: 0 })),
    ).toBeNull();
  });

  it('lists ★2 · ★3 · ★4 from the data', () => {
    expect(weaponUnlocks(student)).toEqual([
      { star: 2, text: '강화 스킬이 "가짜 강화+"로 바뀜 · 최대 Lv.40' },
      { star: 3, text: '시가지 적성 +1 · 최대 Lv.50' },
      { star: 4, text: '최대 Lv.60' },
    ]);
  });
});
