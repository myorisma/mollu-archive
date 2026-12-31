import type { Block, CardStep, Target } from '../../api';
import { removeBlock, setSecondTarget, setTarget } from '../../tactic/editor/edit';
import { takesTwoTargets } from '../../tactic/editor/targets';
import type { TacticNames } from '../../tactic/names';
import type { BlockPress } from '../tactic/BlockPress';
import { PlusMark } from '../tactic/BlockTarget';
import { useEditor } from './EditorContext';
import { useStepsStatus } from './stepsStatus';

/** The data-focus keys of a block and its tools. */
export const blockFocus = (id: string) => `block-${id}`;
const deleteFocus = (id: string) => `block-delete-${id}`;
const addFocus = (id: string) => `target-add-${id}`;
const removeFocus = (id: string) => `target-remove-${id}`;

/** The editor hint under the chosen card's blocks (direction.md 29.6, AI wording). */
export const BLOCK_TOOLS_HINT = '끌어서 옮깁니다.';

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

/**
 * The block tools of the card being edited (direction.md 29.6, T1): each block's red × that
 * deletes the whole action, a skill block's "−" on its target that takes the target out (R1), or
 * its dashed "+" that opens the target picker when it has none (Fd). No arrows: a block is moved
 * by dragging (user, 2026-12-28), and the block button has no keys of its own (T8: the editor
 * keeps only 1–6, the undo keys and Esc). Tab goes block button → "−" or "+" → ×.
 *
 * Focus: a delete sends it to the next block, the one before after the card's last, else to the
 * card; a target removal sends it to the "−" of the target left, else to the "+". The deletes and
 * removals report through [useStepsStatus].
 *
 * An EX whose tag takes two students (spec 6.3 "Second target of an EX block") has a "−" on each
 * target, and with one student target a second "+" after it ([BlockPress.addSecondTarget]).
 */
export function useBlockTools({
  party,
  step,
  chosenBlock,
  onChooseBlock,
  onAddTarget,
  cardFocus,
}: {
  party: number;
  step: CardStep;
  chosenBlock: string | null;
  onChooseBlock: (blockId: string | null) => void;
  /** [second]: the EX's second "+". */
  onAddTarget: (blockId: string, opener: HTMLElement, second: boolean) => void;
  /** The card's own focus target, for a delete that leaves it empty. */
  cardFocus: string;
}) {
  const { edit, names, focusLater } = useEditor();
  const status = useStepsStatus();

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
      onPress: (event) => {
        onChooseBlock(chosen ? null : block.id);
        // A press of the mouse or a finger that lets the block go takes the focus off it too, so
        // its plate closes over the neighbour it covers (direction.md 56.1); a key keeps it.
        if (chosen && event.detail > 0) event.currentTarget.blur();
      },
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
          className="block-tool target-add is-second"
          aria-label={`${words} 두 번째 대상 고르기`}
          aria-haspopup="dialog"
          onClick={(event) => onAddTarget(block.id, event.currentTarget, true)}
        >
          <PlusMark />
        </button>
      ),
      tools: (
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
      ),
    };
  }

  return { pressOf };
}
