import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useFitsWindow } from './useFitsWindow';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('useFitsWindow', () => {
  it('measures the content, not a fixed box, and follows a child that grows', () => {
    const callbacks: ResizeObserverCallback[] = [];
    const observed: Element[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: ResizeObserverCallback) {
          callbacks.push(callback);
        }
        observe(node: Element) {
          observed.push(node);
        }
        disconnect() {}
      },
    );
    vi.stubGlobal('innerHeight', 800);
    const node = document.createElement('div');
    node.append(document.createElement('section'));
    let content = 600;
    // The box keeps a fixed height (a sticky part sized to the window); only its content grows.
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600);
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(() => content);

    const { result } = renderHook(() => useFitsWindow(node, true));
    expect(result.current).toBe(true);
    expect(observed).toContain(node.firstElementChild);

    content = 900;
    act(() => callbacks.at(-1)?.([], {} as ResizeObserver));
    expect(result.current).toBe(false);
  });

  it('follows a child swapped in', async () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal('innerHeight', 800);
    const node = document.createElement('div');
    let content = 600;
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(() => content);
    const { result } = renderHook(() => useFitsWindow(node, true));
    expect(result.current).toBe(true);

    content = 900;
    await act(async () => {
      node.append(document.createElement('section'));
      await Promise.resolve();
    });
    expect(result.current).toBe(false);
  });
});
