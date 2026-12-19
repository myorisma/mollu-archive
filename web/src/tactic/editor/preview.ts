import type {
  Boss,
  BossAttackType,
  Difficulty,
  Icons,
  StudentExTag,
  TacticBoss,
  TacticContent,
  TacticGimmick,
  TacticPicture,
  TacticSeason,
  TacticStudent,
  Terrain,
} from '../../api';

// What an editor and its preview window say to each other (plan step 8, section 4.12-9). They talk
// over a BroadcastChannel named by an id that each editor screen makes for itself, so nothing goes
// to the server and two editors, of one tactic too, do not hear each other's windows.

/** The unsaved tactic and the names the read screen's parts draw it with. */
export type PreviewData = {
  content: TacticContent;
  students: readonly TacticStudent[];
  gimmicks: readonly TacticGimmick[];
  /** The EX step tags the blocks point at (spec 6.2). Missing from a window of an older editor. */
  exTags?: readonly StudentExTag[];
  boss: TacticBoss;
  season: TacticSeason | null;
  authorName: string;
  /** The editor's game icon addresses (step 11d), so the window asks the server nothing. */
  icons?: Icons | null;
  /**
   * The card pictures the editor knows, by ID (plan 2026-12-08-card-pictures 5.3); one uploaded
   * here goes as its local file, which the author's window can open at once. Missing from a
   * window of an older editor.
   */
  pictures?: Record<string, TacticPicture>;
};

export type PreviewMessage =
  /** The window, when it opens: send what you have now. */
  | { type: 'request' }
  /** The editor: the answer to a request, and every change after it. */
  | { type: 'content'; data: PreviewData }
  /** The editor is leaving; the window keeps what it has. */
  | { type: 'closed' };

/** The preview window's address. */
export function previewPath(publicId: string, channel: string): string {
  return `/tactics/${encodeURIComponent(publicId)}/preview?channel=${encodeURIComponent(channel)}`;
}

/** The window's features: a narrow popup (plan 4.12-9). */
export const PREVIEW_WINDOW = 'popup,width=720,height=800';

/** The window's name, so that a second press goes to the same window. */
export const previewWindowName = (channel: string) => `preview-${channel}`;

/** The difficulties drawn with the Insane illustration, as the server's TacticCards rule (spec 11.1). */
const INSANE_ART: ReadonlySet<Difficulty> = new Set(['insane', 'torment', 'lunatic']);

/**
 * The read response's boss pictures for [difficulty] on [terrain], made from a boss of `GET /bosses`
 * by the server's rule: the window follows the editor's boss, difficulty and terrain with no request.
 */
export function bossPictures(
  boss: Boss | undefined,
  difficulty: Difficulty,
  terrain: Terrain,
): Pick<TacticBoss, 'portraitUrl' | 'lobbyBgUrl' | 'portraitFace' | 'attackType'> {
  const insane = boss?.insaneUrl && INSANE_ART.has(difficulty) ? boss : null;
  return {
    portraitUrl: insane ? insane.insaneUrl : (boss?.bannerUrl ?? null),
    lobbyBgUrl: boss?.lobbyBackgrounds.find((each) => each.terrain === terrain)?.url ?? null,
    portraitFace: insane ? insane.insaneFace : (boss?.bannerFace ?? { x: 50, y: 50, scale: 1 }),
    attackType: bossAttackType(boss, difficulty),
  };
}

/**
 * The boss's 공격 타입 for [difficulty] (spec 5, direction.md 64.2), as the server's TacticCards
 * rule: the Insane value from Insane up, the other below; null when unknown.
 */
export function bossAttackType(
  boss: Pick<Boss, 'attackType' | 'attackTypeInsane'> | undefined,
  difficulty: Difficulty,
): BossAttackType | null {
  return (INSANE_ART.has(difficulty) ? boss?.attackTypeInsane : boss?.attackType) ?? null;
}
