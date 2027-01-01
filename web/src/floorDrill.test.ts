import { describe, expect, it } from 'vitest';
import {
  attackFromLine,
  drillPagePath,
  featuredSeason,
  floorPagePath,
  floorRange,
  levelRange,
  noStepsLine,
  type PageSeason,
  readSeasonParam,
  seasonState,
  timeLimit,
} from './floorDrill';

const run = (startsAt: string, endsAt: string | null, forecast = false) => ({
  startsAt,
  endsAt,
  forecast,
});

const NOW = new Date('2027-01-10T00:00:00Z');

describe('floorDrill', () => {
  it('builds the two page addresses', () => {
    expect(floorPagePath('chokmah')).toBe('/raids/floor/chokmah');
    expect(drillPagePath('shooting')).toBe('/raids/drill/shooting');
  });

  it('says 단계, never 층, and writes levels and times', () => {
    expect(floorRange(100, 124)).toBe('100~124단계');
    expect(levelRange(25, 25)).toBe('25');
    expect(levelRange(25, 50)).toBe('25~50');
    expect(timeLimit(180)).toBe('3:00');
    expect(timeLimit(245)).toBe('4:05');
  });

  it('names the first 구간 whose attack differs, else nothing', () => {
    expect(
      attackFromLine([
        { fromFloor: 1, attackType: 'normal' },
        { fromFloor: 25, attackType: 'normal' },
        { fromFloor: 50, attackType: 'mystic' },
        { fromFloor: 75, attackType: 'mystic' },
      ]),
    ).toBe('50단계부터, 그 아래는 일반');
    expect(attackFromLine([{ fromFloor: 1, attackType: 'sonic' }])).toBeNull();
    expect(attackFromLine([])).toBeNull();
  });

  it('says a picked season with no 단계, with 을 or 를 by the last sound', () => {
    expect(noStepsLine('시즌 55')).toBe('시즌 55를 보여 줘요. 이 시즌은 단계 정보가 아직 없어요.');
    expect(noStepsLine('시즌 56')).toBe('시즌 56을 보여 줘요. 이 시즌은 단계 정보가 아직 없어요.');
    expect(noStepsLine('2025.06.10 시즌')).toBe(
      '2025.06.10 시즌을 보여 줘요. 이 시즌은 단계 정보가 아직 없어요.',
    );
  });

  it('reads ?season= as a positive number only', () => {
    expect(readSeasonParam('?season=57')).toBe(57);
    expect(readSeasonParam('?season=0')).toBeNull();
    expect(readSeasonParam('?season=abc')).toBeNull();
    expect(readSeasonParam('')).toBeNull();
  });

  it('keeps a forecast 예정 and a run with no end 진행 중', () => {
    const forecast: PageSeason = {
      season: 58,
      jp: null,
      kr: run('2027-01-01T00:00:00Z', '2027-01-20T00:00:00Z', true),
    };
    expect(seasonState(forecast, NOW)).toBe('soon');
    const open: PageSeason = { season: 57, jp: null, kr: run('2027-01-01T00:00:00Z', null) };
    expect(seasonState(open, NOW)).toBe('now');
    const japanOnly: PageSeason = {
      season: null,
      jp: run('2026-01-01T00:00:00Z', '2026-01-08T00:00:00Z'),
      kr: null,
    };
    expect(seasonState(japanOnly, NOW)).toBe('past');
  });

  it('ends a run with no end once a later season has started', () => {
    // A Japan-only round with no known end, long before the running one: not 진행 중.
    const old: PageSeason = { season: null, jp: run('2026-10-01T00:00:00Z', null), kr: null };
    const running: PageSeason = {
      season: 57,
      jp: run('2026-12-01T00:00:00Z', '2026-12-08T00:00:00Z'),
      kr: run('2027-01-06T00:00:00Z', '2027-01-13T00:00:00Z'),
    };
    const all = [running, old];
    expect(seasonState(old, NOW, all)).toBe('past');
    expect(seasonState(running, NOW, all)).toBe('now');
    // Alone, or with only later seasons still to come, it runs on.
    expect(seasonState(old, NOW, [old])).toBe('now');
    const coming: PageSeason = { season: 58, jp: null, kr: run('2027-02-01T00:00:00Z', null) };
    expect(seasonState(old, NOW, [old, coming])).toBe('now');
    expect(featuredSeason([old, running], NOW)).toBe(running);
  });

  it('ends a run with no end only by a later start on its own server', () => {
    // A Japan-only run: another season's later Korean start says nothing about Japan.
    const japan: PageSeason = { season: null, jp: run('2026-10-01T00:00:00Z', null), kr: null };
    const koreanLater: PageSeason = {
      season: 50,
      jp: run('2026-06-01T00:00:00Z', '2026-06-08T00:00:00Z'),
      kr: run('2026-12-01T00:00:00Z', '2026-12-08T00:00:00Z'),
    };
    expect(seasonState(japan, NOW, [japan, koreanLater])).toBe('now');
    // A Korean run: a later Japanese start says nothing about Korea.
    const korea: PageSeason = { season: 57, jp: null, kr: run('2026-12-01T00:00:00Z', null) };
    const japanLater: PageSeason = {
      season: null,
      jp: run('2027-01-01T00:00:00Z', '2027-01-08T00:00:00Z'),
      kr: null,
    };
    expect(seasonState(korea, NOW, [korea, japanLater])).toBe('now');
    // A Japan-only run ends by a later Japanese start, of a season Korea has run too.
    const japanAgain: PageSeason = {
      season: 51,
      jp: run('2026-11-01T00:00:00Z', '2026-11-08T00:00:00Z'),
      kr: run('2027-03-01T00:00:00Z', null),
    };
    expect(seasonState(japan, NOW, [japan, japanAgain])).toBe('past');
  });

  it('features the running season, else the nearest coming, else the latest past', () => {
    const past1: PageSeason = {
      season: 1,
      jp: null,
      kr: run('2026-11-01T00:00:00Z', '2026-11-08T00:00:00Z'),
    };
    const past2: PageSeason = {
      season: 2,
      jp: null,
      kr: run('2026-12-01T00:00:00Z', '2026-12-08T00:00:00Z'),
    };
    const soon1: PageSeason = {
      season: 3,
      jp: null,
      kr: run('2027-02-01T00:00:00Z', '2027-02-08T00:00:00Z'),
    };
    const soon2: PageSeason = { season: 4, jp: null, kr: run('2027-03-01T00:00:00Z', null, true) };
    const now: PageSeason = {
      season: 5,
      jp: null,
      kr: run('2027-01-05T00:00:00Z', '2027-01-12T00:00:00Z'),
    };
    expect(featuredSeason([soon2, soon1, past2, past1], NOW)).toBe(soon1);
    expect(featuredSeason([now, soon1, past2], NOW)).toBe(now);
    expect(featuredSeason([past1, past2], NOW)).toBe(past2);
    // A season Korea has not had counts only when no season has a Korean run.
    const japan: PageSeason = { season: 6, jp: run('2027-01-05T00:00:00Z', null), kr: null };
    expect(featuredSeason([japan, past2], NOW)).toBe(past2);
    expect(featuredSeason([japan], NOW)).toBe(japan);
    expect(featuredSeason([], NOW)).toBeUndefined();
  });
});
