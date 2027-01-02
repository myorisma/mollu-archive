import type { EventStage } from './events';
import type { ChallengeGuide } from './eventVideos';

/**
 * The written 챌린지 공략 (rework plan 10.1): one file per event, `content/guides/<eventId>.json`,
 * each a list of that event's guides. Checked by hand and shipped with a release.
 */
export const GUIDES: ChallengeGuide[] = Object.values(
  import.meta.glob<ChallengeGuide[]>('./content/guides/*.json', { eager: true, import: 'default' }),
).flat();

/**
 * A challenge's written guide for the shown run (90.8): a numbered challenge by its number, the Ex
 * one by 'ex'; none for a quest or 필드. Where the runs' stages are the same ([sameRuns]), the other
 * run's guide stands in for a missing one.
 */
export function challengeGuideOf(
  eventId: number,
  stage: Pick<EventStage, 'kind' | 'mark' | 'number'>,
  run: ChallengeGuide['run'],
  sameRuns: boolean,
  list: readonly ChallengeGuide[] = GUIDES,
): ChallengeGuide | null {
  if (stage.kind !== 'challenge' || stage.mark === 'field') return null;
  const number = stage.mark === 'ex' ? 'ex' : stage.number;
  const own = list.filter((guide) => guide.eventId === eventId && guide.number === number);
  return own.find((guide) => guide.run === run) ?? (sameRuns ? own[0] : undefined) ?? null;
}
