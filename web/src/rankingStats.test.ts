import { describe, expect, it } from 'vitest';
import type { ArmorType, RankingSeason, RankingSeasonDetail, Season } from './api';
import type { SeasonChoice } from './rankingSearch';
import {
  clearCount,
  difficultyAt,
  handedParties,
  newTacticHref,
  partyBands,
  pastCuts,
  tacticSearchHref,
  topDifficulty,
  typeCut,
} from './rankingStats';

type Group = RankingSeason['difficulties'][number];

const group = (changes: Partial<Group>): Group => ({
  armorType: null,
  difficulty: 'torment',
  runs: 100,
  teamClears: 100,
  rankFrom: 1,
  rankTo: 100,
  scoreFrom: 1,
  scoreTo: 2,
  ...changes,
});

const ranking = (changes: Partial<RankingSeason> = {}): RankingSeason => ({
  seasonId: 40,
  content: 'grand_assault',
  cut: 50_000_000,
  difficulties: [],
  importedAt: '2027-01-01T00:00:00Z',
  armorCuts: [],
  platinumTeamClears: [],
  top1000TeamClears: [],
  platinumRank: 20_000,
  runs: 100_000,
  source: 'plana',
  teamRuns: 100_000,
  teamsCompleteToRank: 20_000,
  ...changes,
});

describe('partyBands', () => {
  it('shares each band out as 1, 2 and 3 or more parties, for one armour type', () => {
    const counts: RankingSeasonDetail['rankPartyCounts'] = [
      {
        armorType: 'light',
        rankTo: 100,
        clears: 100,
        counts: [
          { parties: 1, clears: 60 },
          { parties: 2, clears: 30 },
          { parties: 3, clears: 6 },
          { parties: 4, clears: 4 },
        ],
      },
      { armorType: 'heavy', rankTo: 100, clears: 10, counts: [{ parties: 1, clears: 10 }] },
    ];
    const bands = partyBands(counts, 'light');
    expect(bands[0]).toEqual({
      rankTo: 100,
      state: 'shown',
      shares: ['60.0%', '30.0%', '10.0%'],
      widths: [60, 30, 10],
    });
    // A band the season's data cannot reach (ranked only to 100위).
    expect(bands.slice(1).every((band) => band.state === 'none')).toBe(true);
    expect(bands.map((band) => band.rankTo)).toEqual([
      100, 500, 1_000, 2_000, 5_000, 10_000, 15_000, 20_000,
    ]);
  });

  it('reads 「자료 준비 중」 for a season not imported again', () => {
    expect(partyBands([], null).every((band) => band.state === 'pending')).toBe(true);
  });
});

describe('the difficulty counts', () => {
  const grand = ranking({
    difficulties: [
      group({ armorType: 'light', difficulty: 'torment', runs: 20_000 }),
      group({ armorType: 'elastic', difficulty: 'torment', runs: 9_000 }),
      group({ armorType: 'elastic', difficulty: 'insane', runs: 30_000 }),
      group({ armorType: 'special', difficulty: 'insane', runs: 40_000 }),
      group({ armorType: 'special', difficulty: 'extreme', runs: 0 }),
    ],
  });

  it('says 「이상」 where the file ends inside the difficulty', () => {
    expect(clearCount(grand, 'light', 'torment')).toEqual({ count: 20_000, atLeast: true });
    expect(clearCount(grand, 'elastic', 'torment')).toEqual({ count: 9_000, atLeast: false });
    expect(clearCount(grand, 'special', 'torment')).toBeNull();
  });

  it('counts the group without a difficulty as below', () => {
    const total = ranking({
      content: 'total_assault',
      difficulties: [
        group({ difficulty: 'lunatic', runs: 800 }),
        group({ difficulty: null, runs: 5 }),
      ],
    });
    expect(clearCount(total, null, 'lunatic')).toEqual({ count: 800, atLeast: false });
  });

  it('names the highest difficulty a type reached, with runs', () => {
    expect(topDifficulty(grand, 'special')).toBe('insane');
    expect(topDifficulty(grand, 'light')).toBe('torment');
    expect(topDifficulty(grand, 'heavy')).toBeNull();
  });
});

describe('typeCut', () => {
  it('reads 「준비 중」 before the re-read and none for a type short of the rank', () => {
    expect(typeCut(ranking(), 'light')).toBe('pending');
    const read = ranking({ armorCuts: [{ armorType: 'light', cut: 26_000_000, runs: 30_000 }] });
    expect(typeCut(read, 'light')).toBe(26_000_000);
    expect(typeCut(read, 'heavy')).toBeNull();
  });
});

describe('pastCuts', () => {
  const season = (id: number): Season => ({
    id,
    bossKey: 'binah',
    content: 'grand_assault',
    terrain: 'street',
    armorTypes: [],
    jp: { display: String(id), startsAt: '2026-01-01T00:00:00Z', endsAt: null },
    global: null,
  });
  const choice = (id: number, rank: number | null): SeasonChoice => ({
    season: season(id),
    ranking: rank === null ? null : ranking({ seasonId: id, platinumRank: rank }),
    label: '',
    short: '',
    detail: '',
  });

  it('keeps the seasons with data and marks a platinum rank other than the newest', () => {
    const { rank, rows } = pastCuts(
      [choice(42, 20_000), choice(41, null), choice(40, 15_000)],
      'grand_assault',
    );
    expect(rank).toBe(20_000);
    expect(rows.map((row) => [row.choice.season.id, row.otherRank])).toEqual([
      [42, null],
      [40, 15_000],
    ]);
  });

  it('has a column for every type any listed 대결전 used, whichever season is open', () => {
    const of = (id: number, cuts: [ArmorType, number][]): SeasonChoice => ({
      ...choice(id, 20_000),
      season: {
        ...season(id),
        armorTypes: cuts.map(([armorType]) => ({ armorType, openDifficulty: 'torment' })),
      },
      ranking: ranking({
        seasonId: id,
        armorCuts: cuts.map(([armorType, cut]) => ({ armorType, cut, runs: 30_000 })),
      }),
    });
    const newer = of(37, [
      ['special', 3],
      ['light', 1],
      ['elastic', 4],
    ]);
    const older = of(30, [
      ['elastic', 8],
      ['heavy', 6],
      ['light', 5],
    ]);
    const { armors, rows } = pastCuts([newer, older], 'grand_assault');
    expect(armors).toEqual(['light', 'heavy', 'special', 'elastic']);
    // Every stored cut; undefined for a type the season did not have.
    expect(rows.map((row) => row.cuts)).toEqual([
      [1, undefined, 3, 4],
      [5, 6, undefined, 8],
    ]);
  });
});

describe('difficultyAt', () => {
  it('finds a 총력전 clear by its rank and a 대결전 one by its type score', () => {
    const total = ranking({
      content: 'total_assault',
      difficulties: [
        group({ difficulty: 'lunatic', rankFrom: 1, rankTo: 800 }),
        group({ difficulty: 'torment', rankFrom: 801, rankTo: 20_000 }),
      ],
    });
    expect(difficultyAt(total, null, 900, 0)).toBe('torment');
    const grand = ranking({
      difficulties: [
        group({
          armorType: 'light',
          difficulty: 'torment',
          scoreFrom: 30_000_000,
          scoreTo: 40_000_000,
        }),
      ],
    });
    expect(difficultyAt(grand, 'light', 5, 35_000_000)).toBe('torment');
    expect(difficultyAt(grand, 'light', 5, 10)).toBeNull();
  });
});

describe('the tactic links', () => {
  it('finds tactics with every student once, and none past 20 students', () => {
    expect(tacticSearchHref('binah', [1, 2, 1])).toBe('/tactics?boss=binah&include=1&include=2');
    const many = Array.from({ length: 21 }, (_, at) => at + 1);
    expect(tacticSearchHref('binah', many)).toBeNull();
    expect(tacticSearchHref('binah', many.slice(0, 20))).not.toBeNull();
  });

  it('writes the boss conditions into the new tactic address', () => {
    expect(
      newTacticHref({
        bossKey: 'binah',
        content: 'grand_assault',
        terrain: 'street',
        armorType: 'light',
        difficulty: 'torment',
      }),
    ).toBe(
      '/tactics/new?boss=binah&content=grand_assault&terrain=street&armorType=light&difficulty=torment',
    );
  });

  it('puts strikers and specials in their next slots, leaving out a seventh', () => {
    const role = (id: number) => (id >= 20 ? 'special' : 'striker');
    const [party] = handedParties(
      [
        [
          { studentId: 20, assist: false },
          { studentId: 1, assist: true },
          { studentId: 2, assist: false },
          { studentId: 21, assist: false },
          { studentId: 22, assist: false },
        ],
      ],
      role,
    );
    expect(party).toEqual([
      { slot: 'special1', studentId: 20, assist: false },
      { slot: 'striker1', studentId: 1, assist: true },
      { slot: 'striker2', studentId: 2, assist: false },
      { slot: 'special2', studentId: 21, assist: false },
    ]);
  });
});
