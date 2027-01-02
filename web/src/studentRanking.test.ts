import { describe, expect, it } from 'vitest';
import type { RankingSeason, RankingStudentSeasons, Season } from './api';
import { buildCells, rankingTab, shareText } from './studentRanking';

// Made-up seasons and counts.

const NOW = new Date('2027-01-02T03:00:00Z');

function season(id: number, content: Season['content'], startsAt: string, endsAt: string): Season {
  return {
    id,
    content,
    bossKey: `boss${id}`,
    terrain: 'street',
    armorTypes: [],
    jp: { display: String(id), startsAt, endsAt },
  };
}

function ranking(id: number, content: RankingSeason['content'], extra: Partial<RankingSeason>) {
  return {
    seasonId: id,
    content,
    armorCuts: [],
    difficulties: [],
    importedAt: '2027-01-01T00:00:00Z',
    platinumRank: 20_000,
    platinumTeamClears: [],
    top1000TeamClears: [],
    runs: 1,
    source: 'test',
    teamRuns: 1,
    teamsCompleteToRank: 20_000,
    ...extra,
  } as RankingSeason;
}

const difficulty = (
  armorType: RankingSeason['difficulties'][number]['armorType'],
  name: RankingSeason['difficulties'][number]['difficulty'],
  teamClears: number,
) => ({ armorType, difficulty: name, teamClears, runs: teamClears });

const usage = (
  seasonId: number,
  content: RankingStudentSeasons['seasons'][number]['content'],
  armorType: RankingStudentSeasons['seasons'][number]['armorType'],
  name: RankingStudentSeasons['seasons'][number]['difficulty'],
  clears: number,
  ownClears: number,
  assistClears: number,
  ownBuilds: Record<string, number> = {},
) => ({
  seasonId,
  content,
  armorType,
  difficulty: name,
  clears,
  ownClears,
  assistClears,
  teamClears: 0,
  ownBuilds,
  assistBuilds: {},
});

// A 총력전 (1) with LUNATIC and TORMENT, a 대결전 (2) with two types, a season without a file (3),
// one without teams (4), one still running (5) and one older than a year (6).
const SEASONS = [
  season(1, 'total_assault', '2026-12-01T02:00:00Z', '2026-12-08T10:00:00Z'),
  season(2, 'grand_assault', '2026-11-10T02:00:00Z', '2026-11-17T10:00:00Z'),
  season(3, 'total_assault', '2026-10-01T02:00:00Z', '2026-10-08T10:00:00Z'),
  season(4, 'grand_assault', '2026-09-01T02:00:00Z', '2026-09-08T10:00:00Z'),
  season(5, 'total_assault', '2026-12-30T02:00:00Z', '2027-01-06T10:00:00Z'),
  season(6, 'total_assault', '2025-12-01T02:00:00Z', '2025-12-08T10:00:00Z'),
];
const RANKINGS = [
  ranking(1, 'total_assault', {
    difficulties: [difficulty(null, 'lunatic', 200), difficulty(null, 'torment', 800)],
    platinumTeamClears: [{ armorType: null, clears: 20_000 }],
  }),
  ranking(2, 'grand_assault', {
    difficulties: [
      difficulty('light', 'torment', 1000),
      difficulty('heavy', 'torment', 500),
      difficulty('special', 'insane', 0),
    ],
  }),
  ranking(4, 'grand_assault', { teamRuns: 0 }),
  ranking(5, 'total_assault', { difficulties: [difficulty(null, 'torment', 10)] }),
  ranking(6, 'total_assault', { difficulties: [difficulty(null, 'torment', 10)] }),
];

const ANSWER: RankingStudentSeasons = {
  studentId: 9,
  jpReleasedOn: '2024-05-01',
  seasons: [
    // Own and assist add up past clears: one clear used both ways (never parts of clears).
    usage(1, 'total_assault', null, 'lunatic', 100, 80, 30, { star5: 20, weapon2: 60 }),
    usage(1, 'total_assault', null, 'torment', 100, 90, 20, { star4: 10, weapon2: 10 }),
    usage(2, 'grand_assault', 'light', 'torment', 500, 500, 0),
  ],
  rankGroups: [],
};

describe('rankingTab', () => {
  it('counts the ended seasons of the last year, newest first, each type of a 대결전 as a row', () => {
    const tab = rankingTab(ANSWER, RANKINGS, SEASONS, NOW);
    expect(tab.heading).toBe('최근 1년');
    expect(tab.seasons.map((each) => [each.season.id, each.state])).toEqual([
      [1, 'shown'],
      [2, 'shown'],
      [3, 'noFile'],
      [4, 'noTeams'],
    ]);
    expect(tab.counted).toBe(2);
    const grand = tab.seasons[1];
    expect(grand.state === 'shown' && grand.rows.map((row) => row.armor)).toEqual([
      'light',
      'heavy',
    ]);
  });

  it('adds TORMENT and LUNATIC up for TORMENT 이상, and gives a 대결전 no LUNATIC', () => {
    const tab = rankingTab(ANSWER, RANKINGS, SEASONS, NOW);
    const total = tab.seasons[0];
    if (total.state !== 'shown') throw new Error('shown');
    expect(total.rows[0].shares.tormentUp).toEqual({
      clears: 200,
      own: 170,
      assist: 50,
      base: 1000,
    });
    expect(total.rows[0].shares.lunatic).toEqual({ clears: 100, own: 80, assist: 30, base: 200 });
    // A base without the student's row is a real 0; a group the season lacks is null.
    expect(total.rows[0].shares.platinum).toEqual({ clears: 0, own: 0, assist: 0, base: 20_000 });
    expect(total.rows[0].shares.top1000).toBeNull();
    const grand = tab.seasons[1];
    if (grand.state !== 'shown') throw new Error('shown');
    expect(grand.rows[0].shares.lunatic).toBeNull();
  });

  it('averages the rows plainly; the seasons counted once', () => {
    const { groups } = rankingTab(ANSWER, RANKINGS, SEASONS, NOW);
    // TORMENT 이상: 200/1000, 500/1000 and 0/500 over three rows of two seasons.
    expect(groups.tormentUp?.share).toBeCloseTo((0.2 + 0.5 + 0) / 3);
    expect(groups.tormentUp?.own).toBeCloseTo((0.17 + 0.5 + 0) / 3);
    expect(groups.tormentUp?.seasons).toBe(2);
    expect(groups.lunatic).toEqual({ share: 0.5, own: 0.4, assist: 0.15, seasons: 1 });
    expect(groups.top1000).toBeNull();
    expect(groups.platinum?.share).toBe(0);
  });

  it('starts at jpReleasedOn when that is inside the year', () => {
    const tab = rankingTab({ ...ANSWER, jpReleasedOn: '2026-11-01' }, RANKINGS, SEASONS, NOW);
    expect(tab.heading).toBe('일본에 나온 뒤');
    expect(tab.seasons.map((each) => each.season.id)).toEqual([1, 2]);
    expect(new Date(tab.from * 86_400_000).toISOString().slice(0, 10)).toBe('2026-11-01');
    expect(new Date(tab.to * 86_400_000).toISOString().slice(0, 10)).toBe('2027-01-01');
  });

  it('counts nothing without a day to count from', () => {
    const tab = rankingTab({ ...ANSWER, jpReleasedOn: null }, RANKINGS, SEASONS, NOW);
    expect(tab.counted).toBe(0);
  });

  it('before the re-read (no rank groups, no bases) has no 1,000위 안 or 플래티넘 안', () => {
    const bare = RANKINGS.map((each) => ({
      ...each,
      platinumTeamClears: [],
      top1000TeamClears: [],
    }));
    const tab = rankingTab({ ...ANSWER, rankGroups: [] }, bare, SEASONS, NOW);
    expect(tab.groups.top1000).toBeNull();
    expect(tab.groups.platinum).toBeNull();
    expect(tab.groups.tormentUp?.seasons).toBe(2);
  });

  it('averages a rank group from its row over the season base', () => {
    const tab = rankingTab(
      {
        ...ANSWER,
        rankGroups: [
          {
            seasonId: 1,
            content: 'total_assault',
            armorType: null,
            within: 'platinum',
            clears: 4000,
            ownClears: 3000,
            assistClears: 1500,
            teamClears: 20_000,
            ownBuilds: {},
            assistBuilds: {},
          },
        ],
      },
      RANKINGS,
      SEASONS,
      NOW,
    );
    expect(tab.groups.platinum).toEqual({ share: 0.2, own: 0.15, assist: 0.075, seasons: 1 });
  });
});

describe('shareText', () => {
  it('writes one decimal, <0.1% under 0.05%, and 0% for none', () => {
    expect(shareText(0.2523)).toBe('25.2%');
    expect(shareText(0.0004)).toBe('<0.1%');
    expect(shareText(0.0005)).toBe('0.1%');
    expect(shareText(0)).toBe('0%');
  });
});

describe('buildCells', () => {
  it('counts a 5성 with its 고유 무기 stars, over every own team', () => {
    const cells = buildCells({ star3: 5, star4: 9, star5: 0, weapon1: 6, weapon3: 1, weapon4: 4 });
    expect(cells.total).toBe(25);
    expect(cells.stars.map((each) => [each.label, each.share, each.count])).toEqual([
      ['3성', '20%', 5],
      ['4성', '36%', 9],
      ['5성', '44%', 11],
    ]);
    expect(cells.weapons.map((each) => each.share)).toEqual(['—', '24%', '—', '4%', '16%']);
  });
});
