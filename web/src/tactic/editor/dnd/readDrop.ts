import { move } from '@dnd-kit/helpers';
import type { DragMoveEvent, DragOverEvent } from '@dnd-kit/react';
import { type Box, type Dragged, indexAtPoint, type NewBlockPlace, type Point } from './drop';

// The one place that reads the drag library's events (plan step 9, 4.1, note 2): what is dragged,
// where a step would go, and which card and index a dragged block is over. It gives drop.ts's
// values and knows nothing of the document.

/** The draggable id of a step: apart from the blocks', which are their document ids. */
export const stepDragId = (stepId: string) => `step:${stepId}`;

/** What each draggable carries; the block's [stepId] is the card it was picked up in. */
export type DragData = Dragged;

type Operation = DragOverEvent['operation'];

export function dragged(operation: { source: Operation['source'] }): Dragged | null {
  const data = operation.source?.data as DragData | undefined;
  return data?.kind === 'step' || data?.kind === 'block' ? data : null;
}

/**
 * The index the dragged step takes when it comes over another one, with the steps drawn in [order]
 * (their ids). Null when nothing changes.
 */
export function stepTarget(event: DragOverEvent, order: readonly string[]): number | null {
  const { source, target } = event.operation;
  if (!source || !target || source.id === target.id) return null;
  const ids = order.map(stepDragId);
  // Only the two ids are handed to move(): it would take the sortable's index over the place in
  // [order], and that index is the one last drawn, which a fast pointer runs ahead of.
  const bare = { operation: { source: { id: source.id }, target: { id: target.id } } };
  const moved = move(ids, bare as unknown as DragOverEvent);
  const to = moved.indexOf(String(source.id));
  return to < 0 || to === ids.indexOf(String(source.id)) ? null : to;
}

/** The index in [order] of the step the pointer or the keys are over: the announcement's. */
export function overIndex(
  operation: { source: Operation['source']; target: Operation['target'] },
  order: readonly string[],
): number | null {
  const { source, target } = operation;
  if (!source || !target || source.id === target.id) return null;
  const at = order.map(stepDragId).indexOf(String(target.id));
  return at < 0 ? null : at;
}

/** Whether the keys carry what this operation drags. */
export function byKeys(operation: { activatorEvent: Event | null }): boolean {
  return operation.activatorEvent?.type === 'keydown';
}

/**
 * The index the pointer gives the dragged step among the others of [list]: after every one whose
 * middle is above [point]. The pointer's cards are read from the screen rather than from the
 * library's targets, which it measures before React has redrawn: a fast pointer ran ahead of them
 * and the card went the wrong way. Moving a card past a middle never moves that middle back.
 */
export function stepAt(list: HTMLElement, point: Point): number {
  const others = list.querySelectorAll(
    ':scope > li:not([data-dnd-placeholder]):not([data-dnd-dragging]):not(.step-new-slot)',
  );
  return Array.from(others, (item) => item.getBoundingClientRect()).filter(
    (box) => (box.top + box.bottom) / 2 < point.y,
  ).length;
}

/** Where the pointer of a move is, in the window. */
export function movePoint(event: DragMoveEvent): Point {
  return event.to ?? event.operation.position.current;
}

/** The size of what was picked up, for the empty place drawn where it would land. */
export function sourceSize(operation: { source: Operation['source'] }): {
  width: number;
  height: number;
} {
  const box = operation.source?.element?.getBoundingClientRect();
  return { width: box?.width ?? 0, height: box?.height ?? 0 };
}

const contains = (box: Box, point: Point) =>
  point.x >= box.left && point.x <= box.right && point.y >= box.top && point.y <= box.bottom;

/**
 * The card of [list] under [point] and the index among its other blocks, read from the screen:
 * a card is marked data-drop-card, and its blocks are measured but for the dragged one
 * (data-drag-source). 'keep' over the empty place already drawn, which moving it would only make
 * jump; null over no card.
 */
export function blockAt(
  list: HTMLElement,
  point: Point,
): { stepId: string; index: number } | 'keep' | null {
  const hit = list.ownerDocument.elementFromPoint?.(point.x, point.y);
  const card = hit?.closest<HTMLElement>('[data-drop-card]');
  const stepId = card?.dataset.dropCard;
  if (!card || !stepId || !list.contains(card)) return null;
  const slot = card.querySelector('.block-slot');
  if (slot && contains(slot.getBoundingClientRect(), point)) return 'keep';
  const blocks = card.querySelectorAll(
    '.block-list > li.block:not([data-drag-source]):not([data-dnd-placeholder])',
  );
  const boxes = Array.from(blocks, (block) => block.getBoundingClientRect());
  return { stepId, index: indexAtPoint(boxes, point) };
}

/** How near a card's top or bottom edge a palette block makes a new card there instead. */
const CARD_EDGE = 12;

/**
 * Where a palette block over [point] would land among the steps of [list]: in the card under it,
 * at the index blockAt gives; else (near a card's edge, between steps, on a divider or the new
 * card's empty place) alone in a new card at stepAt's index. Null off the list, or where something
 * drawn over it (the steps' header) is hit.
 */
export function newBlockAt(list: HTMLElement, point: Point): NewBlockPlace | 'keep' | null {
  const hit = list.ownerDocument.elementFromPoint?.(point.x, point.y);
  if (!hit || !list.contains(hit)) return null;
  const card = hit?.closest<HTMLElement>('[data-drop-card]');
  const box = card?.getBoundingClientRect();
  if (box && point.y > box.top + CARD_EDGE && point.y < box.bottom - CARD_EDGE) {
    const over = blockAt(list, point);
    if (over !== null) return over === 'keep' ? over : { kind: 'card', ...over };
  }
  return { kind: 'new', at: stepAt(list, point) };
}
