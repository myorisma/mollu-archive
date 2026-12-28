// @vitest-environment jsdom
import type { DragOverEvent } from '@dnd-kit/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  blockAt,
  dragged,
  newBlockAt,
  newCardBar,
  overIndex,
  sourceSize,
  stepDragId,
  stepTarget,
} from './readDrop';

// Plan step 9, section 6: the one reader of the library's events, given their shapes and a screen.

const operation = (source: string | null, target: string | null, data?: unknown) =>
  ({
    source: source === null ? null : { id: source, data },
    target: target === null ? null : { id: target },
  }) as unknown as DragOverEvent['operation'];

const event = (source: string, target: string | null) =>
  ({
    operation: { ...operation(source, target), canceled: false },
    preventDefault() {},
    defaultPrevented: false,
  }) as unknown as DragOverEvent;

const ORDER = ['a', 'b', 'c'];

describe('what is dragged', () => {
  it('is what the draggable carries', () => {
    const block = { kind: 'block', stepId: 's1', blockId: 'b1' };
    expect(dragged(operation('b1', null, block))).toEqual(block);
    expect(dragged(operation('x', null, { other: true }))).toBeNull();
    expect(dragged(operation(null, null))).toBeNull();
  });
});

describe('where a dragged step goes', () => {
  it('is the place of the step it is over', () => {
    expect(stepTarget(event(stepDragId('a'), stepDragId('c')), ORDER)).toBe(2);
    expect(stepTarget(event(stepDragId('c'), stepDragId('a')), ORDER)).toBe(0);
    expect(overIndex(operation(stepDragId('a'), stepDragId('b')), ORDER)).toBe(1);
  });

  it('is nowhere new over itself or over nothing', () => {
    expect(stepTarget(event(stepDragId('a'), stepDragId('a')), ORDER)).toBeNull();
    expect(stepTarget(event(stepDragId('a'), null), ORDER)).toBeNull();
    expect(overIndex(operation(stepDragId('a'), stepDragId('a')), ORDER)).toBeNull();
    expect(overIndex(operation(stepDragId('a'), 'step:gone'), ORDER)).toBeNull();
  });
});

describe('the card and index under a dragged block', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    Reflect.deleteProperty(document, 'elementFromPoint');
  });

  const box = (element: Element, left: number) => {
    element.getBoundingClientRect = () =>
      ({ left, right: left + 100, top: 0, bottom: 40 }) as DOMRect;
  };

  /** A card with the carried block, two others and the empty place last. */
  function screen() {
    document.body.innerHTML = `
      <ol id="list"><li data-drop-card="s1"><ol class="block-list">
        <li class="block" data-drag-source="true"></li>
        <li class="block" id="one"></li>
        <li class="block" id="two"></li>
        <li class="block-slot"></li>
      </ol><p id="memo"></p></li></ol>
      <ol><li data-drop-card="other" id="elsewhere"></li></ol>
      <p id="outside"></p>`;
    const byId = (id: string) => document.getElementById(id) as HTMLElement;
    box(byId('one'), 0);
    box(byId('two'), 120);
    box(document.querySelector('.block-slot') as Element, 240);
    let hit = 'memo';
    document.elementFromPoint = () => byId(hit);
    return {
      list: byId('list'),
      over: (id: string) => {
        hit = id;
      },
    };
  }

  it('counts the blocks but the carried one', () => {
    const { list } = screen();
    expect(blockAt(list, { x: 10, y: 20 })).toEqual({ stepId: 's1', index: 0 });
    expect(blockAt(list, { x: 130, y: 20 })).toEqual({ stepId: 's1', index: 1 });
    expect(blockAt(list, { x: 10, y: 100 })).toEqual({ stepId: 's1', index: 2 });
  });

  it('keeps the empty place it is over', () => {
    const { list } = screen();
    expect(blockAt(list, { x: 260, y: 20 })).toBe('keep');
  });

  it("is nothing outside the list's cards", () => {
    const { list, over } = screen();
    over('outside');
    expect(blockAt(list, { x: 1, y: 1 })).toBeNull();
    over('elsewhere');
    expect(blockAt(list, { x: 1, y: 1 })).toBeNull();
  });

  // direction.md 56.1: a block without a target in the card being edited is 97px wide with a
  // -53px end margin; only its 44px face is its place in the line.
  it('splits a bare block at the middle of its face, not of its box', () => {
    const { list } = screen();
    for (const id of ['one', 'two']) {
      const element = document.getElementById(id) as HTMLElement;
      const left = id === 'one' ? 0 : 64;
      element.getBoundingClientRect = () =>
        ({ left, right: left + 97, width: 97, top: 0, bottom: 40 }) as DOMRect;
      element.style.marginRight = '-53px';
    }
    // The right half of the first face (22 to 44px) is after it.
    expect(blockAt(list, { x: 30, y: 20 })).toEqual({ stepId: 's1', index: 1 });
    expect(blockAt(list, { x: 20, y: 20 })).toEqual({ stepId: 's1', index: 0 });
    expect(blockAt(list, { x: 95, y: 20 })).toEqual({ stepId: 's1', index: 2 });
  });
});

describe('the size of what is picked up', () => {
  it('is its place in the line: its box less a negative end margin', () => {
    const element = document.body.appendChild(document.createElement('li'));
    element.getBoundingClientRect = () => ({ width: 97, height: 44 }) as DOMRect;
    element.style.marginRight = '-53px';
    const of = (node: HTMLElement) =>
      sourceSize({ source: { element: node } } as unknown as Parameters<typeof sourceSize>[0]);
    expect(of(element)).toEqual({ width: 44, height: 44 });
    element.style.marginRight = '0px';
    expect(of(element)).toEqual({ width: 97, height: 44 });
    element.remove();
  });
});

// T13: where a palette chip over the steps would land.
describe('the place under a palette block', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    Reflect.deleteProperty(document, 'elementFromPoint');
  });

  const place = (element: Element, top: number, bottom: number) => {
    element.getBoundingClientRect = () =>
      ({ left: 0, right: 300, width: 300, top, bottom }) as DOMRect;
  };

  /** Two cards, 100px tall with a gap of 10px, the first with two blocks on one line. */
  function screen() {
    document.body.innerHTML = `
      <div id="area"><ol id="list">
        <li data-drop-card="s1" id="s1"><ol class="block-list">
          <li class="block" id="one"></li><li class="block" id="two"></li>
        </ol></li>
        <li data-drop-card="s2" id="s2"></li>
      </ol><p id="below"></p></div>
      <p id="outside"></p>`;
    const byId = (id: string) => document.getElementById(id) as HTMLElement;
    place(byId('s1'), 0, 100);
    place(byId('s2'), 110, 210);
    place(byId('area'), 0, 420);
    byId('one').getBoundingClientRect = () =>
      ({ left: 0, right: 100, top: 40, bottom: 60 }) as DOMRect;
    byId('two').getBoundingClientRect = () =>
      ({ left: 120, right: 220, top: 40, bottom: 60 }) as DOMRect;
    let hit = 'list';
    document.elementFromPoint = () => byId(hit);
    return {
      area: byId('area'),
      list: byId('list'),
      over: (id: string) => {
        hit = id;
      },
    };
  }

  it('goes into the card it is over, at the place among its blocks', () => {
    const { area, list, over } = screen();
    over('s1');
    expect(newBlockAt(area, list, { x: 10, y: 50 })).toEqual({
      kind: 'card',
      stepId: 's1',
      index: 0,
    });
    expect(newBlockAt(area, list, { x: 250, y: 50 })).toEqual({
      kind: 'card',
      stepId: 's1',
      index: 2,
    });
  });

  it("makes a new card near a card's edge and between cards", () => {
    const { area, list, over } = screen();
    over('s1');
    expect(newBlockAt(area, list, { x: 10, y: 4 })).toEqual({ kind: 'new', at: 0 });
    expect(newBlockAt(area, list, { x: 10, y: 96 })).toEqual({ kind: 'new', at: 1 });
    over('list');
    expect(newBlockAt(area, list, { x: 10, y: 105 })).toEqual({ kind: 'new', at: 1 });
    over('s2');
    expect(newBlockAt(area, list, { x: 10, y: 205 })).toEqual({ kind: 'new', at: 2 });
  });

  it('makes the last card below the steps, and the first in a party with none', () => {
    const { area, list, over } = screen();
    over('below');
    expect(newBlockAt(area, list, { x: 10, y: 400 })).toEqual({ kind: 'new', at: 2 });
    over('area');
    expect(newBlockAt(area, null, { x: 10, y: 40 })).toEqual({ kind: 'new', at: 0 });
  });

  it("draws a new card's bar halfway between steps, or just past the last", () => {
    const { list } = screen();
    expect(newCardBar(list, 1)).toEqual({ top: 105, left: 0, width: 300 });
    expect(newCardBar(list, 2)).toEqual({ top: 214, left: 0, width: 300 });
  });

  it('makes the last card anywhere under the steps box, across its width (QA 1208)', () => {
    const { area, list, over } = screen();
    over('outside');
    expect(newBlockAt(area, list, { x: 10, y: 460 })).toEqual({ kind: 'new', at: 2 });
    expect(newBlockAt(area, null, { x: 10, y: 460 })).toEqual({ kind: 'new', at: 0 });
  });

  it('is nothing off the steps box, beside it or above it', () => {
    const { area, list, over } = screen();
    over('outside');
    expect(newBlockAt(area, list, { x: 10, y: 400 })).toBeNull();
    expect(newBlockAt(area, null, { x: 10, y: 400 })).toBeNull();
    expect(newBlockAt(area, list, { x: 310, y: 460 })).toBeNull();
    expect(newBlockAt(area, list, { x: 10, y: -10 })).toBeNull();
  });
});
