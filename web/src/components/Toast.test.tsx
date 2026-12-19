import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { doneToast } from '../testing/toasts';
import { doneTime, type ShowToast, stacked, ToastProvider, useToast } from './Toast';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const done = (id: number, text = `완료 ${id}`) => ({ id, kind: 'done' as const, text });
const error = (id: number, text = `오류 ${id}`) => ({ id, kind: 'error' as const, text });

let show: ShowToast = () => {};

/** Holds the provider's show for the test. */
function Probe() {
  show = useToast();
  return null;
}

describe('toasts (direction.md 65.4)', () => {
  it('stays 4 s, a second more for every 20 characters over 20, at most 6 s', () => {
    expect(doneTime('가'.repeat(20))).toBe(4000);
    expect(doneTime('가'.repeat(39))).toBe(4000);
    expect(doneTime('가'.repeat(40))).toBe(5000);
    expect(doneTime('가'.repeat(200))).toBe(6000);
  });

  it('stacks two, replaces the same text, and lets an error stay', () => {
    expect(stacked([done(1), done(2)], done(3)).map((each) => each.id)).toEqual([2, 3]);
    expect(stacked([done(1, '같음'), done(2)], done(3, '같음')).map((each) => each.id)).toEqual([
      2, 3,
    ]);
    expect(stacked([error(1), done(2)], done(3)).map((each) => each.id)).toEqual([1, 3]);
    // Two that stay: a done one still shows, as a third, and a fourth replaces it.
    const three = stacked([error(1), error(2)], done(3));
    expect(three.map((each) => each.id)).toEqual([1, 2, 3]);
    expect(stacked(three, done(4)).map((each) => each.id)).toEqual([1, 2, 4]);
  });

  it('reads a done toast through the live region and lets it go; an error stays until 닫기', () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <Probe />
      </ToastProvider>,
    );

    act(() => show('done', '저장했습니다.'));
    expect(doneToast()).toBe('저장했습니다.');
    const pill = document.querySelector('.toast.is-done') as HTMLElement;
    expect(pill.getAttribute('aria-hidden')).toBe('true');
    // The pointer over it holds it.
    fireEvent.pointerEnter(pill);
    act(() => vi.advanceTimersByTime(10_000));
    expect(document.querySelector('.toast.is-done')).not.toBeNull();
    fireEvent.pointerLeave(pill);
    act(() => vi.advanceTimersByTime(4000 + 160));
    expect(document.querySelector('.toast.is-done')).toBeNull();

    act(() => show('error', '저장하지 못했습니다.'));
    act(() => vi.advanceTimersByTime(60_000));
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('저장하지 못했습니다.');
    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    act(() => vi.advanceTimersByTime(160));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
