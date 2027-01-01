import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { TacticDocument } from '../api';
import { editResponse, editServer } from '../testing/editorFixtures';
import { isOff, settle } from '../testing/fakeServer';
import { EXAMPLE } from '../testing/tacticFixtures';
import { doneToast } from '../testing/toasts';

const PUT = 'PUT /api/v1/tactics/T1';
const savedAnswer = () =>
  Response.json({
    revision: 4,
    updatedAt: '2026-11-28T02:00:00Z',
    title: '시험 택틱',
    droppedPictureIds: [],
  });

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
  return router;
}

const box = () => document.querySelector('.party-panel:not([hidden]) .steps-box') as HTMLElement;
const status = () => box().querySelector('.steps-status') as HTMLElement;
/** The results are toasts (direction.md 65.5): the pill that says [text]. */
const toastOf = (text: string) =>
  [...document.querySelectorAll('.toast')].find(
    (each) => each.querySelector('.toast-text')?.textContent === text,
  );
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
  it('lays the game pattern over the adders at the list end, as on every ig-sub (5.2)', async () => {
    editServer(
      {
        'GET /api/v1/icons': () =>
          Response.json({
            terrain: {},
            type: {},
            role: {},
            tacticRole: {},
            spec: {},
            position: {},
            button: {
              subPattern: '/images/ui/button/sub.png',
              okPattern: null,
              finalPattern: null,
            },
          }),
      },
      editResponse(),
    );
    await openEditor();
    for (const name of ['맨 끝에 카드 추가', '맨 끝에 구분선 추가']) {
      const button = within(box()).getByRole('button', { name });
      expect([...button.classList]).toEqual(['ig-sub', 'has-art', 'is-compact']);
      expect(button.style.getPropertyValue('--icon')).toBe('url("/images/ui/button/sub.png")');
    }
  });

  // direction.md 57.2: title, the quiet adders, then the undo icons (shown on a coarse pointer
  // only) or the key hint (on a fine one; CSS decides, so both are here).
  it('holds the title with the count, the adders and the undo in its header', async () => {
    editServer({}, editResponse());
    await openEditor();

    const head = box().querySelector('.steps-head') as HTMLElement;
    expect(within(head).getByRole('heading', { level: 3 }).textContent).toBe(
      '택틱 수정 , 카드와 구분선 4/300',
    );
    const buttons = within(head).getAllByRole('button');
    expect(buttons.map((button) => button.getAttribute('aria-label'))).toEqual([
      '카드 추가',
      '구분선 추가',
      '실행 취소',
      '다시 실행',
    ]);
    expect(buttons.slice(0, 2).map((button) => button.textContent)).toEqual(['+ 카드', '+ 구분선']);
    expect(buttons.slice(0, 2).every((button) => button.classList.contains('ig-sub'))).toBe(true);
    const hintId = buttons[0].getAttribute('aria-describedby') as string;
    expect(document.getElementById(hintId)?.textContent).toBe('위 버튼은 맨 끝에 넣습니다.');
    expect(buttons[1].getAttribute('aria-describedby')).toBe(hintId);
    // The key hint: words for the eye, not a button.
    const keys = head.querySelector('.steps-keys') as HTMLElement;
    expect(keys.getAttribute('aria-hidden')).toBe('true');
    expect(keys.textContent).toBe('Ctrl+Z 실행 취소');
    expect(keys.querySelectorAll('kbd')).toHaveLength(2);

    // The slot at the list's end: the white game plates, no longer pointing at the header hint.
    const slot = box().querySelector('.steps-add-slot') as HTMLElement;
    const slotButtons = within(slot).getAllByRole('button');
    expect(slotButtons.map((button) => button.textContent)).toEqual(['+ 카드', '+ 구분선']);
    expect(slotButtons.map((button) => button.getAttribute('aria-label'))).toEqual([
      '맨 끝에 카드 추가',
      '맨 끝에 구분선 추가',
    ]);
    expect(slotButtons.every((button) => button.className.includes('ig-sub is-compact'))).toBe(
      true,
    );
    expect(slotButtons.some((button) => button.hasAttribute('aria-describedby'))).toBe(false);
    const list = box().querySelector('.edit-steps') as HTMLElement;
    expect(list.compareDocumentPosition(slot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Nothing to undo yet: both off, with their keys.
    expect(isOff(undoButton())).toBe(true);
    expect(isOff(redoButton())).toBe(true);
    expect(undoButton().getAttribute('aria-keyshortcuts')).toBe('Control+Z');
    expect(redoButton().getAttribute('aria-keyshortcuts')).toBe('Control+Shift+Z Control+Y');
    expect(status().textContent).toBe('위 버튼은 맨 끝에 넣습니다.');
    chooseFirstCard();
    expect(status().textContent).toBe('위 버튼은 고른 카드 바로 뒤에 넣습니다.');
    expect(box().querySelector('.steps-scroll > .edit-steps')).not.toBeNull();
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

  // direction.md 57.1: the header puts it right after the chosen card or divider, or at the end;
  // the slot at the list's end always at the end.
  it('puts the header adds after the chosen step, and the slot adds at the end', async () => {
    editServer({}, editResponse());
    await openEditor();
    // The toast of each add, read through its live region (65.5).
    const spoken = () => doneToast();
    const head = () => box().querySelector('.steps-head') as HTMLElement;
    const slot = () => box().querySelector('.steps-add-slot') as HTMLElement;
    const order = () =>
      [...box().querySelectorAll('.edit-steps > li')].map((item) =>
        item.classList.contains('step-divider-edit') ? 'divider' : 'card',
      );

    fireEvent.click(within(head()).getByRole('button', { name: '카드 추가' }));
    await waitFor(() => expect(spoken()).toBe('카드를 맨 끝에 추가했습니다.'));
    expect(order()).toEqual(['card', 'card', 'divider', 'card', 'card']);

    chooseFirstCard();
    fireEvent.click(within(head()).getByRole('button', { name: '구분선 추가' }));
    await waitFor(() => expect(spoken()).toBe('구분선을 6.5 카드 바로 뒤에 추가했습니다.'));
    expect(order()).toEqual(['card', 'divider', 'card', 'divider', 'card', 'card']);

    // A divider chosen: right after it.
    fireEvent.click(within(box()).getByRole('button', { name: '2페이즈, 구분선' }));
    fireEvent.click(within(head()).getByRole('button', { name: '카드 추가' }));
    await waitFor(() => expect(spoken()).toBe('카드를 2페이즈 구분선 바로 뒤에 추가했습니다.'));
    expect(order()).toEqual(['card', 'divider', 'card', 'divider', 'card', 'card', 'card']);

    // The slot: at the end, with a card chosen.
    chooseFirstCard();
    fireEvent.click(within(slot()).getByRole('button', { name: '맨 끝에 구분선 추가' }));
    await waitFor(() => expect(spoken()).toBe('구분선을 맨 끝에 추가했습니다.'));
    expect(order().at(-1)).toBe('divider');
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
    const text = 'EX 시험학생이(수영복)을 6.5 카드 끝에 추가했습니다.';
    expect(doneToast()).toBe(text);
    expect(toastOf(text)?.classList.contains('is-done')).toBe(true);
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

    const add = within(box().querySelector('.steps-head') as HTMLElement).getByRole('button', {
      name: '카드 추가',
    });
    add.focus();
    fireEvent.keyDown(add, { key: '1' });
    // A toast with the "!" mark, read through its live region (51.4: a press says why; 65.5).
    expect(doneToast()).toBe('카드를 먼저 고르세요.');
    expect(toastOf('카드를 먼저 고르세요.')?.classList.contains('is-refused')).toBe(true);

    chooseFirstCard();
    keyInBox('2');
    expect(doneToast()).toBe('스트라이커 2번 자리가 비어 있습니다.');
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

// Main's call on T5: an open divider moves the same way, beside 구분선 삭제.
describe("the open divider's 구분선 위로 and 구분선 아래로", () => {
  const order = () =>
    [...box().querySelectorAll('.edit-steps > li')].map((item) => item.id || 'divider');
  const button = (name: string) => within(box()).getByRole('button', { name });

  it('move it a place, say so, keep the focus, undo in one step, and swap two dividers', async () => {
    editServer({}, editResponse());
    await openEditor();
    expect(within(box()).queryByRole('button', { name: '구분선 위로' })).toBeNull();
    fireEvent.click(button('2페이즈, 구분선'));
    expect(button('구분선 아래로').getAttribute('title')).toBe('구분선 아래로');
    // Beside the trash, in the corner.
    expect(button('구분선 위로').closest('.card-move')).toBe(
      button('구분선 삭제').closest('.card-move'),
    );
    const before = order();

    fireEvent.click(button('구분선 위로'));
    await act(() => settle());
    expect(order()).toEqual([before[0], before[2], before[1], before[3]]);
    expect(screen.getByText('2페이즈 구분선을 2번째에 놓았습니다.')).toBeTruthy();
    expect(document.activeElement).toBe(button('구분선 위로'));
    fireEvent.click(undoButton());
    expect(order()).toEqual(before);

    // A new divider comes right after the open one; ↑ puts it before it.
    fireEvent.click(button('2페이즈, 구분선'));
    fireEvent.click(
      within(box().querySelector('.steps-head') as HTMLElement).getByRole('button', {
        name: '구분선 추가',
      }),
    );
    await act(() => settle());
    // The chosen divider is its name field (direction.md 58): its name is the field's value.
    const labels = () =>
      [...box().querySelectorAll('.step-divider-edit')].map(
        (item) =>
          (item.querySelector('input') as HTMLInputElement | null)?.value ||
          item.querySelector('.step-divider-label')?.textContent ||
          '구분선',
      );
    expect(labels()).toEqual(['2페이즈', '구분선']);
    fireEvent.click(button('구분선 위로'));
    await act(() => settle());
    expect(labels()).toEqual(['구분선', '2페이즈']);
    expect(isOff(button('구분선 아래로'))).toBe(false);
  });

  it('are off at the ends', async () => {
    editServer({}, editResponse());
    await openEditor();
    fireEvent.click(button('2페이즈, 구분선'));
    fireEvent.click(button('구분선 아래로'));
    await act(() => settle());
    expect(isOff(button('구분선 아래로'))).toBe(true);
    expect(isOff(button('구분선 위로'))).toBe(false);
    expect(document.activeElement).toBe(button('구분선 아래로'));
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
    expect(doneToast()).toBe('실행 취소: EX 시험학생일 추가 (6.5 카드)');
    expect(isOff(undoButton())).toBe(true);
    expect(isOff(redoButton())).toBe(false);

    fireEvent.keyDown(document.body, { key: 'y', ctrlKey: true });
    expect(blocksOf('s1')).toBe(3);
    expect(doneToast()).toBe('다시 실행: EX 시험학생일 추가 (6.5 카드)');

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
    expect(saved()?.textContent).toMatch(/^저장됨 .*2026\.11\.27 14:07$/);
    expect(saved()?.closest('[aria-live]')).toBeNull();

    chooseFirstCard();
    keyInBox('1');
    expect(saved()).toBeNull();
    expect(state().textContent).toContain('저장하지 않은 편집 내용이 있습니다');

    fireEvent.click(undoButton());
    expect(saved()?.textContent).toMatch(/^저장됨 .*2026\.11\.27 14:07$/);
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
    expect(doneToast()).toBe('실행 취소: 제목 수정');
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

// T8: the editor keeps 1–6, the undo keys and Esc, each in its own place, so the party board's own
// keys and the editor's never both take one press.
describe('Esc and where each key works', () => {
  const band = () => screen.getByRole('button', { name: '코스트 6.5' });
  const isOpen = () => band().getAttribute('aria-pressed') === 'true';

  it('closes the open card on Esc in the steps box, the focus on its band', async () => {
    editServer({}, editResponse());
    await openEditor();
    chooseFirstCard();
    expect(isOpen()).toBe(true);
    // The Esc hint is for the eye: the open band says its key to a screen reader.
    expect(band().getAttribute('aria-keyshortcuts')).toBe('Escape');

    const block = document.querySelector('#card-s1 .block-press') as HTMLElement;
    block.focus();
    await act(async () => {
      fireEvent.keyDown(block, { key: 'Escape' });
    });
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(band());
    expect(band().hasAttribute('aria-keyshortcuts')).toBe(false);
    // Nothing open: Esc does nothing more.
    expect(fireEvent.keyDown(band(), { key: 'Escape' })).toBe(true);
  });

  // A name bubble that shows takes Esc first too (NameBubble.test.tsx).
  it('leaves Esc to a dialog over the card', async () => {
    editServer({}, editResponse());
    await openEditor();
    chooseFirstCard();
    const card = document.getElementById('card-s1') as HTMLElement;
    fireEvent.click(
      within(card).getByRole('button', { name: 'EX 시험학생이(수영복) 대상 시험학생일 빼기' }),
    );
    fireEvent.click(
      within(card).getByRole('button', { name: 'EX 시험학생이(수영복) 대상 고르기' }),
    );
    const dialog = screen.getByRole('dialog', { name: '대상 선택' });
    fireEvent.keyDown(within(dialog).getAllByRole('button')[0], { key: 'Escape' });
    expect(isOpen()).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: '닫기' }));
    band().focus();
    fireEvent.keyDown(band(), { key: 'Escape' });
    expect(isOpen()).toBe(false);
  });

  it('keeps the party board and the steps box apart', async () => {
    editServer({}, editResponse());
    await openEditor();
    chooseFirstCard();
    const party = () => document.querySelector('.party-panel:not([hidden])') as HTMLElement;
    fireEvent.click(
      within(party()).getByRole('button', { name: 'EMPTY, 스트라이커 2번 빈 자리 선택' }),
    );
    const panel = () => within(party()).queryByRole('region', { name: '학생 편성' });
    const where = () => panel()?.querySelector('.add-slot .visually-hidden')?.textContent;
    const close = within(panel() as HTMLElement).getByRole('button', { name: '닫기' });

    // On the board: a digit puts no EX, Esc closes the add panel and not the card.
    close.focus();
    fireEvent.keyDown(close, { key: '1' });
    expect(blocksOf('s1')).toBe(2);
    fireEvent.keyDown(close, { key: 'Escape' });
    expect(panel()).toBeNull();
    expect(isOpen()).toBe(true);

    // In the steps box: the arrows do not move the board's target, Esc closes the card and not
    // the add panel.
    fireEvent.click(
      within(party()).getByRole('button', { name: 'EMPTY, 스트라이커 2번 빈 자리 선택' }),
    );
    expect(where()).toBe('스트라이커 2번');
    band().focus();
    fireEvent.keyDown(band(), { key: 'ArrowRight' });
    fireEvent.keyDown(band(), { key: 'ArrowRight', altKey: true });
    expect(where()).toBe('스트라이커 2번');
    fireEvent.keyDown(band(), { key: 'Escape' });
    expect(isOpen()).toBe(false);
    expect(panel()).not.toBeNull();
  });
});

// Q16: no Delete key; a step's delete button, then "되돌리기" in its toast for one undo (65.5).
const toasts = () => document.querySelector('.toasts') as HTMLElement;
describe('되돌리기 after a step is deleted', () => {
  const takeBack = () => within(toasts()).queryByRole('button', { name: '되돌리기' });

  it('says "카드를 지웠습니다" with 되돌리기, which brings the card back as one undo', async () => {
    editServer({}, editResponse());
    await openEditor();
    chooseFirstCard();
    fireEvent.click(within(box()).getByRole('button', { name: '카드 삭제' }));
    expect(document.getElementById('card-s1')).toBeNull();
    // The live region says which card, and that 되돌리기 is there; the pill keeps the short sentence.
    expect(doneToast()).toBe('6.5 카드를 지웠습니다. 되돌리기로 되살릴 수 있습니다.');
    expect(toastOf('카드를 지웠습니다.')).toBeTruthy();
    expect(takeBack()).not.toBeNull();

    await act(async () => {
      fireEvent.click(takeBack() as HTMLElement);
    });
    expect(document.getElementById('card-s1')).not.toBeNull();
    expect(doneToast()).toBe('실행 취소: 카드 삭제 (6.5 카드)');
    await waitFor(() => expect(takeBack()).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '코스트 6.5' }));
    // One undo step: 다시 실행 deletes it again.
    fireEvent.click(redoButton());
    expect(document.getElementById('card-s1')).toBeNull();
  });

  it('puts a collapse arrow and a trash on the open card, and a trash on every closed step (T2, T6)', async () => {
    editServer({}, editResponse());
    await openEditor();
    // Closed: each card and divider has its own trash, named for it.
    expect(
      [...box().querySelectorAll('.edit-steps > li .step-trash')].map((each) =>
        each.getAttribute('aria-label'),
      ),
    ).toEqual([
      '6.5 카드 삭제',
      '03:30.000 카드 삭제',
      '2페이즈 구분선 삭제',
      '시점 없는 카드 삭제',
    ]);
    chooseFirstCard();
    const corner = document.querySelector('#card-s1 .card-move') as HTMLElement;
    expect(
      within(corner)
        .getAllByRole('button')
        .map((each) => each.getAttribute('aria-label')),
    ).toEqual(['카드 위로', '카드 아래로', '카드 닫기', '카드 삭제']);
    // No text delete at the bottom any more.
    expect(document.querySelector('#card-s1 .card-tools')).toBeNull();
    fireEvent.click(within(corner).getByRole('button', { name: '카드 닫기' }));
    expect(screen.getByRole('button', { name: '코스트 6.5' }).getAttribute('aria-pressed')).toBe(
      'false',
    );

    // A closed card goes at once, with the same notice and one undo.
    fireEvent.click(within(box()).getByRole('button', { name: '03:30.000 카드 삭제' }));
    expect(document.getElementById('card-s2')).toBeNull();
    expect(doneToast()).toBe('03:30.000 카드를 지웠습니다. 되돌리기로 되살릴 수 있습니다.');
    fireEvent.click(within(box()).getByRole('button', { name: '2페이즈 구분선 삭제' }));
    expect(doneToast()).toBe('2페이즈 구분선을 지웠습니다. 되돌리기로 되살릴 수 있습니다.');
    expect(toastOf('구분선을 지웠습니다.')).toBeTruthy();
    // One 되돌리기 at a time: the one for the newest delete.
    expect(within(toasts()).getAllByRole('button', { name: '되돌리기' })).toHaveLength(1);
    await act(async () => {
      fireEvent.click(takeBack() as HTMLElement);
    });
    expect(box().querySelector('.step-divider-edit')).not.toBeNull();
  });

  it("puts the focus on the next step's band after a closed card's trash, else the one before", async () => {
    editServer({}, editResponse());
    await openEditor();
    const divider = () => within(box()).getByRole('button', { name: '2페이즈, 구분선' });
    // The band, not the next trash: a second Enter must not delete a second step.
    await act(async () => {
      fireEvent.click(within(box()).getByRole('button', { name: '03:30.000 카드 삭제' }));
    });
    await waitFor(() => expect(document.activeElement).toBe(divider()));
    // The last step: the one before it.
    await act(async () => {
      fireEvent.click(within(box()).getByRole('button', { name: '시점 없는 카드 삭제' }));
    });
    await waitFor(() => expect(document.activeElement).toBe(divider()));
  });

  it('gives the focus back to where the delete put it when its 닫기 closes it', async () => {
    editServer({}, editResponse());
    await openEditor();
    chooseFirstCard();
    fireEvent.click(within(box()).getByRole('button', { name: '카드 삭제' }));
    await act(() => settle());
    const placed = document.activeElement?.getAttribute('data-focus');
    expect(placed).toBe('step-s2');
    const close = within(toasts()).getByRole('button', { name: '닫기' });
    close.focus();
    fireEvent.click(close);
    expect(document.activeElement?.getAttribute('data-focus')).toBe(placed);
  });

  it('goes when the editor is left (65.4)', async () => {
    editServer({}, editResponse());
    const router = await openEditor();
    fireEvent.click(within(box()).getAllByRole('button', { name: /카드 삭제$/ })[0]);
    expect(takeBack()).not.toBeNull();
    await act(() => router.navigate('/'));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: '편집기에서 나갈까요?' })).getByRole('button', {
        name: '나가기',
      }),
    );
    await waitFor(() => expect(takeBack()).toBeNull());
  });

  it('stays past a press that did nothing, and goes with the next edit', async () => {
    editServer({}, editResponse());
    await openEditor();
    chooseFirstCard();
    fireEvent.click(within(box()).getByRole('button', { name: '카드 삭제' }));
    expect(takeBack()).not.toBeNull();
    // A digit with no card chosen: nothing changed, so it still undoes that delete.
    const add = within(box().querySelector('.steps-head') as HTMLElement).getByRole('button', {
      name: '카드 추가',
    });
    add.focus();
    fireEvent.keyDown(add, { key: '1' });
    expect(doneToast()).toBe('카드를 먼저 고르세요.');
    expect(takeBack()).not.toBeNull();
    fireEvent.click(add);
    await waitFor(() => expect(takeBack()).toBeNull());
  });
});

describe('되돌리기 and the focus, and the same words said twice', () => {
  const takeBack = () => within(toasts()).getByRole('button', { name: '되돌리기' });

  it('keeps the focus in the box when 되돌리기 goes under it', async () => {
    editServer({}, editResponse());
    await openEditor();
    chooseFirstCard();
    fireEvent.click(within(box()).getByRole('button', { name: '카드 삭제' }));
    // Ctrl+Z on the focused 되돌리기: the card comes back, and so does the focus.
    takeBack().focus();
    await act(async () => {
      fireEvent.keyDown(takeBack(), { key: 'z', ctrlKey: true });
    });
    expect(document.getElementById('card-s1')).not.toBeNull();
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: '코스트 6.5' })),
    );
  });

  it('says the same words again when they repeat', async () => {
    editServer({}, editResponse());
    await openEditor();
    chooseFirstCard();
    keyInBox('1');
    const first = doneToast();
    expect(first).not.toBe('');
    const line = document.querySelector('.toast-live p');
    // The toasts' live region writes them again, as a new line.
    keyInBox('1');
    expect(document.querySelector('.toast-live p')).not.toBe(line);
    expect(doneToast()).toBe(first);
  });
});

// Fields that keep the text being typed show the document again once an undo changes it.
describe('a field with typed text, after 실행 취소', () => {
  const hp = () => screen.getByRole('group', { name: '시작 체력' });
  const hpPart = (name: '줄' | '만') =>
    within(hp()).getByRole('textbox', { name }) as HTMLInputElement;

  it('empties 시작 체력 typed into an empty field, and keeps 3.0 on the way to 3.05', async () => {
    const without = structuredClone(EXAMPLE);
    delete without.parties[0].startHp;
    editServer({}, editResponse(without));
    await openEditor();

    fireEvent.change(hpPart('줄'), { target: { value: '3' } });
    hpPart('줄').blur();
    fireEvent.click(undoButton());
    expect(hpPart('줄').value).toBe('');
    fireEvent.click(redoButton());
    expect(hpPart('줄').value).toBe('3');

    for (const value of ['3.0', '3.05']) fireEvent.change(hpPart('줄'), { target: { value } });
    expect(hpPart('줄').value).toBe('3.05');
    for (const value of ['1,0', '1,000']) fireEvent.change(hpPart('만'), { target: { value } });
    expect(hpPart('만').value).toBe('1,000');
  });

  it('gives a party brought back by the undo its own 시작 체력, and typing writes to it', async () => {
    const three = structuredClone(EXAMPLE);
    const [first] = three.parties;
    three.parties = [1, 2, 3].map((at) => ({
      ...structuredClone(first),
      name: `${at}파티`,
      startHp: { bars: at, man: at * 10 },
    }));
    const server = editServer({ [PUT]: savedAnswer }, editResponse(three));
    await openEditor();
    const tab = (name: string) => fireEvent.click(screen.getByRole('tab', { name }));

    tab('2파티');
    fireEvent.click(screen.getByRole('button', { name: '2파티 삭제' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '파티 삭제' }));
    fireEvent.click(undoButton());
    tab('2파티');
    expect([hpPart('줄').value, hpPart('만').value]).toEqual(['2', '20']);

    fireEvent.change(hpPart('만'), { target: { value: '25' } });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '저장' }));
      await settle();
    });
    const body = server.sent.filter((each) => each.method === 'PUT').at(-1)?.body as {
      tactic: { document: TacticDocument };
    };
    expect(body.tactic.document.parties.map((party) => party.startHp)).toEqual([
      { bars: 1, man: 10 },
      { bars: 2, man: 25 },
      { bars: 3, man: 30 },
    ]);
  });

  it("shows the card's cost again", async () => {
    editServer({}, editResponse());
    await openEditor();
    chooseFirstCard();
    const cost = () => screen.getByRole('textbox', { name: '코스트 값' }) as HTMLInputElement;

    fireEvent.change(cost(), { target: { value: '7' } });
    cost().blur();
    fireEvent.click(undoButton());
    expect(cost().value).toBe('6.5');
  });

  it('empties the video link', async () => {
    editServer({}, editResponse());
    await openEditor();
    const video = () => screen.getByRole('textbox', { name: '참고 영상' }) as HTMLInputElement;

    fireEvent.change(video(), { target: { value: 'https://example.com/v' } });
    video().blur();
    fireEvent.click(undoButton());
    expect(video().value).toBe('');
  });
});

// The stacked memo grows while focused (direction.md 32.8, docs PR 285). CSS does the growing
// where field-sizing exists; the script resets the scroll on blur everywhere, and sizes the field
// where field-sizing is missing.
describe('the memo field, focused and left', () => {
  const memo = () => screen.getByRole('textbox', { name: '메모' }) as HTMLTextAreaElement;
  /** Sizes jsdom does not lay out: a 4-line memo, its 1px border, and the scroll. */
  const laidOut = (field: HTMLTextAreaElement) => {
    Object.defineProperty(field, 'scrollHeight', { configurable: true, value: 100 });
    Object.defineProperty(field, 'offsetHeight', { configurable: true, value: 36 });
    Object.defineProperty(field, 'clientHeight', { configurable: true, value: 34 });
    Object.defineProperty(field, 'scrollTop', { configurable: true, writable: true, value: 40 });
  };
  /** The stacked card's :focus rule, which jsdom does not read from the style sheet. */
  const capped = (field: HTMLTextAreaElement) => {
    const real = window.getComputedStyle;
    vi.spyOn(window, 'getComputedStyle').mockImplementation((element, pseudo) => {
      const style = real(element, pseudo);
      if (element === field) Object.defineProperty(style, 'maxHeight', { value: '102px' });
      return style;
    });
  };

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the first line again on blur, field-sizing or not', async () => {
    vi.stubGlobal('CSS', { supports: () => true });
    editServer({}, editResponse());
    await openEditor();
    chooseFirstCard();
    laidOut(memo());
    fireEvent.focus(memo());
    // CSS grows it: no height set by the script.
    expect(memo().style.height).toBe('');
    fireEvent.blur(memo());
    expect(memo().scrollTop).toBe(0);
  });

  it('shows the end after a paste at the end, field-sizing or not (QA on 156, WebKit)', async () => {
    vi.stubGlobal('CSS', { supports: () => true });
    editServer({}, editResponse());
    await openEditor();
    chooseFirstCard();
    const field = memo();
    laidOut(field);
    // A caret elsewhere: the scroll stays.
    field.setSelectionRange(0, 0);
    fireEvent.input(field);
    expect(field.scrollTop).toBe(40);
    // WebKit leaves a pasted last line out of sight: the script shows the end.
    field.setSelectionRange(field.value.length, field.value.length);
    fireEvent.input(field);
    expect(field.scrollTop).toBe(100);
  });

  it('does not jump to the end on focus, with the caret left there by the last edit (review on 156)', async () => {
    vi.stubGlobal('CSS', { supports: () => true });
    editServer({}, editResponse());
    await openEditor();
    chooseFirstCard();
    const field = memo();
    laidOut(field);
    field.setSelectionRange(field.value.length, field.value.length);
    fireEvent.blur(field);
    // A click on line 1, or Tab: the first line stays in view.
    fireEvent.focus(field);
    expect(field.scrollTop).toBe(0);
  });

  it('sizes the field to its text without field-sizing, on focus and input, and clears it on blur', async () => {
    vi.stubGlobal('CSS', { supports: () => false });
    editServer({}, editResponse());
    await openEditor();
    chooseFirstCard();
    laidOut(memo());
    capped(memo());
    fireEvent.focus(memo());
    // The text's height and the border: CSS caps it at 4 lines.
    expect(memo().style.height).toBe('102px');
    Object.defineProperty(memo(), 'scrollHeight', { configurable: true, value: 56 });
    fireEvent.input(memo());
    expect(memo().style.height).toBe('58px');
    fireEvent.blur(memo());
    expect(memo().style.height).toBe('');
    expect(memo().scrollTop).toBe(0);
  });

  it('keeps the scroll, or follows a caret at the end, as it sizes the field (QA on 156, WebKit)', async () => {
    vi.stubGlobal('CSS', { supports: () => false });
    editServer({}, editResponse());
    await openEditor();
    chooseFirstCard();
    const field = memo();
    laidOut(field);
    capped(field);
    // As in WebKit: the field collapsed by height: auto loses its scroll.
    let height = '';
    Object.defineProperty(field.style, 'height', {
      configurable: true,
      get: () => height,
      set: (value: string) => {
        height = value;
        if (value === 'auto') field.scrollTop = 0;
      },
    });
    field.setSelectionRange(0, 0);
    fireEvent.input(field);
    expect(field.scrollTop).toBe(40);
    // Typing a new last line: the caret's line in view.
    field.setSelectionRange(field.value.length, field.value.length);
    fireEvent.input(field);
    expect(field.scrollTop).toBe(100);
  });

  it('leaves the side layout alone without field-sizing: no cap there, no script height', async () => {
    vi.stubGlobal('CSS', { supports: () => false });
    editServer({}, editResponse());
    await openEditor();
    chooseFirstCard();
    laidOut(memo());
    fireEvent.focus(memo());
    expect(memo().style.height).toBe('');
  });
});

// direction.md 58: the divider's chip becomes its name field when the divider is chosen.
describe('the divider name', () => {
  const chip = () => within(box()).getByRole('button', { name: '2페이즈, 구분선' });
  const field = () => within(box()).getByRole('textbox', { name: '구분선 이름' });

  it('is edited in the chip: one press chooses it and puts the caret at the end', async () => {
    editServer({}, editResponse());
    await openEditor();
    fireEvent.click(chip());
    await act(() => settle());
    const input = field() as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('2페이즈');
    expect(input.selectionStart).toBe(4);
    expect(input.placeholder).toBe('구분선 이름');
    // The separate field under the line is gone, and the input sits where the chip was.
    expect(box().querySelector('.divider-editor')).toBeNull();
    expect(input.closest('.step-divider')).not.toBeNull();
  });

  it('closes on Enter or Esc, keeping the text, and gives the focus back to the chip', async () => {
    editServer({}, editResponse());
    await openEditor();
    for (const key of ['Enter', 'Escape']) {
      fireEvent.click(chip());
      await act(() => settle());
      fireEvent.change(field(), { target: { value: `2페이즈 ${key}` } });
      fireEvent.keyDown(field(), { key });
      await act(() => settle());
      expect(within(box()).queryByRole('textbox', { name: '구분선 이름' })).toBeNull();
      const back = within(box()).getByRole('button', { name: `2페이즈 ${key}, 구분선` });
      expect(document.activeElement).toBe(back);
      expect(back.getAttribute('aria-pressed')).toBe('false');
      // Back to the old name for the next round.
      fireEvent.click(back);
      await act(() => settle());
      fireEvent.change(field(), { target: { value: '2페이즈' } });
      fireEvent.keyDown(field(), { key: 'Escape' });
      await act(() => settle());
    }
  });

  it('undoes one visit of typing in one step, 구분선 이름 수정', async () => {
    editServer({}, editResponse());
    await openEditor();
    fireEvent.click(chip());
    await act(() => settle());
    fireEvent.change(field(), { target: { value: '2페이즈 직' } });
    fireEvent.change(field(), { target: { value: '2페이즈 직전' } });
    fireEvent.click(undoButton());
    await act(() => settle());
    expect(doneToast()).toContain('구분선 이름 수정');
    const open = within(box()).queryByRole('textbox', { name: '구분선 이름' }) as HTMLInputElement;
    expect(open ? open.value : chip().textContent).toMatch(/^2페이즈(, 구분선)?$/);
  });
});
