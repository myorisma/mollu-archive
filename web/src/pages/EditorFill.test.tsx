import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { MyStudent } from '../api';
import { editResponse, editServer } from '../testing/editorFixtures';
import { heldAnswer, isOff, problem, settle } from '../testing/fakeServer';
import { EXAMPLE } from '../testing/tacticFixtures';
import { doneToast } from '../testing/toasts';

// The 성장 표's 내 학생으로 채우기 (direction.md 67.5, 65.4; my students plan 7).

const MINE = 'GET /api/v1/me/students';
const FILL = '내 학생으로 채우기';

const owned = (studentId: number, spec: MyStudent['spec']): MyStudent => ({
  studentId,
  spec,
  recruitedOn: null,
  updatedAt: '2026-12-20T00:00:00Z',
});
const answer = (students: MyStudent[]) => () => Response.json({ students });

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function openEditor(mine: () => Response | Promise<Response>) {
  const server = editServer({ [MINE]: mine }, editResponse(EXAMPLE));
  const router = createMemoryRouter(routes, { initialEntries: ['/tactics/T1/edit'] });
  render(<App router={router} />);
  await screen.findByRole('textbox', { name: '택틱 제목' });
  await act(() => settle());
  return server;
}

const growth = () => within(screen.getByRole('group', { name: '학생 상세 스펙' }));
const level = (name: string) =>
  growth().getByRole<HTMLInputElement>('textbox', { name: new RegExp(`^${name} 레벨`) });
const tab = (name: string) => screen.getByRole('tab', { name: new RegExp(`^${name}`) });
/** Presses the button, which reads 내 학생 before it fills. */
async function pressFill() {
  fireEvent.click(fillButton());
  await act(() => settle());
}
const fillButton = () => screen.getByRole('button', { name: FILL });
const undo = () => screen.queryByRole('button', { name: '되돌리기' });
const pressUndoKey = () => fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });

describe('내 학생으로 채우기', () => {
  it('is not drawn for an empty list or one that cannot be read', async () => {
    await openEditor(answer([]));
    expect(screen.queryByRole('button', { name: FILL })).toBeNull();
    cleanup();
    await openEditor(() => problem(500));
    expect(screen.queryByRole('button', { name: FILL })).toBeNull();
  });

  it('fills the party in one undo step and says so in an action toast', async () => {
    await openEditor(
      answer([owned(10001, { star: 4, level: 77, bondRank: 12, skills: { ex: 3 } })]),
    );
    await pressFill();
    expect(level('시험학생일').value).toBe('77');
    expect(doneToast()).toBe('1명을 채웠습니다.');
    expect(undo()).not.toBeNull();

    // One step back takes every value, and the toast goes with what it would undo.
    pressUndoKey();
    expect(level('시험학생일').value).toBe('');
    await waitFor(() => expect(undo()).toBeNull());
  });

  it('되돌리기 takes back the fill alone, as a step of its own', async () => {
    await openEditor(answer([owned(10001, { level: 77 })]));
    await pressFill();
    const title = screen.getByRole<HTMLInputElement>('textbox', { name: '택틱 제목' });
    fireEvent.change(title, { target: { value: '그 뒤의 제목' } });
    fireEvent.click(undo() as HTMLElement);
    expect(level('시험학생일').value).toBe('');
    expect(title.value).toBe('그 뒤의 제목');
    expect(doneToast()).toBe('채우기 전 값으로 되돌렸습니다.');
    await waitFor(() => expect(undo()).toBeNull());
    pressUndoKey();
    expect(level('시험학생일').value).toBe('77');
  });

  it('the toast goes at the next change in the party, and when the editor is left', async () => {
    await openEditor(answer([owned(10001, { level: 77 })]));
    await pressFill();
    fireEvent.change(level('시험학생일'), { target: { value: '78' } });
    await waitFor(() => expect(undo()).toBeNull());
    expect(level('시험학생일').value).toBe('78');

    await pressFill();
    expect(undo()).not.toBeNull();
    fireEvent.click(screen.getByRole('link', { name: /택틱 페이지로 가기/ }));
    const leave = screen.queryByRole('button', { name: '나가기' });
    if (leave) fireEvent.click(leave);
    await waitFor(() => expect(undo()).toBeNull());
  });

  it('has nothing to take back when nothing changed', async () => {
    await openEditor(answer([owned(10005, { level: 77 })]));
    await pressFill();
    expect(doneToast()).toBe('1명은 내 학생에 없습니다.');
    expect(undo()).toBeNull();
  });

  it('reads 내 학생 again when the window is looked at again', async () => {
    let list: MyStudent[] = [];
    const server = await openEditor(() => Response.json({ students: list }));
    list = [owned(10001, { level: 60 })];
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await act(() => settle());
    expect(server.requests().filter((each) => each === MINE)).toHaveLength(1);
    hidden.mockRestore();
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => fillButton());
    await pressFill();
    expect(level('시험학생일').value).toBe('60');
  });

  it('keeps 되돌리기 when a second press finds nothing to change, with no step of its own', async () => {
    await openEditor(answer([owned(10001, { level: 77 })]));
    await pressFill();
    await pressFill();
    expect(doneToast()).toBe('바꿀 값이 없습니다.');
    expect(undo()).not.toBeNull();
    pressUndoKey();
    expect(level('시험학생일').value).toBe('');
  });

  it('fills from 내 학생 as it is at the press, not as the editor read it before', async () => {
    let now = 60;
    await openEditor(() => Response.json({ students: [owned(10001, { level: now })] }));
    now = 61;
    await pressFill();
    expect(level('시험학생일').value).toBe('61');
  });

  /** 내 학생 read at once as the editor opens, and held from then on. */
  async function openHeld() {
    const held = heldAnswer();
    const mine = () => Response.json({ students: [owned(10001, { level: 77 })] });
    let first = true;
    const server = await openEditor(() => {
      if (!first) return held.answer();
      first = false;
      return mine();
    });
    const release = async (answered: Response = mine()) => {
      held.release(answered);
      await act(() => settle());
    };
    return { server, release };
  }

  it('reads once for two quick presses, and fills what is there when the answer comes', async () => {
    const { server, release } = await openHeld();
    // The button itself: on a slow machine it reads 불러오는 중… by the second press.
    const button = fillButton();
    await pressFill();
    fireEvent.click(button);
    await act(() => settle());
    expect(server.requests().filter((each) => each === MINE)).toHaveLength(2);
    expect(undo()).toBeNull();
    // Typing goes on meanwhile: it stays, and the fill is no part of its undo step.
    const title = screen.getByRole<HTMLInputElement>('textbox', { name: '택틱 제목' });
    act(() => title.focus());
    fireEvent.change(title, { target: { value: '읽는 사이의 제목' } });
    await release();
    expect(level('시험학생일').value).toBe('77');
    expect(title.value).toBe('읽는 사이의 제목');
    act(() => title.blur());
    pressUndoKey();
    expect(level('시험학생일').value).toBe('');
    expect(title.value).toBe('읽는 사이의 제목');
  });

  it('says nothing when the editor was left while it read', async () => {
    const { release } = await openHeld();
    await pressFill();
    fireEvent.click(screen.getByRole('link', { name: /택틱 페이지로 가기/ }));
    await act(() => settle());
    await release();
    expect(document.querySelectorAll('.toast')).toHaveLength(0);
  });

  it('changes nothing and says so when 내 학생 cannot be read at the press', async () => {
    let fails = false;
    const mine = [owned(10001, { level: 77 })];
    await openEditor(() => (fails ? problem(500) : Response.json({ students: mine })));
    fails = true;
    await pressFill();
    expect(level('시험학생일').value).toBe('');
    expect(screen.getByRole('alert').textContent).toMatch(/^내 학생을 불러오지 못했습니다\./);
    fails = false;
    await pressFill();
    expect(level('시험학생일').value).toBe('77');
  });

  it('되돌리기 goes to the party it changes, as 실행 취소 does', async () => {
    await openEditor(answer([owned(10001, { level: 77 })]));
    await pressFill();
    fireEvent.click(screen.getByRole('button', { name: '+ 파티 추가' }));
    expect(tab('1파티').getAttribute('aria-selected')).toBe('false');
    const button = undo() as HTMLElement;
    act(() => button.focus());
    fireEvent.click(button);
    await act(() => settle());
    expect(tab('1파티').getAttribute('aria-selected')).toBe('true');
    expect(level('시험학생일').value).toBe('');
    expect(document.activeElement).toBe(fillButton());
  });

  it('puts the value over a wrong text typed on the same one', async () => {
    await openEditor(answer([owned(10001, { level: 77 })]));
    await pressFill();
    fireEvent.change(level('시험학생일'), { target: { value: '7a' } });
    expect(level('시험학생일').value).toBe('7a');
    await pressFill();
    expect(level('시험학생일').value).toBe('77');
  });

  const WAITING = '불러오는 중…';
  const waitingButton = () => screen.queryByRole('button', { name: WAITING });
  /** Longer than the 150ms the button keeps its words for. */
  const pass = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 200)));

  /** From here the clock moves only as told, so a busy machine makes no read a slow one. */
  const holdClock = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  /** Waits for a step that lets the timers run, on the held clock: well under the 150ms. */
  const onClock = async (step: Promise<unknown>) => {
    await vi.advanceTimersByTimeAsync(10);
    await step;
  };

  it('says it is reading once the read takes longer than 150ms, and keeps the focus', async () => {
    const { server, release } = await openHeld();
    const button = fillButton();
    act(() => button.focus());
    holdClock();
    await onClock(pressFill());
    expect(waitingButton()).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(200));
    expect(waitingButton()).toBe(button);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect((button as HTMLButtonElement).disabled).toBe(false);
    expect(document.activeElement).toBe(button);
    expect(document.querySelectorAll('.toast')).toHaveLength(0);

    fireEvent.click(button);
    await onClock(act(() => settle()));
    expect(server.requests().filter((each) => each === MINE)).toHaveLength(2);
    expect(waitingButton()).toBe(button);

    await onClock(release());
    expect(fillButton()).toBe(button);
    expect(button.hasAttribute('aria-disabled')).toBe(false);
    expect(document.activeElement).toBe(button);
    expect(level('시험학생일').value).toBe('77');
  });

  it('never says so for a fast read', async () => {
    const { release } = await openHeld();
    holdClock();
    const said: string[] = [];
    const watch = new MutationObserver(() => said.push(document.body.textContent ?? ''));
    watch.observe(document.body, { childList: true, characterData: true, subtree: true });
    await onClock(pressFill());
    await onClock(release());
    await act(() => vi.advanceTimersByTimeAsync(200));
    watch.disconnect();
    expect(said.length).toBeGreaterThan(0);
    expect(said.filter((each) => each.includes(WAITING))).toEqual([]);
  });

  it('gets its words back after a slow read that failed', async () => {
    const { release } = await openHeld();
    await pressFill();
    await pass();
    expect(waitingButton()).not.toBeNull();
    await release(problem(500));
    expect(waitingButton()).toBeNull();
    expect(isOff(fillButton())).toBe(false);
    expect(screen.getByRole('alert').textContent).toMatch(/^내 학생을 불러오지 못했습니다\./);
  });
});
