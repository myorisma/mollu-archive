import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { doneToast } from '../testing/toasts';
import {
  doneTime,
  type ShowToast,
  shownOrder,
  stacked,
  ToastProvider,
  useFailureToast,
  useToast,
} from './Toast';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const done = (id: number, text = `완료 ${id}`) => ({ id, kind: 'done' as const, text });
const error = (id: number, text = `오류 ${id}`) => ({ id, kind: 'error' as const, text });

let show: ShowToast = () => () => {};

/** Holds the provider's show for the test. */
function Probe() {
  show = useToast();
  return null;
}

/** The page under the toasts: a heading, the copy that fails, and the frame's menu between. */
function Page({ copy = true }: { copy?: boolean }) {
  return (
    <ToastProvider>
      <Probe />
      <main>
        <h1>내 정보</h1>
        {copy && (
          <button type="button" onClick={() => show('error', '복사하지 못했습니다.')}>
            복사
          </button>
        )}
        <button type="button">메뉴</button>
      </main>
    </ToastProvider>
  );
}

describe('toasts (direction.md 65.4)', () => {
  it('stays 4 s, a second more for every 20 characters over 20, at most 6 s', () => {
    expect(doneTime('가'.repeat(20))).toBe(4000);
    expect(doneTime('가'.repeat(39))).toBe(4000);
    expect(doneTime('가'.repeat(40))).toBe(5000);
    expect(doneTime('가'.repeat(200))).toBe(6000);
  });

  it('gives the focus back to what raised the error when 닫기 closes it, past other stops (59.1)', () => {
    vi.useFakeTimers();
    render(<Page />);
    const copy = screen.getByRole('button', { name: '복사' });
    copy.focus();
    fireEvent.click(copy);
    // Tabbing on through the frame to 닫기: the last stop before it is not where it goes back.
    screen.getByRole('button', { name: '메뉴' }).focus();
    const close = screen.getByRole('button', { name: '닫기' });
    close.focus();
    fireEvent.click(close);
    act(() => vi.advanceTimersByTime(160));
    expect(screen.queryByRole('button', { name: '닫기' })).toBeNull();
    expect(document.activeElement).toBe(copy);
  });

  it('gives the focus to the page heading when what raised it is gone, never the body', () => {
    vi.useFakeTimers();
    const { rerender } = render(<Page />);
    const copy = screen.getByRole('button', { name: '복사' });
    copy.focus();
    fireEvent.click(copy);
    const close = screen.getByRole('button', { name: '닫기' });
    close.focus();
    rerender(<Page copy={false} />);
    fireEvent.click(close);
    act(() => vi.advanceTimersByTime(160));
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: '내 정보' }));
  });

  it('gives the focus to the page heading when nothing had it as the error came', () => {
    vi.useFakeTimers();
    render(<Page />);
    act(() => show('error', '불러오지 못했습니다.'));
    const close = screen.getByRole('button', { name: '닫기' });
    screen.getByRole('button', { name: '메뉴' }).focus();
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

describe('the other kinds (direction.md 65.5)', () => {
  it('keeps a lasting done toast until 닫기, read once through the live region', () => {
    vi.useFakeTimers();
    render(<Page />);
    act(() => void show('lasting', '바뀐 내용을 다시 불러왔습니다.'));
    act(() => vi.advanceTimersByTime(60_000));
    expect(doneToast()).toBe('바뀐 내용을 다시 불러왔습니다.');
    expect(screen.queryByRole('alert')).toBeNull();
    const pill = document.querySelector('.toast.is-lasting');
    expect(pill?.querySelector('.toast-mark')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    act(() => vi.advanceTimersByTime(160));
    expect(document.querySelector('.toast')).toBeNull();
  });

  it('lets a refused press go by itself with the "!" mark, read through the live region', () => {
    vi.useFakeTimers();
    render(<Page />);
    act(() => void show('refused', '카드를 먼저 고르세요.'));
    expect(doneToast()).toBe('카드를 먼저 고르세요.');
    expect(document.querySelector('.toast.is-refused')?.getAttribute('aria-hidden')).toBe('true');
    act(() => vi.advanceTimersByTime(4000 + 160));
    expect(document.querySelector('.toast')).toBeNull();
  });
});

describe('Esc and the error toasts (direction.md 65.4, from 2026-12-24)', () => {
  const esc = (target: Element = document.body) => fireEvent.keyDown(target, { key: 'Escape' });
  const texts = () => [...document.querySelectorAll('.toast-text')].map((each) => each.textContent);

  it('closes the newest error toast, one per press, and leaves a done one', () => {
    vi.useFakeTimers();
    render(<Page />);
    act(() => void show('error', '오류 1'));
    act(() => void show('error', '오류 2'));
    act(() => void show('lasting', '다시 불러왔습니다.'));
    esc();
    act(() => vi.advanceTimersByTime(160));
    expect(texts()).toEqual(['다시 불러왔습니다.', '오류 1']);
    esc();
    act(() => vi.advanceTimersByTime(160));
    expect(texts()).toEqual(['다시 불러왔습니다.']);
    esc();
    act(() => vi.advanceTimersByTime(160));
    expect(texts()).toEqual(['다시 불러왔습니다.']);
  });

  it('leaves the toast to an open dialog, a text field and an Esc already used', () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <Probe />
        <input aria-label="코드" />
        <button type="button" onKeyDown={(event) => event.preventDefault()}>
          메뉴
        </button>
        <dialog>명함 꾸미기</dialog>
      </ToastProvider>,
    );
    act(() => void show('error', '저장하지 못했습니다.'));
    esc(screen.getByRole('textbox', { name: '코드' }));
    esc(screen.getByRole('button', { name: '메뉴' }));
    const dialog = document.querySelector('dialog') as HTMLDialogElement;
    dialog.setAttribute('open', '');
    esc(dialog);
    act(() => vi.advanceTimersByTime(160));
    expect(texts()).toEqual(['저장하지 못했습니다.']);
    dialog.removeAttribute('open');
    esc();
    act(() => vi.advanceTimersByTime(160));
    expect(texts()).toEqual([]);
  });
});

describe('the action toast (direction.md 65.4)', () => {
  const action = (id: number, text = `채움 ${id}`) => ({
    ...done(id, text),
    action: { label: '되돌리기', run: () => {} },
  });

  it('stays with an error as one that stays, one at a time', () => {
    const ids = (list: readonly { id: number }[]) => list.map((each) => each.id);
    expect(ids(stacked([action(1), done(2)], done(3)))).toEqual([1, 3]);
    expect(ids(stacked([action(1)], action(2)))).toEqual([2]);
    const three = stacked([error(1), action(2)], done(3));
    expect(ids(three)).toEqual([1, 2, 3]);
    expect(ids(shownOrder(three))).toEqual([2, 1, 3]);
  });

  it('has no timer, runs its action once and gives the focus back', () => {
    vi.useFakeTimers();
    render(<Page />);
    const raiser = screen.getByRole('button', { name: '메뉴' });
    raiser.focus();
    const run = vi.fn();
    act(() => void show('done', '3명을 채웠습니다.', { label: '되돌리기', run }));
    act(() => vi.advanceTimersByTime(60_000));
    expect(doneToast()).toBe('3명을 채웠습니다.');
    const undo = screen.getByRole('button', { name: '되돌리기' });
    expect(undo.nextElementSibling?.textContent).toBe('닫기');
    undo.focus();
    fireEvent.click(undo);
    fireEvent.click(undo);
    expect(run).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(raiser);
    act(() => vi.advanceTimersByTime(160));
    expect(screen.queryByRole('button', { name: '되돌리기' })).toBeNull();
  });

  it('goes when what raised it takes it back', () => {
    vi.useFakeTimers();
    render(<Page />);
    let dismiss = () => {};
    act(() => {
      dismiss = show('done', '3명을 채웠습니다.', { label: '되돌리기', run: () => {} });
    });
    act(() => dismiss());
    act(() => vi.advanceTimersByTime(160));
    expect(screen.queryByRole('button', { name: '되돌리기' })).toBeNull();
  });

  it('gives the focus to the heading when what raised it cannot take it', () => {
    vi.useFakeTimers();
    render(<Page />);
    const raiser = screen.getByRole<HTMLButtonElement>('button', { name: '메뉴' });
    raiser.focus();
    act(() => void show('done', '3명을 채웠습니다.', { label: '되돌리기', run: () => {} }));
    const close = screen.getByRole('button', { name: '닫기' });
    close.focus();
    // As a button in a hidden party or a folded table: in the page, but not focusable.
    raiser.disabled = true;
    fireEvent.click(close);
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
  });

  it('keeps the focus on its button when another toast goes by itself', () => {
    vi.useFakeTimers();
    render(<Page />);
    act(() => void show('done', '3명을 채웠습니다.', { label: '되돌리기', run: () => {} }));
    act(() => void show('done', '저장했습니다.'));
    const undo = screen.getByRole('button', { name: '되돌리기' });
    undo.focus();
    act(() => vi.advanceTimersByTime(4000));
    act(() => vi.advanceTimersByTime(200));
    expect(document.querySelectorAll('.toast')).toHaveLength(1);
    expect(document.activeElement).toBe(undo);
  });

  it('replaces only the action toast from the same source: one of each can stand (29.4)', () => {
    const ids = (list: readonly { id: number }[]) => list.map((each) => each.id);
    const from = (id: number, source: string) => ({
      ...done(id),
      action: { label: '되돌리기', run: () => {}, source },
    });
    expect(ids(stacked([from(1, 'party')], from(2, 'step')))).toEqual([1, 2]);
    expect(ids(stacked([from(1, 'party'), from(2, 'step')], from(3, 'step')))).toEqual([1, 3]);
  });

  it('shows three at most, the oldest done one going first (65.4)', () => {
    const ids = (list: readonly { id: number }[]) => list.map((each) => each.id);
    const lasting = (id: number) => ({ id, kind: 'lasting' as const, text: `남음 ${id}` });
    const from = (id: number, source: string) => ({
      ...done(id),
      action: { label: '되돌리기', run: () => {}, source },
    });
    const refused = (id: number) => ({ id, kind: 'refused' as const, text: `거절 ${id}` });
    expect(ids(stacked([error(1), action(2), done(3)], lasting(4)))).toEqual([1, 2, 4]);
    // Three that stay: a new done or refused one still shows, under them, as a fourth, and pushes
    // out none of them (29.4 "No timer"); the next one replaces it. A result is never dropped.
    const three = [error(1), from(2, 'party'), from(3, 'steps')];
    const four = stacked(three, done(4));
    expect(ids(four)).toEqual([1, 2, 3, 4]);
    expect(ids(shownOrder(four))).toEqual([3, 2, 1, 4]);
    expect(ids(stacked(four, refused(5)))).toEqual([1, 2, 3, 5]);
  });

  it('gives the focus to where the raiser says when the button that raised it is gone', () => {
    vi.useFakeTimers();
    const { rerender } = render(<Page />);
    const raiser = screen.getByRole('button', { name: '복사' });
    raiser.focus();
    const menu = screen.getByRole('button', { name: '메뉴' });
    act(
      () =>
        void show('done', '카드를 지웠습니다.', {
          label: '되돌리기',
          run: () => {},
          back: () => menu,
        }),
    );
    rerender(<Page copy={false} />);
    const close = screen.getByRole('button', { name: '닫기' });
    close.focus();
    fireEvent.click(close);
    expect(document.activeElement).toBe(menu);
  });

  it('moves the focus to the heading with no scroll', () => {
    vi.useFakeTimers();
    render(<Page />);
    act(() => void show('done', '3명을 채웠습니다.', { label: '되돌리기', run: () => {} }));
    const heading = screen.getByRole('heading', { level: 1 });
    const focus = vi.spyOn(heading, 'focus');
    const close = screen.getByRole('button', { name: '닫기' });
    close.focus();
    fireEvent.click(close);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('reads its own words when it has them, the pill keeping its sentence', () => {
    render(<Page />);
    act(
      () =>
        void show('done', '카드를 지웠습니다.', {
          label: '되돌리기',
          run: () => {},
          said: '12초 카드를 지웠습니다. 되돌리기가 있습니다.',
        }),
    );
    expect(doneToast()).toBe('12초 카드를 지웠습니다. 되돌리기가 있습니다.');
    expect(document.querySelector('.toast .toast-text')?.textContent).toBe('카드를 지웠습니다.');
  });

  it('describes its buttons with its sentence', () => {
    render(<Page />);
    act(() => void show('done', '3명을 채웠습니다.', { label: '되돌리기', run: () => {} }));
    for (const name of ['되돌리기', '닫기']) {
      const id = screen.getByRole('button', { name }).getAttribute('aria-describedby') ?? '';
      expect(document.getElementById(id)?.textContent).toBe('3명을 채웠습니다.');
    }
  });
});

let fail: (text: string | null) => void = () => {};
function Failing() {
  fail = useFailureToast();
  return null;
}

describe('useFailureToast', () => {
  it('replaces the last failure with the next, and null only takes it away', async () => {
    render(
      <ToastProvider>
        <Failing />
      </ToastProvider>,
    );
    act(() => fail('처음 실패'));
    expect(screen.getByText('처음 실패')).toBeTruthy();
    act(() => fail('다음 실패'));
    await waitFor(() => expect(screen.queryByText('처음 실패')).toBeNull());
    expect(screen.getByText('다음 실패')).toBeTruthy();
    act(() => fail(null));
    await waitFor(() => expect(document.querySelector('.toast')).toBeNull());
  });
});
