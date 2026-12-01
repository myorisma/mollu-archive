// @vitest-environment jsdom
import type { DragOverEvent } from '@dnd-kit/react';
import { afterEach, describe, expect, it } from 'vitest';
import { blockAt, dragged, overIndex, stepDragId, stepTarget } from './readDrop';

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
});
