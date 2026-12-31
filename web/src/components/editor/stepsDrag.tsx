import {
  Accessibility,
  type defaultPreset,
  Feedback,
  PointerActivationConstraints,
  PointerSensor,
} from '@dnd-kit/dom';
import { SortableKeyboardPlugin } from '@dnd-kit/dom/sortable';
import {
  DragDropProvider,
  type DragEndEvent,
  type DragMoveEvent,
  type DragOverEvent,
  DragOverlay,
  useDraggable,
} from '@dnd-kit/react';
import { useSortable } from '@dnd-kit/react/sortable';
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { Block, Step } from '../../api';
import {
  canceledText,
  DRAG_INSTRUCTIONS,
  droppedText,
  movedOverText,
  pickedUpText,
} from '../../tactic/editor/dnd/announcements';
import {
  blockOver,
  type Dragged,
  type DragPreview,
  type DropMove,
  dropMove,
  type NewBlockPlace,
  type Point,
  previewSteps,
  samePreview,
  startPreview,
  takesNewBlock,
} from '../../tactic/editor/dnd/drop';
import {
  blockAt,
  byKeys,
  type DragData,
  dragged,
  movePoint,
  newBlockAt,
  newCardBar,
  overIndex,
  releasePoint,
  sourceSize,
  stepAt,
  stepDragId,
  stepTarget,
} from '../../tactic/editor/dnd/readDrop';
import type { NewBlock } from '../../tactic/editor/edit';
import type { TacticNames } from '../../tactic/names';
import { BlockItem } from '../tactic/BlockList';
import type { BlockPress } from '../tactic/BlockPress';

// The editor's use of the drag library (plan step 9, 4.1): the hooks and settings that need it, and
// the state of a drag. What a drag means is in tactic/editor/dnd/, without the library.

/** The provider's way to change the library's default plugins. */
type Configure = (defaults: typeof defaultPreset.plugins) => typeof defaultPreset.plugins;
type Spoken = NonNullable<
  NonNullable<ConstructorParameters<typeof Accessibility>[1]>['announcements']
>;

/** Settling at the drop and the others making room (direction.md 4.7). */
export const SETTLE = { duration: 160, easing: 'cubic-bezier(.2, .7, .3, 1)' };

/**
 * A mouse drags past 6px, so a press is still a press; a finger presses and holds. A press that
 * starts on [tools] (a selector) stays a press.
 */
export const pressSensors = (tools: string) => [
  PointerSensor.configure({
    activationConstraints: (event) =>
      event.pointerType === 'touch'
        ? [new PointerActivationConstraints.Delay({ value: 250, tolerance: 5 })]
        : [new PointerActivationConstraints.Distance({ value: 6 })],
    preventActivation: (event) =>
      event.target instanceof Element && event.target.closest(tools) !== null,
    activatorElements: (source) => [source.element],
  }),
];

/** The block's own button is where the drag starts; its tools (×, "−", "+") stay presses (29.6). */
const BLOCK_SENSORS = pressSensors('.block-tool');

/**
 * How far a pointer let go may be from the point the place on the screen was read at and still
 * count as held still (QA 343): its drop is then that place, which a scroll under the pointer may
 * have run ahead of before React drew it again. A move not drawn yet is not still (QA 351).
 */
const STILL = 2;

const isStill = (at: Point, last: Point | null) =>
  last !== null && Math.abs(at.x - last.x) <= STILL && Math.abs(at.y - last.y) <= STILL;

/** While [on], [follow] runs again whenever the page or a box scrolls under a still pointer. */
function useScrollFollow(on: boolean, follow: () => void) {
  const latest = useRef(follow);
  latest.current = follow;
  useEffect(() => {
    if (!on) return;
    const scrolled = () => latest.current();
    window.addEventListener('scroll', scrolled, true);
    return () => window.removeEventListener('scroll', scrolled, true);
  }, [on]);
}

export type DragView = {
  preview: DragPreview;
  /** The size of the dragged thing, for a block's empty place. */
  size: { width: number; height: number };
};

type Options = {
  steps: readonly Step[];
  names: TacticNames;
  /** The list the cards are in: where a dragged block is looked for. */
  list: RefObject<HTMLOListElement | null>;
  onStart: () => void;
  /**
   * The drag of [thing] is over; [move] is null when it changes nothing. [thing] is null when the
   * list went away during the drag. [keys] says that the keyboard carried it.
   */
  onEnd: (move: DropMove | null, thing: Dragged | null, keys: boolean) => void;
};

/**
 * The state of the drags of one party's list, for a DragDropProvider: while something is carried,
 * [view] says where it would land and the document stays as it is; [onEnd] gets the one move of the
 * drop. The library's spoken texts are the editor's own, in Korean.
 */
export function useStepsDrag(options: Options) {
  const [view, setView] = useState<DragView | null>(null);
  // The handlers and the announcements read these as they are, not as last drawn.
  const latest = useRef(options);
  latest.current = options;
  const now = useRef<DragView | null>(null);
  const carried = useRef<Dragged | null>(null);
  const size = useRef({ width: 0, height: 0 });
  const point = useRef<Point | null>(null);
  // The point the place last shown was read at.
  const shownFrom = useRef<Point | null>(null);

  function show(preview: DragPreview) {
    if (now.current && samePreview(now.current.preview, preview)) {
      keepPoint();
      return;
    }
    now.current = { preview, size: size.current };
    shownFrom.current = point.current;
    setView(now.current);
  }

  function clear() {
    now.current = null;
    carried.current = null;
    point.current = null;
    setView(null);
  }

  /**
   * Where the pointer puts what is carried: after a move, and after the page scrolled under it.
   * The keys move a step through the library's targets instead (onDragOver).
   */
  function followPointer() {
    const thing = carried.current;
    const list = latest.current.list.current;
    if (!thing || !list || !point.current) return;
    if (thing.kind === 'step') {
      show({ kind: 'step', stepId: thing.stepId, to: stepAt(list, point.current) });
      return;
    }
    const over = blockAt(list, point.current);
    if (over === null || over === 'keep') return;
    const preview = blockOver(latest.current.steps, thing.blockId, over);
    if (preview) show(preview);
  }

  useScrollFollow(view !== null, followPointer);
  // What React last put on the screen, and the pointer's point it was read at.
  const drawn = useRef(view);
  const drawnFrom = useRef<Point | null>(null);
  useLayoutEffect(() => {
    drawn.current = view;
    drawnFrom.current = shownFrom.current;
  }, [view]);
  /**
   * The same place read at another point: it is read there now, and if it is the one on the screen,
   * which no new drawing will copy, so is the place drawn.
   */
  function keepPoint() {
    shownFrom.current = point.current;
    if (now.current === drawn.current) drawnFrom.current = point.current;
  }
  // The release already read: the spoken text reads it before the handler.
  const released = useRef<Event | null>(null);

  /**
   * The place of the drop: the one drawn when the pointer was let go where it was, else the one
   * where it was let go (releasePoint).
   */
  function followRelease(event: Pick<DragEndEvent, 'canceled' | 'nativeEvent'>) {
    const at = event.canceled ? null : releasePoint(event);
    if (!at || !carried.current || event.nativeEvent === released.current) return;
    released.current = event.nativeEvent ?? null;
    if (isStill(at, drawnFrom.current)) {
      if (drawn.current) now.current = drawn.current;
      return;
    }
    point.current = at;
    followPointer();
  }

  // A list that goes while something is carried gets no drag end.
  useEffect(
    () => () => {
      if (carried.current) latest.current.onEnd(null, null, false);
    },
    [],
  );

  const handlers = {
    onBeforeDragStart: (event: { operation: DragOverEvent['operation'] }) => {
      size.current = sourceSize(event.operation);
    },
    onDragStart: (event: { operation: DragOverEvent['operation'] }) => {
      const thing = dragged(event.operation);
      const preview = thing && startPreview(latest.current.steps, thing);
      if (!thing || !preview) return;
      carried.current = thing;
      latest.current.onStart();
      show(preview);
    },
    onDragOver: (event: DragOverEvent) => {
      const thing = carried.current;
      if (thing?.kind !== 'step' || !now.current || !byKeys(event.operation)) return;
      const order = previewSteps(latest.current.steps, now.current.preview).map((step) => step.id);
      const to = stepTarget(event, order);
      if (to !== null) show({ kind: 'step', stepId: thing.stepId, to });
    },
    onDragMove: (event: DragMoveEvent) => {
      if (byKeys(event.operation)) return;
      point.current = movePoint(event);
      followPointer();
    },
    onDragEnd: (event: DragEndEvent) => {
      followRelease(event);
      const thing = carried.current;
      const preview = now.current?.preview;
      if (!thing) return;
      const move = !event.canceled && preview ? dropMove(latest.current.steps, preview) : null;
      clear();
      latest.current.onEnd(move, thing, byKeys(event.operation));
    },
  };

  // Made once: new ones during a drag would set the library's plugins up again. Their listeners
  // run before the handlers above, so they see the drag as it was before each event.
  const [plugins] = useState<Configure>((): Configure => {
    const announcements: Spoken = {
      dragstart: ({ operation }) => {
        const thing = dragged(operation);
        const { steps, names } = latest.current;
        return thing ? pickedUpText(steps, thing, names) : undefined;
      },
      dragover: ({ operation }) => {
        if (carried.current?.kind !== 'step' || !now.current || !byKeys(operation)) {
          return undefined;
        }
        const order = previewSteps(latest.current.steps, now.current.preview);
        const to = overIndex(
          operation,
          order.map((step) => step.id),
        );
        return to === null ? undefined : movedOverText(to);
      },
      dragend: (event) => {
        // The spoken text comes before the handlers: it reads the place of the release too.
        followRelease(event);
        const { canceled } = event;
        const thing = carried.current;
        const preview = now.current?.preview;
        const { steps, names } = latest.current;
        if (!thing) return undefined;
        if (canceled || !preview) return canceledText(steps, thing, names);
        return droppedText(steps, preview, names);
      },
    };
    const speak = Accessibility.configure({
      screenReaderInstructions: { draggable: DRAG_INSTRUCTIONS },
      announcements,
    });
    const settle = Feedback.configure({ dropAnimation: SETTLE });
    return (defaults) =>
      defaults.map((plugin) => {
        if (plugin === Accessibility) return speak;
        return plugin === Feedback ? settle : plugin;
      });
  });

  return { view, handlers, plugins };
}

/**
 * A card or a divider as a place in its list that is dragged by its handle. Only the keyboard
 * plugin of the library's sortables is used: the list is reordered by React from the preview, never
 * by the library moving elements.
 */
export function useStepDrag(party: number, stepId: string, index: number) {
  const data: DragData = { kind: 'step', stepId };
  const { ref, handleRef } = useSortable({
    id: stepDragId(stepId),
    index,
    group: `steps-${party}`,
    type: 'step',
    accept: 'step',
    data,
    plugins: [SortableKeyboardPlugin],
    transition: { ...SETTLE, idle: false },
  });
  return { ref, handleRef };
}

/**
 * A block of the chosen card, dragged by its own button. The handle given to the library is an
 * element no one meets: the library writes its ARIA onto the handle, and the block's button has
 * its own ("눌림" for the chosen block). Dragging is the only way to move a block (user,
 * 2026-12-08 and 2026-12-28).
 */
export function DraggableBlock({
  block,
  names,
  press,
  stepId,
  away,
  carried,
  settled,
}: {
  block: Block;
  names: TacticNames;
  press?: BlockPress;
  stepId: string;
  /** Carried and to land elsewhere: not drawn here. */
  away: boolean;
  /** Carried: drawn here as the empty place. */
  carried: boolean;
  /** Just dropped: settles in (direction.md 4.7). */
  settled: boolean;
}) {
  const data: DragData = { kind: 'block', stepId, blockId: block.id };
  const { ref, handleRef } = useDraggable({
    id: block.id,
    type: 'block',
    data,
    sensors: BLOCK_SENSORS,
  });
  return (
    <BlockItem
      block={block}
      names={names}
      press={press}
      drag={{
        itemRef: ref,
        state: away ? 'away' : carried ? 'carried' : settled ? 'settled' : null,
        extra: <span ref={handleRef} hidden aria-hidden="true" />,
      }}
    />
  );
}

/**
 * The copy of a carried block that follows the pointer. A card is carried as itself; a block may
 * have to leave its card's list, so a copy is carried and the list draws the empty place.
 */
export function BlockDragCopy({ steps, names }: { steps: readonly Step[]; names: TacticNames }) {
  return (
    <DragOverlay
      disabled={(source) => (source?.data as DragData | undefined)?.kind !== 'block'}
      dropAnimation={null}
    >
      {(source) => {
        const block = steps
          .flatMap((step) => (step.kind === 'card' ? step.blocks : []))
          .find((each) => each.id === source.id);
        return block ? (
          // biome-ignore lint/a11y/noRedundantRoles: WebKit drops the list role without it
          <ol className="block-list drag-copy" role="list" aria-hidden="true">
            <BlockItem block={block} names={names} />
          </ol>
        ) : null;
      }}
    </DragOverlay>
  );
}

/** What a palette chip carries: the block it puts in, and its words for the announcement. */
export type PaletteItem = { block: NewBlock; words: string };

/** A chip's draggable data: its item, and its press for a held finger let go where it was. */
type ChipData = { item: PaletteItem; tap: () => void };

type Size = { width: number; height: number };

/** A party's steps as the place a palette chip is dropped on (EditorApi.paletteDrops). */
export type PaletteDropTarget = {
  start: () => void;
  move: (point: Point) => void;
  /** The pointer let go at [point], before [end]. */
  release: (point: Point) => void;
  /** [item] is null when the drag was canceled or turned out a press. */
  end: (item: PaletteItem | null) => void;
};

/**
 * The palette's own drags, apart from the steps' providers: no spoken drag texts and no roles on
 * the chips, which stay plain buttons (the keys press them, the drop announces what it added), and
 * no flight back to the chip after the drop. The chip's copy stays in the palette while it is
 * carried.
 */
const PALETTE_PLUGINS: Configure = (defaults) =>
  defaults
    .filter((plugin) => plugin !== Accessibility)
    .map((plugin) =>
      plugin === Feedback ? Feedback.configure({ feedback: 'clone', dropAnimation: null }) : plugin,
    );

/** How far a held finger may slip and still be a tap: the touch sensor's tolerance. */
const TAP_SLIP = 5;

/** The palette's chips dragged to the steps [target] gives: the shown party's. */
export function PaletteDrag({
  target,
  children,
}: {
  target: () => PaletteDropTarget | undefined;
  children: ReactNode;
}) {
  return (
    <DragDropProvider
      plugins={PALETTE_PLUGINS}
      onDragStart={() => target()?.start()}
      onDragMove={(event) => target()?.move(movePoint(event))}
      onDragEnd={(event) => {
        const data = event.operation.source?.data as ChipData | undefined;
        const { initial, current } = event.operation.position;
        const at = event.canceled ? null : releasePoint(event);
        const end = at ?? current;
        // A finger held past the touch delay starts a drag; let go where it was, it is the tap it
        // was before chips were dragged.
        const tap = Math.hypot(end.x - initial.x, end.y - initial.y) <= TAP_SLIP;
        if (at && !tap) target()?.release(at);
        target()?.end(event.canceled || tap ? null : (data?.item ?? null));
        if (!event.canceled && tap) data?.tap();
      }}
    >
      {children}
    </DragDropProvider>
  );
}

/** How long a held tap and the click the browser may still send for it count as one press. */
const ONE_PRESS_MS = 500;

/**
 * A palette chip that a mouse or a finger drags as well as presses (the same sensors as a block);
 * gives the chip's ref and its click handler. A held finger let go where it was presses the chip,
 * once, whether or not the browser also sends the click.
 */
export function usePaletteChip(item: PaletteItem, press: () => void) {
  const id = useId();
  const last = useRef({ tap: 0, click: 0 });
  const tap = () => {
    if (Date.now() - last.current.click < ONE_PRESS_MS) return;
    last.current.tap = Date.now();
    press();
  };
  const click = () => {
    if (Date.now() - last.current.tap < ONE_PRESS_MS) return;
    last.current.click = Date.now();
    press();
  };
  const data: ChipData = { item, tap };
  const { ref } = useDraggable({ id, type: 'palette', data, sensors: BLOCK_SENSORS });
  return { ref, click };
}

/** Where a carried palette chip would land in a party's steps, with what draws it there. */
export type NewBlockView = {
  place: NewBlockPlace;
  /** The size of the empty place in a card: a block of that card. */
  size: Size;
  /** The bar of a new card, in the list's box. */
  bar: { top: number; left: number; width: number } | null;
};

/** The block a card's empty place takes the size of when the card has none. */
const BLOCK_SIZE: Size = { width: 44, height: 44 };

/**
 * The steps of [party] as a palette chip's drop target, in [drops] while they are there. Gives
 * where the carried chip would land now. [onEnd] gets the place of the drop, or null, and the
 * reason a place under the pointer would not take it ([refused]).
 */
export function usePaletteDrop(options: {
  drops: Map<number, PaletteDropTarget>;
  party: number;
  steps: readonly Step[];
  /** The steps box, and the list in it (none in a party with no steps). */
  area: RefObject<HTMLElement | null>;
  list: RefObject<HTMLOListElement | null>;
  onStart: () => void;
  onEnd: (
    place: NewBlockPlace | null,
    item: PaletteItem | null,
    refused: NewBlockPlace | null,
  ) => void;
}): NewBlockView | null {
  const [view, setView] = useState<NewBlockView | null>(null);
  const [carrying, setCarrying] = useState(false);
  const latest = useRef(options);
  latest.current = options;
  const now = useRef<NewBlockView | null>(null);
  const point = useRef<Point | null>(null);
  // The point the place last shown was read at.
  const shownFrom = useRef<Point | null>(null);
  const refused = useRef<NewBlockPlace | null>(null);
  const started = useRef(false);

  function show(next: NewBlockView | null) {
    if (JSON.stringify(next) === JSON.stringify(now.current)) {
      keepPoint();
      return;
    }
    now.current = next;
    shownFrom.current = point.current;
    setView(next);
  }

  /** Reads where the chip would land: after a move, and after a scroll under a still pointer. */
  function follow() {
    const { area, list, steps } = latest.current;
    if (!point.current || !area.current) return;
    const at = newBlockAt(area.current, list.current, point.current);
    if (at === 'keep') return;
    const takes = at !== null && takesNewBlock(steps, at);
    refused.current = at !== null && !takes ? at : null;
    if (!takes || at === null) {
      show(null);
      return;
    }
    const block =
      at.kind === 'card'
        ? list.current?.querySelector(`#card-${CSS.escape(at.stepId)} .block-list > li.block`)
        : null;
    const box = block?.getBoundingClientRect();
    show({
      place: at,
      size: box ? { width: box.width, height: box.height } : BLOCK_SIZE,
      bar: at.kind === 'new' && list.current ? newCardBar(list.current, at.at) : null,
    });
  }
  useScrollFollow(carrying, follow);
  // What React last put on the screen, and the pointer's point it was read at.
  const drawn = useRef(view);
  const drawnFrom = useRef<Point | null>(null);
  useLayoutEffect(() => {
    drawn.current = view;
    drawnFrom.current = shownFrom.current;
  }, [view]);
  /**
   * The same place read at another point: it is read there now, and if it is the one on the screen,
   * which no new drawing will copy, so is the place drawn.
   */
  function keepPoint() {
    shownFrom.current = point.current;
    if (now.current === drawn.current) drawnFrom.current = point.current;
  }

  function finish(item: PaletteItem | null) {
    const place = now.current?.place ?? null;
    const why = refused.current;
    started.current = false;
    point.current = null;
    refused.current = null;
    setCarrying(false);
    show(null);
    latest.current.onEnd(item && place, item, item && !place ? why : null);
  }
  const end = useRef(finish);
  end.current = finish;
  const move = useRef(follow);
  move.current = follow;

  const { drops, party } = options;
  useEffect(() => {
    const target: PaletteDropTarget = {
      start: () => {
        started.current = true;
        setCarrying(true);
        latest.current.onStart();
      },
      // Only the steps that saw the drag start take its moves and its end (a party switched
      // mid-drag never held the autosave).
      move: (at) => {
        if (!started.current) return;
        point.current = at;
        move.current();
      },
      // Let go where the place drawn was read, the chip lands there (STILL).
      release: (at) => {
        if (!started.current) return;
        if (isStill(at, drawnFrom.current)) {
          now.current = drawn.current;
          return;
        }
        point.current = at;
        move.current();
      },
      end: (item) => {
        if (started.current) end.current(item);
      },
    };
    drops.set(party, target);
    return () => {
      if (drops.get(party) === target) drops.delete(party);
      // Steps that go while a chip is carried get no drag end: the drag is over for them.
      if (started.current) end.current(null);
    };
  }, [drops, party]);
  return view;
}
