import { describe, expect, it } from 'vitest';
import { splitStudentName } from './studentName';

describe('splitStudentName', () => {
  it('breaks a variant in brackets onto a line of its own', () => {
    expect(splitStudentName('호시노(수영복)')).toEqual(['호시노', '(수영복)']);
    expect(splitStudentName('호시노(무장)')).toEqual(['호시노', '(무장)']);
  });

  it.each(['시로코*테러', '미사카 미코토', '아코', '(수영복)'])('keeps %s on one line', (name) => {
    expect(splitStudentName(name)).toEqual([name]);
  });
});
