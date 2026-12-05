import { describe, expect, it } from 'vitest';
import type { TacticContent } from '../api';
import { tacticResponse } from '../testing/tacticFixtures';
import {
  blockedReason,
  blockersOf,
  changedText,
  joinBlockers,
  publishBlockers,
  tacticLink,
} from './visibility';

const content = (changes: Partial<TacticContent> = {}): TacticContent => ({
  ...tacticResponse().tactic,
  ...changes,
});
const NO_STUDENTS = { schemaVersion: 2, parties: [{ members: [], startSkills: [], steps: [] }] };

describe('publishBlockers', () => {
  it('finds nothing missing in a tactic with a title and a student', () => {
    expect(publishBlockers(content())).toEqual({ title: false, students: false });
  });

  it('wants a title that is not blank', () => {
    expect(publishBlockers(content({ title: ' \n ' })).title).toBe(true);
  });

  it('wants a party with a student', () => {
    expect(
      publishBlockers(content({ document: NO_STUDENTS as TacticContent['document'] })).students,
    ).toBe(true);
  });
});

describe('blockersOf', () => {
  it("reads the server's two paths", () => {
    expect(
      blockersOf([
        { reason: 'publishConditionUnmet', path: '/tactic/title' },
        { reason: 'publishConditionUnmet', path: '/tactic/document/parties' },
      ]),
    ).toEqual({ title: true, students: true });
    expect(blockersOf([{ reason: 'publishConditionUnmet', path: '/tactic/title' }])).toEqual({
      title: true,
      students: false,
    });
  });

  it('takes a path it does not know as both', () => {
    expect(blockersOf([{ reason: 'publishConditionUnmet', path: '' }])).toEqual({
      title: true,
      students: true,
    });
  });

  it('is null without the reason', () => {
    expect(blockersOf([{ reason: 'tooLong', path: '/tactic/title' }])).toBeNull();
    expect(blockersOf([])).toBeNull();
  });
});

describe('blockedReason', () => {
  it('never turns private off', () => {
    expect(blockedReason('private', { title: true, students: true })).toBeNull();
  });

  it('turns nothing off when nothing is missing', () => {
    expect(blockedReason('public')).toBeNull();
    expect(blockedReason('link', { title: false, students: false })).toBeNull();
  });

  it('says what is missing for each range', () => {
    expect(blockedReason('public', { title: true, students: true })).toBe(
      '전체 공개하려면 제목을 쓰고 학생을 한 명 이상 편성해 저장하세요.',
    );
    expect(blockedReason('link', { title: true, students: false })).toBe(
      '링크로 공유하려면 제목을 써서 저장하세요.',
    );
    expect(blockedReason('public', { title: false, students: true })).toBe(
      '전체 공개하려면 학생을 한 명 이상 편성해 저장하세요.',
    );
  });
});

describe('the rest of the window', () => {
  it('joins what the content and a refusal say', () => {
    expect(
      joinBlockers({ title: false, students: true }, { title: true, students: false }),
    ).toEqual({ title: true, students: true });
    expect(joinBlockers({ title: false, students: false }, null)).toEqual({
      title: false,
      students: false,
    });
  });

  it('says the change in the range’s name', () => {
    expect(changedText('public')).toBe('전체 공개로 바꿨습니다.');
    expect(changedText('link')).toBe('링크 공유로 바꿨습니다.');
    expect(changedText('private')).toBe('비공개로 바꿨습니다.');
  });

  it('gives the read screen’s address', () => {
    expect(tacticLink('a b', 'https://example.test')).toBe('https://example.test/tactics/a%20b');
  });
});
