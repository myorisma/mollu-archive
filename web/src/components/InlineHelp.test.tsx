import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HOVER_GRACE_MS, InlineHelp } from './InlineHelp';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const mouse = { pointerType: 'mouse' };

function renderHelp() {
  render(
    <InlineHelp
      label="천장 계산"
      lines={['한 줄']}
      example="예: 하나"
      more={<a href="/guides/recruitment">자세히 보기</a>}
    />,
  );
  const button = screen.getByRole('button', { name: '천장 계산 도움말' });
  return { button, box: button.parentElement as HTMLElement };
}

describe('InlineHelp hover (direction.md 70; WCAG 1.4.13)', () => {
  it('stays open while the pointer crosses the gap into the bubble, so its link can be reached', () => {
    vi.useFakeTimers();
    const { button, box } = renderHelp();
    fireEvent.pointerEnter(button, mouse);
    expect(screen.getByRole('note')).toBeTruthy();
    // Out of the "?" into the gap, then into the bubble before the grace ends.
    fireEvent.pointerLeave(box, mouse);
    act(() => vi.advanceTimersByTime(HOVER_GRACE_MS / 2));
    fireEvent.pointerEnter(screen.getByRole('note'), mouse);
    act(() => vi.advanceTimersByTime(HOVER_GRACE_MS * 2));
    expect(screen.getByRole('link', { name: '자세히 보기' })).toBeTruthy();
  });

  it('closes a hover-open once the pointer has been away for the grace', () => {
    vi.useFakeTimers();
    const { button, box } = renderHelp();
    fireEvent.pointerEnter(button, mouse);
    fireEvent.pointerLeave(box, mouse);
    act(() => vi.advanceTimersByTime(HOVER_GRACE_MS - 1));
    expect(screen.getByRole('note')).toBeTruthy();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.queryByRole('note')).toBeNull();
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  it('keeps a pressed bubble open when the pointer leaves', () => {
    vi.useFakeTimers();
    const { button, box } = renderHelp();
    fireEvent.pointerEnter(button, mouse);
    fireEvent.click(button);
    fireEvent.pointerLeave(box, mouse);
    act(() => vi.advanceTimersByTime(HOVER_GRACE_MS * 2));
    expect(screen.getByRole('note')).toBeTruthy();
  });
});
