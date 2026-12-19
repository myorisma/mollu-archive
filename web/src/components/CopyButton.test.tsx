import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CopyButton } from './CopyButton';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('the copy icon (direction.md 66.8)', () => {
  it('shows the check for 2 s from the last copy', async () => {
    vi.useFakeTimers();
    render(<CopyButton label="링크 복사" copy={() => Promise.resolve(true)} />);
    const icon = screen.getByRole('button', { name: '링크 복사' });
    const checked = () => icon.querySelector('.copy-check') !== null;

    await act(async () => fireEvent.click(icon));
    expect(checked()).toBe(true);
    act(() => vi.advanceTimersByTime(1500));
    await act(async () => fireEvent.click(icon));
    act(() => vi.advanceTimersByTime(1000));
    expect(checked()).toBe(true);
    act(() => vi.advanceTimersByTime(1000));
    expect(checked()).toBe(false);
  });
});
