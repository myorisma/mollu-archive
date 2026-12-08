import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FaceTile, LONG_PRESS_MS } from './NameBubble';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const tileOf = (container: HTMLElement) => container.querySelector('.face-tile') as HTMLElement;
const touch = { pointerType: 'touch', clientX: 10, clientY: 10 };

// direction.md 4.2 "이름을 끈 채 누군지 알기".
describe('FaceTile', () => {
  it('is hidden from screen readers, with the name as data and no title', () => {
    const { container } = render(
      <FaceTile name="시로코" main>
        <span>face</span>
      </FaceTile>,
    );

    const tile = tileOf(container);
    expect(tile.getAttribute('aria-hidden')).toBe('true');
    expect(tile.getAttribute('data-name')).toBe('시로코');
    expect(tile.hasAttribute('title')).toBe(false);
    expect(tile.classList.contains('is-main')).toBe(true);
    expect(tile.hasAttribute('data-bubble')).toBe(false);
  });

  it('shows the bubble while a mouse is on the tile', () => {
    const { container } = render(
      <FaceTile name="시로코">
        <span>face</span>
      </FaceTile>,
    );
    const tile = tileOf(container);

    fireEvent.pointerEnter(tile, { pointerType: 'mouse' });
    expect(tile.hasAttribute('data-bubble')).toBe(true);
    fireEvent.pointerLeave(tile, { pointerType: 'mouse' });
    expect(tile.hasAttribute('data-bubble')).toBe(false);
  });

  // WCAG 1.4.13: a bubble that hover or focus brought can be closed without moving the mouse.
  it('closes a hover bubble with Escape', () => {
    const { container } = render(
      <FaceTile name="시로코">
        <span>face</span>
      </FaceTile>,
    );
    const tile = tileOf(container);

    fireEvent.pointerEnter(tile, { pointerType: 'mouse' });
    fireEvent.keyDown(document, { key: 'Enter' });
    expect(tile.hasAttribute('data-bubble')).toBe(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(tile.hasAttribute('data-bubble')).toBe(false);
  });

  it('keeps the bubble its block focus shows closed after Escape, until the focus leaves', () => {
    const { container, getByRole } = render(
      <>
        <button type="button" className="block-press">
          <FaceTile name="시로코" main>
            <span>face</span>
          </FaceTile>
        </button>
        <button type="button">next</button>
      </>,
    );
    const tile = tileOf(container);
    const press = container.querySelector('.block-press') as HTMLButtonElement;

    act(() => press.focus());
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(tile.hasAttribute('data-dismissed')).toBe(true);
    act(() => getByRole('button', { name: 'next' }).focus());
    expect(tile.hasAttribute('data-dismissed')).toBe(false);
  });

  // T8: on top of the editor's card, the bubble takes Esc first; the editor sees it used.
  it('marks the Escape that closes a bubble as used, and no other', () => {
    const { container } = render(
      <FaceTile name="시로코">
        <span>face</span>
      </FaceTile>,
    );
    const tile = tileOf(container);

    expect(fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(true);
    fireEvent.pointerEnter(tile, { pointerType: 'mouse' });
    expect(fireEvent.keyDown(document.body, { key: 'Escape' })).toBe(false);
    expect(tile.hasAttribute('data-bubble')).toBe(false);
  });

  it('leaves Escape alone when the focus is elsewhere', () => {
    const { container } = render(
      <button type="button" className="block-press">
        <FaceTile name="시로코" main>
          <span>face</span>
        </FaceTile>
      </button>,
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(tileOf(container).hasAttribute('data-dismissed')).toBe(false);
  });

  it('shows the bubble after a finger holds the tile, and swallows that click', () => {
    vi.useFakeTimers();
    const onPress = vi.fn();
    const { container } = render(
      <button type="button" onClick={onPress}>
        <FaceTile name="시로코">
          <span>face</span>
        </FaceTile>
      </button>,
    );
    const tile = tileOf(container);

    fireEvent.pointerDown(tile, touch);
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS - 1));
    expect(tile.hasAttribute('data-bubble')).toBe(false);
    act(() => vi.advanceTimersByTime(1));
    expect(tile.hasAttribute('data-bubble')).toBe(true);

    fireEvent.pointerUp(tile, touch);
    fireEvent.click(tile);
    expect(onPress).not.toHaveBeenCalled();

    // The bubble goes a while after the finger lifts, and the next tap is a press again.
    act(() => vi.advanceTimersByTime(2000));
    expect(tile.hasAttribute('data-bubble')).toBe(false);
    fireEvent.pointerDown(tile, touch);
    fireEvent.pointerUp(tile, touch);
    fireEvent.click(tile);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('does not open for a finger that moves away, as in a scroll', () => {
    vi.useFakeTimers();
    const { container } = render(
      <FaceTile name="시로코">
        <span>face</span>
      </FaceTile>,
    );
    const tile = tileOf(container);

    fireEvent.pointerDown(tile, touch);
    fireEvent.pointerMove(tile, { pointerType: 'touch', clientX: 10, clientY: 40 });
    act(() => vi.advanceTimersByTime(LONG_PRESS_MS));
    expect(tile.hasAttribute('data-bubble')).toBe(false);
  });

  it('hands a plain click to the button of the card it lies over', () => {
    const onToggle = vi.fn();
    const { container } = render(
      <div className="tactic-card">
        <button type="button" className="card-toggle" onClick={onToggle}>
          card
        </button>
        <FaceTile name="시로코">
          <span>face</span>
        </FaceTile>
      </div>,
    );

    fireEvent.click(tileOf(container));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});
