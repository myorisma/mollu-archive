import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useVideo, VideoControl, VideoPlayer } from './VideoPlayer';

// The reference video of the read screen head and its mini player (direction.md 5.10c).

const URL = 'https://youtu.be/dQw4w9WgXcQ';
const VIDEO = { id: 'dQw4w9WgXcQ', start: 0 };

/** The IntersectionObserver jsdom lacks: the test calls its callback. */
let seen: ((entries: Partial<IntersectionObserverEntry>[]) => void) | null = null;

class FakeObserver {
  constructor(callback: (entries: Partial<IntersectionObserverEntry>[]) => void) {
    seen = callback;
  }
  observe() {}
  disconnect() {
    seen = null;
  }
}

function setUp(width: number) {
  vi.stubGlobal('IntersectionObserver', FakeObserver);
  vi.stubGlobal('innerWidth', width);
  // The page's width without the scrollbar's room, which the player measures (direction.md 33.2).
  Object.defineProperty(document.documentElement, 'getBoundingClientRect', {
    value: () => ({ width }) as DOMRect,
    configurable: true,
  });
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => {
      const below = /^\(width < (\d+(?:\.\d+)?)rem\)$/.exec(query);
      if (!below) throw new Error(`Cannot read the media query ${query}`);
      return { matches: width < Number(below[1]) * 16, media: query };
    }),
  );
}

function Player() {
  const video = useVideo();
  return (
    <>
      <VideoControl url={URL} youTube={VIDEO} video={video} />
      {video.open && <VideoPlayer youTube={VIDEO} url={URL} video={video} />}
      <p className="after">작성자</p>
    </>
  );
}

/** The player's place leaves the view above (or comes back). */
function scrolled(out: boolean) {
  act(() =>
    seen?.([
      {
        isIntersecting: !out,
        boundingClientRect: { bottom: out ? -20 : 300 } as DOMRectReadOnly,
      },
    ]),
  );
}

const box = () => document.querySelector('.read-player') as HTMLElement;
const root = document.documentElement;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the mini player', () => {
  it('docks on a narrow screen, with room and scroll padding for the dock, and comes back', () => {
    setUp(390);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(188);
    render(<Player />);
    fireEvent.click(screen.getByRole('button', { name: '참고 영상' }));
    const frame = screen.getByTitle('참고 영상');

    scrolled(true);
    expect(box().className).toBe('read-player is-mini is-dock');
    // The iframe never moves, so the video keeps playing; the place keeps its height.
    expect(box().contains(frame)).toBe(true);
    expect((box().parentElement as HTMLElement).style.height).toBe('188px');
    expect(root.classList.contains('has-video-dock')).toBe(true);
    expect(root.style.getPropertyValue('--video-dock-pad')).toBe('212px');

    scrolled(false);
    expect(box().className).toBe('read-player');
    expect((box().parentElement as HTMLElement).style.height).toBe('');
    expect(root.classList.contains('has-video-dock')).toBe(false);
    expect(root.style.getPropertyValue('--video-dock-pad')).toBe('');
  });

  it('sits beside the column when the margin leaves 370px after the gap, 370px wide', () => {
    setUp(1280);
    // The column ends at 870px: 1280 - 870 - 32 = 378, so 370.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      right: 870,
    } as DOMRect);
    render(<Player />);
    fireEvent.click(screen.getByRole('button', { name: '참고 영상' }));

    scrolled(true);
    expect(box().className).toBe('read-player is-mini is-side');
    expect(box().style.width).toBe('370px');
    expect(root.classList.contains('has-video-dock')).toBe(false);
  });

  it('docks when the margin is 1px short of 370px', () => {
    setUp(1272);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      right: 870,
    } as DOMRect);
    render(<Player />);
    fireEvent.click(screen.getByRole('button', { name: '참고 영상' }));
    scrolled(true);
    expect(box().className).toBe('read-player is-mini is-side');
    cleanup();

    setUp(1271);
    render(<Player />);
    fireEvent.click(screen.getByRole('button', { name: '참고 영상' }));
    scrolled(true);
    expect(box().className).toBe('read-player is-mini is-dock');
  });

  it('closes from the mini player: the dock’s room goes and the focus goes back unscrolled', () => {
    setUp(390);
    render(<Player />);
    const play = screen.getByRole('button', { name: '참고 영상' });
    fireEvent.click(play);
    scrolled(true);
    expect(root.classList.contains('has-video-dock')).toBe(true);

    const focus = vi.spyOn(play, 'focus');
    fireEvent.click(screen.getByRole('button', { name: '영상 닫기' }));
    expect(document.querySelector('iframe')).toBeNull();
    expect(root.classList.contains('has-video-dock')).toBe(false);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('closes from above the view and scrolls back by what the content moved', () => {
    setUp(390);
    const scrollBy = vi.fn();
    vi.stubGlobal('scrollBy', scrollBy);
    // The place is above the view; the line after it is at 100px, and at -88px once the place
    // (188px) has gone, as in a browser without scroll anchoring.
    let after = 100;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      if (this.classList.contains('read-player-slot')) return { bottom: -20 } as DOMRect;
      if (this.classList.contains('after')) return { top: after } as DOMRect;
      return {} as DOMRect;
    });
    render(<Player />);
    fireEvent.click(screen.getByRole('button', { name: '참고 영상' }));
    scrolled(true);
    const close = screen.getByRole('button', { name: '영상 닫기' });
    expect(close.className).toBe('ig-sub is-compact');
    after = -88;
    // The rect is read at the press, before the place goes; the change stands for its removal.
    const read = vi.mocked(Element.prototype.getBoundingClientRect);
    read.mockImplementationOnce(() => ({ bottom: -20 }) as DOMRect);
    read.mockImplementationOnce(() => ({ top: 100 }) as DOMRect);
    fireEvent.click(close);
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: -188, behavior: 'instant' });
  });

  it('closes from above the view without a scroll where the browser held the content', () => {
    setUp(390);
    const scrollBy = vi.fn();
    vi.stubGlobal('scrollBy', scrollBy);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      if (this.classList.contains('read-player-slot')) return { bottom: -20 } as DOMRect;
      if (this.classList.contains('after')) return { top: 100 } as DOMRect;
      return {} as DOMRect;
    });
    render(<Player />);
    fireEvent.click(screen.getByRole('button', { name: '참고 영상' }));
    scrolled(true);
    fireEvent.click(screen.getByRole('button', { name: '영상 닫기' }));
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it('scrolls by the dock’s room when the dock comes with the page at its end', () => {
    setUp(390);
    const scrollBy = vi.fn();
    vi.stubGlobal('scrollBy', scrollBy);
    vi.stubGlobal('innerHeight', 844);
    vi.stubGlobal('scrollY', 2000 - 844);
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(2000);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(188);
    render(<Player />);
    fireEvent.click(screen.getByRole('button', { name: '참고 영상' }));
    scrolled(true);
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 212, behavior: 'instant' });
  });

  it('scrolls by the dock’s room when a smooth scroll under way stops at the old end', () => {
    setUp(390);
    const scrollBy = vi.fn();
    vi.stubGlobal('scrollBy', scrollBy);
    vi.stubGlobal('innerHeight', 844);
    vi.stubGlobal('scrollY', 900);
    let height = 2000;
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(() => height);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(188);
    render(<Player />);
    fireEvent.click(screen.getByRole('button', { name: '참고 영상' }));
    scrolled(true);
    expect(scrollBy).not.toHaveBeenCalled();
    // The dock's room makes the page longer; the scroll still ends at the old end.
    height = 2212;
    vi.stubGlobal('scrollY', 2000 - 844);
    fireEvent.scroll(window);
    fireEvent(window, new Event('scrollend'));
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 212, behavior: 'instant' });
    // Once only.
    fireEvent(window, new Event('scrollend'));
    expect(scrollBy).toHaveBeenCalledTimes(1);
  });

  it('does not take a later scroll for the end jump when no scroll was under way at the docking', () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'],
    });
    try {
      setUp(390);
      const scrollBy = vi.fn();
      vi.stubGlobal('scrollBy', scrollBy);
      vi.stubGlobal('innerHeight', 900);
      vi.stubGlobal('scrollY', 1054);
      let height = 2357;
      vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(() => height);
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(161);
      render(<Player />);
      fireEvent.click(screen.getByRole('button', { name: '참고 영상' }));
      scrolled(true);
      height = 2357 + 185;
      // No step comes within SETTLE_MS of the docking.
      vi.advanceTimersByTime(200);
      // A focus scroll later lands on the old end: it is left there.
      vi.stubGlobal('scrollY', 2357 - 900);
      fireEvent.scroll(window);
      vi.advanceTimersByTime(200);
      fireEvent(window, new Event('scrollend'));
      expect(scrollBy).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('scrolls by the dock’s room when a busy page runs the timer before the held scroll steps', () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'],
    });
    try {
      setUp(390);
      const scrollBy = vi.fn();
      vi.stubGlobal('scrollBy', scrollBy);
      vi.stubGlobal('innerHeight', 900);
      vi.stubGlobal('scrollY', 816);
      let height = 2000;
      vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(() => height);
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(189);
      render(<Player />);
      fireEvent.click(screen.getByRole('button', { name: '참고 영상' }));
      scrolled(true);
      height = 2000 + 213;
      // The page was busy past SETTLE_MS: the timer runs first, with scrollY where it was (as
      // WebKit does); the steps it held, the old end and the scrollend, come before the next frame.
      vi.advanceTimersByTime(150);
      vi.stubGlobal('scrollY', 2000 - 900);
      fireEvent.scroll(window);
      fireEvent(window, new Event('scrollend'));
      vi.advanceTimersByTime(200);
      expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 213, behavior: 'instant' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not scroll when the dock comes before the page’s end', () => {
    setUp(390);
    const scrollBy = vi.fn();
    vi.stubGlobal('scrollBy', scrollBy);
    vi.stubGlobal('innerHeight', 844);
    vi.stubGlobal('scrollY', 900);
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(2000);
    render(<Player />);
    fireEvent.click(screen.getByRole('button', { name: '참고 영상' }));
    scrolled(true);
    // A scroll that stops short of the end is left where it stops.
    vi.stubGlobal('scrollY', 1000);
    fireEvent(window, new Event('scrollend'));
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it('scrolls a focused element out from under the dock, and leaves one clear of it', () => {
    setUp(390);
    const scrollBy = vi.fn();
    vi.stubGlobal('scrollBy', scrollBy);
    vi.stubGlobal('innerHeight', 844);
    vi.stubGlobal('requestAnimationFrame', vi.fn());
    let bottom = 716;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      if (this.classList.contains('read-player')) {
        return { top: 647, left: 144, right: 378 } as DOMRect;
      }
      if (this.classList.contains('after')) {
        return { top: bottom - 42, bottom, left: 16, right: 374 } as DOMRect;
      }
      return {} as DOMRect;
    });
    render(<Player />);
    fireEvent.click(screen.getByRole('button', { name: '참고 영상' }));
    scrolled(true);
    const after = document.querySelector('.after') as HTMLElement;

    fireEvent.focusIn(after);
    // 716 - (647 - 12)
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 81, behavior: 'instant' });

    scrollBy.mockClear();
    bottom = 600;
    fireEvent.focusIn(after);
    // Inside the dock: its own controls are never moved.
    fireEvent.focusIn(screen.getByRole('button', { name: '영상 닫기' }));
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it('leaves a focus in an open dialog, in a fixed box, or beside the dock', () => {
    setUp(390);
    const scrollBy = vi.fn();
    vi.stubGlobal('scrollBy', scrollBy);
    vi.stubGlobal('innerHeight', 844);
    vi.stubGlobal('requestAnimationFrame', vi.fn());
    // Every element but the dock sits across the dock's top, on its side of the page.
    let left = 16;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      if (this.classList.contains('read-player')) {
        return { top: 647, left: 144, right: 378 } as DOMRect;
      }
      return { top: 674, bottom: 716, left, right: left + 120 } as DOMRect;
    });
    render(<Player />);
    fireEvent.click(screen.getByRole('button', { name: '참고 영상' }));
    scrolled(true);

    const dialog = document.createElement('dialog');
    dialog.setAttribute('open', '');
    const inDialog = document.createElement('button');
    dialog.append(inDialog);
    const fixed = document.createElement('div');
    fixed.style.position = 'fixed';
    const inFixed = document.createElement('button');
    fixed.append(inFixed);
    document.body.append(dialog, fixed);
    // Left of the dock (16 to 136, the dock from 144): not covered.
    fireEvent.focusIn(document.querySelector('.after') as HTMLElement);
    expect(scrollBy).not.toHaveBeenCalled();

    // Across the dock both ways, yet in the top layer or a fixed box: not scrolled for.
    left = 200;
    fireEvent.focusIn(inDialog);
    fireEvent.focusIn(inFixed);
    expect(scrollBy).not.toHaveBeenCalled();

    // The same line in the page is scrolled clear: 716 - (647 - 12).
    fireEvent.focusIn(document.querySelector('.after') as HTMLElement);
    expect(scrollBy).toHaveBeenCalledExactlyOnceWith({ top: 81, behavior: 'instant' });
    dialog.remove();
    fixed.remove();
  });

  it('does not close on Esc: the close button is the one way', () => {
    setUp(390);
    render(<Player />);
    fireEvent.click(screen.getByRole('button', { name: '참고 영상' }));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(document.querySelector('iframe')).toBeTruthy();
  });
});
