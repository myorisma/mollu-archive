import { describe, expect, it } from 'vitest';
import { type FieldError, problemsOf } from './fieldErrors';

// "고칠 곳" (direction.md 38.5): a refused party clear time has no live rule, so the list holds it
// from the server's errors, as it holds a refused spec value (QA of PR 653).

const refusedTime: FieldError = {
  field: { area: 'party', party: 1, field: 'clearTime' },
  reason: 'tooLong',
  text: '30자까지 입력할 수 있습니다.',
  source: 'server',
};

describe('problemsOf', () => {
  it('holds a refused clear time of party 2', () => {
    expect(problemsOf([], [refusedTime])).toEqual([refusedTime]);
  });

  it('leaves other refused fields to the rejected panel', () => {
    const title: FieldError = { ...refusedTime, field: { area: 'cover', field: 'title' } };
    expect(problemsOf([], [title])).toEqual([]);
  });
});
