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

  it('sits beside the column when the margin leaves 240px, at most 352px wide', () => {
    setUp(1280);
    // The column ends at 888px: 1280 - 888 - 32 = 360, so 352.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      right: 888,
    } as DOMRect);
    render(<Player />);
    fireEvent.click(screen.getByRole('button', { name: '참고 영상' }));

    scrolled(true);
    expect(box().className).toBe('read-player is-mini is-side');
    expect(box().style.width).toBe('352px');
    expect(root.classList.contains('has-video-dock')).toBe(false);
  });

  it('shrinks beside the column down to 240px, then docks', () => {
    setUp(1200);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      right: 888,
    } as DOMRect);
    render(<Player />);
    fireEvent.click(screen.getByRole('button', { name: '참고 영상' }));
    scrolled(true);
    expect(box().style.width).toBe('280px');
    cleanup();

    setUp(1100);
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

  it('does not close on Esc: the close button is the one way', () => {
    setUp(390);
    render(<Player />);
    fireEvent.click(screen.getByRole('button', { name: '참고 영상' }));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(document.querySelector('iframe')).toBeTruthy();
  });
});
