import { cleanup, fireEvent, render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Icons } from '../api';
import { IconsGiven } from './GameIcons';
import { ComingSoonPage } from './Guards';

// The 준비 중 page's clip (spec 11.1 "준비 중 animation", direction.md 5.1a). The addresses are
// made up; no file is loaded in jsdom.
const VIDEO = '/images/ui/coming-soon/soon-video-0123456789ab.mp4';
const POSTER = '/images/ui/coming-soon/soon-poster-0123456789ab.png';
const LINE = '이 화면은 준비 중입니다.';

function icons(comingSoon: Icons['comingSoon']): Icons {
  return { comingSoon } as Icons;
}

function renderPage(given: Icons | null) {
  const router = createMemoryRouter([
    {
      path: '/',
      element: (
        <IconsGiven icons={given}>
          <ComingSoonPage label="쿠폰" line={LINE} />
        </IconsGiven>
      ),
    },
  ]);
  return render(<RouterProvider router={router} />);
}

/** Makes `prefers-reduced-motion: reduce` match or not (jsdom has no matchMedia). */
function reduceMotion(reduce: boolean) {
  vi.stubGlobal(
    'matchMedia',
    (query: string) =>
      ({
        matches: reduce && query.includes('prefers-reduced-motion: reduce'),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ComingSoonPage clip', () => {
  it('loops the clip beside the line, muted, hidden from readers, with no controls and no poster', () => {
    const { container, getByText } = renderPage(icons({ video: VIDEO, poster: null }));

    const video = container.querySelector('video');
    expect(video).not.toBeNull();
    expect(video?.getAttribute('src')).toBe(VIDEO);
    expect(video?.autoplay).toBe(true);
    expect(video?.muted).toBe(true);
    expect(video?.loop).toBe(true);
    expect(video?.hasAttribute('playsinline')).toBe(true);
    expect(video?.controls).toBe(false);
    expect(video?.hasAttribute('poster')).toBe(false);
    expect(video?.getAttribute('aria-hidden')).toBe('true');
    // The file's intrinsic size; CSS shows it at 100px (spec 11.1, direction.md 5.1a).
    expect(video?.getAttribute('width')).toBe('200');
    expect(video?.getAttribute('height')).toBe('200');
    expect(video?.getAttribute('preload')).toBe('auto');
    // Clip first, then the line, in one row.
    const row = video?.closest('.soon-row');
    expect(row).not.toBeNull();
    expect(row?.lastElementChild).toBe(getByText(LINE));
  });

  it('gives the clip its poster when there is one', () => {
    const { container } = renderPage(icons({ video: VIDEO, poster: POSTER }));
    expect(container.querySelector('video')?.getAttribute('poster')).toBe(POSTER);
  });

  it('draws the poster as a still under reduced motion, and no video', () => {
    reduceMotion(true);
    const { container } = renderPage(icons({ video: VIDEO, poster: POSTER }));

    expect(container.querySelector('video')).toBeNull();
    const still = container.querySelector('.soon-plate img');
    expect(still?.getAttribute('src')).toBe(POSTER);
    expect(still?.getAttribute('alt')).toBe('');
    expect([still?.getAttribute('width'), still?.getAttribute('height')]).toEqual(['200', '200']);
  });

  it('is text only under reduced motion when there is no poster', () => {
    reduceMotion(true);
    const { container, getByText } = renderPage(icons({ video: VIDEO, poster: null }));

    expect(container.querySelector('video')).toBeNull();
    expect(container.querySelector('.soon-plate')).toBeNull();
    expect(container.querySelector('.soon-row')).toBeNull();
    expect(getByText(LINE)).not.toBeNull();
  });

  it('is text only when there is no address, or before the addresses come', () => {
    for (const given of [icons({ video: null, poster: null }), null]) {
      const { container, getByText } = renderPage(given);
      expect(container.querySelector('.soon-plate')).toBeNull();
      expect(container.querySelector('.soon-row')).toBeNull();
      expect(getByText(LINE)).not.toBeNull();
      cleanup();
    }
  });

  it('drops the clip and its plate when the file fails to load', () => {
    const { container, getByText } = renderPage(icons({ video: VIDEO, poster: null }));
    const video = container.querySelector('video');
    if (!video) throw new Error('no video');

    fireEvent.error(video);

    expect(container.querySelector('video')).toBeNull();
    expect(container.querySelector('.soon-plate')).toBeNull();
    expect(getByText(LINE)).not.toBeNull();
  });
});
