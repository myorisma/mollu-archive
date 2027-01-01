import { describe, expect, it } from 'vitest';
import type { RankingSeason, RankingStudentSeason, Season } from './api';
import {
  assistMark,
  baseLine,
  boardOf,
  buildSpec,
  buildWords,
  difficultyChoices,
  fewestOpening,
  openingOrder,
  percent,
  readSearch,
  searchAddress,
  seasonChoices,
  seasonName,
  studentSeasonRows,
} from './rankingSearch';

const jp = (display: string, start: string) => ({
  display,
  startsAt: `${start}T02:00:00Z`,
  endsAt: null,
});

const season = (id: number, changes: Partial<Season> = {}): Season => ({
  id,
  bossKey: 'binah',
  content: 'total_assault',
  terrain: 'street',
  armorTypes: [],
  jp: jp(String(id), '2026-09-30'),
  global: null,
  ...changes,
});

const group = (
  difficulty: RankingSeason['difficulties'][number]['difficulty'],
  teamClears: number,
  changes: Partial<RankingSeason['difficulties'][number]> = {},
) => ({
  armorType: null,
  difficulty,
  runs: teamClears,
  teamClears,
  rankFrom: 1,
  rankTo: teamClears,
  scoreFrom: 1,
  scoreTo: 2,
  ...changes,
});

const ranking = (seasonId: number, changes: Partial<RankingSeason> = {}): RankingSeason => ({
  seasonId,
  content: 'total_assault',
  cut: 1,
  difficulties: [
    group('lunatic', 822),
    group('torment', 20_247, { rankFrom: 823, rankTo: 21_069 }),
  ],
  hasOpeningOrder: true,
  importedAt: '2026-12-28T00:00:00Z',
  platinumRank: 20_000,
  runs: 284_374,
  source: 'plana',
  teamRuns: 284_374,
  teamsCompleteToRank: 284_374,
  ...changes,
});

describe('seasonChoices', () => {
  it('lists the boss seasons with team data, newest first, by their Japanese name', () => {
    const seasons = [season(93), season(90), season(80, { bossKey: 'hod' }), season(85)];
    const rankings = [
      ranking(93),
      ranking(90),
      ranking(80),
      ranking(85, { difficulties: [group('torment', 0)] }),
    ];
    const choices = seasonChoices(rankings, seasons, 'binah');
    expect(choices.map((each) => each.label)).toEqual([
      '일본 시즌 93 · 2026.09.30 ~',
      '일본 시즌 90 · 2026.09.30 ~',
    ]);
  });

  it('names a 대결전 season apart', () => {
    expect(seasonName('grand_assault', '40')).toBe('일본 대결전 시즌 40');
    expect(seasonName('total_assault', '93')).toBe('일본 시즌 93');
  });
});

describe('difficultyChoices', () => {
  it('offers the difficulties with teams, highest first, and starts on the most clears', () => {
    const { options, start } = difficultyChoices(ranking(93), null);
    expect(options).toEqual(['lunatic', 'torment']);
    expect(start?.difficulty).toBe('torment');
  });

  it('offers none for a season stored without difficulties', () => {
    const { options, start } = difficultyChoices(
      ranking(93, { difficulties: [group(null, 500)] }),
      null,
    );
    expect(options).toEqual([]);
    expect(start?.teamClears).toBe(500);
  });

  it('reads one armour type of a 대결전', () => {
    const grand = ranking(40, {
      content: 'grand_assault',
      difficulties: [
        group('torment', 100, { armorType: 'light' }),
        group('lunatic', 300, { armorType: 'heavy' }),
        group('insane', 900, { armorType: 'heavy' }),
      ],
    });
    expect(difficultyChoices(grand, 'heavy').options).toEqual(['lunatic', 'insane']);
    expect(difficultyChoices(grand, 'heavy').start?.difficulty).toBe('insane');
  });
});

describe('baseLine', () => {
  const torment = group('torment', 20_247, { rankFrom: 823, rankTo: 21_069 });

  it('names no limit of 0', () => {
    const line = baseLine(ranking(43, { teamsCompleteToRank: 0 }), group(null, 5), null, false);
    expect(line.rest).toBe('클리어 기준');
  });

  it('gives a 총력전 difficulty its rank range', () => {
    expect(baseLine(ranking(93), torment, null, false)).toEqual({
      armor: null,
      difficulty: 'torment',
      rest: '823~21,069위 클리어 기준',
    });
  });

  it('ends the range where the teams end, and says so', () => {
    const line = baseLine(ranking(43, { teamsCompleteToRank: 10_000 }), torment, null, false);
    expect(line.rest).toBe('823~10,000위 클리어 기준 (편성 자료 10,000위까지)');
  });

  it('writes no range when the teams end before it starts', () => {
    const line = baseLine(ranking(43, { teamsCompleteToRank: 500 }), torment, null, true);
    expect(line.rest).toBe('클리어 중 조건에 맞는 클리어 기준 (편성 자료 500위까지)');
  });

  it('always names the limit of a 대결전 and a season without difficulties', () => {
    const grand = ranking(40, { content: 'grand_assault', teamsCompleteToRank: 226_636 });
    const light = group('torment', 100, { armorType: 'light', rankFrom: null, rankTo: null });
    expect(baseLine(grand, light, 'light', false)).toEqual({
      armor: '경장',
      difficulty: 'torment',
      rest: '클리어 기준 (편성 자료 226,636위까지)',
    });
    expect(baseLine(ranking(43), group(null, 5), null, false).rest).toBe(
      '클리어 기준 (편성 자료 284,374위까지)',
    );
  });
});

describe('the parties', () => {
  const role = (id: number) => (id >= 20_000 ? 'special' : 'striker');

  it('puts strikers and specials apart in slot order', () => {
    expect(boardOf([10_001, 20_001, 10_002, 20_002], role)).toEqual({
      strikers: [10_001, 10_002],
      specials: [20_001, 20_002],
    });
  });

  it('reads the fewest clear’s opening order from its members, none when one is missing', () => {
    const member = (studentId: number, opening?: number | null) => ({
      studentId,
      build: 'star3',
      assist: false,
      opening,
    });
    const party = fewestOpening([member(1, 2), member(2, 0), member(3, 1)]);
    expect(party && openingOrder(party)).toEqual([2, 3, 1]);
    // A row stored before the order was kept, or a file without it.
    expect(fewestOpening([member(1), member(2)])).toBeNull();
    expect(fewestOpening([member(1, 0), member(2, null)])).toBeNull();
  });

  it('reads the opening order from each student’s place in it', () => {
    expect(
      openingOrder({ students: [1, 2, 3], opening: [2, 0, 1], assists: [], openingClears: 1 }),
    ).toEqual([2, 3, 1]);
    expect(
      openingOrder({ students: [1], opening: null, assists: [], openingClears: 0 }),
    ).toBeNull();
  });

  it('marks the set’s most borrowed student, summed over its parties, where it was borrowed most', () => {
    const parties = [
      {
        students: [1, 2],
        assists: [{ studentId: 2, clears: 30 }],
        opening: null,
        openingClears: 0,
      },
      {
        students: [3, 2, 5],
        assists: [
          { studentId: 2, clears: 35 },
          { studentId: 5, clears: 50 },
        ],
        opening: null,
        openingClears: 0,
      },
    ];
    // 2 is borrowed in 65 clears of the set, 5 in 50.
    expect(assistMark(parties)).toEqual({ party: 1, studentId: 2, clears: 65 });
    expect(assistMark([{ ...parties[0], assists: [] }])).toBeNull();
  });

  it('turns a build into the card star and its words', () => {
    expect(buildSpec('star4')).toEqual({ star: 4 });
    expect(buildSpec('weapon2')).toEqual({ star: 5, weaponStar: 2 });
    expect(buildWords('star4')).toBe('4성');
    expect(buildWords('weapon2')).toBe('전용무기 2');
  });
});

describe('percent', () => {
  it('writes one decimal and never divides by 0', () => {
    expect(percent(4_385, 20_247)).toBe('21.7%');
    expect(percent(1, 0)).toBe('0.0%');
  });
});

describe('studentSeasonRows', () => {
  const used = (
    seasonId: number,
    changes: Partial<RankingStudentSeason>,
  ): RankingStudentSeason => ({
    seasonId,
    content: 'total_assault',
    armorType: null,
    difficulty: 'torment',
    clears: 81,
    ownClears: 80,
    assistClears: 1,
    teamClears: 100,
    ...changes,
  });

  it('keeps INSANE and above, one row per season in the answer’s order', () => {
    const rows = studentSeasonRows([
      used(93, { difficulty: 'lunatic', clears: 972, teamClears: 1_000 }),
      used(93, {}),
      used(93, { difficulty: 'extreme' }),
      used(90, { difficulty: 'hardcore' }),
      used(40, { content: 'grand_assault', armorType: 'light' }),
    ]);
    expect(rows).toEqual([
      {
        seasonId: 93,
        lines: [
          { armor: null, difficulty: 'lunatic', share: '97.2%' },
          { armor: null, difficulty: 'torment', share: '81.0%' },
        ],
      },
      { seasonId: 40, lines: [{ armor: '경장', difficulty: 'torment', share: '81.0%' }] },
    ]);
  });
});

describe('the address', () => {
  it('reads and writes the search', () => {
    const state = readSearch(
      '?boss=binah&season=93&difficulty=torment&include=1,2&exclude=3&view=students&page=2',
    );
    expect(state).toEqual({
      boss: 'binah',
      season: 93,
      armor: null,
      difficulty: 'torment',
      include: [1, 2],
      exclude: [3],
      view: 'students',
      page: 2,
    });
    expect(searchAddress(state)).toBe(
      '/stats?boss=binah&season=93&difficulty=torment&include=1%2C2&exclude=3&view=students&page=2',
    );
    expect(searchAddress(readSearch(''))).toBe('/stats');
  });

  it('keeps 10 to include and 20 to exclude, as the tactic list', () => {
    const list = (from: number) => Array.from({ length: 25 }, (_, at) => from + at).join(',');
    const state = readSearch(`?include=${list(1)}&exclude=${list(101)}`);
    expect(state.include).toHaveLength(10);
    expect(state.exclude).toHaveLength(20);
  });

  it('drops what it cannot read', () => {
    expect(readSearch('?season=x&armor=wood&difficulty=easy&include=a,4&page=0&view=x')).toEqual(
      readSearch('?include=4'),
    );
  });
});
