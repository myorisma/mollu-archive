import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ZoomFrame } from './ZoomFrame';

// The 전신 frame (direction.md 68.13) on a made-up 2000 × 2000 picture in a 400 × 600 frame: the
// whole picture is 400 × 400, so one 확대 (× 1.5, 600 × 600) cuts only the sides and a second
// (900 × 900) cuts top and bottom too.

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly callback: ResizeObserverCallback) {}
      observe() {
        this.callback(
          [{ contentRect: { width: 400, height: 600 } } as ResizeObserverEntry],
          this as unknown as ResizeObserver,
        );
      }
      disconnect() {}
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function draw() {
  render(<ZoomFrame src="/made-up.webp" onError={() => {}} />);
  const img = document.querySelector('.sd-zoom img') as HTMLImageElement;
  Object.defineProperty(img, 'naturalWidth', { value: 2000 });
  Object.defineProperty(img, 'naturalHeight', { value: 2000 });
  fireEvent.load(img);
  return screen.getByRole('group', { name: /^전신 그림/ });
}

const button = (name: string) => screen.getByRole('button', { name });
const transform = () => (document.querySelector('.sd-zoom img') as HTMLElement).style.transform;

/** A pointer event with its coordinates (jsdom has no PointerEvent). */
function pointer(type: string, target: Element, init: Record<string, number | string>) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true });
  for (const [key, value] of Object.entries(init)) Object.defineProperty(event, key, { value });
  act(() => {
    target.dispatchEvent(event);
  });
}

describe('ZoomFrame', () => {
  it('opens by a still press, Enter and 「크게 보기」, not by a drag or a pinch', () => {
    const onOpen = vi.fn();
    render(<ZoomFrame src="/made-up.webp" onError={() => {}} onOpen={onOpen} />);
    const frame = screen.getByRole('group', { name: /^전신 그림/ });
    const at = (type: string, id: number, x: number) =>
      pointer(type, frame, { pointerId: id, clientX: x, clientY: 0, button: 0, buttons: 1 });
    at('pointerdown', 1, 0);
    at('pointermove', 1, 6);
    at('pointerup', 1, 6);
    fireEvent.click(frame);
    at('pointerdown', 1, 0);
    at('pointerdown', 2, 50);
    at('pointerup', 2, 50);
    at('pointerup', 1, 0);
    fireEvent.click(frame);
    expect(onOpen).not.toHaveBeenCalled();
    at('pointerdown', 1, 0);
    at('pointermove', 1, 5);
    at('pointerup', 1, 5);
    fireEvent.click(frame);
    fireEvent.keyDown(frame, { key: 'Enter' });
    fireEvent.click(button('크게 보기'));
    fireEvent.keyDown(button('확대'), { key: 'Enter' });
    expect(onOpen).toHaveBeenCalledTimes(3);
  });

  it('lets one finger scroll the page while only the sides are cut', () => {
    const frame = draw();
    fireEvent.click(button('확대'));
    expect(frame.getAttribute('aria-label')).toBe('전신 그림, 150%');
    expect(frame.classList.contains('is-cut')).toBe(true);
    // Sideways only: the page keeps vertical one-finger scrolling (touch-action pan-y).
    expect(frame.classList.contains('is-pan')).toBe(false);
    fireEvent.click(button('확대'));
    expect(frame.classList.contains('is-pan')).toBe(true);
  });

  it('forgets a mouse press released outside the frame', () => {
    const frame = draw();
    // Pressed while the picture is whole, released somewhere else (no pointerup here).
    pointer('pointerdown', frame, {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 10,
      clientY: 10,
      buttons: 1,
    });
    fireEvent.click(button('확대'));
    fireEvent.click(button('확대'));
    const before = transform();
    // A plain hover afterwards moves nothing.
    pointer('pointermove', frame, {
      pointerId: 1,
      pointerType: 'mouse',
      clientX: 60,
      clientY: 60,
      buttons: 0,
    });
    expect(transform()).toBe(before);
  });

  it('keeps 축소 and 처음 크기 focusable at their limit, marked aria-disabled', () => {
    draw();
    for (const name of ['축소', '처음 크기']) {
      expect(button(name)).toHaveProperty('disabled', false);
      expect(button(name).getAttribute('aria-disabled')).toBe('true');
    }
    fireEvent.click(button('축소'));
    expect(screen.getByRole('group', { name: '전신 그림, 100%' })).toBeTruthy();
    fireEvent.click(button('확대'));
    expect(button('처음 크기').getAttribute('aria-disabled')).toBe('false');
    fireEvent.click(button('처음 크기'));
    expect(screen.getByRole('group', { name: '전신 그림, 100%' })).toBeTruthy();
  });

  it('leaves Ctrl + / − / 0 to the browser', () => {
    const frame = draw();
    for (const key of ['+', '=', '-', '0']) {
      // fireEvent returns false when the default was prevented.
      expect(fireEvent.keyDown(frame, { key, ctrlKey: true })).toBe(true);
      expect(fireEvent.keyDown(frame, { key, metaKey: true })).toBe(true);
    }
    expect(fireEvent.keyDown(frame, { key: '+' })).toBe(false);
    expect(screen.getByRole('group', { name: '전신 그림, 150%' })).toBeTruthy();
  });

  it('counts every Ctrl + wheel step, by how far the wheel turned', () => {
    const frame = draw();
    act(() => {
      // Two steps in one frame, before a render.
      frame.dispatchEvent(
        new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, cancelable: true }),
      );
      frame.dispatchEvent(
        new WheelEvent('wheel', { deltaY: -100, ctrlKey: true, cancelable: true }),
      );
    });
    expect(screen.getByRole('group', { name: '전신 그림, 156%' })).toBeTruthy();
    // A trackpad pinch turns a little at a time: a little zoom.
    act(() => {
      frame.dispatchEvent(new WheelEvent('wheel', { deltaY: 10, ctrlKey: true, cancelable: true }));
    });
    expect(screen.getByRole('group', { name: '전신 그림, 153%' })).toBeTruthy();
  });
});
