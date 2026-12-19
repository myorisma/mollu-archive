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

  it('gives the focus back to where it came from when 닫기 closes an error by keyboard', () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <Probe />
        <button type="button">복사</button>
      </ToastProvider>,
    );
    act(() => show('error', '복사하지 못했습니다.'));
    const copy = screen.getByRole('button', { name: '복사' });
    copy.focus();
    const close = screen.getByRole('button', { name: '닫기' });
    close.focus();
    fireEvent.click(close);
    act(() => vi.advanceTimersByTime(160));
    expect(screen.queryByRole('button', { name: '닫기' })).toBeNull();
    expect(document.activeElement).toBe(copy);
  });

  it('gives the focus to the page heading when where it came from is gone, never the body', () => {
    vi.useFakeTimers();
    const { rerender } = render(
      <ToastProvider>
        <Probe />
        <main>
          <h1>내 정보</h1>
          <button type="button">복사</button>
        </main>
      </ToastProvider>,
    );
    act(() => show('error', '복사하지 못했습니다.'));
    screen.getByRole('button', { name: '복사' }).focus();
    const close = screen.getByRole('button', { name: '닫기' });
    close.focus();
    rerender(
      <ToastProvider>
        <Probe />
        <main>
          <h1>내 정보</h1>
        </main>
      </ToastProvider>,
    );
    fireEvent.click(close);
    act(() => vi.advanceTimersByTime(160));
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: '내 정보' }));
  });

  it('forgets where the focus came from when it enters again from nowhere', () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <Probe />
        <main>
          <h1>내 정보</h1>
          <button type="button">복사</button>
        </main>
      </ToastProvider>,
    );
    act(() => show('error', '복사하지 못했습니다.'));
    screen.getByRole('button', { name: '복사' }).focus();
    const close = screen.getByRole('button', { name: '닫기' });
    close.focus();
    close.blur();
    // Back in from nowhere (the window, the address bar): no element to go back to.
    close.focus();
    fireEvent.click(close);
    act(() => vi.advanceTimersByTime(160));
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: '내 정보' }));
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

  it('puts a new toast on top, and reads each done toast once, also when a later one leaves first', () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <Probe />
      </ToastProvider>,
    );
    act(() => show('done', '가'.repeat(45)));
    act(() => show('done', '나'));
    const texts = () =>
      [...document.querySelectorAll('.toast-text')].map((each) => each.textContent);
    expect(texts()).toEqual(['나', '가'.repeat(45)]);
    expect(doneToast()).toBe('나');
    // The short one goes first (4 s against 5 s): the long one is not read again.
    act(() => vi.advanceTimersByTime(4000 + 160));
    expect(texts()).toEqual(['가'.repeat(45)]);
    expect(doneToast()).toBe('나');
  });

  it('reads a done toast shown under an open modal once no dialog is open (65.7)', () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <Probe />
        <dialog open>명함 꾸미기</dialog>
      </ToastProvider>,
    );
    act(() => show('done', '명함을 꾸몄습니다.'));
    expect(doneToast()).toBe('');
    act(() => document.querySelector('dialog')?.removeAttribute('open'));
    act(() => vi.advanceTimersByTime(200));
    expect(doneToast()).toBe('명함을 꾸몄습니다.');
  });

  it('shows a done toast under two that stay (65.4)', () => {
    render(
      <ToastProvider>
        <Probe />
      </ToastProvider>,
    );
    act(() => show('error', '오류 1'));
    act(() => show('error', '오류 2'));
    act(() => show('done', '완료 3'));
    const texts = () =>
      [...document.querySelectorAll('.toast-text')].map((each) => each.textContent);
    expect(texts()).toEqual(['오류 2', '오류 1', '완료 3']);
  });

  it('keeps newest on top with one error and two done toasts (the older done one goes, 65.4)', () => {
    render(
      <ToastProvider>
        <Probe />
      </ToastProvider>,
    );
    act(() => show('error', '오류 1'));
    act(() => show('done', '완료 2'));
    act(() => show('done', '완료 3'));
    const texts = () =>
      [...document.querySelectorAll('.toast-text')].map((each) => each.textContent);
    // Only one stays, so the new done toast is on top; past two the older done one goes.
    expect(texts()).toEqual(['완료 3', '오류 1']);
  });

  it('puts a new done toast on top of one error (65.4 newest on top)', () => {
    render(
      <ToastProvider>
        <Probe />
      </ToastProvider>,
    );
    act(() => show('error', '오류 1'));
    act(() => show('done', '완료 2'));
    const texts = () =>
      [...document.querySelectorAll('.toast-text')].map((each) => each.textContent);
    expect(texts()).toEqual(['완료 2', '오류 1']);
  });
});
