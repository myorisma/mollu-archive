import { describe, expect, it } from 'vitest';
import type { TacticDocument } from '../../api';
import { EXAMPLE } from '../../testing/tacticFixtures';
import { gimmicksInDocument, sameTarget, targetCandidates } from './targets';

const twoStrikers: TacticDocument = {
  schemaVersion: 1,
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

describe('gimmicksInDocument', () => {
  it('finds the gimmick blocks and the gimmick targets', () => {
    expect([...gimmicksInDocument(EXAMPLE)].sort()).toEqual([31, 32]);
  });
});

describe('sameTarget', () => {
  it('compares by kind and id', () => {
    expect(sameTarget({ kind: 'boss' }, { kind: 'boss' })).toBe(true);
    expect(sameTarget({ kind: 'student', studentId: 1 }, { kind: 'student', studentId: 2 })).toBe(
      false,
    );
    expect(sameTarget(null, undefined)).toBe(true);
    expect(sameTarget({ kind: 'custom', label: 'a' }, null)).toBe(false);
  });
});
