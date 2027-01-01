import { DragDropProvider } from '@dnd-kit/react';
import { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CardStep, DividerStep, Party, Step } from '../../api';
import { copyWithoutCopier } from '../../tactic/copy';
import { cardCalled, droppedText, handleName } from '../../tactic/editor/dnd/announcements';
import {
  addNewBlock,
  applyMove,
  blockPlace,
  type Dragged,
  type DropMove,
  dropMove,
  type NewBlockPlace,
  previewSteps,
  slotAt,
  takesNewBlock,
} from '../../tactic/editor/dnd/drop';
import {
  addCard,
  addDivider,
  moveStep,
  removeStep,
  setCustomLabel,
  setDividerLabel,
  setMemo,
  setSecondTarget,
  setTarget,
  setTiming,
} from '../../tactic/editor/edit';
import { takesTwoTargets } from '../../tactic/editor/targets';
import { timingText } from '../../tactic/format';
import { TACTIC_LIMITS } from '../../tactic/limits';
import type { TacticNames } from '../../tactic/names';
import { objectOf } from '../../tactic/particles';
import { useGameButton } from '../GameButton';
import { UndoIcon } from '../GameIcons';
import { IgTextArea } from '../IgField';
import { BlockList } from '../tactic/BlockList';
import { StepList } from '../tactic/StepList';
import { type CardDrag, cardItem, TacticCard, TimingButton } from '../tactic/TacticCard';
import { BLOCK_TOOLS_HINT, blockWords, useBlockTools } from './BlockTools';
import { CopyWarning } from './CopyWarning';
import { errorsAt, FieldErrors, focusPressed, useEditor } from './EditorContext';
import { ClearTimeDivider, StartHpDivider } from './FixedDivider';
import { PictureField } from './PictureField';
import { ClosedCardPicture } from './PicturesContext';
import {
  BlockDragCopy,
  DraggableBlock,
  type PaletteItem,
  usePaletteDrop,
  useStepDrag,
  useStepsDrag,
} from './stepsDrag';
import { TargetPicker, TwoTargetPicker } from './TargetPicker';
import { TextDialog } from './TextDialog';
import { TimingInput } from './TimingInput';

/** The data-focus keys of the steps list. */
export const stepFocus = (id: string) => `step-${id}`;
/** The open card's timing value field ("수정할 곳" for a cost over the cap). */
export const timingFocus = (id: string) => `timing-${id}`;
const handleFocus = (id: string) => `drag-${id}`;
const ADD_CARD = 'add-card';

/**
 * The memo while focused (32.8). Where the browser lacks field-sizing, the stacked memo's height:
 * its text and its border, capped at 4 lines by the :focus rule's max-height (where that rule does
 * not apply, the side layout, no height is set). Then its scroll: on input, a caret at the end shows
 * the end, as WebKit does not scroll to a caret moved by a paste (QA on PR 156); otherwise, and on
 * focus (a click or Tab must not jump to the end left by the last edit), the scroll stays, which the
 * fallback's height: auto would drop.
 */
function growMemo(field: HTMLTextAreaElement, followEnd: boolean) {
  const top = field.scrollTop;
  if (
    !(typeof CSS !== 'undefined' && CSS.supports?.('field-sizing', 'content')) &&
    getComputedStyle(field).maxHeight.endsWith('px')
  ) {
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight + field.offsetHeight - field.clientHeight}px`;
  }
  field.scrollTop =
    followEnd && field.selectionEnd === field.value.length ? field.scrollHeight : top;
}

/** A card's words: "03:30.000 카드", "시점 없는 카드". */
export function cardWords(step: CardStep): string {
  const shown = timingText(step.timing);
  return shown === null ? '시점 없는 카드' : `${shown} 카드`;
}

/** [second]: opened from an EX's second "+" (spec 6.3 "Second target of an EX block"). */
type Tool = { kind: 'target'; blockId: string; second: boolean } | { kind: 'label' } | null;

/**
 * A party's cards and dividers (direction.md 5.8 "카드", option A): the cards that are not chosen
 * look as on the read screen, and the one chosen card opens below its blocks with the timing, the
 * chosen block's tools, the memo and the card's tools. A divider opens the same way. A removal sends
 * the focus to the next step (or the one before, or "+ 카드 더하기") and says what it did in one
 * polite line (plan 6).
 *
 * Cards and dividers are dragged by their handles, the chosen card's blocks by themselves (step 9,
 * 4.1); the keys move a card or a divider by its handle. A palette chip is dropped into a card or
 * between steps as a new card (T13). While something is carried the list draws where it would land
 * and the document stays as it is; the drop makes one change.
 */
export function StepsEditor({
  party,
  chosen,
  onChoose,
  chosenBlock,
  onChooseBlock,
}: {
  party: number;
  chosen: string | null;
  onChoose: (stepId: string | null) => void;
  chosenBlock: string | null;
  onChooseBlock: (blockId: string | null) => void;
}) {
  const {
    content,
    edit,
    startDrag,
    finishDrag,
    names,
    errors,
    announce,
    focusLater,
    status,
    showStatus,
    history,
    paletteDrops,
  } = useEditor();
  const thisParty = content.document.parties[party];
  const steps = thisParty?.steps ?? NO_STEPS;
  const hintId = useId();
  const titleId = useId();
  const full = steps.length >= TACTIC_LIMITS.STEPS_PER_PARTY;
  const adderLook = useGameButton('sub', { className: 'is-compact' });
  const list = useRef<HTMLOListElement>(null);
  /** The block just dropped, which settles in. */
  const [settled, setSettled] = useState<string | null>(null);
  // Whether anything is being dragged in these steps.
  const [carrying, setCarrying] = useState(false);
  /**
   * The step just deleted (Q16): "되돌리기" shows in the status line while the content is still the
   * one the delete left, so it always undoes that delete, one step, as Ctrl+Z does.
   */
  const [deleted, setDeleted] = useState<{
    stepId: string;
    left: typeof content;
    text: string;
  } | null>(null);
  // Another status line (a key's error, say) replaces it too.
  const canTakeBack = deleted !== null && deleted.left === content && status?.text === deleted.text;
  // "되돌리기" gone under the focus (Ctrl+Z, a digit, any next action): the focus goes to the step
  // it brought back, else to the end slot's "+ 카드", so it stays in the box and its keys go on working.
  // Chromium blurs a focused button as it is removed, with no next element: that blur keeps the
  // flag. A mouse click in WebKit leaves the focus on the page too, but never on 되돌리기, so the
  // focus counts as lost only when it was on it.
  const undoFocused = useRef(false);
  const undoShown = useRef(false);
  useEffect(() => {
    const wasShown = undoShown.current;
    undoShown.current = canTakeBack;
    if (canTakeBack || !wasShown || deleted === null) return;
    const lost =
      undoFocused.current &&
      (document.activeElement === null || document.activeElement === document.body);
    undoFocused.current = false;
    if (!lost) return;
    focusLater(
      steps.some((step) => step.id === deleted.stepId) ? stepFocus(deleted.stepId) : ADD_CARD,
    );
  }, [canTakeBack, deleted, steps, focusLater]);

  const { view, handlers, plugins } = useStepsDrag({
    steps,
    names,
    list,
    onStart: () => {
      setSettled(null);
      setCarrying(true);
      startDrag();
    },
    onEnd: dropped,
  });

  function dropped(move: DropMove | null, thing: Dragged | null, keys: boolean) {
    setCarrying(false);
    finishDrag(move && ((now) => applyMove(now, party, move)));
    // A card moved in the list loses the focus in the browser: back to its handle.
    if (keys && thing?.kind === 'step') focusLater(handleFocus(thing.stepId));
    if (move?.kind !== 'block' || thing?.kind !== 'block') return;
    const { blockId } = thing;
    // The block's new card is the chosen one, and the block stays the chosen block if it was.
    onChoose(move.to.stepId);
    if (blockId !== chosenBlock) onChooseBlock(null);
    setSettled(blockId);
  }

  const area = useRef<HTMLDivElement>(null);
  const fresh = usePaletteDrop({
    drops: paletteDrops,
    party,
    steps,
    area,
    list,
    onStart: () => {
      setSettled(null);
      setCarrying(true);
      startDrag();
    },
    onEnd: droppedNew,
  });

  /**
   * A palette chip's drop: its block where it was dropped, in the card it goes to, chosen. A drop
   * on a place that takes no block ([refused]) says why.
   */
  function droppedNew(
    place: NewBlockPlace | null,
    item: PaletteItem | null,
    refused: NewBlockPlace | null,
  ) {
    setCarrying(false);
    const why = place ?? refused;
    if (place === null || item === null || !takesNewBlock(steps, place)) {
      finishDrag(null);
      if (why && item) announce(`${item.words} 블록을 추가하지 못했습니다. ${fullText(why)}`);
      return;
    }
    const ids = { block: crypto.randomUUID(), card: crypto.randomUUID() };
    finishDrag(
      (now) => addNewBlock(now, party, place, item.block, ids),
      place.kind === 'new' ? { label: `카드 추가: ${item.words}` } : undefined,
    );
    const stepId = place.kind === 'card' ? place.stepId : ids.card;
    if (stepId !== chosen) {
      onChoose(stepId);
      onChooseBlock(null);
    }
    setSettled(ids.block);
    announce(
      place.kind === 'card'
        ? `${item.words} 블록을 ${cardCalled(steps, stepId)}의 ${place.index + 1}번째에 추가했습니다.`
        : `${item.words} 블록을 새 카드에 담아 ${place.at + 1}번째에 추가했습니다.`,
    );
  }
  const freshPlace = fresh?.place ?? null;
  /** The card a palette chip would go into. */
  const freshCard = freshPlace?.kind === 'card' ? freshPlace.stepId : null;

  const preview = view?.preview ?? null;
  const shown = previewSteps(steps, preview);
  const carriedBlock = preview?.kind === 'block' ? preview.blockId : null;
  const away = preview?.kind === 'block' && dropMove(steps, preview) !== null;
  /** The card a carried block would come to from another one. */
  const target =
    preview?.kind === 'block' && blockPlace(steps, preview.blockId)?.stepId !== preview.to.stepId
      ? preview.to.stepId
      : null;

  const errorsByStep = useMemo(
    () =>
      new Map(
        steps.map((step) => [
          step.id,
          errorsAt(
            errors,
            (field) =>
              (field.area === 'step' || field.area === 'block') &&
              field.party === party &&
              field.stepId === step.id,
          ),
        ]),
      ),
    [steps, errors, party],
  );

  /**
   * The header's adders put the step right after the chosen one, or at the end; the slot at the
   * list's end always at the end (direction.md 57.1).
   */
  function add(kind: 'card' | 'divider', where: 'chosen' | 'end') {
    if (full) {
      // On at the limit (51.4): the status line shows it, the live region says it, each press.
      const text = `한 파티의 카드와 구분선은 최대 ${TACTIC_LIMITS.STEPS_PER_PARTY}개까지입니다.`;
      showStatus(text, 'error');
      announce(text);
      return;
    }
    const id = crypto.randomUUID();
    const after = where === 'chosen' ? chosen : null;
    edit((now) =>
      kind === 'card' ? addCard(now, party, after, id) : addDivider(now, party, after, '', id),
    );
    onChoose(id);
    onChooseBlock(null);
    // Say where it went: the end, or right after the chosen step.
    const place = steps.some((step) => step.id === after)
      ? `${cardCalled(steps, after as string)} 바로 뒤에`
      : '맨 끝에';
    announce(`${kind === 'card' ? '카드를' : '구분선을'} ${place} 추가했습니다.`);
    focusLater(stepFocus(id));
  }

  // The steps keep these for as long as the list is there, so a step is drawn again only when
  // something of its own changes (300 cards, plan 4.1 "성능").
  const latest: StepActions = {
    toggle(stepId) {
      onChoose(stepId === chosen ? null : stepId);
      onChooseBlock(null);
      // The card is drawn anew open or closed: the focus follows to its new button, so it stays in
      // the steps box and the keys 1–6 go on working (direction.md 29.8).
      focusLater(stepFocus(stepId));
    },
    remove(stepId) {
      const at = steps.findIndex((step) => step.id === stepId);
      const step = steps[at];
      if (!step) return;
      const next = steps[at + 1] ?? steps[at - 1];
      // A holder, not a let: the edit runs the change at once, inside the callback.
      const out: { left?: typeof content } = {};
      edit((now) => {
        out.left = removeStep(now, party, step.id);
        return out.left;
      });
      onChoose(null);
      onChooseBlock(null);
      const text = step.kind === 'card' ? '카드를 지웠습니다' : '구분선을 지웠습니다';
      showStatus(text, 'done');
      const what = step.kind === 'card' ? cardWords(step) : '구분선';
      announce(`${objectOf(what)} 지웠습니다. 되돌리기로 되살릴 수 있습니다.`);
      if (out.left) setDeleted({ stepId: step.id, left: out.left, text });
      focusLater(next ? stepFocus(next.id) : ADD_CARD);
    },
    chooseBlock: (blockId) => onChooseBlock(blockId),
  };
  const actions = useRef(latest);
  actions.current = latest;
  const [act] = useState<StepActions>(() => ({
    toggle: (stepId) => actions.current.toggle(stepId),
    remove: (stepId) => actions.current.remove(stepId),
    chooseBlock: (blockId) => actions.current.chooseBlock(blockId),
  }));

  const hint = full
    ? `한 파티의 카드와 구분선은 ${TACTIC_LIMITS.STEPS_PER_PARTY}개까지입니다.`
    : chosen
      ? '위 버튼은 고른 카드 바로 뒤에 넣습니다.'
      : '위 버튼은 맨 끝에 넣습니다.';
  const off = (on: boolean) => (on ? undefined : true);

  return (
    <section className="steps-box surface" aria-labelledby={titleId} onClickCapture={focusPressed}>
      {/* The fixed header (direction.md 29.8, 57.2): the title with the count, the quiet adders,
          then the key hint (fine pointer) or the 실행 취소 and 다시 실행 icons (coarse pointer;
          CSS shows one), and one status line under them. */}
      <div className="steps-head">
        <div className="steps-head-row">
          <h3 id={titleId} className="steps-title">
            택틱 수정{' '}
            <span className="steps-count num">
              <span className="visually-hidden">, 카드와 구분선 </span>
              {steps.length}/{TACTIC_LIMITS.STEPS_PER_PARTY}
            </span>
          </h3>
          <button
            type="button"
            className={`${adderLook.className} steps-head-add`}
            style={adderLook.style}
            aria-label="카드 추가"
            aria-describedby={hintId}
            onClick={() => add('card', 'chosen')}
          >
            + 카드
          </button>
          <button
            type="button"
            className={`${adderLook.className} steps-head-add`}
            style={adderLook.style}
            aria-label="구분선 추가"
            aria-describedby={hintId}
            onClick={() => add('divider', 'chosen')}
          >
            + 구분선
          </button>
          <span className="steps-keys" aria-hidden="true">
            <kbd>Ctrl</kbd>+<kbd>Z</kbd> 실행 취소
          </span>
          <button
            type="button"
            className="tool-button steps-history"
            aria-label="실행 취소"
            aria-keyshortcuts="Control+Z"
            aria-disabled={off(history.canUndo)}
            title="실행 취소 (Ctrl+Z)"
            onClick={history.undo}
          >
            <UndoIcon drawn />
            <span className="steps-history-word" aria-hidden="true">
              실행 취소
            </span>
          </button>
          <button
            type="button"
            className="tool-button steps-history"
            aria-label="다시 실행"
            aria-keyshortcuts="Control+Shift+Z Control+Y"
            aria-disabled={off(history.canRedo)}
            title="다시 실행 (Ctrl+Shift+Z 또는 Ctrl+Y)"
            onClick={history.redo}
          >
            <UndoIcon drawn redo />
            <span className="steps-history-word" aria-hidden="true">
              다시 실행
            </span>
          </button>
        </div>
        <p className={status === null ? 'steps-status' : `steps-status is-${status.tone}`}>
          {status === null ? (
            <span id={hintId}>{hint}</span>
          ) : (
            <>
              {status.tone === 'done' && <span className="steps-check" aria-hidden="true" />}
              {status.text}
              {canTakeBack && (
                <>
                  {' · '}
                  <button
                    type="button"
                    className="steps-undo"
                    onClick={() => {
                      undoFocused.current = false;
                      history.undo();
                      // The undo picks the step back; the focus goes with it, as the button goes.
                      focusLater(stepFocus(deleted.stepId));
                    }}
                    onFocus={() => {
                      undoFocused.current = true;
                    }}
                    onBlur={(event) => {
                      if (event.relatedTarget !== null) undoFocused.current = false;
                    }}
                  >
                    <UndoIcon />
                    되돌리기
                  </button>
                </>
              )}
            </>
          )}
        </p>
        {status !== null && (
          <span id={hintId} hidden>
            {hint}
          </span>
        )}
      </div>
      <div className="steps-scroll" ref={area}>
        {/* The fixed first divider (32.3): above the list, so it is never dragged or deleted. */}
        {thisParty && <StartHpDivider index={party} party={thisParty} />}
        {steps.length === 0 ? (
          // Examples while the party has no step (T10, 32.4): drawn faded, out of reach, and never
          // in the document, so they go with the first card.
          <div className={fresh ? 'steps-examples is-drop-target' : 'steps-examples'}>
            <p className="party-empty">예시입니다. 첫 카드를 넣으면 사라집니다.</p>
            <div className="steps-example" inert aria-hidden="true">
              <StepList
                steps={exampleSteps(thisParty)}
                names={names}
                pressed={null}
                onPress={() => {}}
              />
            </div>
          </div>
        ) : (
          <DragDropProvider plugins={plugins} {...handlers}>
            <ol
              ref={list}
              className="step-list edit-steps"
              // Any drag, of a card, a block or a palette chip: no block shows its tools or plate.
              data-carrying={carrying || undefined}
              // biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it
              role="list"
              onAnimationEnd={() => setSettled(null)}
            >
              {shown.map((step, at) => {
                const isChosen = step.id === chosen;
                const slot =
                  freshPlace === null
                    ? slotAt(steps, preview, step.id)
                    : freshPlace.kind === 'card' && freshPlace.stepId === step.id
                      ? freshPlace.index
                      : null;
                return (
                  <StepItem
                    key={step.id}
                    step={step}
                    at={at}
                    party={party}
                    names={names}
                    chosen={isChosen}
                    chosenBlock={isChosen ? chosenBlock : null}
                    errors={errorsByStep.get(step.id) ?? NO_ERRORS}
                    copyWarning={step.kind === 'card' && copyWithoutCopier(thisParty, step)}
                    slot={slot}
                    size={slot === null ? null : (fresh?.size ?? view?.size ?? null)}
                    over={target === step.id || freshCard === step.id}
                    carried={isChosen ? carriedBlock : null}
                    away={isChosen && away}
                    settled={isChosen ? settled : null}
                    act={act}
                  />
                );
              })}
              {fresh?.bar && (
                // Out of the grid's flow, so no step moves for it.
                <li className="step-new-slot" aria-hidden="true" style={fresh.bar} />
              )}
            </ol>
            <BlockDragCopy steps={steps} names={names} />
          </DragDropProvider>
        )}
        {/* The adders at the list's end (T1, 32.8); a palette chip dropped here makes a card at
            the end, as anywhere below the last step. */}
        <div
          className={
            freshPlace?.kind === 'new' && freshPlace.at === steps.length && steps.length > 0
              ? 'steps-add-slot is-drop-target'
              : 'steps-add-slot'
          }
        >
          <span className="steps-add-buttons">
            <button
              type="button"
              className={adderLook.className}
              style={adderLook.style}
              data-focus={ADD_CARD}
              aria-label="맨 끝에 카드 추가"
              onClick={() => add('card', 'end')}
            >
              + 카드
            </button>
            <button
              type="button"
              className={adderLook.className}
              style={adderLook.style}
              aria-label="맨 끝에 구분선 추가"
              onClick={() => add('divider', 'end')}
            >
              + 구분선
            </button>
          </span>
          <span className="steps-add-note">블록을 여기로 끌어 놓아도 새 카드가 됩니다</span>
        </div>
        {thisParty && (
          <ClearTimeDivider
            index={party}
            party={thisParty}
            last={party === content.document.parties.length - 1}
          />
        )}
      </div>
    </section>
  );
}

const NO_STEPS: Step[] = [];

/**
 * The example steps of an empty party (T10): a 딜컷 divider, a card of its first two members' EX on
 * the boss (written-in words with no member), and a phase divider.
 */
function exampleSteps(party: Party | undefined): Step[] {
  const exOf = (at: number): CardStep['blocks'][number] => {
    const member = party?.members[at];
    return member
      ? {
          type: 'ex',
          id: `example-ex-${at}`,
          studentId: member.studentId,
          target: { kind: 'boss' },
        }
      : { type: 'custom', id: `example-ex-${at}`, label: 'EX 스킬' };
  };
  return [
    { kind: 'divider', id: 'example-cut', label: '딜컷 2,000만' },
    {
      kind: 'card',
      id: 'example-card',
      timing: { type: 'cost', value: 6.5 },
      blocks: party && party.members.length > 1 ? [exOf(0), exOf(1)] : [exOf(0)],
    },
    { kind: 'divider', id: 'example-phase', label: '2페이즈 전환' },
  ];
}

/** Why a place takes no new block: its card is full, or the party has the most steps. */
function fullText(place: NewBlockPlace): string {
  return place.kind === 'card'
    ? `한 카드의 블록은 ${TACTIC_LIMITS.BLOCKS_PER_CARD}개까지입니다.`
    : `한 파티의 카드와 구분선은 ${TACTIC_LIMITS.STEPS_PER_PARTY}개까지입니다.`;
}
const NO_ERRORS: string[] = [];

/** What a step's item asks the list to do. */
type StepActions = {
  toggle: (stepId: string) => void;
  remove: (stepId: string) => void;
  chooseBlock: (blockId: string | null) => void;
};

type Slot = { before: number; size: { width: number; height: number } };

/**
 * A card or a divider at its place in the list. The drag hooks live here, so the step keeps them
 * when it changes between its closed and open looks.
 */
const StepItem = memo(function StepItem({
  step,
  at,
  party,
  names,
  chosen,
  chosenBlock,
  errors,
  copyWarning,
  slot,
  size,
  over,
  carried,
  away,
  settled,
  act,
}: {
  step: Step;
  at: number;
  party: number;
  names: TacticNames;
  chosen: boolean;
  chosenBlock: string | null;
  errors: string[];
  /** The card holds a copy block and the party has no copier ([CopyWarning]). */
  copyWarning: boolean;
  /** Where this card draws the empty place of a carried block: before its block [slot]. */
  slot: number | null;
  size: { width: number; height: number } | null;
  /** A carried block would come to this card from another one. */
  over: boolean;
  /** The chosen card's block that is carried. */
  carried: string | null;
  /** The carried block is to land elsewhere than it is. */
  away: boolean;
  /** The block just dropped. */
  settled: string | null;
  act: StepActions;
}) {
  const { ref, handleRef } = useStepDrag(party, step.id, at);
  const drag: CardDrag = {
    itemRef: ref,
    handle: (
      <button
        type="button"
        ref={handleRef}
        className="drag-handle"
        data-focus={handleFocus(step.id)}
        aria-label={handleName(step, at)}
        aria-roledescription="드래그 핸들"
      >
        <Dots />
      </button>
    ),
    over,
  };
  const choose = () => act.toggle(step.id);
  const place: Slot | null = slot !== null && size !== null ? { before: slot, size } : null;

  if (step.kind === 'divider') {
    return (
      <DividerItem
        step={step}
        party={party}
        chosen={chosen}
        onChoose={choose}
        onRemove={() => act.remove(step.id)}
        errors={errors}
        drag={drag}
      />
    );
  }
  if (!chosen) {
    return (
      <TacticCard
        step={step}
        names={names}
        pressed={false}
        onPress={choose}
        focusKey={stepFocus(step.id)}
        drag={drag}
        slot={place}
        side={<ClosedCardPicture party={party} step={step} />}
      >
        {copyWarning && <CopyWarning />}
        <FieldErrors texts={errors} />
        <div className="card-move">
          <StepTrash name={`${cardWords(step)} 삭제`} onRemove={() => act.remove(step.id)} />
        </div>
      </TacticCard>
    );
  }
  return (
    <ChosenCard
      step={step}
      party={party}
      onChoose={choose}
      chosenBlock={chosenBlock}
      onChooseBlock={act.chooseBlock}
      onRemove={() => act.remove(step.id)}
      errors={errors}
      copyWarning={copyWarning}
      drag={drag}
      slot={place}
      carried={carried}
      away={away}
      settled={settled}
    />
  );
});

/** The six dots of the drag handle (direction.md 5.8 "끌기 손잡이") and a palette piece's grip. */
export function Dots() {
  return (
    <svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true" fill="currentColor">
      {[3, 8, 13].map((y) => (
        <g key={y}>
          <circle cx="2.5" cy={y} r="1.5" />
          <circle cx="7.5" cy={y} r="1.5" />
        </g>
      ))}
    </svg>
  );
}

/**
 * A step's trash at its top right (T6, Q23 가): on every card and divider, open or closed. It
 * deletes at once; the status line offers 되돌리기 (Q16).
 */
function StepTrash({ name, onRemove }: { name: string; onRemove: () => void }) {
  return (
    <button
      type="button"
      className="card-move-button step-trash"
      aria-label={name}
      title={name}
      onClick={onRemove}
    >
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <path
          d="M2.5 4.5h11M6 4.5V3h4v1.5M4 4.5l.7 9h6.6l.7-9M6.6 7v4.5M9.4 7v4.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

const moveFocus = (id: string, by: -1 | 1) => `move-${by < 0 ? 'up' : 'down'}-${id}`;

/**
 * An open card's or divider's ↑ and ↓ (T5 가; dividers by main's call): one place up or down,
 * said and undone as a drag's move, the focus kept on the pressed button. Off (still focusable) at
 * the steps' ends.
 */
function MoveButtons({ party, step }: { party: number; step: Step }) {
  const { content, edit, names, announce, focusLater } = useEditor();
  const steps = content.document.parties[party]?.steps ?? NO_STEPS;
  const place = steps.findIndex((each) => each.id === step.id);
  const what = step.kind === 'card' ? '카드' : '구분선';

  function move(by: -1 | 1) {
    const to = place + by;
    if (place < 0 || to < 0 || to >= steps.length) return;
    edit((now) => moveStep(now, party, place, to));
    announce(droppedText(steps, { kind: 'step', stepId: step.id, to }, names) ?? '');
    focusLater(moveFocus(step.id, by));
  }

  return ([-1, 1] as const).map((by) => {
    const name = `${what} ${by < 0 ? '위로' : '아래로'}`;
    const off = by < 0 ? place <= 0 : place >= steps.length - 1;
    return (
      <button
        key={by}
        type="button"
        className="card-move-button"
        data-focus={moveFocus(step.id, by)}
        aria-label={name}
        title={name}
        aria-disabled={off || undefined}
        onClick={() => {
          if (!off) move(by);
        }}
      >
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
          <path
            d={by < 0 ? 'M7 11V3M3.5 6.5 7 3l3.5 3.5' : 'M7 3v8M3.5 7.5 7 11l3.5-3.5'}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>
    );
  });
}

function ChosenCard({
  step,
  party,
  onChoose,
  chosenBlock,
  onChooseBlock,
  onRemove,
  errors,
  copyWarning,
  drag,
  slot,
  carried,
  away,
  settled,
}: {
  step: CardStep;
  party: number;
  onChoose: () => void;
  chosenBlock: string | null;
  onChooseBlock: (blockId: string | null) => void;
  onRemove: () => void;
  errors: string[];
  copyWarning: boolean;
  drag: CardDrag;
  slot: Slot | null;
  carried: string | null;
  away: boolean;
  settled: string | null;
}) {
  const { edit, names, announce, focusLater, locked, errors: all } = useEditor();
  const memoId = useId();
  // The timing's own errors are said at its field, the card's others above the blocks.
  const timingErrors = errorsAt(
    all,
    (field) =>
      field.area === 'step' &&
      field.party === party &&
      field.stepId === step.id &&
      field.field === 'timing',
  );
  const [tool, setTool] = useState<Tool>(null);
  // The button that opened the tool's window, named because WebKit does not focus a clicked one.
  const toolOpener = useRef<HTMLElement | null>(null);
  const at = step.blocks.findIndex((block) => block.id === chosenBlock);
  const block = at < 0 ? undefined : step.blocks[at];
  const blockTools = useBlockTools({
    party,
    step,
    chosenBlock,
    onChooseBlock,
    onAddTarget: (blockId, opener, second) => {
      toolOpener.current = opener;
      setTool({ kind: 'target', blockId, second });
    },
    cardFocus: stepFocus(step.id),
  });
  const picking =
    tool?.kind === 'target' ? step.blocks.find((each) => each.id === tool.blockId) : undefined;
  return (
    <li {...cardItem(step.id, 'tactic-card is-pressed is-editing', drag)}>
      {drag.handle}
      <TimingButton
        step={step}
        pressed
        onPress={onChoose}
        focusKey={stepFocus(step.id)}
        keyShortcuts="Escape"
      />
      {/* The open card's corner (T2, T6, Q23 가): ↑ ↓, the collapse arrow, the trash. */}
      <div className="card-move">
        <MoveButtons party={party} step={step} />
        <button
          type="button"
          className="card-move-button"
          aria-label="카드 닫기"
          aria-keyshortcuts="Escape"
          title="카드 닫기 (Esc)"
          onClick={onChoose}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path
              d="M4 10l4-4 4 4"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <StepTrash name="카드 삭제" onRemove={onRemove} />
      </div>
      {step.blocks.length === 0 ? (
        <p className="card-hint">아직 블록이 없습니다. 왼쪽 팔레트에서 추가합니다.</p>
      ) : (
        <BlockList
          blocks={step.blocks}
          names={names}
          // While the draft offer locks the editor no card is being edited: no tools, no pale
          // frame and no "+" (direction.md 29.9).
          pressOf={(each) =>
            locked
              ? {
                  pressed: each.id === chosenBlock,
                  onPress: () => onChooseBlock(each.id === chosenBlock ? null : each.id),
                  focusKey: `block-${each.id}`,
                }
              : blockTools.pressOf(each)
          }
          renderBlock={(each, press) => (
            <DraggableBlock
              key={each.id}
              block={each}
              names={names}
              press={press}
              stepId={step.id}
              carried={each.id === carried}
              away={each.id === carried && away}
              settled={each.id === settled}
            />
          )}
          slot={slot}
        />
      )}
      <FieldErrors texts={errors.filter((text) => !timingErrors.includes(text))} />
      <div className="card-editor">
        <TimingInput
          key={step.id}
          timing={step.timing}
          errors={timingErrors}
          focusKey={timingFocus(step.id)}
          onChange={(timing) => edit((now) => setTiming(now, party, step.id, timing))}
        />
        {step.blocks.length > 0 && <p className="card-hint">{BLOCK_TOOLS_HINT}</p>}
        {/* A written-in block's words are changed here; the block's own tools are on it
            (direction.md 29.6). No "변형 이름" (5.8, 2026-11-30). */}
        {block?.type === 'custom' && (
          <p className="block-custom-edit">
            <button
              type="button"
              className="tool-button"
              aria-label={`${blockWords(block, names)} 내용 수정`}
              onClick={(event) => {
                toolOpener.current = event.currentTarget;
                setTool({ kind: 'label' });
              }}
            >
              내용 수정
            </button>
          </p>
        )}
        {/* The memo and the picture: the right column of the side layout (37.2). */}
        <div className="card-side">
          <div className="field memo-edit">
            <label htmlFor={memoId}>메모</label>
            <IgTextArea
              id={memoId}
              rows={1}
              value={step.memo ?? ''}
              onChange={(event) => edit((now) => setMemo(now, party, step.id, event.target.value))}
              onFocus={(event) => growMemo(event.currentTarget, false)}
              onInput={(event) => growMemo(event.currentTarget, true)}
              onBlur={(event) => {
                // Back to one line, showing the first: CSS cannot reset the scroll (32.8).
                event.currentTarget.style.height = '';
                event.currentTarget.scrollTop = 0;
              }}
            />
          </div>
          <PictureField party={party} step={step} />
        </div>
        {copyWarning && <CopyWarning />}
      </div>
      {picking?.type === 'ex' && takesTwoTargets(picking, names) && tool?.kind === 'target' && (
        <TwoTargetPicker
          party={party}
          first={tool.second ? (picking.target ?? null) : null}
          onPick={([first, second]) => {
            edit((now) => {
              const set = setTarget(now, party, step.id, picking.id, first);
              return setSecondTarget(set, party, step.id, picking.id, second ?? null);
            });
            announce('대상을 골랐습니다.');
            setTool(null);
            focusLater(`block-${picking.id}`);
          }}
          onClose={() => setTool(null)}
          returnFocus={toolOpener}
        />
      )}
      {picking && picking.type !== 'custom' && !takesTwoTargets(picking, names) && (
        <TargetPicker
          party={party}
          membersOnly={picking.type === 'gimmick'}
          onPick={(target) => {
            edit((now) => setTarget(now, party, step.id, picking.id, target));
            // Said only, never the steps header's status line (direction.md 29.6 names that one
            // for deletes and removals).
            announce('대상을 골랐습니다.');
            setTool(null);
            focusLater(`block-${picking.id}`);
          }}
          onClose={() => setTool(null)}
          returnFocus={toolOpener}
        />
      )}
      {tool?.kind === 'label' && block?.type === 'custom' && (
        <TextDialog
          title="직접 입력 블록 내용"
          label="블록 내용"
          initial={block.label}
          limit={TACTIC_LIMITS.LABEL}
          allowEmpty={false}
          onSave={(text) => {
            edit((now) => setCustomLabel(now, party, step.id, block.id, text));
            setTool(null);
          }}
          onClose={() => setTool(null)}
          returnFocus={toolOpener}
        />
      )}
    </li>
  );
}

function DividerItem({
  step,
  party,
  chosen,
  onChoose,
  onRemove,
  errors,
  drag,
}: {
  step: DividerStep;
  party: number;
  chosen: boolean;
  onChoose: () => void;
  onRemove: () => void;
  errors: string[];
  drag: CardDrag;
}) {
  const { edit } = useEditor();
  const name = step.label.trim();
  return (
    <li ref={drag.itemRef} className={chosen ? 'step-divider-edit is-chosen' : 'step-divider-edit'}>
      {drag.handle}
      <span className="step-divider">
        {chosen ? (
          // The chosen divider's name is edited in place of its chip (direction.md 58.1): Enter or
          // Esc closes it, and the toggle gives the focus back to the chip.
          <span className="divider-name-field">
            <input
              className="divider-name-input"
              aria-label="구분선 이름"
              placeholder="구분선 이름"
              value={step.label}
              data-focus={stepFocus(step.id)}
              onFocus={(event) => {
                const end = event.currentTarget.value.length;
                event.currentTarget.setSelectionRange(end, end);
              }}
              onChange={(event) =>
                edit((now) => setDividerLabel(now, party, step.id, event.target.value))
              }
              onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== 'Escape') return;
                event.preventDefault();
                event.stopPropagation();
                onChoose();
              }}
            />
            <PencilMark />
          </span>
        ) : (
          <button
            type="button"
            className="divider-toggle"
            aria-pressed={false}
            data-focus={stepFocus(step.id)}
            title={name || undefined}
            onClick={onChoose}
          >
            <span className="step-divider-label">{name || '구분선'}</span>
            <span className="visually-hidden">, 구분선</span>
            <PencilMark />
          </button>
        )}
      </span>
      <div className="card-move">
        {chosen && <MoveButtons party={party} step={step} />}
        <StepTrash
          name={chosen ? '구분선 삭제' : `${name || '이름 없는'} 구분선 삭제`}
          onRemove={onRemove}
        />
      </div>
      <FieldErrors texts={errors} />
    </li>
  );
}

/** A 12px pencil, the mark of a name that can be edited here (direction.md 58.2). */
function PencilMark() {
  return (
    <svg className="divider-pencil" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path
        d="M2 10l.6-2.4L8.2 2l1.8 1.8L4.4 9.4 2 10z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}
