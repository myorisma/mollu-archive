import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { TacticDocument } from '../api';
import { EDIT_STUDENTS, editResponse, editServer } from '../testing/editorFixtures';
import { settle } from '../testing/fakeServer';
import { EXAMPLE } from '../testing/tacticFixtures';
import { doneToast } from '../testing/toasts';

// Plan 3.2c: the student add panel of the party board, which adds student after student, the
// assist too, and moves its target with the arrows.

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function openEditor() {
  const router = createMemoryRouter(routes, { initialEntries: ['/tactics/T1/edit'] });
  render(<App router={router} />);
  await screen.findByRole('textbox', { name: '택틱 제목' });
  await act(() => settle());
}

function serve(document: TacticDocument = EXAMPLE, routes: Parameters<typeof editServer>[0] = {}) {
  return editServer(routes, editResponse(document));
}

/** The example without its assist: 10001 and 20001 its own students. */
function noAssist(): TacticDocument {
  const document = structuredClone(EXAMPLE);
  for (const member of document.parties[0].members) member.assist = false;
  return document;
}

/** [document] with a second party whose own student is 10005. */
function withSecondParty(document: TacticDocument): TacticDocument {
  return {
    ...document,
    parties: [
      ...document.parties,
      {
        name: '파티2',
        members: [{ slot: 'striker1', studentId: 10005, assist: false }],
        startSkills: [],
        steps: [],
      },
    ],
  };
}

const shownParty = () => {
  const panel = document.querySelector<HTMLElement>('.party-panel:not([hidden])');
  if (!panel) throw new Error('no party shown');
  return within(panel);
};
const panel = (root = shownParty()) => root.getByRole('region', { name: '학생 편성' });
const box = (region: HTMLElement) =>
  within(region).getByRole('combobox', { name: '이름으로 찾기' });
/** The target as the head reads it: "스트라이커 2번". */
const where = (region: HTMLElement) =>
  region.querySelector('.add-slot .visually-hidden')?.textContent;
const said = (region: HTMLElement) => within(region).getByRole('status').textContent;
/** The newest "!" toast's sentence: a refused press (direction.md 65.5). */
const refused = () => document.querySelector('.toast.is-refused .toast-text')?.textContent;
const type = (region: HTMLElement, text: string) =>
  fireEvent.change(box(region), { target: { value: text } });
const press = (region: HTMLElement, key: string, options: Partial<KeyboardEvent> = {}) =>
  fireEvent.keyDown(box(region), { key, ...options });
const row = (region: HTMLElement, studentId: number) => {
  const found = within(region)
    .queryAllByRole('option')
    .find((option) => option.id.endsWith(`-${studentId}`));
  if (!found) throw new Error(`no row of ${studentId}`);
  return found;
};
const described = (element: HTMLElement) =>
  (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent);

describe('the student add panel', () => {
  it('opens once, takes six students by Enter, then closes on the last card', async () => {
    editServer();
    await openEditor();
    // Nothing opens by itself on first entry (direction.md 27).
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('region', { name: '학생 편성' })).toBeNull();
    const dialog = document.querySelector<HTMLElement>('.party-panel:not([hidden])') as HTMLElement;
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'EMPTY, 스트라이커 1번 빈 자리 선택' }),
    );
    const region = panel(within(dialog));
    // Not a window: nothing is darkened, the slots stay in sight; the focus goes to the box.
    expect(region.tagName).toBe('SECTION');
    await waitFor(() => expect(document.activeElement).toBe(box(region)));
    expect(where(region)).toBe('스트라이커 1번');
    expect(region.querySelector('.add-title')?.textContent).toContain('학생 편성 · 지금 자리');
    expect(dialog.querySelector('.fcard-empty.is-target')?.getAttribute('aria-label')).toBe(
      'EMPTY, 스트라이커 1번 빈 자리 선택',
    );

    type(region, '시험학생일');
    expect(described(row(region, 10001))).toEqual(['Enter 편성, Shift+Enter 조력자로 편성']);
    press(region, 'Enter');
    expect(said(region)).toBe(
      '시험학생일을 스트라이커 1번에 편성했습니다. 다음 자리 스트라이커 2번.',
    );
    // The box is empty again, the focus still in it, the target the next slot.
    expect(box(region)).toHaveProperty('value', '');
    expect(document.activeElement).toBe(box(region));
    expect(where(region)).toBe('스트라이커 2번');
    expect(within(dialog).getByRole('button', { name: '시험학생일 빼기' })).toBeTruthy();

    for (const name of ['시험학생사', '시험학생오', '시험학생육']) {
      type(region, name);
      press(region, 'Enter');
    }
    expect(where(region)).toBe('스페셜 1번');
    // The list takes the target's role: the specials now.
    type(region, '시험학생');
    expect(
      within(region)
        .getAllByRole('option')
        .map((each) => each.id.slice(-5)),
    ).not.toContain('10007');
    type(region, '시험학생이');
    press(region, 'Enter');
    type(region, '시험학생삼');
    press(region, 'Enter');

    // Full: the panel closes and the focus goes to the last card.
    expect(within(dialog).queryByRole('region', { name: '학생 편성' })).toBeNull();
    expect(doneToast()).toBe('시험학생삼을 스페셜 2번에 편성했습니다. 여섯 자리가 다 찼습니다.');
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(dialog).getByRole('button', { name: '시험학생삼 빼기' }),
      ),
    );
  });

  it('puts the assist in by Shift+Enter or its button', async () => {
    serve(noAssist());
    await openEditor();
    fireEvent.click(shownParty().getByRole('button', { name: 'EMPTY, 스페셜 2번 빈 자리 선택' }));
    const region = panel();
    type(region, '시험학생삼');
    press(region, 'Enter', { shiftKey: true });
    expect(said(region)).toBe(
      '시험학생삼을 스페셜 2번에 조력자로 편성했습니다. 다음 자리 스트라이커 2번.',
    );
    const card = shownParty().getByRole('button', { name: '시험학생삼 빼기' });
    expect(described(card)).toContain('조력자');

    // The row's look-only buttons: out of the tab order and hidden; a press keeps the focus.
    type(region, '시험학생오');
    const own = row(region, 10005).querySelector<HTMLElement>('.add-act.is-own');
    expect(own?.getAttribute('aria-hidden')).toBe('true');
    expect(own?.tabIndex).toBe(-1);
    expect(fireEvent.mouseDown(own as HTMLElement)).toBe(false);
    fireEvent.click(own as HTMLElement);
    expect(said(region)).toBe(
      '시험학생오를 스트라이커 2번에 편성했습니다. 다음 자리 스트라이커 3번.',
    );
  });

  it('turns the assist off with the reason while another party has it', async () => {
    serve(withSecondParty(EXAMPLE));
    await openEditor();
    fireEvent.click(screen.getByRole('tab', { name: '파티2' }));
    fireEvent.click(shownParty().getByRole('button', { name: 'EMPTY, 스페셜 1번 빈 자리 선택' }));
    const region = panel();
    const why = '조력자는 택틱에 한 명입니다(시험학생이(수영복)).';
    expect(within(region).getByText(why)).toBeTruthy();
    type(region, '시험학생삼');
    expect(described(row(region, 20002))).toEqual(['Enter 편성, Shift+Enter 조력자로 편성', why]);
    expect(row(region, 20002).querySelector('.add-act.is-assist')?.hasAttribute('data-off')).toBe(
      true,
    );
    press(region, 'Enter', { shiftKey: true });
    expect(refused()).toBe(why);
    expect(shownParty().queryByRole('button', { name: '시험학생삼 빼기' })).toBeNull();
    press(region, 'Enter');
    expect(said(region)).toBe('시험학생삼을 스페셜 1번에 편성했습니다. 다음 자리 스페셜 2번.');
  });

  it("offers another party's own student as the assist only", async () => {
    serve(withSecondParty(noAssist()));
    await openEditor();
    fireEvent.click(screen.getByRole('tab', { name: '파티2' }));
    fireEvent.click(shownParty().getByRole('button', { name: 'EMPTY, 스페셜 1번 빈 자리 선택' }));
    const region = panel();
    type(region, '시험학생이');
    // On, with the reason "편성" is off.
    const found = row(region, 20001);
    expect(found.getAttribute('aria-disabled')).toBeNull();
    expect(found.textContent).toContain('1파티에 있습니다.');
    press(region, 'Enter');
    expect(refused()).toBe('1파티에 있습니다. 조력자로는 Shift+Enter로 편성합니다.');
    press(region, 'Enter', { shiftKey: true });
    expect(said(region)).toBe(
      '시험학생이(수영복)을 스페셜 1번에 조력자로 편성했습니다. 다음 자리 스페셜 2번.',
    );
    // In this party now: off for both.
    type(region, '시험학생이');
    expect(row(region, 20001).getAttribute('aria-disabled')).toBe('true');
    expect(row(region, 20001).textContent).toContain('이 파티에 있습니다.');
  });

  it('moves the target with the arrows, Alt with words in the box, across both lines', async () => {
    serve();
    await openEditor();
    fireEvent.click(
      shownParty().getByRole('button', { name: 'EMPTY, 스트라이커 2번 빈 자리 선택' }),
    );
    const region = panel();
    press(region, 'ArrowRight');
    expect(where(region)).toBe('스트라이커 3번');
    expect(said(region)).toBe('지금 자리 스트라이커 3번.');
    type(region, '시험');
    // The caret takes a plain arrow while there are words.
    press(region, 'ArrowRight');
    expect(where(region)).toBe('스트라이커 3번');
    press(region, 'ArrowRight', { altKey: true });
    press(region, 'ArrowRight', { altKey: true });
    // Over to the specials, a filled slot: its card is the target.
    expect(where(region)).toBe('스페셜 1번');
    expect(document.querySelector('.party-panel:not([hidden]) .fcard.is-target')).toBeTruthy();
    press(region, 'ArrowRight', { altKey: true });
    press(region, 'ArrowRight', { altKey: true });
    expect(where(region)).toBe('스페셜 2번');
    // The ends stop it.
    for (let step = 0; step < 7; step++) press(region, 'ArrowLeft', { altKey: true });
    expect(where(region)).toBe('스트라이커 1번');
    // From the close button the plain arrows move it.
    const close = within(region).getByRole('button', { name: '닫기' });
    fireEvent.keyDown(close, { key: 'ArrowRight' });
    expect(where(region)).toBe('스트라이커 2번');
    // Another empty slot pressed moves the target there.
    fireEvent.click(
      shownParty().getByRole('button', { name: 'EMPTY, 스트라이커 4번 빈 자리 선택' }),
    );
    expect(where(region)).toBe('스트라이커 4번');
  });

  it('swaps the student of a filled target: its start skill goes, its blocks stay', async () => {
    serve();
    await openEditor();
    expect(document.querySelectorAll('#card-s1 .block-ex')).toHaveLength(2);
    fireEvent.click(
      shownParty().getByRole('button', { name: 'EMPTY, 스트라이커 2번 빈 자리 선택' }),
    );
    const region = panel();
    press(region, 'ArrowLeft');
    type(region, '시험학생사');
    press(region, 'Enter');
    expect(said(region)).toBe(
      '시험학생일을 뺐습니다. 시험학생사를 스트라이커 1번에 편성했습니다. 다음 자리 스트라이커 2번.',
    );
    expect(shownParty().queryByRole('button', { name: '시험학생일 빼기' })).toBeNull();
    const skills = shownParty()
      .getByRole('list', { name: /^시작 스킬 순서/ })
      .querySelectorAll('[aria-label^="시작 스킬"]');
    expect([...skills].map((each) => each.getAttribute('aria-label'))).toEqual([
      '시작 스킬 1번 시험학생이(수영복)',
    ]);
    expect(document.querySelectorAll('#card-s1 .block-ex')).toHaveLength(2);
  });

  it('closes on Esc or 닫기, the focus back on the slot or the last card', async () => {
    serve();
    await openEditor();
    const empty = shownParty().getByRole('button', {
      name: 'EMPTY, 스트라이커 2번 빈 자리 선택',
    });
    fireEvent.click(empty);
    fireEvent.keyDown(box(panel()), { key: 'Escape' });
    expect(shownParty().queryByRole('region', { name: '학생 편성' })).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(empty));

    fireEvent.click(empty);
    type(panel(), '시험학생사');
    press(panel(), 'Enter');
    fireEvent.click(within(panel()).getByRole('button', { name: '닫기' }));
    expect(shownParty().queryByRole('region', { name: '학생 편성' })).toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        shownParty().getByRole('button', { name: '시험학생사 빼기' }),
      ),
    );
  });

  it('closes when "되돌리기" fills the last slot, the focus on the card put back', async () => {
    const full = structuredClone(EXAMPLE);
    full.parties[0].members.push(
      { slot: 'striker2', studentId: 10004, assist: false },
      { slot: 'striker3', studentId: 10005, assist: false },
      { slot: 'striker4', studentId: 10006, assist: false },
      { slot: 'special2', studentId: 20002, assist: false },
    );
    serve(full);
    await openEditor();
    fireEvent.click(shownParty().getByRole('button', { name: '시험학생사 빼기' }));
    fireEvent.click(
      shownParty().getByRole('button', { name: 'EMPTY, 스트라이커 2번 빈 자리 선택' }),
    );
    expect(where(panel())).toBe('스트라이커 2번');

    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }));
    expect(shownParty().queryByRole('region', { name: '학생 편성' })).toBeNull();
    expect(doneToast()).toBe('시험학생사를 되돌렸습니다. 여섯 자리가 다 찼습니다.');
    await waitFor(() =>
      expect(document.activeElement).toBe(
        shownParty().getByRole('button', { name: '시험학생사 빼기' }),
      ),
    );
  });

  it('closes when the start-skill mode goes on or another party is shown', async () => {
    serve(withSecondParty(EXAMPLE));
    await openEditor();
    const open = () =>
      fireEvent.click(
        shownParty().getByRole('button', { name: 'EMPTY, 스트라이커 2번 빈 자리 선택' }),
      );
    open();
    fireEvent.click(shownParty().getByRole('button', { name: '시작 스킬 편집 모드' }));
    expect(document.querySelector('.add-panel')).toBeNull();
    fireEvent.click(shownParty().getByRole('button', { name: '시작 스킬 편집 모드' }));
    open();
    expect(document.querySelector('.add-panel')).not.toBeNull();
    fireEvent.click(screen.getByRole('tab', { name: '파티2' }));
    fireEvent.click(screen.getByRole('tab', { name: '1파티' }));
    expect(document.querySelector('.add-panel')).toBeNull();
  });

  it('turns off the other form of a student who is in, with the reason (plan 6절 21)', async () => {
    // 10009 is the other form of 10001, the first party's own student.
    const students = [
      ...EDIT_STUDENTS.map((each) =>
        each.id === 10001 ? { ...each, formNo: 1, linkedStudentId: 10009 } : each,
      ),
      { ...EDIT_STUDENTS[0], id: 10009, formNo: 2, linkedStudentId: 10001 },
    ];
    serve(withSecondParty(EXAMPLE), {
      'GET /api/v1/students': () => Response.json({ students }),
    });
    await openEditor();
    fireEvent.click(
      shownParty().getByRole('button', { name: 'EMPTY, 스트라이커 2번 빈 자리 선택' }),
    );
    type(panel(), '시험학생일');
    expect(row(panel(), 10009).getAttribute('aria-disabled')).toBe('true');
    expect(row(panel(), 10009).textContent).toContain('같은 학생의 다른 폼이 이 파티에 있습니다.');
    // Enter on an off row places no one, and a "!" toast says why (65.5).
    press(panel(), 'Enter');
    press(panel(), 'ArrowDown');
    press(panel(), 'Enter');
    expect(refused()).toBe('같은 학생의 다른 폼이 이 파티에 있습니다.');
    expect(row(panel(), 10009).getAttribute('aria-disabled')).toBe('true');

    // In another party as an own student: off, as the tactic has its assist already.
    fireEvent.keyDown(box(panel()), { key: 'Escape' });
    fireEvent.click(screen.getByRole('tab', { name: '파티2' }));
    fireEvent.click(
      shownParty().getByRole('button', { name: 'EMPTY, 스트라이커 2번 빈 자리 선택' }),
    );
    type(panel(), '시험학생일');
    expect(row(panel(), 10009).getAttribute('aria-disabled')).toBe('true');
    expect(row(panel(), 10009).textContent).toContain('같은 학생의 다른 폼이 1파티에 있습니다.');
  });
});
