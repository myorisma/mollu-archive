import { describe, expect, it } from 'vitest';
import type { TacticContent } from '../../api';
import { EXAMPLE } from '../../testing/tacticFixtures';
import { type FieldError, problemsOf, stillRefused } from './fieldErrors';

// "고칠 곳" (direction.md 38.5): a refused party clear time has no live rule, so the list holds it
// from the server's errors, as it holds a refused spec value (QA of PR 653).

const refusedTime: FieldError = {
  field: { area: 'party', party: 1, field: 'clearTime' },
  reason: 'tooLong',
  text: '30자까지 입력할 수 있습니다.',
  source: 'server',
};

const LONG = 'W'.repeat(31);

/** A content whose parties have [times] as their clear times. */
const withTimes = (...times: (string | undefined)[]) =>
  ({
    document: {
      ...EXAMPLE,
      parties: times.map((clearTime) => ({ ...EXAMPLE.parties[0], clearTime })),
    },
  }) as unknown as TacticContent;

describe('problemsOf', () => {
  it('holds a refused clear time of party 2', () => {
    expect(problemsOf([], [refusedTime])).toEqual([refusedTime]);
  });

  it('leaves other refused fields to the rejected panel', () => {
    const title: FieldError = { ...refusedTime, field: { area: 'cover', field: 'title' } };
    expect(problemsOf([], [title])).toEqual([]);
  });
});

// Review of PR 653 r3: as a refused spec value (direction.md 5.8), a refused clear time goes once
// the time at that party is another one. The same text at that place is refused the same way.
describe('stillRefused for a party clear time', () => {
  const sent = withTimes('0:52.300', LONG);

  it('holds while the time there is the one sent', () => {
    expect(stillRefused(refusedTime, sent, withTimes('0:52.300', LONG))).toBe(true);
  });

  it('goes once the time there is changed or emptied', () => {
    expect(stillRefused(refusedTime, sent, withTimes('0:52.300', 'W'.repeat(30)))).toBe(false);
    expect(stillRefused(refusedTime, sent, withTimes('0:52.300', undefined))).toBe(false);
  });

  it('goes when the party is removed or another one takes its place', () => {
    expect(stillRefused(refusedTime, sent, withTimes('0:52.300'))).toBe(false);
    expect(
      stillRefused(refusedTime, withTimes('0:52.300', LONG, '1:00'), withTimes('0:52.300', '1:00')),
    ).toBe(false);
  });

  // QA of PR 653 r3: two parties refused, the first put right: one left, and it is the second.
  it('leaves the other refused party once one is put right', () => {
    const first: FieldError = {
      ...refusedTime,
      field: { area: 'party', party: 0, field: 'clearTime' },
    };
    const both = withTimes(LONG, LONG);
    const now = withTimes('0:52.300', LONG);
    const left = [first, refusedTime].filter((each) => stillRefused(each, both, now));
    expect(problemsOf([], left)).toEqual([refusedTime]);
  });
});
