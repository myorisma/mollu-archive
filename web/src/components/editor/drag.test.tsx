// @vitest-environment jsdom
import type { DragDropProvider } from '@dnd-kit/react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../../App';
import type { CardStep, TacticDocument } from '../../api';
import { TACTIC_LIMITS } from '../../tactic/limits';
import { editResponse, editServer } from '../../testing/editorFixtures';
import { settle } from '../../testing/fakeServer';
import { EXAMPLE } from '../../testing/tacticFixtures';
import { tacticStore } from '../../testing/tacticStore';

// Plan step 9, section 6, test 2: while something is carried the screen shows where it would land
// and the document stays as it is; the drop makes one change, a cancel none, and no draft is sent
// meanwhile. jsdom lays nothing out, so the library cannot drag here: its provider's handlers are
// called with the library's events (e2e/editor-dnd.spec.ts drags for real).

type Handlers = Required<
  Pick<
    ComponentProps<typeof DragDropProvider>,
    'onBeforeDragStart' | 'onDragStart' | 'onDragOver' | 'onDragMove' | 'onDragEnd'
  >
>;

// The steps' provider (the one with onDragOver) and the palette's (onDragMove, no onDragOver).
const library = vi.hoisted(() => ({ handlers: null as unknown, palette: null as unknown }));

vi.mock('@dnd-kit/react', async (original) => {
  const actual = await original<typeof import('@dnd-kit/react')>();
  return {
    ...actual,
    DragDropProvider: (props: ComponentProps<typeof actual.DragDropProvider>) => {
      if (props.onDragOver) library.handlers = props;
      else if (props.onDragMove) library.palette = props;
      return <actual.DragDropProvider {...props} />;
    },
  };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, 'elementFromPoint');
});

/** The editor over a server that keeps the tactic, with the clock in the test's hands. */
async function openEditor(content: TacticDocument = EXAMPLE) {
  const base = editResponse(content);
  const store = tacticStore(base.tactic);
  const stored = globalThis.fetch;
  editServer({}, base);
  const loaded = globalThis.fetch;
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
    String(input).startsWith('/api/v1/tactics/T1') ? stored(input, init) : loaded(input, init),
  );
  const router = createMemoryRouter(routes, { initialEntries: ['/tactics/T1/edit'] });
  render(<App router={router} />);
  await screen.findByRole('textbox', { name: '택틱 제목' });
  await act(() => settle());
  // Date too: the autosave sends at once what has waited for its longest wait.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], shouldAdvanceTime: false });
  return store;
}

async function wait(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
    for (let turn = 0; turn < 20; turn++) await new Promise((resolve) => setImmediate(resolve));
  });
}

/** The cards and dividers drawn, and the blocks each draws, as "s1:b1,b2". */
const shown = () =>
  [...document.querySelectorAll('.edit-steps > li')].map((item) => {
    const step = item.querySelector('[data-focus^="step-"]')?.getAttribute('data-focus');
    const blocks = [...item.querySelectorAll('.block-list > li:not([data-away])')].map((each) => {
      if (each.classList.contains('block-slot')) return '_';
      const button = each.querySelector('[data-focus^="block-"]');
      return button?.getAttribute('data-focus')?.slice('block-'.length) ?? 'x';
    });
    return `${step?.slice('step-'.length)}:${blocks.join(',')}`;
  });

const AS_IT_IS = ['s1:x,x', 's2:x,x', 's3:', 's4:x,x'];

type Draft = { tactic: { document: TacticDocument } };
const kept = (store: ReturnType<typeof tacticStore>) =>
  (store.row.draft as Draft | null)?.tactic.document.parties[0].steps.map(
    (step) =>
      `${step.id}:${step.kind === 'card' ? step.blocks.map((block) => block.id).join(',') : ''}`,
  );

/** As the library names them: a step by "step:<id>", a block by its id. */
const sourceId = (data: { kind?: string; stepId?: string; blockId?: string }) =>
  data.kind === 'step' ? `step:${data.stepId}` : data.blockId;

const operation = (
  data: { kind: string; stepId: string; blockId?: string },
  { keys = false, target }: { keys?: boolean; target?: string } = {},
) => ({
  source: { id: sourceId(data), data, element: document.body },
  target: target ? { id: target } : null,
  activatorEvent: { type: keys ? 'keydown' : 'pointerdown' },
  position: { current: { x: 0, y: 0 } },
  canceled: false,
});

/** Calls a handler of the provider as the library would. */
async function call<K extends keyof Handlers>(name: K, event: object) {
  await act(async () => {
    const handler = (library.handlers as Handlers)[name] as (event: object) => void;
    handler(event);
  });
}

async function pickUp(data: { kind: string; stepId: string; blockId?: string }, keys = false) {
  await call('onBeforeDragStart', { operation: operation(data, { keys }) });
  await call('onDragStart', { operation: operation(data, { keys }) });
}

const drop = (
  data: { kind: string; stepId: string; blockId?: string },
  canceled = false,
  keys = false,
) => call('onDragEnd', { operation: operation(data, { keys }), canceled });

/** The mouse let go at [x], [y]: the library ends the drag with this event. */
const release = (x: number, y: number) =>
  ({ type: 'pointerup', clientX: x, clientY: y }) as unknown as PointerEvent;

/** A drop let go at [x], [y] before the library handled the pointer's last moves. */
const dropAt = (data: { kind: string; stepId: string; blockId?: string }, x: number, y: number) =>
  call('onDragEnd', { operation: operation(data), canceled: false, nativeEvent: release(x, y) });

/**
 * The page scrolls under a still pointer (the library's auto-scroll) and the steps follow it, but
 * React has not drawn the new place yet when the mouse is let go: the scroll is sent outside act().
 */
const scrollUnderPointer = () => window.dispatchEvent(new Event('scroll'));

/** A move the library handled that React has not drawn yet: sent outside act(). */
const moveNotDrawn = (to: { x: number; y: number }, operation: object) =>
  ((library.handlers as Handlers).onDragMove as (event: object) => void)({ operation, to });

/** Every box drawn 100px down, as after a scroll: a point at 10 is above them all. */
function boxesMovedDown() {
  const box = { x: 0, y: 100, top: 100, bottom: 110, left: 0, right: 0, width: 0, height: 10 };
  return vi
    .spyOn(Element.prototype, 'getBoundingClientRect')
    .mockReturnValue({ ...box, toJSON: () => box } as DOMRect);
}

const typeTitle = (title: string) =>
  fireEvent.change(screen.getByRole('textbox', { name: '택틱 제목' }), {
    target: { value: title },
  });

const STEP = { kind: 'step', stepId: 's1' };
const overStep = (target: string) =>
  call('onDragOver', {
    operation: operation(STEP, { keys: true, target: `step:${target}` }),
    preventDefault() {},
  });

describe('dragging a card', () => {
  it('shows its place, sends nothing while carried and makes one change at the drop', async () => {
    const store = await openEditor();
    // An edit is waiting to be sent when the card is picked up.
    typeTitle('끌기 전 제목');
    await pickUp(STEP, true);
    await overStep('s2');

    expect(shown()).toEqual(['s2:x,x', 's1:x,x', 's3:', 's4:x,x']);
    await wait(60_000);
    expect(store.writes()).toEqual([]);

    // The drop, and the timers that are due before React draws it: what has waited longer than the
    // autosave's longest wait goes at once, and must already be the content after the drop.
    await act(async () => {
      const end = (library.handlers as Handlers).onDragEnd as (event: object) => void;
      end({ operation: operation(STEP, { keys: true }), canceled: false });
      await vi.advanceTimersByTimeAsync(0);
    });
    await wait(0);
    expect(shown()).toEqual(['s2:x,x', 's1:x,x', 's3:', 's4:x,x']);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('6.5 카드 드래그, 2번째');
    await wait(2_000);
    // One draft, of the content after the drop: the one from before was not sent.
    expect(store.writes()).toEqual(['draft 끌기 전 제목 @3']);
    expect(kept(store)).toEqual(['s2:b3,b4', 's1:b1,b2', 's3:', 's4:b5,b6']);
  });

  // A release before the next frame: the library has not handled the pointer's last moves, so the
  // place is read where the mouse was let go. jsdom draws every box at 0, so a point above 0 is
  // before every step and one below is after them all.
  it('lands where the mouse was let go, not where the last frame was', async () => {
    await openEditor();
    document.elementFromPoint = () => document.querySelector('.edit-steps');
    await pickUp(STEP);
    // The carried card, which the library marks, is not counted.
    document.getElementById('card-s1')?.closest('li')?.setAttribute('data-dnd-dragging', '');
    await call('onDragMove', { operation: operation(STEP), to: { x: 10, y: -10 } });
    await dropAt(STEP, 10, 10);

    expect(shown()).toEqual(['s2:x,x', 's3:', 's4:x,x', 's1:x,x']);
  });

  // QA 343: let go while the page scrolls by itself, the card lands where its place was drawn.
  it('lands where its place was drawn when the page scrolled under a still pointer', async () => {
    await openEditor();
    document.elementFromPoint = () => document.querySelector('.edit-steps');
    await pickUp(STEP);
    document.getElementById('card-s1')?.closest('li')?.setAttribute('data-dnd-dragging', '');
    await call('onDragMove', { operation: operation(STEP), to: { x: 10, y: 10 } });
    expect(shown()).toEqual(['s2:x,x', 's3:', 's4:x,x', 's1:x,x']);
    const moved = boxesMovedDown();
    scrollUnderPointer();
    await dropAt(STEP, 10, 10);
    moved.mockRestore();

    expect(shown()).toEqual(['s2:x,x', 's3:', 's4:x,x', 's1:x,x']);
  });

  // Review 351: moved within its place, then held while the page scrolled: still where it is.
  it('lands where its place was drawn when moved within it, then held while the page scrolled', async () => {
    await openEditor();
    document.elementFromPoint = () => document.querySelector('.edit-steps');
    await pickUp(STEP);
    document.getElementById('card-s1')?.closest('li')?.setAttribute('data-dnd-dragging', '');
    await call('onDragMove', { operation: operation(STEP), to: { x: 10, y: 10 } });
    await call('onDragMove', { operation: operation(STEP), to: { x: 10, y: 14 } });
    const moved = boxesMovedDown();
    scrollUnderPointer();
    await dropAt(STEP, 10, 14);
    moved.mockRestore();

    expect(shown()).toEqual(['s2:x,x', 's3:', 's4:x,x', 's1:x,x']);
  });

  // QA 351: a jump the library handled but React had not drawn, let go at once, is not still.
  it('lands where it was let go after a move not drawn yet', async () => {
    await openEditor();
    document.elementFromPoint = () => document.querySelector('.edit-steps');
    await pickUp(STEP);
    document.getElementById('card-s1')?.closest('li')?.setAttribute('data-dnd-dragging', '');
    await call('onDragMove', { operation: operation(STEP), to: { x: 10, y: -10 } });
    moveNotDrawn({ x: 10, y: 10 }, operation(STEP));
    await dropAt(STEP, 10, 10);

    expect(shown()).toEqual(['s2:x,x', 's3:', 's4:x,x', 's1:x,x']);
  });

  it('changes nothing when let be', async () => {
    const store = await openEditor();
    await pickUp(STEP, true);
    await overStep('s4');
    await drop(STEP, true, true);

    expect(shown()).toEqual(AS_IT_IS);
    expect(screen.queryByText('저장하지 않은 편집 내용이 있습니다')).toBeNull();
    await wait(60_000);
    expect(store.writes()).toEqual([]);
  });

  it('sends again after a cancel what waited for the drag', async () => {
    const store = await openEditor();
    typeTitle('기다린 제목');
    await pickUp(STEP);
    await wait(60_000);
    await drop(STEP, true);
    await wait(2_000);

    expect(store.writes()).toEqual(['draft 기다린 제목 @3']);
  });
});

const BLOCK = { kind: 'block', stepId: 's1', blockId: 'b1' };

/** Puts the pointer over the card [stepId], past its blocks. */
async function pointAt(stepId: string) {
  const card = document.getElementById(`card-${stepId}`) as HTMLElement;
  document.elementFromPoint = () => card;
  await call('onDragMove', { operation: operation(BLOCK), to: { x: 10, y: 10 } });
}

async function chooseFirstCard() {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: '코스트 6.5' }));
  });
}

describe('dragging a block', () => {
  it('draws its empty place in the card it would land in, and moves it at the drop', async () => {
    const store = await openEditor();
    await chooseFirstCard();
    await pickUp(BLOCK);
    await pointAt('s2');

    expect(shown()).toEqual(['s1:b2', 's2:x,x,_', 's3:', 's4:x,x']);
    expect(document.getElementById('card-s2')?.classList).toContain('is-drop-card');
    await wait(60_000);
    expect(store.writes()).toEqual([]);

    await drop(BLOCK);
    // The block's new card is the chosen one.
    expect(shown()).toEqual(['s1:x', 's2:b3,b4,b1', 's3:', 's4:x,x']);
    expect(document.getElementById('card-s2')?.classList).toContain('is-editing');
    expect(document.querySelector('.block-slot, .is-drop-card')).toBeNull();
    await wait(2_000);
    expect(kept(store)).toEqual(['s1:b2', 's2:b3,b4,b1', 's3:', 's4:b5,b6']);
    expect(store.writes()).toHaveLength(1);
  });

  it('lands in the card where the mouse was let go, not where the last frame was', async () => {
    await openEditor();
    await chooseFirstCard();
    await pickUp(BLOCK);
    await pointAt('s2');
    const s4 = document.getElementById('card-s4') as HTMLElement;
    document.elementFromPoint = () => s4;
    await dropAt(BLOCK, 30, 30);

    expect(shown()).toEqual(['s1:x', 's2:x,x', 's3:', 's4:b5,b6,b1']);
  });

  // QA 343: the page scrolled under a still pointer, and the steps followed it before React drew
  // them. A pointer let go within 2px of where it was is still: the place drawn is the drop's.
  it.each([
    ['at the same point', 10, 10, 's2'],
    ['a pixel and a half off', 11.5, 9, 's2'],
    ['3px off, moved', 13, 10, 's4'],
  ])(
    'lands in the card drawn when the page scrolled under a pointer let go %s',
    async (_, x, y, to) => {
      await openEditor();
      await chooseFirstCard();
      await pickUp(BLOCK);
      await pointAt('s2');
      const s4 = document.getElementById('card-s4') as HTMLElement;
      document.elementFromPoint = () => s4;
      scrollUnderPointer();
      await dropAt(BLOCK, x, y);

      expect(shown()).toEqual(
        to === 's2'
          ? ['s1:x', 's2:b3,b4,b1', 's3:', 's4:x,x']
          : ['s1:x', 's2:x,x', 's3:', 's4:b5,b6,b1'],
      );
    },
  );

  it('lands where its place was drawn when moved within it, then held while the page scrolled', async () => {
    await openEditor();
    await chooseFirstCard();
    await pickUp(BLOCK);
    await pointAt('s2');
    await call('onDragMove', { operation: operation(BLOCK), to: { x: 10, y: 14 } });
    const s4 = document.getElementById('card-s4') as HTMLElement;
    document.elementFromPoint = () => s4;
    scrollUnderPointer();
    await dropAt(BLOCK, 10, 14);

    expect(shown()).toEqual(['s1:x', 's2:b3,b4,b1', 's3:', 's4:x,x']);
  });

  it('lands where it was let go after a move not drawn yet', async () => {
    await openEditor();
    await chooseFirstCard();
    await pickUp(BLOCK);
    await pointAt('s2');
    const s4 = document.getElementById('card-s4') as HTMLElement;
    document.elementFromPoint = () => s4;
    moveNotDrawn({ x: 20, y: 20 }, operation(BLOCK));
    await dropAt(BLOCK, 20, 20);

    expect(shown()).toEqual(['s1:x', 's2:x,x', 's3:', 's4:b5,b6,b1']);
  });

  it('keeps it chosen when it was the chosen block', async () => {
    await openEditor();
    await chooseFirstCard();
    const block = () => document.querySelector('[data-focus="block-b1"]') as HTMLElement;
    await act(async () => {
      fireEvent.click(block());
    });
    await pickUp(BLOCK);
    await pointAt('s4');
    await drop(BLOCK);

    expect(block().getAttribute('aria-pressed')).toBe('true');
    expect(block().closest('li[data-drop-card]')?.id).toBe('card-s4');
  });

  it('stays where it was over a full card', async () => {
    const full = structuredClone(EXAMPLE);
    (full.parties[0].steps[1] as CardStep).blocks = Array.from(
      { length: TACTIC_LIMITS.BLOCKS_PER_CARD },
      (_, n) => ({ type: 'custom', id: `f${n}`, label: `${n}` }),
    );
    const store = await openEditor(full);
    await chooseFirstCard();
    await pickUp(BLOCK);
    await pointAt('s2');

    expect(document.querySelector('.block-slot, .is-drop-card, [data-away]')).toBeNull();
    await drop(BLOCK);
    await wait(60_000);
    expect(store.writes()).toEqual([]);
  });
});

// A palette chip carried to the steps (T13). jsdom draws every box at 0: a point above 0 is over the
// list before every step, one below it after them all, and one at x 50 off the steps box.
describe('dragging a palette chip', () => {
  const CHIP = {
    item: { block: { type: 'custom', label: '끌어 온 블록' }, words: '끌어 온 블록' },
    tap: () => {},
  };
  const chip = (data: object = CHIP, current = { x: 10, y: 10 }) => ({
    source: { id: 'chip', data },
    activatorEvent: { type: 'pointerdown' },
    position: { initial: { x: 0, y: 0 }, current },
  });
  const palette = <K extends keyof Handlers>(name: K, event: object) =>
    act(async () => {
      ((library.palette as Handlers)[name] as (event: object) => void)(event);
    });
  const spoken = () =>
    document.querySelector('p[aria-live="polite"].visually-hidden')?.textContent ?? '';

  async function carry(to: { x: number; y: number }) {
    document.elementFromPoint = (x) =>
      x === 50 ? document.body : document.querySelector('.edit-steps');
    await palette('onDragStart', { operation: chip() });
    await palette('onDragMove', { operation: chip(), to });
  }
  const letGo = (x: number, y: number, data?: object, current?: { x: number; y: number }) =>
    palette('onDragEnd', {
      operation: chip(data, current),
      canceled: false,
      nativeEvent: release(x, y),
    });

  it('lands where the mouse was let go, not where the last frame was', async () => {
    await openEditor();
    await carry({ x: 10, y: -10 });
    expect(document.querySelectorAll('.step-new-slot')).toHaveLength(1);
    await letGo(10, 10);

    // The new card's id is a fresh one.
    expect(shown().slice(0, 4)).toEqual(AS_IT_IS);
    expect(shown()).toHaveLength(5);
    expect(spoken()).toBe('끌어 온 블록 블록을 새 카드에 담아 5번째에 추가했습니다.');
  });

  // QA 343: the page scrolled the steps off the box under a still pointer before React drew it.
  it('lands where its bar was drawn when the page scrolled under a still pointer', async () => {
    await openEditor();
    await carry({ x: 10, y: -10 });
    expect(document.querySelectorAll('.step-new-slot')).toHaveLength(1);
    document.elementFromPoint = () => document.body;
    scrollUnderPointer();
    await letGo(10, -10);

    expect(spoken()).toBe('끌어 온 블록 블록을 새 카드에 담아 1번째에 추가했습니다.');
    expect(shown()).toHaveLength(5);
  });

  it('lands where its bar was drawn when moved within its place, then held while the page scrolled', async () => {
    await openEditor();
    await carry({ x: 10, y: -10 });
    await palette('onDragMove', { operation: chip(), to: { x: 10, y: -14 } });
    document.elementFromPoint = () => document.body;
    scrollUnderPointer();
    await letGo(10, -14);

    expect(spoken()).toBe('끌어 온 블록 블록을 새 카드에 담아 1번째에 추가했습니다.');
  });

  it('lands where it was let go after a move not drawn yet', async () => {
    await openEditor();
    await carry({ x: 10, y: -10 });
    ((library.palette as Handlers).onDragMove as (event: object) => void)({
      operation: chip(),
      to: { x: 10, y: 10 },
    });
    await letGo(10, 10);

    expect(spoken()).toBe('끌어 온 블록 블록을 새 카드에 담아 5번째에 추가했습니다.');
  });

  it('is not lost when the last frame was still off the steps box', async () => {
    await openEditor();
    await carry({ x: 50, y: 10 });
    expect(document.querySelector('.step-new-slot')).toBeNull();
    await letGo(10, 10);

    expect(spoken()).toBe('끌어 온 블록 블록을 새 카드에 담아 5번째에 추가했습니다.');
  });

  it('adds nothing let go off the steps box, though the last frame was on it', async () => {
    const store = await openEditor();
    await carry({ x: 10, y: 10 });
    await letGo(50, 10);

    expect(shown()).toEqual(AS_IT_IS);
    expect(spoken()).toBe('');
    await wait(60_000);
    expect(store.writes()).toEqual([]);
  });

  it('adds nothing when Esc cancels it', async () => {
    const store = await openEditor();
    await carry({ x: 10, y: 10 });
    await palette('onDragEnd', {
      operation: chip(),
      canceled: true,
      nativeEvent: { type: 'keydown', key: 'Escape' },
    });

    expect(shown()).toEqual(AS_IT_IS);
    await wait(60_000);
    expect(store.writes()).toEqual([]);
  });

  it('is a tap let go where it was held, and a drop let go elsewhere before a frame', async () => {
    await openEditor();
    const tap = vi.fn();
    await carry({ x: 10, y: 10 });
    await letGo(3, 3, { ...CHIP, tap }, { x: 0, y: 0 });
    expect(tap).toHaveBeenCalledTimes(1);
    expect(shown()).toEqual(AS_IT_IS);

    // No frame handled a move (the place the library holds is still the first): the release says
    // it was a drag.
    await carry({ x: 10, y: 10 });
    await letGo(10, 10, { ...CHIP, tap }, { x: 0, y: 0 });
    expect(tap).toHaveBeenCalledTimes(1);
    expect(spoken()).toBe('끌어 온 블록 블록을 새 카드에 담아 5번째에 추가했습니다.');
  });
});

describe('"앞으로" and "뒤로" past a card', () => {
  const tool = (name: '앞으로' | '뒤로') => screen.getByRole('button', { name });
  const choose = async (id: string) => {
    await act(async () => {
      fireEvent.click(document.querySelector(`[data-focus="block-${id}"]`) as HTMLElement);
    });
  };

  it("go to the neighbour card, say where, and keep the focus and the block's choice", async () => {
    await openEditor();
    await chooseFirstCard();
    await choose('b2');
    expect(tool('뒤로').getAttribute('aria-describedby')).toBeTruthy();
    expect(screen.getByText('다음 카드(03:30.000)의 처음으로 갑니다.')).toBeTruthy();

    await act(async () => {
      fireEvent.click(tool('뒤로'));
    });

    expect(shown()).toEqual(['s1:x', 's2:b2,b3,b4', 's3:', 's4:x,x']);
    expect(screen.getByText('03:30.000 카드의 처음으로 옮겼습니다.')).toBeTruthy();
    expect(document.activeElement).toBe(tool('뒤로'));
    expect(document.querySelector('[data-focus="block-b2"]')?.getAttribute('aria-pressed')).toBe(
      'true',
    );

    // Within the card the words say the place alone.
    await act(async () => {
      fireEvent.click(tool('뒤로'));
    });
    expect(screen.getByText('2번째로 옮겼습니다.')).toBeTruthy();
    expect(shown()[1]).toBe('s2:b3,b2,b4');
  });

  it("are off at the party's ends, and say why over a full card", async () => {
    const full = structuredClone(EXAMPLE);
    (full.parties[0].steps[1] as CardStep).blocks = Array.from(
      { length: TACTIC_LIMITS.BLOCKS_PER_CARD },
      (_, n) => ({ type: 'custom', id: `f${n}`, label: `${n}` }),
    );
    await openEditor(full);
    await chooseFirstCard();
    await choose('b1');
    expect(tool('앞으로').getAttribute('aria-disabled')).toBe('true');
    expect(tool('앞으로').getAttribute('aria-describedby')).toBeNull();

    await choose('b2');
    expect(tool('뒤로').getAttribute('aria-disabled')).toBe('true');
    const why = document.getElementById(tool('뒤로').getAttribute('aria-describedby') as string);
    expect(why?.textContent).toBe('03:30.000 카드에 블록이 30개라 옮길 수 없습니다.');
    expect(why?.className).toBe('choice-why');
    await act(async () => {
      fireEvent.click(tool('뒤로'));
    });
    expect(shown()[0]).toBe('s1:b1,b2');
  });
});

// direction.md 29.6: the block tools of the card being edited.
describe('the block tools', () => {
  const block = (id: string) =>
    document.querySelector(`[data-focus="block-${id}"]`) as HTMLButtonElement;
  const choose = async (id: string) => {
    await act(async () => {
      fireEvent.click(block(id));
    });
  };
  const press = async (element: Element, init: KeyboardEventInit = {}) => {
    await act(async () => {
      fireEvent.keyDown(element, init);
    });
  };

  it('deletes the whole action with the red ×, and the focus goes to the next block', async () => {
    await openEditor();
    await chooseFirstCard();
    const remove = screen.getByRole('button', { name: 'EX 시험학생이(수영복) 블록 삭제' });
    await act(async () => {
      fireEvent.click(remove);
    });

    expect(shown()[0]).toBe('s1:b2');
    // In the steps header's status line, and said once (direction.md 29.8, C13).
    expect(document.querySelector('.steps-status')?.textContent).toBe('블록을 삭제했습니다.');
    expect(document.querySelector('[aria-live="polite"].visually-hidden')?.textContent).toBe(
      '블록을 삭제했습니다.',
    );
    expect(document.activeElement).toBe(block('b2'));
    // No undo notice (direction.md 29.6): the document undo covers it.
    expect(screen.queryByRole('button', { name: '되돌리기' })).toBeNull();
  });

  // T8: the block button has no keys of its own; × and ‹ › do these, and Ctrl+Z takes them back.
  it('does nothing on Delete, Backspace or Alt+←/→ on the block button', async () => {
    await openEditor();
    await chooseFirstCard();
    block('b1').focus();
    for (const init of [
      { key: 'Delete' },
      { key: 'Backspace' },
      { key: 'ArrowRight', altKey: true },
      { key: 'ArrowLeft', altKey: true },
    ]) {
      await press(block('b1'), init);
    }
    expect(shown()[0]).toBe('s1:b1,b2');
    expect(document.activeElement).toBe(block('b1'));
  });

  it('keeps the focus on the pressed ‹, or on the block once ‹ is off', async () => {
    await openEditor();
    await chooseFirstCard();
    await choose('b2');
    const earlier = () => screen.getByRole('button', { name: '앞으로' });
    await act(async () => {
      fireEvent.click(earlier());
    });
    // At the party's first place ‹ is off: the focus goes to the block button.
    expect(shown()[0]).toBe('s1:b2,b1');
    expect(earlier().getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(block('b2'));

    const later = () => screen.getByRole('button', { name: '뒤로' });
    await act(async () => {
      fireEvent.click(later());
    });
    expect(shown()[0]).toBe('s1:b1,b2');
    expect(document.activeElement).toBe(later());
  });

  it('shows the tools in the order block, "−", ×, then ‹ › on the chosen block', async () => {
    await openEditor();
    await chooseFirstCard();
    await choose('b1');
    const item = block('b1').closest('li') as HTMLElement;
    const order = [...item.querySelectorAll('button')].map(
      (button) => button.getAttribute('aria-label') ?? 'block',
    );
    expect(order).toEqual([
      'block',
      'EX 시험학생이(수영복) 대상 시험학생일 빼기',
      'EX 시험학생이(수영복) 블록 삭제',
      '앞으로',
      '뒤로',
    ]);
    expect(screen.getByText('끌어서 옮기거나, 고른 블록의 ‹ ›로 옮깁니다.')).toBeTruthy();
    expect(screen.queryByRole('group', { name: '선택한 블록 도구' })).toBeNull();
  });
});
