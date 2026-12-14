import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TextDialog } from './TextDialog';

afterEach(cleanup);

/** The window with "원래 글", its box given a place on the screen, which jsdom has not. */
function openText() {
  const onClose = vi.fn();
  render(
    <TextDialog
      title="글 입력"
      label="내용"
      initial="원래 글"
      limit={40}
      allowEmpty={false}
      onSave={() => {}}
      onClose={onClose}
    />,
  );
  const dialog = document.querySelector('dialog') as HTMLDialogElement;
  dialog.getBoundingClientRect = () => new DOMRect(100, 100, 400, 300);
  const pressBackdrop = () => {
    fireEvent.pointerDown(dialog, { clientX: 10, clientY: 10 });
    fireEvent.click(dialog, { clientX: 10, clientY: 10 });
  };
  return { dialog, onClose, pressBackdrop };
}

// User decision 2026-12-08: only a window with typed words ignores the backdrop.
describe('TextDialog on the backdrop', () => {
  it('closes when nothing was changed', () => {
    const { onClose, pressBackdrop } = openText();
    pressBackdrop();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('keeps the window and the words once they were changed; Esc still closes', () => {
    const { dialog, onClose, pressBackdrop } = openText();
    const input = screen.getByRole('textbox', { name: '내용' }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: '새로 적은 글' } });
    pressBackdrop();
    expect(onClose).not.toHaveBeenCalled();
    expect(input.value).toBe('새로 적은 글');
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});

// direction.md 51.4: 바꾸기 stays on; a press with nothing to store focuses the field and says why.
describe('TextDialog with an empty field', () => {
  it('keeps 바꾸기 on; a press focuses the field, its error its description, and stores nothing', () => {
    const onSave = vi.fn();
    render(
      <TextDialog
        title="글 입력"
        label="내용"
        initial=""
        limit={40}
        allowEmpty={false}
        onSave={onSave}
        onClose={() => {}}
      />,
    );
    const save = screen.getByRole('button', { name: '바꾸기' });
    expect(save.hasAttribute('aria-disabled')).toBe(false);
    screen.getByRole('button', { name: '취소' }).focus();

    fireEvent.click(save);
    const input = screen.getByRole('textbox', { name: '내용' });
    expect(onSave).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(input.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      '비워 둘 수 없습니다.',
    );
  });
});
