import type { ArmorType, Boss, Content, Difficulty, Terrain } from '../../api';
import { DIFFICULTY_LABELS, TERRAIN_LABELS } from '../../labels';
import type { BossConditions } from './edit';

// What the new tactic screen and the editor's "보스 조건 바꾸기" may pick (spec 4.1 108행, 6.5-4
// and 6.5-5; plan step 8, section 4.2), the same rules as the server's checkBoss.

/** The conditions while they are being picked: any of them may be missing yet. */
export type ConditionsDraft = Partial<BossConditions>;

/** Lowest first, as the game lists them (spec 5). */
export const DIFFICULTIES = Object.keys(DIFFICULTY_LABELS) as Difficulty[];
export const TERRAINS = Object.keys(TERRAIN_LABELS) as Terrain[];
export const CONTENTS: readonly Content[] = ['total_assault', 'grand_assault'];
/**
 * The grand assault's type choices: the four attack types. "복합" is a defense attribute, not one
 * of them, so it is no choice (spec 4.1, 2026-12-03); its label stays for the screens that show it.
 */
export const ARMOR_TYPES: readonly ArmorType[] = ['light', 'heavy', 'special', 'elastic'];

const rank = (difficulty: Difficulty) => DIFFICULTIES.indexOf(difficulty);

/** Whether the boss has the content. */
export function bossHasContent(boss: Boss, content: Content): boolean {
  return content === 'total_assault' ? boss.supportsTotalAssault : boss.supportsGrandAssault;
}

/**
 * The highest difficulty [boss] has for [content], or null when it is out on no server yet: the
 * higher of the two regions (a Japanese tactic may be written ahead), and torment at most for a
 * grand assault.
 */
export function highestDifficulty(boss: Boss, content: Content | undefined): Difficulty | null {
  const released = [boss.maxDifficultyJp, boss.maxDifficultyGlobal].filter(
    (each): each is Difficulty => each != null,
  );
  if (released.length === 0) return null;
  const highest = released.reduce((a, b) => (rank(a) >= rank(b) ? a : b));
  if (content === 'grand_assault' && rank(highest) > rank('torment')) return 'torment';
  return highest;
}

/** Whether [difficulty] may be picked: up to the boss's highest, and no lunatic in a grand assault. */
export function difficultyAllowed(
  difficulty: Difficulty,
  boss: Boss | undefined,
  content: Content | undefined,
): boolean {
  if (content === 'grand_assault' && difficulty === 'lunatic') return false;
  if (boss === undefined) return true;
  const highest = highestDifficulty(boss, content);
  return highest !== null && rank(difficulty) <= rank(highest);
}

/**
 * [draft] after one of its parts changed: a part that no longer fits the boss or the content is
 * dropped (the person picks it again), and a total assault takes the boss's own armor type.
 */
export function fitConditions(draft: ConditionsDraft, bosses: readonly Boss[]): ConditionsDraft {
  const next: ConditionsDraft = { ...draft };
  const boss = bosses.find((each) => each.key === next.bossKey);
  if (boss === undefined) {
    delete next.bossKey;
  } else {
    if (next.content !== undefined && !bossHasContent(boss, next.content)) delete next.content;
    if (next.terrain !== undefined && !boss.terrains.includes(next.terrain)) delete next.terrain;
  }
  if (next.difficulty !== undefined && !difficultyAllowed(next.difficulty, boss, next.content)) {
    delete next.difficulty;
  }
  if (next.content === 'total_assault') {
    if (boss === undefined) delete next.armorType;
    else next.armorType = boss.armorType;
  }
  return next;
}

/**
 * The conditions a link writes in the address (보스 통계's 「이 편성으로 택틱 쓰기」, spec 11.2), as
 * the tactic list names them; what is not one of the choices is left out. [fitConditions] then
 * drops what does not fit the boss.
 */
export function conditionsFromSearch(search: string): ConditionsDraft {
  const query = new URLSearchParams(search);
  const one = <T extends string>(choices: readonly T[], name: string) => {
    const value = query.get(name) as T | null;
    return value && choices.includes(value) ? value : undefined;
  };
  const draft: ConditionsDraft = {
    bossKey: query.get('boss') || undefined,
    content: one(CONTENTS, 'content'),
    terrain: one(TERRAINS, 'terrain'),
    armorType: one(ARMOR_TYPES, 'armorType'),
    difficulty: one(DIFFICULTIES, 'difficulty'),
  };
  return Object.fromEntries(
    Object.entries(draft).filter(([, value]) => value !== undefined),
  ) as ConditionsDraft;
}

/** The five conditions when all are there, else null. */
export function completeConditions(draft: ConditionsDraft): BossConditions | null {
  const { bossKey, content, terrain, armorType, difficulty } = draft;
  if (!bossKey || !content || !terrain || !armorType || !difficulty) return null;
  return { bossKey, content, terrain, armorType, difficulty };
}
