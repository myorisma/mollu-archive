import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import { editResponse, editServer } from '../testing/editorFixtures';
import { isOff, settle } from '../testing/fakeServer';

// The steps box's header, the keys 1–6 and the document undo (direction.md 29.8).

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

const box = () => document.querySelector('.party-panel:not([hidden]) .steps-box') as HTMLElement;
const status = () => box().querySelector('.steps-status') as HTMLElement;
const undoButton = () => within(box()).getByRole('button', { name: '실행 취소' });
const redoButton = () => within(box()).getByRole('button', { name: '다시 실행' });
const blocksOf = (stepId: string) =>
  document.querySelectorAll(`#card-${stepId} .block-list > li.block`).length;
const chooseFirstCard = () => fireEvent.click(screen.getByRole('button', { name: '코스트 6.5' }));
/** A key pressed on the chosen card's timing button, inside the steps box. */
const keyInBox = (key: string, init: Partial<KeyboardEventInit> = {}) => {
  const timing = screen.getByRole('button', { name: '코스트 6.5' });
  timing.focus();
  fireEvent.keyDown(timing, { key, ...init });
};

describe('the steps box', () => {
  it('holds the title with the count, the adders and the history buttons in its header', async () => {
    editServer({}, editResponse());
    await openEditor();

    const head = box().querySelector('.steps-head') as HTMLElement;
    expect(within(head).getByRole('heading', { level: 3 }).textContent).toBe(
      '택틱 수정 , 카드와 구분선 4/300',
    );
    expect(
      within(head)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label') ?? button.textContent),
    ).toEqual(['+ 카드 추가', '+ 구분선 추가', '실행 취소', '다시 실행']);
    // Nothing to undo yet: both off, with their keys.
    expect(isOff(undoButton())).toBe(true);
    expect(isOff(redoButton())).toBe(true);
    expect(undoButton().getAttribute('aria-keyshortcuts')).toBe('Control+Z');
    expect(redoButton().getAttribute('aria-keyshortcuts')).toBe('Control+Shift+Z Control+Y');
    expect(status().textContent).toContain('맨 끝에 들어갑니다.');
    // The list follows the header, and the adders are no longer after it.
    expect(box().querySelector('.steps-scroll > .edit-steps')).not.toBeNull();
    expect(document.querySelector('.step-adders')).toBeNull();
  });

  it('shows the slot number on the EX chips, for the eye only', async () => {
    editServer({}, editResponse());
    await openEditor();

    const palette = screen.getByRole('complementary', { name: '블록 추가' });
    const ex = within(within(palette).getByRole('group', { name: 'EX 스킬' })).getAllByRole(
      'button',
    );
    // The example's party: striker 1 and special 1.
    expect(ex.map((chip) => chip.getAttribute('aria-keyshortcuts'))).toEqual(['1', '5']);
    expect(ex.map((chip) => chip.querySelector('kbd')?.getAttribute('aria-hidden'))).toEqual([
      'true',
      'true',
    ]);
    expect(palette.querySelector('.pal-key-hint')?.textContent).toBe(' 숫자 키 1–6');
  });
});

describe('the keys 1–6', () => {
  it('put the EX of the student in that slot at the end of the chosen card', async () => {
    editServer({}, editResponse());
    await openEditor();
    chooseFirstCard();
    expect(blocksOf('s1')).toBe(2);

    keyInBox('5');
    expect(blocksOf('s1')).toBe(3);
    const added = document.querySelector('#card-s1 .block-list > li.block:last-child');
    expect(added?.textContent).toContain('시험학생이(수영복)');
    expect(status().textContent).toBe('EX 시험학생이(수영복)을 6.5 카드 끝에 추가했습니다.');
    expect(status().classList.contains('is-done')).toBe(true);
    expect(screen.getByText('EX 시험학생이(수영복) 블록을 추가했습니다.')).toBeTruthy();
    expect(isOff(undoButton())).toBe(false);
  });

  // Safari and Firefox on macOS do not focus a clicked button, as fireEvent.click here: the editor
  // does, so a click on a card or a chip is enough before a key.
  it('work after a click alone, which puts the focus on the pressed card or chip', async () => {
    editServer({}, editResponse());
    await openEditor();
    (document.activeElement as HTMLElement | null)?.blur();
    const timing = screen.getByRole('button', { name: '코스트 6.5' });
    fireEvent.click(timing);
    // The open card has a new button: the focus is on it.
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '코스트 6.5' }));
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: '1' });
    expect(blocksOf('s1')).toBe(3);

    (document.activeElement as HTMLElement | null)?.blur();
    const palette = screen.getByRole('complementary', { name: '블록 추가' });
    const chip = within(within(palette).getByRole('group', { name: 'EX 스킬' })).getAllByRole(
      'button',
    )[1];
    fireEvent.click(chip);
    expect(document.activeElement).toBe(chip);
    fireEvent.keyDown(chip, { key: '5' });
    expect(blocksOf('s1')).toBe(5);
  });

  it('say why when a slot is empty or no card is chosen, and add nothing', async () => {
    editServer({}, editResponse());
    await openEditor();

    const add = within(box()).getByRole('button', { name: '+ 카드 추가' });
    add.focus();
    fireEvent.keyDown(add, { key: '1' });
    expect(status().textContent).toBe('카드를 먼저 고르세요.');
    expect(status().classList.contains('is-error')).toBe(true);

    chooseFirstCard();
    keyInBox('2');
    expect(status().textContent).toBe('스트라이커 2번 자리가 비어 있습니다.');
    expect(blocksOf('s1')).toBe(2);
    expect(isOff(undoButton())).toBe(true);
  });

  it('do nothing in a text field, with a modifier, or outside the steps box and the palette', async () => {
    editServer({}, editResponse());
    await openEditor();
    chooseFirstCard();

    const memo = screen.getByRole('textbox', { name: '메모' });
    memo.focus();
    fireEvent.keyDown(memo, { key: '1' });
    keyInBox('1', { ctrlKey: true });
    keyInBox('1', { altKey: true });
    keyInBox('1', { isComposing: true });
    const title = screen.getByRole('textbox', { name: '택틱 제목' });
    fireEvent.keyDown(title, { key: '1' });
    const share = screen.getByRole('button', { name: '공유 설정' });
    share.focus();
    fireEvent.keyDown(share, { key: '1' });
    expect(blocksOf('s1')).toBe(2);
  });
});

// T5 가: the open card's ↑ and ↓.
describe("the open card's 카드 위로 and 카드 아래로", () => {
  const order = () => [...box().querySelectorAll('.edit-steps > li')].map((item) => item.id);
  const moveButton = (name: string) => within(box()).getByRole('button', { name });

  it('are only on the open card, named and off at the ends', async () => {
    editServer({}, editResponse());
    await openEditor();
    expect(within(box()).queryByRole('button', { name: '카드 위로' })).toBeNull();

    chooseFirstCard();
    expect(moveButton('카드 위로').getAttribute('title')).toBe('카드 위로');
    expect(isOff(moveButton('카드 위로'))).toBe(true);
    expect(isOff(moveButton('카드 아래로'))).toBe(false);
    expect(within(box()).getAllByRole('button', { name: '카드 아래로' })).toHaveLength(1);
  });

  it('move it one place, say so, keep the focus on the button and undo in one step', async () => {
    editServer({}, editResponse());
    await openEditor();
    const before = order();
    chooseFirstCard();

    fireEvent.click(moveButton('카드 아래로'));
    await act(() => settle());
    expect(order()).toEqual([before[1], before[0], ...before.slice(2)]);
    expect(screen.getByText('6.5 카드를 2번째에 놓았습니다.')).toBeTruthy();
    expect(document.activeElement).toBe(moveButton('카드 아래로'));
    expect(isOff(moveButton('카드 위로'))).toBe(false);

    // A press at the end does nothing.
    fireEvent.click(moveButton('카드 위로'));
    await act(() => settle());
    expect(order()).toEqual(before);
    expect(document.activeElement).toBe(moveButton('카드 위로'));
    fireEvent.click(moveButton('카드 위로'));
    expect(order()).toEqual(before);

    fireEvent.click(undoButton());
    expect(order()).toEqual([before[1], before[0], ...before.slice(2)]);
    fireEvent.click(undoButton());
    expect(order()).toEqual(before);
  });
});

describe('실행 취소 and 다시 실행', () => {
  it('take back a block put in and do it again, saying what they did', async () => {
    editServer({}, editResponse());
    await openEditor();
    chooseFirstCard();
    keyInBox('1');
    expect(blocksOf('s1')).toBe(3);

    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    expect(blocksOf('s1')).toBe(2);
    expect(status().textContent).toBe('실행 취소: EX 시험학생일 추가 (6.5 카드)');
    expect(isOff(undoButton())).toBe(true);
    expect(isOff(redoButton())).toBe(false);

    fireEvent.keyDown(document.body, { key: 'y', ctrlKey: true });
    expect(blocksOf('s1')).toBe(3);
    expect(status().textContent).toBe('다시 실행: EX 시험학생일 추가 (6.5 카드)');

    fireEvent.click(undoButton());
    expect(blocksOf('s1')).toBe(2);
    fireEvent.keyDown(document.body, { key: 'Z', ctrlKey: true, shiftKey: true });
    expect(blocksOf('s1')).toBe(3);
  });

  it('bring back the quiet saved time when the undo reaches the saved content (5.8)', async () => {
    editServer({}, editResponse());
    await openEditor();
    const state = () => document.querySelector('.editor-state') as HTMLElement;
    const saved = () => state().querySelector('.saved');
    expect(saved()?.textContent).toMatch(/^저장됨 .*11월 27일 14:07$/);
    expect(saved()?.closest('[aria-live]')).toBeNull();

    chooseFirstCard();
    keyInBox('1');
    expect(saved()).toBeNull();
    expect(state().textContent).toContain('저장하지 않은 편집 내용이 있습니다');

    fireEvent.click(undoButton());
    expect(saved()?.textContent).toMatch(/^저장됨 .*11월 27일 14:07$/);
    expect(state().querySelector('[aria-live]')?.textContent).toBe('');
  });

  it('leave Ctrl+Z to the browser in a text field', async () => {
    editServer({}, editResponse());
    await openEditor();
    const title = screen.getByRole('textbox', { name: '택틱 제목' }) as HTMLInputElement;
    title.focus();
    fireEvent.change(title, { target: { value: '새 제목' } });
    fireEvent.keyDown(title, { key: 'z', ctrlKey: true });
    expect(title.value).toBe('새 제목');
  });

  it('take back one visit of typing as one step', async () => {
    editServer({}, editResponse());
    await openEditor();
    const title = screen.getByRole('textbox', { name: '택틱 제목' }) as HTMLInputElement;
    title.focus();
    for (const value of ['새', '새 제', '새 제목']) fireEvent.change(title, { target: { value } });
    title.blur();

    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    expect(title.value).toBe('시험 택틱');
    expect(status().textContent).toBe('실행 취소: 제목 수정');
    expect(isOff(undoButton())).toBe(true);
  });

  it('go back to the card the undone edit touched, and pick it', async () => {
    editServer({}, editResponse());
    await openEditor();
    chooseFirstCard();
    keyInBox('1');
    // Another card is picked: the undo picks card s1 again.
    fireEvent.click(document.querySelector('[data-focus="step-s2"]') as HTMLElement);
    expect(screen.getByRole('button', { name: '코스트 6.5' }).getAttribute('aria-pressed')).toBe(
      'false',
    );
    fireEvent.click(undoButton());
    expect(screen.getByRole('button', { name: '코스트 6.5' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
  });
});
