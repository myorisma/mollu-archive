import { describe, expect, it } from 'vitest';
import { type ChallengeGuide, guideListProblems } from './eventVideos';
import { challengeGuideOf, GUIDES } from './guides';

// Shape only (rework plan 10.2): known events, challenges, students and classes are checked by a
// second reader against the public API, not here.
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

describe('challengeGuideOf (90.8)', () => {
  const guide = (number: ChallengeGuide['number'], run: ChallengeGuide['run']): ChallengeGuide => ({
    eventId: 801,
    number,
    run,
    gimmick: ['가짜 기믹 한 줄', '가짜 기믹 두 줄'],
    parties: [],
    videos: [],
    checkedOn: '2027-01-03',
  });
  const list = [guide(1, 'first'), guide('ex', 'first'), guide('ex', 'rerun')];
  const challenge = (number: number, mark: 'ex' | 'field' | null = null) =>
    ({ kind: 'challenge', number, mark }) as const;

  it('finds a numbered challenge by its number and the Ex one by ex, for the shown run', () => {
    expect(challengeGuideOf(801, challenge(1), 'first', false, list)).toBe(list[0]);
    expect(challengeGuideOf(801, challenge(4, 'ex'), 'rerun', false, list)).toBe(list[2]);
    expect(challengeGuideOf(802, challenge(1), 'first', false, list)).toBeNull();
    expect(challengeGuideOf(801, challenge(2), 'first', false, list)).toBeNull();
  });

  it('takes none for a quest or a 필드', () => {
    const quest = { kind: 'quest', number: 1, mark: null } as const;
    expect(challengeGuideOf(801, quest, 'first', false, list)).toBeNull();
    expect(challengeGuideOf(801, challenge(1, 'field'), 'first', false, list)).toBeNull();
  });

  it('lets the other run stand in only where the runs have the same stages', () => {
    expect(challengeGuideOf(801, challenge(1), 'rerun', false, list)).toBeNull();
    expect(challengeGuideOf(801, challenge(1), 'rerun', true, list)).toBe(list[0]);
  });
});
