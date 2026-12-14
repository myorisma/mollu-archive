import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { tacticResponse } from '../../testing/tacticFixtures';
import { TacticHead } from './TacticHead';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function head(authorName = '테스트선생') {
  const read = tacticResponse();
  return render(
    <TacticHead
      tactic={read.tactic}
      boss={read.boss}
      authorName={authorName}
      season={null}
      updatedAt="2026-11-01T03:00:00Z"
    />,
  );
}

describe('TacticHead', () => {
  it('gives the boss picture the band height inside its border', () => {
    // A resize observer that reports once, when it starts watching.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly report: () => void) {}
        observe() {
          this.report();
        }
        disconnect() {}
      },
    );
    // The band's 1px border on each side: .ig-art fills the padding box, 200px high.
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(202);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(200);
    const { container } = head();
    const band = container.querySelector('header.read-band') as HTMLElement;
    expect(band.style.getPropertyValue('--band-h')).toBe('200px');
    // No score and no video: no strip for the picture to stay above.
    expect(band.style.getPropertyValue('--strip-h')).toBe('0px');
  });

  it('sets a byline name of 14 letters or more one step smaller, the full name as its title (53)', () => {
    const thirteen = head('가'.repeat(13)).container.querySelector('.read-by') as HTMLElement;
    expect(thirteen.className).toBe('read-by');
    const fourteen = head('가나다 라마바사아자차카타파').container.querySelector(
      '.read-by',
    ) as HTMLElement;
    expect(fourteen.className).toBe('read-by is-long');
    expect(fourteen.textContent).toBe('작성자 가나다 라마바사아자차카타파 선생님');
    expect(fourteen.querySelector('.read-person')?.getAttribute('title')).toBe(
      '가나다 라마바사아자차카타파',
    );
  });

  it('keeps the byline dot with 수정일, so a wrap never leaves it at a line end', () => {
    const { container } = head();
    const when = container.querySelector('.read-byline .read-when') as HTMLElement;
    expect(when.textContent).toBe('· 수정일 2026.11.01');
    expect(when.firstElementChild?.className).toBe('read-dot');
  });
});
