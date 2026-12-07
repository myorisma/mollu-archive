import type { CardStep, Step, TacticContent } from '../../../api';
import { TACTIC_LIMITS } from '../../limits';
import {
  addBlock,
  addCardAt,
  type BlockPlace,
  moveBlock,
  moveStep,
  type NewBlock,
  newId,
} from '../edit';

// What a drag means for the document (plan step 9, 4.1). Pure functions that know nothing of the
// drag library: readDrop.ts reads its events into these values. While something is dragged the
// screen draws the document with a [DragPreview] over it; the document changes once, at the drop.

/** What is in the hand. */
export type Dragged =
  | { kind: 'step'; stepId: string }
  | { kind: 'block'; stepId: string; blockId: string };

/** Where it would land now. A step's [to] is its index in the party's order. */
export type DragPreview =
  | { kind: 'step'; stepId: string; to: number }
  | { kind: 'block'; blockId: string; to: BlockPlace };

/** One of edit.ts's moves. */
export type DropMove =
  | { kind: 'step'; from: number; to: number }
  | { kind: 'block'; from: BlockPlace; to: BlockPlace };

/** A rectangle and a point in the window, as the screen measures them. */
export type Box = { left: number; right: number; top: number; bottom: number };
export type Point = { x: number; y: number };

/** The card and the index of the block [blockId], or null when no card holds it. */
export function blockPlace(steps: readonly Step[], blockId: string): BlockPlace | null {
  for (const step of steps) {
    if (step.kind !== 'card') continue;
    const index = step.blocks.findIndex((block) => block.id === blockId);
    if (index >= 0) return { stepId: step.id, index };
  }
  return null;
}

/** The preview of a thing just picked up: where it is. */
export function startPreview(steps: readonly Step[], dragged: Dragged): DragPreview | null {
  if (dragged.kind === 'step') {
    const to = steps.findIndex((step) => step.id === dragged.stepId);
    return to < 0 ? null : { kind: 'step', stepId: dragged.stepId, to };
  }
  const to = blockPlace(steps, dragged.blockId);
  return to === null ? null : { kind: 'block', blockId: dragged.blockId, to };
}

/** The steps in the order the screen draws them during a drag: a dragged step at its new place. */
export function previewSteps(steps: readonly Step[], preview: DragPreview | null): readonly Step[] {
  if (preview?.kind !== 'step') return steps;
  const from = steps.findIndex((step) => step.id === preview.stepId);
  if (from < 0 || from === preview.to || preview.to < 0 || preview.to >= steps.length) return steps;
  const order = [...steps];
  const [step] = order.splice(from, 1);
  order.splice(preview.to, 0, step);
  return order;
}

/** The move a drop makes, or null when it leaves the thing where it is or cannot be made. */
export function dropMove(steps: readonly Step[], preview: DragPreview): DropMove | null {
  if (preview.kind === 'step') {
    const from = steps.findIndex((step) => step.id === preview.stepId);
    if (from < 0 || from === preview.to || preview.to < 0 || preview.to >= steps.length)
      return null;
    return { kind: 'step', from, to: preview.to };
  }
  const from = blockPlace(steps, preview.blockId);
  if (from === null) return null;
  const { to } = preview;
  if (from.stepId === to.stepId && from.index === to.index) return null;
  return { kind: 'block', from, to };
}

export function applyMove(content: TacticContent, party: number, move: DropMove): TacticContent {
  return move.kind === 'step'
    ? moveStep(content, party, move.from, move.to)
    : moveBlock(content, party, move.from, move.to);
}

/**
 * The index a point gives among [blocks], the boxes of a card's other blocks in their order, laid
 * out in lines: before the first block whose line is below the point, or whose middle is right of
 * the point on the point's line; else at the end.
 */
export function indexAtPoint(blocks: readonly Box[], point: Point): number {
  const at = blocks.findIndex(
    (box) => point.y < box.top || (point.y <= box.bottom && point.x < (box.left + box.right) / 2),
  );
  return at < 0 ? blocks.length : at;
}

/**
 * The preview of a dragged block over the card [over] at [index] (counted without the block
 * itself). A full card takes no block, and the block stays where it was (spec 6.5, 30 blocks).
 */
export function blockOver(
  steps: readonly Step[],
  blockId: string,
  over: { stepId: string; index: number },
): DragPreview | null {
  const from = blockPlace(steps, blockId);
  const card = steps.find(
    (step): step is CardStep => step.kind === 'card' && step.id === over.stepId,
  );
  if (from === null || card === undefined) return null;
  const full = card.id !== from.stepId && card.blocks.length >= TACTIC_LIMITS.BLOCKS_PER_CARD;
  return { kind: 'block', blockId, to: full ? from : { stepId: card.id, index: over.index } };
}

/** Whether two previews put the thing at the same place. */
export function samePreview(a: DragPreview | null, b: DragPreview | null): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind === 'step') return b.kind === 'step' && a.stepId === b.stepId && a.to === b.to;
  return (
    b.kind === 'block' &&
    a.blockId === b.blockId &&
    a.to.stepId === b.to.stepId &&
    a.to.index === b.to.index
  );
}

/**
 * Where a card draws the empty place of a dragged block that is to land elsewhere than it is: the
 * number of the card's blocks before it, the dragged block counted while it is still drawn there
 * (hidden). Null when this card draws none.
 */
export function slotAt(
  steps: readonly Step[],
  preview: DragPreview | null,
  stepId: string,
): number | null {
  if (preview?.kind !== 'block' || preview.to.stepId !== stepId) return null;
  const from = blockPlace(steps, preview.blockId);
  if (from === null || dropMove(steps, preview) === null) return null;
  const { index } = preview.to;
  return from.stepId === stepId && index >= from.index ? index + 1 : index;
}

/**
 * Where a block from the palette lands: in the card [stepId] before its block [index], or alone in
 * a new card at [at] in the party's order. A palette chip's drop gives one, and so will the empty
 * place at the steps' end.
 */
export type NewBlockPlace =
  | { kind: 'card'; stepId: string; index: number }
  | { kind: 'new'; at: number };

/** Whether [place] takes a new block: a full card does not, nor a party with the most steps. */
export function takesNewBlock(steps: readonly Step[], place: NewBlockPlace): boolean {
  if (place.kind === 'new') return steps.length < TACTIC_LIMITS.STEPS_PER_PARTY;
  const card = steps.find((step) => step.id === place.stepId);
  return card?.kind === 'card' && card.blocks.length < TACTIC_LIMITS.BLOCKS_PER_CARD;
}

/** Puts the palette's [block] at [place]; [ids] are the new block's and the new card's. */
export function addNewBlock(
  content: TacticContent,
  party: number,
  place: NewBlockPlace,
  block: NewBlock,
  ids: { block: string; card: string } = { block: newId(), card: newId() },
): TacticContent {
  if (place.kind === 'card') {
    return addBlock(content, party, place.stepId, block, ids.block, place.index);
  }
  const withCard = addCardAt(content, party, place.at, ids.card);
  return withCard === content ? content : addBlock(withCard, party, ids.card, block, ids.block);
}
