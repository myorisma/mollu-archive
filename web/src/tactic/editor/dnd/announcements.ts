import type { Block, CardStep, Step } from '../../../api';
import { timingText } from '../../format';
import type { TacticNames } from '../../names';
import { blockPlace, type Dragged, type DragPreview } from './drop';

// The words of dragging and of moving blocks between cards (plan step 9, 4.2; direction.md 5.8):
// cards by their timing and place, blocks by the names the read screen's parts use. Never an id.

/** What the drag handle's description says. */
export const DRAG_INSTRUCTIONS =
  'Space를 눌러 들고 위·아래 화살표로 옮깁니다. Space를 다시 눌러 놓고, Esc를 누르면 취소합니다.';

/** A card's or a divider's words: "6.5 카드", "시점 없는 카드", "2페이즈 구분선". */
export function stepWord(step: Step): string {
  if (step.kind === 'divider') return step.label ? `${step.label} 구분선` : '구분선';
  const shown = timingText(step.timing);
  return shown === null ? '시점 없는 카드' : `${shown} 카드`;
}

/** "카드를", "구분선을": the two words a step's words end in. */
function asObject(step: Step): string {
  return `${stepWord(step)}${step.kind === 'card' ? '를' : '을'}`;
}

function asTopic(step: Step): string {
  return `${stepWord(step)}${step.kind === 'card' ? '는' : '은'}`;
}

/** Whether a card's timing alone does not say which card it is. */
function needsPlace(steps: readonly Step[], card: CardStep): boolean {
  const shown = timingText(card.timing);
  if (shown === null) return true;
  return steps.some(
    (step) => step.kind === 'card' && step.id !== card.id && timingText(step.timing) === shown,
  );
}

/**
 * A card a block goes to: "Auto 카드", and with its place among the cards and dividers when the
 * timing does not tell it apart: "6.5 카드(3번째)", "시점 없는 카드(5번째)".
 */
export function cardCalled(steps: readonly Step[], stepId: string): string {
  const at = steps.findIndex((step) => step.id === stepId);
  const step = steps[at];
  if (step === undefined) return '카드';
  const place = step.kind === 'card' && needsPlace(steps, step) ? `(${at + 1}번째)` : '';
  return `${stepWord(step)}${place}`;
}

/** The same card inside brackets, after "앞 카드": "6.5", "6.5, 3번째", "시점 없음, 5번째". */
export function cardInBrackets(steps: readonly Step[], stepId: string): string {
  const at = steps.findIndex((step) => step.id === stepId);
  const step = steps[at];
  if (step?.kind !== 'card') return '';
  const shown = timingText(step.timing) ?? '시점 없음';
  return needsPlace(steps, step) ? `${shown}, ${at + 1}번째` : shown;
}

/** The drag handle's name: "6.5 카드 끌기, 1번째". The place keeps two names apart. */
export function handleName(step: Step, at: number): string {
  return `${stepWord(step)} 드래그, ${at + 1}번째`;
}

/** A block by the names the cards draw: "호시노 EX 스킬 블록". */
export function blockCalled(block: Block, names: TacticNames): string {
  switch (block.type) {
    case 'ex': {
      // An EX step tag's block by the tag's full name: "아리스(무장) EX 1충전 블록".
      const tag = names.exTag(block);
      const student = names.student(block.studentId).label;
      return tag ? `${student} EX ${tag.name} 블록` : `${student} EX 스킬 블록`;
    }
    case 'basic':
      return `${names.student(block.studentId).label} 기본 스킬 블록`;
    case 'copy':
      return `${names.student(block.studentId).label} 사본 블록`;
    case 'gimmick':
      return `${names.gimmick(block.gimmickId).name} 블록`;
    case 'custom':
      return `${block.label} 블록`;
  }
}

function blockOf(steps: readonly Step[], blockId: string): Block | null {
  const place = blockPlace(steps, blockId);
  const step = steps.find((each) => each.id === place?.stepId);
  return place !== null && step?.kind === 'card' ? (step.blocks[place.index] ?? null) : null;
}

export function pickedUpText(
  steps: readonly Step[],
  dragged: Dragged,
  names: TacticNames,
): string | undefined {
  if (dragged.kind === 'block') {
    const block = blockOf(steps, dragged.blockId);
    return block ? `${blockCalled(block, names)}을 들었습니다.` : undefined;
  }
  const at = steps.findIndex((step) => step.id === dragged.stepId);
  const step = steps[at];
  return step
    ? `${asObject(step)} 들었습니다. ${steps.length}장 가운데 ${at + 1}번째입니다.`
    : undefined;
}

/** While a step is carried over the others: its place now, counted from 0. */
export function movedOverText(to: number): string {
  return `${to + 1}번째로 옮겼습니다.`;
}

/** [steps] as they were before the drop: the preview says where the thing went. */
export function droppedText(
  steps: readonly Step[],
  preview: DragPreview,
  names: TacticNames,
): string | undefined {
  if (preview.kind === 'block') {
    const block = blockOf(steps, preview.blockId);
    if (!block) return undefined;
    const card = cardCalled(steps, preview.to.stepId);
    return `${blockCalled(block, names)}을 ${card}의 ${preview.to.index + 1}번째에 놓았습니다.`;
  }
  const step = steps.find((each) => each.id === preview.stepId);
  return step ? `${asObject(step)} ${preview.to + 1}번째에 놓았습니다.` : undefined;
}

export function canceledText(
  steps: readonly Step[],
  dragged: Dragged,
  names: TacticNames,
): string | undefined {
  if (dragged.kind === 'block') {
    const block = blockOf(steps, dragged.blockId);
    const place = blockPlace(steps, dragged.blockId);
    if (!block || !place) return undefined;
    const card = cardCalled(steps, place.stepId);
    return `드래그를 취소했습니다. ${blockCalled(block, names)}은 그대로 ${card}의 ${place.index + 1}번째입니다.`;
  }
  const at = steps.findIndex((step) => step.id === dragged.stepId);
  const step = steps[at];
  return step ? `드래그를 취소했습니다. ${asTopic(step)} 그대로 ${at + 1}번째입니다.` : undefined;
}
