import type {
  ArmorType,
  BossAttackType,
  CampaignArea,
  DungeonType,
  EventStageArmor,
  RecollectMode,
  ScheduleKind,
  Season,
  StageEnemy,
  StageReward,
  Student,
  TacticContent,
  TacticSeason,
  TacticStudent,
} from './api';

// The Korean words for the codes of the API (plan step 7, section 3.4). Each table takes its keys
// from the generated types, so a code the server adds and the screen has no word for fails the
// type check.

export const CONTENT_LABELS: Record<TacticContent['content'], string> = {
  total_assault: '총력전',
  grand_assault: '대결전',
};

/** The in-game Korean words, lowest first (spec 5). */
export const DIFFICULTY_LABELS: Record<TacticContent['difficulty'], string> = {
  normal: '노멀',
  hard: '하드',
  very_hard: '베리하드',
  hardcore: '하드코어',
  extreme: '익스트림',
  insane: '인세인',
  torment: '토먼트',
  lunatic: '루나틱',
};

/**
 * The difficulty as the game's difficulty card writes it, one English word (direction.md 5.8 "내
 * 택틱" v7). Drawn only; a screen reader hears [DIFFICULTY_LABELS] (spec 14).
 */
export const DIFFICULTY_GAME_WORDS: Record<TacticContent['difficulty'], string> = {
  normal: 'NORMAL',
  hard: 'HARD',
  very_hard: 'VERYHARD',
  hardcore: 'HARDCORE',
  extreme: 'EXTREME',
  insane: 'INSANE',
  torment: 'TORMENT',
  lunatic: 'LUNATIC',
};

/** The short schedule kind tags of the 미래시 and admin schedule screens (direction.md 5.14). */
export const KIND_LABELS: Record<ScheduleKind, string> = {
  main_story: '메인 스토리',
  event: '이벤트',
  time_attack: '종합전술시험',
  total_assault: '총력전',
  grand_assault: '대결전',
  multi_floor_raid: '제약해제결전',
  pickup: '픽업',
  recollect: '리콜렉트·앙코르',
  tactical_challenge: '전술 대회',
  maintenance: '점검',
  campaign: '캠페인',
  other: '기타',
};

/** A 리콜렉트·앙코르 run's recruitment (plan 4.8; the domain's screen names). */
export const RECOLLECT_MODE_LABELS: Record<RecollectMode, string> = {
  recollect: '리콜렉트',
  encore: '앙코르',
};

/** A campaign's area, as the campaign notices name it (spec 4.1 v1.283). */
export const CAMPAIGN_AREA_LABELS: Record<CampaignArea, string> = {
  mission_normal: '임무(Normal)',
  mission_hard: '임무(Hard)',
  bounty: '현상수배',
  commission: '특별의뢰',
  schedule: '스케쥴',
  scrimmage: '학원교류회',
  account_exp: '계정 경험치',
};

/** A Joint Firing Drill's kind, in Korean (AI decision: the drill kinds of spec 4.1). */
export const DUNGEON_LABELS: Record<DungeonType, string> = {
  shooting: '사격',
  defense: '방어',
  destruction: '파괴',
  escort: '호위',
};

/**
 * A drill as the 미래시 writes it (direction.md 43.5 item 4, the user's words: "사격 시험", "방어 시험",
 * "돌파 시험"; the data's third is 파괴 and the user's word wins).
 */
export const DRILL_NAMES: Record<DungeonType, string> = {
  shooting: '사격 시험',
  defense: '방어 시험',
  destruction: '돌파 시험',
  escort: '호위 시험',
};

/**
 * A student's recruit kind on the 미래시 pickup band (direction.md 43.5 item 6; spec 6.2), the
 * user's words. 아카이브 stands alone on the band, without 신규 or 복각.
 */
export const RECRUIT_KIND_LABELS = {
  regular: '통상',
  limited: '한정',
  welfare: '배포',
  fes: '페스',
  archive: '아카이브',
} as const;

export const TERRAIN_LABELS: Record<TacticContent['terrain'], string> = {
  street: '시가지',
  outdoor: '야외',
  indoor: '실내',
};

export const ARMOR_TYPE_LABELS: Record<ArmorType, string> = {
  light: '경장',
  heavy: '중장',
  special: '특수',
  elastic: '탄력',
  composite: '복합',
};

/** A stage enemy's 방어 타입 (90.8): the armour types, and SchaleDB `Normal` as 일반. */
export const STAGE_ARMOR_LABELS: Record<EventStageArmor, string> = {
  ...ARMOR_TYPE_LABELS,
  normal: '일반',
};

/**
 * A reward's kind (spec 7 "A reward"): the stand-in name while the reward names and pictures are
 * not in the stage details yet (90.9; AI pick).
 */
export const REWARD_KIND_LABELS: Record<StageReward['kind'], string> = {
  item: '아이템',
  equipment: '장비',
  currency: '재화',
  furniture: '가구',
  character: '학생',
  group: '랜덤',
};

/** A stage enemy's size (spec 7 "An enemy"; AI pick of the words). */
export const ENEMY_SIZE_LABELS: Record<NonNullable<StageEnemy['size']>, string> = {
  small: '소형',
  medium: '중형',
  large: '대형',
};

/** A boss's 공격 타입 (spec 5 "공격 타입 (boss)", direction.md 64.2); SchaleDB `Normal` is 일반. */
export const BOSS_ATTACK_LABELS: Record<BossAttackType, string> = {
  normal: '일반',
  explosion: '폭발',
  pierce: '관통',
  mystic: '신비',
  sonic: '진동',
  chemical: '분해',
};

/** The type color of a boss's attack type (direction.md 64.2): 일반 is gray, 분해 green. */
export const BOSS_ATTACK_COLORS: Record<
  BossAttackType,
  'red' | 'amber' | 'blue' | 'purple' | 'green' | 'gray'
> = {
  normal: 'gray',
  explosion: 'red',
  pierce: 'amber',
  mystic: 'blue',
  sonic: 'purple',
  chemical: 'green',
};

/** The type color of an armor type and the attack type that matches it (direction.md 2.5). */
export const TYPE_COLORS: Record<
  ArmorType,
  'red' | 'amber' | 'blue' | 'purple' | 'green' | 'gray'
> = {
  light: 'red',
  heavy: 'amber',
  special: 'blue',
  elastic: 'purple',
  composite: 'green',
};

/** The 방어 타입 colours of stage enemies: the armour types', and 일반 in gray (90.8). */
export const STAGE_ARMOR_COLORS: Record<EventStageArmor, (typeof TYPE_COLORS)[ArmorType]> = {
  ...TYPE_COLORS,
  normal: 'gray',
};

/** A student's class (spec 5): the screen reader's words for the class lettering too. */
export const ROLE_LABELS: Record<Student['role'], string> = {
  striker: '스트라이커',
  special: '스페셜',
};

/**
 * A season as the season list (`jp`, `global`) or a tactic's season tag (the two numbers) gives it.
 */
export type SeasonNumbers =
  | Pick<TacticSeason, 'jpDisplay' | 'globalDisplay'>
  | Pick<Season, 'jp' | 'global'>;

/** "S94" for a number as the game shows it; anything else ("BETA") as it is. */
function seasonNumber(display: string): string {
  return /^\d+$/.test(display) ? `S${display}` : display;
}

/**
 * The name of a merged season (spec 5 "시즌"): the global number Korea plays first, the Japanese
 * one in brackets, "S91 (일본 S94)". The same number once, "S39"; a season not yet in the global
 * schedule "일본 S94"; an early global one without a Japanese partner "S12".
 */
export function seasonLabel(season: SeasonNumbers): string {
  // Either shape; the generated types leave out a field that is null.
  const either: {
    jpDisplay?: string | null;
    globalDisplay?: string | null;
    jp?: { display: string } | null;
    global?: { display: string } | null;
  } = season;
  const jp = either.jpDisplay ?? either.jp?.display ?? null;
  const global = either.globalDisplay ?? either.global?.display ?? null;
  if (global === null) return jp === null ? '' : `일본 ${seasonNumber(jp)}`;
  if (jp === null || jp === global) return seasonNumber(global);
  return `${seasonNumber(global)} (일본 ${seasonNumber(jp)})`;
}

const SEOUL_DAY = new Intl.DateTimeFormat('en-US', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'Asia/Seoul',
});

function seoulDay(iso: string): { year: string; month: string; day: string } {
  const parts = Object.fromEntries(
    SEOUL_DAY.formatToParts(new Date(iso)).map((each) => [each.type, each.value]),
  );
  return { year: parts.year, month: parts.month, day: parts.day };
}

/**
 * A season run's days in Korea's time (direction.md 27 "Season picker"): "2026.06.30 ~ 07.07",
 * the end with its year only when the year changes, "2024.12.31 ~ 2025.01.07". A run without an end
 * yet (null) shows the start only, "2026.06.30 ~".
 */
export function seasonDates(run: { startsAt: string; endsAt?: string | null }): string {
  const start = seoulDay(run.startsAt);
  if (!run.endsAt) return `${start.year}.${start.month}.${start.day} ~`;
  const end = seoulDay(run.endsAt);
  const endYear = end.year === start.year ? '' : `${end.year}.`;
  return `${start.year}.${start.month}.${start.day} ~ ${endYear}${end.month}.${end.day}`;
}

/**
 * A season of the season list as the season picker shows it (direction.md 27): the large number
 * ("S83", the global one Korea plays first) and the small line under it, the Japanese number and
 * the days of the run the large number names, "일본 S86 · 2026.06.30 ~ 07.07". The same number
 * twice gives the days only. A season not yet in the global schedule names its Japanese run: "S94"
 * with "일본 시즌 · …" (AI proposal).
 */
export function seasonPickParts(season: Pick<Season, 'jp' | 'global'>): {
  number: string;
  line: string;
} {
  const { jp, global } = season;
  const run = global ?? jp;
  if (!run) return { number: '', line: '' };
  const first = !global
    ? '일본 시즌'
    : jp && jp.display !== global.display
      ? `일본 ${seasonNumber(jp.display)}`
      : null;
  const days = seasonDates(run);
  return { number: seasonNumber(run.display), line: first ? `${first} · ${days}` : days };
}

/**
 * The season with its boss, as the editor's season field and the read screen show it:
 * "S91 (일본 S94) 비나".
 */
export function seasonBossLabel(season: SeasonNumbers, bossName: string | undefined): string {
  return bossName ? `${seasonLabel(season)} ${bossName}` : seasonLabel(season);
}

/** The tactic role that tells apart two students of one name (spec 6.2). */
export const TACTIC_ROLE_LABELS: Record<NonNullable<TacticStudent['tacticRole']>, string> = {
  dealer: '딜러',
  tanker: '탱커',
  healer: '힐러',
  supporter: '서포터',
  vehicle: '택티컬 서포트',
};
