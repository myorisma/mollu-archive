import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { MyStudent } from '../api';
import { editResponse, editServer } from '../testing/editorFixtures';
import { problem, settle } from '../testing/fakeServer';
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
  vi.unstubAllGlobals();
});

async function openEditor(mine: () => Response) {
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
    fireEvent.click(fillButton());
    expect(level('시험학생일').value).toBe('77');
    expect(doneToast()).toBe('1명을 채웠습니다. 1명은 내 학생에 없습니다.');
    expect(undo()).not.toBeNull();

    // One step back takes every value, and the toast goes with what it would undo.
    pressUndoKey();
    expect(level('시험학생일').value).toBe('');
    await waitFor(() => expect(undo()).toBeNull());
  });

  it('되돌리기 takes back the fill alone, as a step of its own', async () => {
    await openEditor(answer([owned(10001, { level: 77 })]));
    fireEvent.click(fillButton());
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
    fireEvent.click(fillButton());
    fireEvent.change(level('시험학생일'), { target: { value: '78' } });
    await waitFor(() => expect(undo()).toBeNull());
    expect(level('시험학생일').value).toBe('78');

    fireEvent.click(fillButton());
    expect(undo()).not.toBeNull();
    fireEvent.click(screen.getByRole('link', { name: /택틱 페이지로 가기/ }));
    const leave = screen.queryByRole('button', { name: '나가기' });
    if (leave) fireEvent.click(leave);
    await waitFor(() => expect(undo()).toBeNull());
  });

  it('has nothing to take back when nothing changed', async () => {
    await openEditor(answer([owned(10005, { level: 77 })]));
    fireEvent.click(fillButton());
    expect(doneToast()).toBe('2명은 내 학생에 없습니다.');
    expect(undo()).toBeNull();
  });

  it('reads 내 학생 again when the window is looked at again', async () => {
    let list: MyStudent[] = [];
    await openEditor(() => Response.json({ students: list }));
    list = [owned(10001, { level: 60 })];
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => fillButton());
    fireEvent.click(fillButton());
    expect(level('시험학생일').value).toBe('60');
  });
});
