import { describe, expect, it } from 'vitest';
import type { Boss, BossSkill } from './api';
import {
  barsText,
  DETAIL_FIELDS,
  damagedText,
  detailColumns,
  difficultyOptions,
  hasBossColumn,
  skillsFor,
  skillText,
  statRows,
} from './bossStats';

// 능력치 and 상세 능력치 of the boss page (direction.md 88.11, 88.12): made-up numbers.

type Stats = Boss['stats'][number];
type Enemy = Stats['enemies'][number];

const DETAILS = {
  healPower: 2000,
  defensePenetration: 0,
  accuracy: 700,
  dodge: 1000,
  critical: 200,
  criticalResist: 100,
  criticalDamageRate: 20000,
  criticalDamageResistRate: 5000,
  stability: 2000,
  range: 750,
  damagedRatio: 16000,
  oppressionPower: 100,
  oppressionResist: 200,
  groggyGauge: 1500,
  groggyTime: 10500,
};

const enemy = (changes: Partial<Enemy> = {}): Enemy => ({
  name: null,
  terrain: null,
  hp: 1_000_000,
  attack: 1000,
  defense: 500,
  hpBars: null,
  details: null,
  ...changes,
});

const stats = (difficulty: Stats['difficulty'], enemies: Enemy[], level = 90): Stats => ({
  difficulty,
  level,
  enemies,
});

describe('statRows', () => {
  it('gives one row per enemy, by its name or else 「보스 N」', () => {
    expect(
      statRows(stats('torment', [enemy({ name: '가짜 몸통' }), enemy(), enemy()])).map(
        (row) => row.who,
      ),
    ).toEqual(['가짜 몸통', '보스 2', '보스 3']);
  });

  it('keeps one row for the terrain alternatives while the shown values are equal', () => {
    const rows = statRows(
      stats('insane', [enemy({ terrain: 'indoor' }), enemy({ terrain: 'outdoor' })]),
    );
    expect(rows).toHaveLength(1);
  });

  it('splits them into 실내 and 야외 where a shown value differs', () => {
    const rows = statRows(
      stats('insane', [enemy({ terrain: 'indoor' }), enemy({ terrain: 'outdoor', hp: 2 })]),
    );
    expect(rows.map((row) => row.who)).toEqual(['실내', '야외']);
  });

  it('compares the details too when asked, for 상세 능력치', () => {
    const pair = stats('insane', [
      enemy({ terrain: 'indoor', details: DETAILS }),
      enemy({ terrain: 'outdoor', details: { ...DETAILS, dodge: 1 } }),
    ]);
    expect(statRows(pair)).toHaveLength(1);
    expect(statRows(pair, true).map((row) => row.who)).toEqual(['실내', '야외']);
  });
});

describe('hasBossColumn', () => {
  it('stands only when some difficulty has more than one row', () => {
    const one = stats('normal', [enemy()]);
    expect(hasBossColumn([one])).toBe(false);
    expect(
      hasBossColumn([
        one,
        stats('insane', [enemy({ terrain: 'indoor' }), enemy({ terrain: 'outdoor' })]),
      ]),
    ).toBe(false);
    expect(hasBossColumn([one, stats('torment', [enemy(), enemy()])])).toBe(true);
  });
});

describe('barsText', () => {
  it('writes the count, typed or worked out alike, and nothing without a count', () => {
    expect(barsText({ count: 175, source: 'typed' })).toBe('175줄');
    expect(barsText({ count: 1750, source: 'computed' })).toBe('1,750줄');
    expect(barsText(null)).toBeNull();
  });
});

describe('detailColumns', () => {
  it('is null while any enemy of the difficulty has no details (before the import)', () => {
    expect(detailColumns(stats('torment', [enemy()]))).toBeNull();
    expect(detailColumns(stats('torment', [enemy({ details: DETAILS }), enemy()]))).toBeNull();
  });

  it('starts with 체력 줄 수, then the stats with their units', () => {
    const columns = detailColumns(
      stats('lunatic', [enemy({ details: DETAILS, hpBars: { count: 5, source: 'computed' } })]),
    );
    expect(columns).toHaveLength(1);
    const cells = columns?.[0]?.cells ?? [];
    expect(cells[0]).toEqual({ label: '체력 줄 수', value: '5줄' });
    const byLabel = Object.fromEntries(cells.map((cell) => [cell.label, cell.value]));
    expect(byLabel['치명 대미지']).toBe('200%');
    expect(byLabel['치명 대미지 저항률']).toBe('50%');
    expect(byLabel['받는 대미지량']).toBe('+60%');
    expect(byLabel['그로기 지속시간']).toBe('10.5초');
    expect(byLabel['그로기 게이지']).toBe('1,500');
    expect(cells).toHaveLength(DETAIL_FIELDS.length + 1);
  });

  it('shows 「—」 for an unknown bar count', () => {
    const columns = detailColumns(stats('normal', [enemy({ details: DETAILS })]));
    expect(columns?.[0]?.cells[0]).toEqual({ label: '체력 줄 수', value: null });
  });
});

const skill = (descriptions: BossSkill['descriptions']): BossSkill => ({
  name: '가짜 스킬',
  description: '가장 높은 난이도의 가짜 설명',
  kind: 'ex',
  descriptions,
});

describe('difficulty picker', () => {
  it('offers the difficulties of the stats and the skill texts, lowest first', () => {
    const options = difficultyOptions(
      [stats('hard', [enemy()]), stats('normal', [enemy()])],
      [skill([{ difficulty: 'insane', description: '가짜' }])],
    );
    expect(options).toEqual(['normal', 'hard', 'insane']);
  });

  it('picks the skill text of that difficulty, and the plain one for a skill with no texts', () => {
    const one = skill([{ difficulty: 'normal', description: '노멀 가짜 설명' }]);
    expect(skillText(one, 'normal')).toBe('노멀 가짜 설명');
    expect(skillText(skill([]), 'hard')).toBe('가장 높은 난이도의 가짜 설명');
    expect(skillText(skill([]), null)).toBe('가장 높은 난이도의 가짜 설명');
  });

  // A skill's texts list only the difficulties that have it (review r1 of PR 557).
  it('leaves out a skill the boss lacks on that difficulty, and keeps one with no texts', () => {
    const low = { ...skill([{ difficulty: 'normal', description: '노멀' }]), name: '낮은' };
    const high = { ...skill([{ difficulty: 'lunatic', description: '루나틱' }]), name: '높은' };
    const bare = { ...skill([]), name: '빈' };
    expect(skillsFor([low, high, bare], 'normal').map((each) => each.name)).toEqual(['낮은', '빈']);
    expect(skillsFor([low, high, bare], 'lunatic').map((each) => each.name)).toEqual([
      '높은',
      '빈',
    ]);
    expect(skillsFor([low, high, bare], null)).toHaveLength(3);
  });
});

describe('damagedText', () => {
  it('writes the signed difference from 100%, with a real minus sign', () => {
    expect(damagedText(16000)).toBe('+60%');
    expect(damagedText(8000)).toBe('−20%');
    expect(damagedText(10000)).toBe('0%');
  });
});
