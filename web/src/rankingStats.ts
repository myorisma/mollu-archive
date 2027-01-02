import type {
  ArmorType,
  Content,
  Difficulty,
  Member,
  RankingSeason,
  RankingSeasonDetail,
  Terrain,
} from './api';
import { ARMOR_TYPE_LABELS, DIFFICULTY_GAME_WORDS } from './labels';
import { percent, type SeasonChoice } from './rankingSearch';
import { INCLUDE_LIMIT } from './tactic/listFilter';

// 보스 통계's figures (direction.md 88.17; plan 2026-12-28-japan-ranking-stats 11): the pure parts.

/** Lowest first, as the game counts them. */
const DIFFICULTIES = Object.keys(DIFFICULTY_GAME_WORDS) as Difficulty[];
const order = (difficulty: Difficulty) => DIFFICULTIES.indexOf(difficulty);

/** The rank bands of 순위별 파티 수, each counted from 1위 (88.17). */
export const PARTY_BANDS = [100, 500, 1_000, 2_000, 5_000, 10_000, 15_000, 20_000] as const;

export type PartyBand =
  | { rankTo: number; state: 'shown'; shares: [string, string, string]; widths: number[] }
  | { rankTo: number; state: 'pending' | 'none' };

/**
 * One row per band for one armour type ([armor] null for 총력전): the shares of 1, 2 and 3 or more
 * parties. A season not imported again has no band at all (「자료 준비 중」); a band its data cannot
 * reach is 「자료 없음」 (88.17 "Before the re-read").
 */
export function partyBands(
  counts: RankingSeasonDetail['rankPartyCounts'],
  armor: ArmorType | null,
): PartyBand[] {
  const mine = counts.filter((each) => (each.armorType ?? null) === armor);
  return PARTY_BANDS.map((rankTo) => {
    if (mine.length === 0) return { rankTo, state: 'pending' };
    const band = mine.find((each) => each.rankTo === rankTo);
    if (!band) return { rankTo, state: 'none' };
    const of = (test: (parties: number) => boolean) =>
      band.counts.filter((each) => test(each.parties)).reduce((sum, each) => sum + each.clears, 0);
    const parts = [of((n) => n === 1), of((n) => n === 2), of((n) => n >= 3)];
    return {
      rankTo,
      state: 'shown',
      shares: parts.map((part) => percent(part, band.clears)) as [string, string, string],
      widths: parts.map((part) => (band.clears > 0 ? (part / band.clears) * 100 : 0)),
    };
  });
}

/**
 * The players whose result is at [difficulty] (LUNATIC, TORMENT; plan 11), of one armour type in a
 * 대결전. [atLeast] when the file ends inside it: no group with runs below it, the group without a
 * difficulty counting as below. Null where the season has no such group.
 */
export function clearCount(
  ranking: RankingSeason,
  armor: ArmorType | null,
  difficulty: Difficulty,
): { count: number; atLeast: boolean } | null {
  const groups = ranking.difficulties.filter((each) => (each.armorType ?? null) === armor);
  const group = groups.find((each) => each.difficulty === difficulty);
  if (!group) return null;
  const below = groups.some(
    (each) =>
      each.runs > 0 && (each.difficulty == null || order(each.difficulty) < order(difficulty)),
  );
  return { count: group.runs, atLeast: !below };
}

/** The highest difficulty anyone reached in one armour type, or null (no difficulties stored). */
export function topDifficulty(ranking: RankingSeason, armor: ArmorType | null): Difficulty | null {
  let top: Difficulty | null = null;
  for (const each of ranking.difficulties) {
    if ((each.armorType ?? null) !== armor || each.runs <= 0 || !each.difficulty) continue;
    if (top === null || order(each.difficulty) > order(top)) top = each.difficulty;
  }
  return top;
}

/** Whether a season stored any difficulty: without, the LUNATIC and TORMENT counts are left out. */
export const hasDifficulties = (ranking: RankingSeason) =>
  ranking.difficulties.some((each) => each.difficulty != null);

/** Below TORMENT: a type whose top is lower is named 「특수는 INSANE까지」 (88.17). */
export const belowTorment = (difficulty: Difficulty) => order(difficulty) < order('torment');

/**
 * Every team count is 0: the season's teams were left out, or its file is broken (88.17). `teamRuns`
 * may stay.
 */
export const teamsLeftOut = (ranking: RankingSeason) =>
  ranking.difficulties.every((each) => each.teamClears === 0);

/** A type cut: its score, 「준비 중」 before the re-read, or none (fewer runs than the rank). */
export type TypeCut = number | 'pending' | null;

export function typeCut(ranking: RankingSeason, armor: ArmorType): TypeCut {
  if (ranking.armorCuts.length === 0) return 'pending';
  return ranking.armorCuts.find((each) => each.armorType === armor)?.cut ?? null;
}

export type PastCutRow = {
  choice: SeasonChoice & { ranking: RankingSeason };
  /** The season's platinum rank where it differs from the heads' (「(15,000위)」). */
  otherRank: number | null;
  /** One per column of [armors]; undefined for a type the season did not have. */
  cuts: (TypeCut | undefined)[];
};

/**
 * 「이 보스의 지난 플래티넘 컷」 (88.17): a row per season of the shown content with ranking data,
 * newest first. The heads name the newest season's platinum rank; a row with another says so.
 * The type columns are every type a listed season had, in our order.
 */
export function pastCuts(
  choices: readonly SeasonChoice[],
  content: Content,
): { rank: number; armors: ArmorType[]; rows: PastCutRow[] } {
  const listed = choices.filter(
    (each): each is SeasonChoice & { ranking: RankingSeason } =>
      each.ranking !== null && each.season.content === content,
  );
  const rank = listed[0]?.ranking.platinumRank ?? 20_000;
  const had = ({ season }: SeasonChoice, armor: ArmorType) =>
    season.armorTypes.some((each) => each.armorType === armor);
  const armors = (Object.keys(ARMOR_TYPE_LABELS) as ArmorType[]).filter((armor) =>
    listed.some((each) => had(each, armor)),
  );
  return {
    rank,
    armors,
    rows: listed.map((choice) => ({
      choice,
      otherRank: choice.ranking.platinumRank === rank ? null : choice.ranking.platinumRank,
      cuts: armors.map((armor) =>
        had(choice, armor) ? typeCut(choice.ranking, armor) : undefined,
      ),
    })),
  };
}

/**
 * The difficulty a clear was at, for the new tactic's conditions: a 총력전 by its rank's range, a
 * 대결전 by the type's score range; null when the season does not say.
 */
export function difficultyAt(
  ranking: RankingSeason,
  armor: ArmorType | null,
  rank: number,
  score: number,
): Difficulty | null {
  const group = ranking.difficulties.find((each) => {
    if ((each.armorType ?? null) !== armor || !each.difficulty) return false;
    const [from, to, at] =
      armor === null ? [each.rankFrom, each.rankTo, rank] : [each.scoreFrom, each.scoreTo, score];
    return from != null && to != null && from <= at && at <= to;
  });
  return group?.difficulty ?? null;
}

/** 「이 편성 택틱 찾기 ›」: the tactic list of the boss with every student; null past 20 students. */
export function tacticSearchHref(bossKey: string, students: readonly number[]): string | null {
  const ids = [...new Set(students)];
  if (ids.length > INCLUDE_LIMIT) return null;
  const query = new URLSearchParams({ boss: bossKey });
  for (const id of ids) query.append('include', String(id));
  return `/tactics?${query}`;
}

export type NewTacticConditions = {
  bossKey: string;
  content: Content;
  terrain: Terrain;
  armorType: ArmorType | null;
  difficulty: Difficulty | null;
};

/**
 * 「이 편성으로 택틱 쓰기 ›」: the new tactic screen with the boss conditions in the address, so they
 * survive a visitor's sign-in; the parties go in the router's state, for a member only.
 */
export function newTacticHref(conditions: NewTacticConditions): string {
  const query = new URLSearchParams({
    boss: conditions.bossKey,
    content: conditions.content,
    terrain: conditions.terrain,
  });
  if (conditions.armorType) query.set('armorType', conditions.armorType);
  if (conditions.difficulty) query.set('difficulty', conditions.difficulty);
  return `/tactics/new?${query}`;
}

const STRIKERS = ['striker1', 'striker2', 'striker3', 'striker4'] as const;
const SPECIALS = ['special1', 'special2'] as const;

/**
 * A clear's parties as the editor's members: strikers then specials in their order, each in the next
 * slot of its role; a student past the slots is left out.
 */
export function handedParties(
  parties: readonly (readonly { studentId: number; assist: boolean }[])[],
  role: (id: number) => 'striker' | 'special',
): Member[][] {
  return parties.map((party) => {
    const slots: Record<'striker' | 'special', Member['slot'][]> = {
      striker: [...STRIKERS],
      special: [...SPECIALS],
    };
    return party.flatMap(({ studentId, assist }) => {
      const slot = slots[role(studentId)].shift();
      return slot ? [{ slot, studentId, assist }] : [];
    });
  });
}
