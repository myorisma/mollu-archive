import type { ChallengeGuide } from './eventVideos';

/**
 * The written 챌린지 공략 (rework plan 10.1): one file per event, `content/guides/<eventId>.json`,
 * each a list of that event's guides. Checked by hand and shipped with a release.
 */
export const GUIDES: ChallengeGuide[] = Object.values(
  import.meta.glob<ChallengeGuide[]>('./content/guides/*.json', { eager: true, import: 'default' }),
).flat();
