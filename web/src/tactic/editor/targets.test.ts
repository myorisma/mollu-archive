import { describe, expect, it } from 'vitest';
import type { TacticDocument } from '../../api';
import { EXAMPLE } from '../../testing/tacticFixtures';
import { gimmicksInDocument, memberCandidates, targetCandidates } from './targets';

const twoStrikers: TacticDocument = {
  schemaVersion: 2,
  parties: [
    {
      members: [
        { slot: 'striker3', studentId: 3, assist: false },
        { slot: 'special1', studentId: 9, assist: false },
        { slot: 'striker1', studentId: 1, assist: true },
      ],
      startSkills: [],
      steps: [],
    },
    {
      members: [{ slot: 'striker1', studentId: 5, assist: false }],
      startSkills: [],
      steps: [],
    },
  ],
};

describe('targetCandidates', () => {
  it("offers this party's strikers in slot order, the assist too, then the boss", () => {
    expect(targetCandidates(twoStrikers, 0, [])).toEqual([
      { kind: 'student', studentId: 1 },
      { kind: 'student', studentId: 3 },
      { kind: 'boss' },
    ]);
    expect(targetCandidates(twoStrikers, 1, [])).toEqual([
      { kind: 'student', studentId: 5 },
      { kind: 'boss' },
    ]);
  });

  it('offers the gimmicks that are on, and the ones the document uses', () => {
    const gimmicks = [
      { id: 32, active: false },
      { id: 40, active: true },
      { id: 41, active: false },
    ];
    expect(targetCandidates(EXAMPLE, 0, gimmicks)).toEqual([
      { kind: 'student', studentId: 10001 },
      { kind: 'boss' },
      { kind: 'gimmick', gimmickId: 32 },
      { kind: 'gimmick', gimmickId: 40 },
    ]);
  });
});

// direction.md 56.2: a 퇴각 block names one of its party's members, strikers then specials.
describe('memberCandidates', () => {
  it("offers this party's members only, strikers then specials, each in slot order", () => {
    expect(memberCandidates(twoStrikers, 0)).toEqual([
      { kind: 'student', studentId: 1 },
      { kind: 'student', studentId: 3 },
      { kind: 'student', studentId: 9 },
    ]);
    expect(memberCandidates(twoStrikers, 1)).toEqual([{ kind: 'student', studentId: 5 }]);
    expect(memberCandidates(twoStrikers, 2)).toEqual([]);
  });
});

describe('gimmicksInDocument', () => {
  it('finds the gimmick blocks and the gimmick targets', () => {
    expect([...gimmicksInDocument(EXAMPLE)].sort()).toEqual([31, 32]);
  });
});
