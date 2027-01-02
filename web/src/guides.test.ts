import { describe, expect, it } from 'vitest';
import { type ChallengeGuide, guideListProblems } from './eventVideos';
import { GUIDES } from './guides';

describe('the guide files (rework plan 10.1)', () => {
  it('keep each event in its own file, named by its eventId', () => {
    const files = import.meta.glob<ChallengeGuide[]>('./content/guides/*.json', {
      eager: true,
      import: 'default',
    });
    for (const [path, guides] of Object.entries(files))
      for (const guide of guides) expect(path).toBe(`./content/guides/${guide.eventId}.json`);
  });

  it('have no problem', () => {
    expect(guideListProblems(GUIDES)).toEqual([]);
  });
});
