import { describe, expect, it } from 'vitest';
import type { PickupGroupFigures, PickupRunStudent, RankingPickups } from './api';
import {
  assistText,
  countLine,
  groupView,
  parseGroup,
  reasonParts,
  ruleLine,
  shareSpoken,
  shareText,
} from './pickups';

// Made-up students and bosses.

function figures(over: Partial<PickupGroupFigures> = {}): PickupGroupFigures {
  return {
    group: 'tormentUp',
    verdict: 'below',
    seasons: 5,
    halfSeasons: 0,
    best: { seasonId: 1, bossKey: 'boss-a', armorType: null, ownClears: 20, base: 100 },
    mostlyBorrowed: false,
    coming: null,
    lastYear: { ownRate: 0.1, assistRate: 0.02, seasons: 5 },
    ...over,
  };
}

function student(id: number, torment: Partial<PickupGroupFigures>): PickupRunStudent {
  return {
    student: {
      id,
      name: `학생${id}`,
      runType: 'rerun',
      collectionUrl: null,
      imageUrl: null,
    },
    jpStartsAt: null,
    jpReleasedOn: null,
    groups: (['top1000', 'platinum', 'lunatic', 'tormentUp'] as const).map((group) =>
      group === 'tormentUp'
        ? figures(torment)
        : figures({ group, verdict: 'noData', seasons: 0, best: null, lastYear: null }),
    ),
  };
}

function answer(): RankingPickups {
  return {
    recordsUntil: '2027-01-01T19:00:00Z',
    ranges: { from: '2026-01-02', to: '2027-01-01' },
    storedGroups: ['lunatic', 'tormentUp'],
    pickups: [
      {
        kind: 'pickup',
        state: 'running',
        forecast: false,
        startsAt: '2027-01-06T02:00:00Z',
        endsAt: '2027-01-20T02:00:00Z',
        students: [
          student(1, { verdict: 'recommended', halfSeasons: 2 }),
          student(2, { verdict: 'fewSeasons', seasons: 2 }),
        ],
      },
      {
        kind: 'pickup',
        state: 'coming',
        forecast: true,
        startsAt: '2027-02-02T02:00:00Z',
        endsAt: null,
        // 1 again: counted once.
        students: [student(1, { verdict: 'recommended', halfSeasons: 2 }), student(3, {})],
      },
      {
        kind: 'recollect',
        state: 'coming',
        forecast: true,
        startsAt: '2027-03-01T02:00:00Z',
        endsAt: null,
        students: [
          student(4, { mostlyBorrowed: true }),
          student(5, { verdict: 'noData', seasons: 0, best: null }),
        ],
      },
    ],
  };
}

describe('the group', () => {
  it('is the address one, else 플래티넘 안 once stored and TORMENT 이상 before', () => {
    expect(parseGroup('lunatic', [])).toBe('lunatic');
    expect(parseGroup('nope', ['lunatic', 'tormentUp'])).toBe('tormentUp');
    expect(parseGroup(null, ['platinum', 'lunatic', 'tormentUp'])).toBe('platinum');
  });

  it('names itself in the rule line', () => {
    expect(ruleLine('top1000')).toBe(
      '최근 1년 일본 시즌 가운데 한 번이라도 1,000위 안 클리어의 절반 이상에 쓰인 학생(조력자 제외)',
    );
  });
});

describe('groupView', () => {
  it('draws only runs with a recommended student and counts each student once', () => {
    const view = groupView(answer(), 'tormentUp');
    expect(view.stored).toBe(true);
    expect(view.blocks.map((block) => block.students.map((each) => each.student.id))).toEqual([
      [1],
      [1],
    ]);
    expect([view.recommended, view.students]).toEqual([1, 5]);
    expect(countLine(view, answer().recordsUntil)).toBe(
      '추천 1명, 픽업 학생 5명 중 · 일본 기록 2027.01.02까지',
    );
  });

  it('folds the others: few seasons or none, and below with the best season or 조력자', () => {
    const view = groupView(answer(), 'tormentUp');
    expect(view.few.map((line) => [line.student.student.id, line.fact])).toEqual([
      [2, '시즌 2개'],
      [5, '자료 없음'],
    ]);
    expect(view.below.map((line) => [line.student.student.id, line.fact])).toEqual([
      [3, '2027.02.02 · 가장 높은 시즌 20.0%'],
      [4, '2027.03.01 · 조력자로 많이 써요 · 본인 20.0%'],
    ]);
  });

  it('is not stored for a rank group the import has not written yet', () => {
    expect(groupView(answer(), 'platinum').stored).toBe(false);
  });
});

describe('the words', () => {
  it('round once, and say under 0.05% apart from a real 0', () => {
    expect(shareText(0.5974)).toBe('59.7%');
    expect(shareText(0)).toBe('0.0%');
    expect(shareText(0.0004)).toBe('<0.1%');
    expect(shareSpoken(0.0004)).toBe('0.1% 미만');
    expect(assistText({ ownRate: 0.2, assistRate: 0.049, seasons: 1 })).toBeNull();
    expect(assistText({ ownRate: 0.2, assistRate: 0.05, seasons: 1 })).toBe('조력자 5.0%');
  });

  it('give the reason: the season count from two, else the boss, its type and share', () => {
    const bosses = new Map([['boss-a', '페로로지라']]);
    expect(reasonParts(figures({ seasons: 17, halfSeasons: 9 }), bosses)).toEqual({
      lead: '17시즌 중 9시즌에서 절반 이상 쓰였어요',
      seasons: null,
    });
    const one = figures({
      seasons: 17,
      halfSeasons: 1,
      best: { seasonId: 1, bossKey: 'boss-a', armorType: 'light', ownClears: 597, base: 1000 },
    });
    expect(reasonParts(one, bosses)).toEqual({
      lead: '페로로지라 경장에서 59.7%',
      seasons: '17시즌 중 1시즌',
    });
  });
});
