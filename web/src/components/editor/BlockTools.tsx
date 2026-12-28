import type { Block, CardStep, Step, Target } from '../../api';
import { cardCalled, cardInBrackets } from '../../tactic/editor/dnd/announcements';
import {
  type BlockPlace,
  blockNeighbour,
  moveBlock,
  removeBlock,
  setSecondTarget,
  setTarget,
} from '../../tactic/editor/edit';
import { takesTwoTargets } from '../../tactic/editor/targets';
import { TACTIC_LIMITS } from '../../tactic/limits';
import type { TacticNames } from '../../tactic/names';
import type { BlockPress } from '../tactic/BlockPress';
import { PlusMark } from '../tactic/BlockTarget';
import { useEditor } from './EditorContext';
import { revealStep } from './revealStep';
import { useStepsStatus } from './stepsStatus';

/** The data-focus keys of a block and its tools. */
export const blockFocus = (id: string) => `block-${id}`;
const deleteFocus = (id: string) => `block-delete-${id}`;
const addFocus = (id: string) => `target-add-${id}`;
const removeFocus = (id: string) => `target-remove-${id}`;
const moveFocus = (id: string, by: -1 | 1) => `block-${by < 0 ? 'earlier' : 'later'}-${id}`;
/** The id of the words that say why ‹ or › of a block is off over a full card (fullMoveNotes). */
const fullNoteId = (id: string, by: -1 | 1) => `${moveFocus(id, by)}-full`;

/** The editor hint under the chosen card's blocks (direction.md 29.6, AI wording). */
export const BLOCK_TOOLS_HINT = '끌어서 옮기거나, 고른 블록의 ‹ ›로 옮깁니다.';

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

/** A move of the chosen block one place, as ‹ › do it. */
export type BlockMove = ReturnType<typeof blockNeighbour>;

/**
 * The block tools of the card being edited (direction.md 29.6, T1): each block's red × that
 * deletes the whole action, a skill block's "−" on its target that takes the target out (R1), or
 * its dashed "+" that opens the target picker when it has none (Fd), and on the chosen block ‹ ›
 * that move it as 5.8's 앞으로 and 뒤로 did (across a card's end into the next card, the 30-block
 * limit, off at the party's ends). The block button has no keys of its own (T8: the editor keeps
 * only 1–6, the undo keys and Esc). Tab goes block button → "−" or "+" → × → ‹ ›.
 *
 * Focus: a ‹ › press keeps the focus on the pressed arrow, which moves with the block (to the block
 * button when that arrow is then off); a delete sends it to the next block, the one before after
 * the card's last, else to the card; a target removal sends it to the "−" of the target left, else
 * to the "+". The deletes and removals report through [useStepsStatus].
 *
 * An EX whose tag takes two students (spec 6.3 "Second target of an EX block") has a "−" on each
 * target, and with one student target a second "+" after it ([BlockPress.addSecondTarget]).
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
  /** [second]: the EX's second "+". */
  onAddTarget: (blockId: string, opener: HTMLElement, second: boolean) => void;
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

  /**
   * Takes a target out; the first's place takes the second (edit.ts setTarget). The second's "−"
   * hands the focus to the first's before it goes: once the pressed one is gone, nothing inside the
   * block has the focus, and the first's "−" is hidden then (direction.md 29.6), so it could not
   * take it after the render.
   */
  function removeTarget(block: Block, second: boolean, pressed: HTMLElement) {
    if (second) {
      pressed
        .closest('.block')
        ?.querySelector<HTMLElement>(`[data-focus="${removeFocus(block.id)}"]`)
        ?.focus();
    }
    const left = second || (block.type === 'ex' && block.secondTarget != null);
    edit((now) =>
      second
        ? setSecondTarget(now, party, step.id, block.id, null)
        : setTarget(now, party, step.id, block.id, null),
    );
    status('대상을 뺐습니다.');
    focusLater(left ? removeFocus(block.id) : addFocus(block.id));
  }

  function minus(block: Block, words: string, target: Target, second: boolean) {
    return (
      <button
        type="button"
        className="block-tool target-remove"
        data-focus={second ? undefined : removeFocus(block.id)}
        aria-label={`${words} 대상 ${targetName(target, names)} 빼기`}
        onClick={(event) => removeTarget(block, second, event.currentTarget)}
      >
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M2 5h6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </button>
    );
  }

  function move(block: Block, by: -1 | 1) {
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
    const after = moveBlock(content, party, from, to).document.parties[party]?.steps ?? [];
    const again = blockNeighbour(after, to, by);
    focusLater(again !== null && !again.full ? moveFocus(block.id, by) : blockFocus(block.id));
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
            if (!off) move(block, by);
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
    // A gimmick with the student target flag takes one too (퇴각, direction.md 56.2).
    const targetable =
      skill || (block.type === 'gimmick' && names.gimmick(block.gimmickId).studentTarget);
    const target = block.type === 'custom' ? null : (block.target ?? null);
    const second = block.type === 'ex' ? (block.secondTarget ?? null) : null;
    // A boss or written-in first target saved before gets no second place (spec 6.3).
    const secondPlace =
      second === null && target?.kind === 'student' && takesTwoTargets(block, names);
    return {
      pressed: chosen,
      onPress: () => onChooseBlock(chosen ? null : block.id),
      focusKey: blockFocus(block.id),
      removeTarget: target && minus(block, words, target, false),
      removeSecondTarget: second && minus(block, words, second, true),
      addTarget: targetable && target === null && (
        <button
          type="button"
          className="block-tool target-add"
          data-focus={addFocus(block.id)}
          aria-label={`${words} 대상 고르기`}
          aria-haspopup="dialog"
          onClick={(event) => onAddTarget(block.id, event.currentTarget, false)}
        >
          <PlusMark />
        </button>
      ),
      addSecondTarget: secondPlace && (
        <button
          type="button"
          className="block-tool target-add"
          aria-label={`${words} 두 번째 대상 고르기`}
          aria-haspopup="dialog"
          onClick={(event) => onAddTarget(block.id, event.currentTarget, true)}
        >
          <PlusMark />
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
    // In the steps box's own scroll when it has one (direction.md 29.8).
    if (card) revealStep(card);
  });
}
