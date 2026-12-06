import type { KeyboardEvent } from 'react';
import type { Block, CardStep, Step, Target } from '../../api';
import { cardCalled, cardInBrackets } from '../../tactic/editor/dnd/announcements';
import {
  type BlockPlace,
  blockNeighbour,
  moveBlock,
  removeBlock,
  setTarget,
} from '../../tactic/editor/edit';
import { TACTIC_LIMITS } from '../../tactic/limits';
import type { TacticNames } from '../../tactic/names';
import type { BlockPress } from '../tactic/BlockPress';
import { useEditor } from './EditorContext';
import { useStepsStatus } from './stepsStatus';

/** The data-focus keys of a block and its tools. */
export const blockFocus = (id: string) => `block-${id}`;
const deleteFocus = (id: string) => `block-delete-${id}`;
const addFocus = (id: string) => `target-add-${id}`;
const moveFocus = (id: string, by: -1 | 1) => `block-${by < 0 ? 'earlier' : 'later'}-${id}`;
/** The id of the words that say why ‹ or › of a block is off over a full card (fullMoveNotes). */
const fullNoteId = (id: string, by: -1 | 1) => `${moveFocus(id, by)}-full`;

/** The editor hint under the chosen card's blocks (direction.md 29.6, AI wording). */
export const BLOCK_TOOLS_HINT = '끌어서 옮기거나, 고른 블록의 ‹ › 또는 Alt+←/→로 옮깁니다.';

/**
 * What a block is called in the tools and the announcements: "EX 시로코", "사본 시로코*테러",
 * "그로기", and an EX step tag's with the tag's full name: "EX 1충전 아리스(무장)". A skill block's
 * stored variant is not in it (direction.md 4.2 "스킬 이름(변형)").
 */
export function blockWords(block: Block, names: TacticNames): string {
  switch (block.type) {
    case 'ex': {
      const tag = names.exTag(block);
      const student = names.student(block.studentId).label;
      return tag ? `EX ${tag.name} ${student}` : `EX ${student}`;
    }
    case 'basic':
      return `기본 스킬 ${names.student(block.studentId).label}`;
    case 'copy':
      return `사본 ${names.student(block.studentId).label}`;
    case 'gimmick':
      return names.gimmick(block.gimmickId).name;
    case 'custom':
      return block.label;
  }
}

/** A target in a tool's name: "아루", "보스", "왼쪽 컨트롤러", what was written in. */
function targetName(target: Target, names: TacticNames): string {
  switch (target.kind) {
    case 'student':
      return names.student(target.studentId).label;
    case 'boss':
      return '보스';
    case 'gimmick':
      return names.gimmick(target.gimmickId).name;
    case 'custom':
      return target.label;
  }
}

/** A move of the chosen block one place, as ‹ › and Alt+←/→ do it. */
export type BlockMove = ReturnType<typeof blockNeighbour>;

/**
 * The block tools of the card being edited (direction.md 29.6, T1): each block's red × that
 * deletes the whole action, a skill block's "−" on its target that takes the target out (R1), or
 * its dashed "+" that opens the target picker when it has none (Fd), and on the chosen block ‹ ›
 * that move it as 5.8's 앞으로 and 뒤로 did (across a card's end into the next card, the 30-block
 * limit, off at the party's ends). On the block button Alt+←/→ moves it and Delete or Backspace
 * deletes it. Tab goes block button → "−" or "+" → × → ‹ ›.
 *
 * Focus: a ‹ › press keeps the focus on the pressed arrow, which moves with the block (to the block
 * button when that arrow is then off); Alt+←/→ keeps it on the block button; a delete sends it to
 * the next block, the one before after the card's last, else to the card; a target removal sends
 * it to the "+". The deletes and removals report through [useStepsStatus].
 */
export function useBlockTools({
  party,
  step,
  steps,
  chosenBlock,
  onChooseBlock,
  onCrossed,
  onAddTarget,
  cardFocus,
}: {
  party: number;
  step: CardStep;
  steps: readonly Step[];
  chosenBlock: string | null;
  onChooseBlock: (blockId: string | null) => void;
  onCrossed: (stepId: string) => void;
  onAddTarget: (blockId: string) => void;
  /** The card's own focus target, for a delete that leaves it empty. */
  cardFocus: string;
}) {
  const { content, edit, names, announce, focusLater } = useEditor();
  const status = useStepsStatus();

  function placeOf(blockId: string): BlockPlace {
    return { stepId: step.id, index: step.blocks.findIndex((block) => block.id === blockId) };
  }

  function remove(block: Block) {
    const at = step.blocks.findIndex((each) => each.id === block.id);
    const next = step.blocks[at + 1] ?? step.blocks[at - 1];
    edit((now) => removeBlock(now, party, step.id, block.id));
    if (block.id === chosenBlock) onChooseBlock(null);
    status('블록을 삭제했습니다.');
    focusLater(next ? blockFocus(next.id) : cardFocus);
  }

  function removeTarget(block: Block) {
    edit((now) => setTarget(now, party, step.id, block.id, null));
    status('대상을 뺐습니다.');
    focusLater(addFocus(block.id));
  }

  function move(block: Block, by: -1 | 1, focus: 'button' | 'arrow') {
    const from = placeOf(block.id);
    const next = blockNeighbour(steps, from, by);
    if (next === null || next.full) return;
    const { to } = next;
    edit((now) => moveBlock(now, party, from, to));
    if (next.crossed) {
      const end = by < 0 ? '끝으로' : '처음으로';
      announce(`${cardCalled(steps, to.stepId)}의 ${end} 옮겼습니다.`);
      onCrossed(to.stepId);
      showCard(to.stepId);
    } else {
      announce(`${to.index + 1}번째로 옮겼습니다.`);
    }
    let key = blockFocus(block.id);
    if (focus === 'arrow') {
      const after = moveBlock(content, party, from, to).document.parties[party]?.steps ?? [];
      const again = blockNeighbour(after, to, by);
      if (again !== null && !again.full) key = moveFocus(block.id, by);
    }
    focusLater(key);
  }

  function onKeyDown(block: Block, event: KeyboardEvent<HTMLButtonElement>) {
    if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        move(block, event.key === 'ArrowLeft' ? -1 : 1, 'button');
      }
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      remove(block);
    }
  }

  function arrow(block: Block, by: -1 | 1) {
    const next = blockNeighbour(steps, placeOf(block.id), by);
    const off = next === null || next.full;
    const noteId = `${moveFocus(block.id, by)}-note`;
    const note =
      next?.crossed && !next.full
        ? `${by < 0 ? '앞' : '다음'} 카드(${cardInBrackets(steps, next.to.stepId)})의 ${by < 0 ? '끝' : '처음'}으로 갑니다.`
        : null;
    const described = next?.full ? fullNoteId(block.id, by) : note === null ? undefined : noteId;
    return (
      <>
        <button
          type="button"
          className={`block-tool block-move ${by < 0 ? 'is-earlier' : 'is-later'}`}
          data-focus={moveFocus(block.id, by)}
          aria-label={by < 0 ? '앞으로' : '뒤로'}
          aria-disabled={off || undefined}
          aria-describedby={described}
          onClick={() => {
            if (!off) move(block, by, 'arrow');
          }}
        >
          <Chevron by={by} />
        </button>
        {note !== null && (
          <span id={noteId} className="visually-hidden">
            {note}
          </span>
        )}
      </>
    );
  }

  /** The [BlockPress] of a block of this card, with its tools. */
  function pressOf(block: Block): BlockPress {
    const words = blockWords(block, names);
    const chosen = block.id === chosenBlock;
    const skill = block.type === 'ex' || block.type === 'basic' || block.type === 'copy';
    const target = skill ? (block.target ?? null) : null;
    return {
      pressed: chosen,
      onPress: () => onChooseBlock(chosen ? null : block.id),
      focusKey: blockFocus(block.id),
      onKeyDown: (event) => onKeyDown(block, event),
      removeTarget: target && (
        <button
          type="button"
          className="block-tool target-remove"
          aria-label={`${words} 대상 ${targetName(target, names)} 빼기`}
          onClick={() => removeTarget(block)}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M2 5h6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      ),
      addTarget: skill && target === null && (
        <button
          type="button"
          className="block-tool target-add"
          data-focus={addFocus(block.id)}
          aria-label={`${words} 대상 고르기`}
          aria-haspopup="dialog"
          onClick={() => onAddTarget(block.id)}
        >
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path
              d="M6 1.5v9M1.5 6h9"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        </button>
      ),
      tools: (
        <>
          <button
            type="button"
            className="block-tool block-delete"
            data-focus={deleteFocus(block.id)}
            aria-label={`${words} 블록 삭제`}
            onClick={() => remove(block)}
          >
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <path
                d="M2.5 2.5l7 7M9.5 2.5l-7 7"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </button>
          {chosen && arrow(block, -1)}
          {chosen && arrow(block, 1)}
        </>
      ),
    };
  }

  return { pressOf };
}

/**
 * Why ‹ or › of the chosen block is off over a full card, in words under the card's hint
 * (direction.md 5.8 "카드를 넘는 앞으로·뒤로"), each the description of its arrow.
 */
export function FullMoveNotes({
  steps,
  stepId,
  block,
  index,
}: {
  steps: readonly Step[];
  stepId: string;
  block: Block;
  index: number;
}) {
  return ([-1, 1] as const).map((by) => {
    const next = blockNeighbour(steps, { stepId, index }, by);
    if (!next?.full) return null;
    return (
      <p key={by} id={fullNoteId(block.id, by)} className="choice-why">
        {`${cardCalled(steps, next.to.stepId)}에 블록이 ${TACTIC_LIMITS.BLOCKS_PER_CARD}개라 옮길 수 없습니다.`}
      </p>
    );
  });
}

/** ‹ or ›, a 12px line chevron. */
function Chevron({ by }: { by: -1 | 1 }) {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path
        d={by < 0 ? 'M7.5 2.5 4 6l3.5 3.5' : 'M4.5 2.5 8 6 4.5 9.5'}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Brings the top of a card into view after the next drawing, when it is not on the screen. */
function showCard(stepId: string) {
  requestAnimationFrame(() => {
    const card = document.getElementById(`card-${stepId}`);
    if (!card) return;
    const { top } = card.getBoundingClientRect();
    const margin = Number.parseFloat(getComputedStyle(card).scrollMarginTop) || 0;
    if (top < margin || top > window.innerHeight - 48) card.scrollIntoView?.({ block: 'start' });
  });
}
