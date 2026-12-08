import { describe, expect, it } from 'vitest';
import type { CardStep, Step, TacticContent } from '../../../api';
import { TACTIC_LIMITS } from '../../limits';
import {
  addNewBlock,
  applyMove,
  blockOver,
  blockPlace,
  type DragPreview,
  dropMove,
  indexAtPoint,
  previewSteps,
  samePreview,
  slotAt,
  startPreview,
  takesNewBlock,
} from './drop';

// Plan step 9, section 6, test 1: what a drag means, without the drag library.

const card = (id: string, ...blocks: string[]): CardStep => ({
  kind: 'card',
  id,
  timing: { type: 'auto' },
  blocks: blocks.map((each) => ({ type: 'custom', id: each, label: each })),
});
const many = (count: number) => Array.from({ length: count }, (_, n) => `f${n}`);

const STEPS: Step[] = [
  card('s1', 'a', 'b', 'c'),
  card('s2', 'd'),
  { kind: 'divider', id: 's3', label: '2페이즈' },
  card('s4'),
  card('full', ...many(TACTIC_LIMITS.BLOCKS_PER_CARD)),
];

const ids = (steps: readonly Step[]) => steps.map((step) => step.id);
const blockPreview = (blockId: string, stepId: string, index: number): DragPreview => ({
  kind: 'block',
  blockId,
  to: { stepId, index },
});

describe('a dragged step', () => {
  it('starts where it is', () => {
    expect(startPreview(STEPS, { kind: 'step', stepId: 's2' })).toEqual({
      kind: 'step',
      stepId: 's2',
      to: 1,
    });
    expect(startPreview(STEPS, { kind: 'step', stepId: 'gone' })).toBeNull();
  });

  it('is drawn at its new place, the others making room', () => {
    const shown = previewSteps(STEPS, { kind: 'step', stepId: 's1', to: 2 });
    expect(ids(shown)).toEqual(['s2', 's3', 's1', 's4', 'full']);
    expect(ids(STEPS)).toEqual(['s1', 's2', 's3', 's4', 'full']);
    expect(previewSteps(STEPS, { kind: 'step', stepId: 's1', to: 0 })).toBe(STEPS);
    expect(previewSteps(STEPS, { kind: 'step', stepId: 's1', to: 9 })).toBe(STEPS);
    expect(previewSteps(STEPS, blockPreview('a', 's2', 0))).toBe(STEPS);
    expect(previewSteps(STEPS, null)).toBe(STEPS);
  });

  it('drops as one move, or none when it is back where it was', () => {
    expect(dropMove(STEPS, { kind: 'step', stepId: 's3', to: 0 })).toEqual({
      kind: 'step',
      from: 2,
      to: 0,
    });
    expect(dropMove(STEPS, { kind: 'step', stepId: 's3', to: 2 })).toBeNull();
    expect(dropMove(STEPS, { kind: 'step', stepId: 'gone', to: 0 })).toBeNull();
    expect(dropMove(STEPS, { kind: 'step', stepId: 's1', to: -1 })).toBeNull();
  });
});

describe('a dragged block', () => {
  it('starts where it is', () => {
    expect(blockPlace(STEPS, 'b')).toEqual({ stepId: 's1', index: 1 });
    expect(blockPlace(STEPS, 'gone')).toBeNull();
    expect(startPreview(STEPS, { kind: 'block', stepId: 's1', blockId: 'b' })).toEqual(
      blockPreview('b', 's1', 1),
    );
  });

  it('goes to a card and an index there, the empty card too', () => {
    expect(blockOver(STEPS, 'a', { stepId: 's2', index: 1 })).toEqual(blockPreview('a', 's2', 1));
    expect(blockOver(STEPS, 'a', { stepId: 's4', index: 0 })).toEqual(blockPreview('a', 's4', 0));
    expect(blockOver(STEPS, 'a', { stepId: 's3', index: 0 })).toBeNull();
    expect(blockOver(STEPS, 'gone', { stepId: 's2', index: 0 })).toBeNull();
  });

  it('stays where it was over a full card, but moves within a full card', () => {
    expect(blockOver(STEPS, 'a', { stepId: 'full', index: 3 })).toEqual(blockPreview('a', 's1', 0));
    expect(blockOver(STEPS, 'f0', { stepId: 'full', index: 3 })).toEqual(
      blockPreview('f0', 'full', 3),
    );
  });

  it('drops as one move between the two places', () => {
    expect(dropMove(STEPS, blockPreview('a', 's2', 1))).toEqual({
      kind: 'block',
      from: { stepId: 's1', index: 0 },
      to: { stepId: 's2', index: 1 },
    });
    expect(dropMove(STEPS, blockPreview('a', 's1', 0))).toBeNull();
    expect(dropMove(STEPS, blockPreview('gone', 's1', 0))).toBeNull();
  });

  it('has its empty place where it will land, counted with itself still in its card', () => {
    // Within its card: after "c" is before the fourth item while "a" is still there, hidden.
    expect(slotAt(STEPS, blockPreview('a', 's1', 2), 's1')).toBe(3);
    // Backwards: before "a".
    expect(slotAt(STEPS, blockPreview('c', 's1', 0), 's1')).toBe(0);
    expect(slotAt(STEPS, blockPreview('a', 's2', 1), 's2')).toBe(1);
    expect(slotAt(STEPS, blockPreview('a', 's2', 1), 's1')).toBeNull();
    // Back at the start: the block's own place is drawn, no other.
    expect(slotAt(STEPS, blockPreview('a', 's1', 0), 's1')).toBeNull();
    expect(slotAt(STEPS, { kind: 'step', stepId: 's1', to: 1 }, 's1')).toBeNull();
    expect(slotAt(STEPS, null, 's1')).toBeNull();
  });
});

describe('the move of a drop', () => {
  const content = (): TacticContent =>
    ({
      document: {
        schemaVersion: 2,
        parties: [{ members: [], startSkills: [], steps: structuredClone(STEPS) }],
      },
    }) as unknown as TacticContent;

  it("is one of the editor's moves", () => {
    const steps = applyMove(content(), 0, { kind: 'step', from: 0, to: 1 });
    expect(ids(steps.document.parties[0].steps).slice(0, 2)).toEqual(['s2', 's1']);

    const blocks = applyMove(content(), 0, {
      kind: 'block',
      from: { stepId: 's1', index: 0 },
      to: { stepId: 's4', index: 0 },
    });
    expect(blockPlace(blocks.document.parties[0].steps, 'a')).toEqual({ stepId: 's4', index: 0 });
  });
});

describe('the index at a point', () => {
  // Two lines: two boxes, then one.
  const boxes = [
    { left: 0, right: 100, top: 0, bottom: 40 },
    { left: 120, right: 220, top: 0, bottom: 40 },
    { left: 0, right: 100, top: 48, bottom: 88 },
  ];

  it.each([
    [{ x: 10, y: 20 }, 0],
    [{ x: 60, y: 20 }, 1],
    [{ x: 130, y: 20 }, 1],
    [{ x: 200, y: 20 }, 2],
    // Right of the first line's last box.
    [{ x: 300, y: 20 }, 2],
    [{ x: 10, y: 60 }, 2],
    [{ x: 90, y: 60 }, 3],
    [{ x: 10, y: 200 }, 3],
    // Above everything.
    [{ x: 500, y: -5 }, 0],
  ])('is read in the order of the lines: %o gives %i', (point, index) => {
    expect(indexAtPoint(boxes, point)).toBe(index);
  });

  it('is 0 in an empty card', () => {
    expect(indexAtPoint([], { x: 1, y: 1 })).toBe(0);
  });
});

describe('two previews', () => {
  it('are the same when they put the same thing at the same place', () => {
    const step: DragPreview = { kind: 'step', stepId: 's1', to: 1 };
    expect(samePreview(step, { ...step })).toBe(true);
    expect(samePreview(step, { ...step, to: 2 })).toBe(false);
    expect(samePreview(step, blockPreview('a', 's1', 0))).toBe(false);
    expect(samePreview(blockPreview('a', 's1', 0), blockPreview('a', 's1', 0))).toBe(true);
    expect(samePreview(blockPreview('a', 's1', 0), blockPreview('a', 's2', 0))).toBe(false);
    expect(samePreview(null, null)).toBe(true);
    expect(samePreview(step, null)).toBe(false);
  });
});

// T13: a palette chip's drop, into a card or between steps as a new card.
describe('a palette block', () => {
  const content = (steps: Step[] = STEPS): TacticContent =>
    ({
      document: {
        schemaVersion: 2,
        parties: [{ members: [], startSkills: [], steps: structuredClone(steps) }],
      },
    }) as unknown as TacticContent;
  const gimmick = { type: 'gimmick', gimmickId: 7 } as const;
  const IDS = { block: 'new-block', card: 'new-card' };
  const stepsOf = (edited: TacticContent) => edited.document.parties[0].steps;
  const blocksOf = (edited: TacticContent, stepId: string) =>
    (stepsOf(edited).find((step) => step.id === stepId) as CardStep).blocks.map((each) => each.id);

  it('goes into a card before the block it was dropped on, or at its end', () => {
    const before = addNewBlock(
      content(),
      0,
      { kind: 'card', stepId: 's1', index: 1 },
      gimmick,
      IDS,
    );
    expect(blocksOf(before, 's1')).toEqual(['a', 'new-block', 'b', 'c']);
    const last = addNewBlock(content(), 0, { kind: 'card', stepId: 's1', index: 3 }, gimmick, IDS);
    expect(blocksOf(last, 's1')).toEqual(['a', 'b', 'c', 'new-block']);
    expect(stepsOf(last)).toHaveLength(STEPS.length);
  });

  it('makes a new card of its own between steps, holding only it', () => {
    const edited = addNewBlock(content(), 0, { kind: 'new', at: 2 }, gimmick, IDS);
    expect(ids(stepsOf(edited))).toEqual(['s1', 's2', 'new-card', 's3', 's4', 'full']);
    expect(stepsOf(edited)[2]).toEqual({
      kind: 'card',
      id: 'new-card',
      timing: { type: 'none' },
      blocks: [{ ...gimmick, id: 'new-block' }],
    });
    const first = addNewBlock(content(), 0, { kind: 'new', at: 0 }, gimmick, IDS);
    expect(ids(stepsOf(first))[0]).toBe('new-card');
    const end = addNewBlock(content([]), 0, { kind: 'new', at: 0 }, gimmick, IDS);
    expect(ids(stepsOf(end))).toEqual(['new-card']);
  });

  it('is not taken by a full card nor by a party with the most steps', () => {
    expect(takesNewBlock(STEPS, { kind: 'card', stepId: 's4', index: 0 })).toBe(true);
    expect(takesNewBlock(STEPS, { kind: 'card', stepId: 'full', index: 0 })).toBe(false);
    expect(takesNewBlock(STEPS, { kind: 'card', stepId: 's3', index: 0 })).toBe(false);
    expect(takesNewBlock(STEPS, { kind: 'new', at: 0 })).toBe(true);
    const most = Array.from({ length: TACTIC_LIMITS.STEPS_PER_PARTY }, (_, n) => card(`m${n}`));
    expect(takesNewBlock(most, { kind: 'new', at: 0 })).toBe(false);
    const full = content(most);
    expect(addNewBlock(full, 0, { kind: 'new', at: 0 }, gimmick, IDS)).toBe(full);
    const fullCard = content();
    const kept = { kind: 'card', stepId: 'full', index: 0 } as const;
    expect(addNewBlock(fullCard, 0, kept, gimmick, IDS)).toBe(fullCard);
  });
});
