import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { StrictMode, useRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfirmDialog, Dialog } from './Dialog';

afterEach(cleanup);

/** A button that opens a window, with or without naming itself as the one to go back to. */
function Opener({ named }: { named: boolean }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={button} type="button" onClick={() => setOpen(true)}>
        열기
      </button>
      {open && (
        <Dialog title="창" onClose={() => setOpen(false)} returnFocus={named ? button : undefined}>
          <button type="button" onClick={() => setOpen(false)}>
            닫기
          </button>
        </Dialog>
      )}
    </>
  );
}

describe('Dialog', () => {
  // WebKit does not focus a clicked button: the focus is on the body when the window opens.
  it('gives the focus back to the named opener though it never had the focus', () => {
    render(<Opener named />);
    const opener = screen.getByRole('button', { name: '열기' });
    fireEvent.click(opener);
    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    expect(document.activeElement).toBe(opener);
  });

  it('gives it back to what had it before when no opener is named', () => {
    render(<Opener named={false} />);
    const opener = screen.getByRole('button', { name: '열기' });
    opener.focus();
    fireEvent.click(opener);
    fireEvent.click(screen.getByRole('button', { name: '닫기' }));
    expect(document.activeElement).toBe(opener);
  });
});

/**
 * A window with a sentence, opened from a button; [busy] makes it refuse to close, as a save does,
 * and [backdropClose] is passed on.
 */
function Window({ busy = false, backdropClose }: { busy?: boolean; backdropClose?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        열기
      </button>
      {open && (
        <Dialog
          title="창"
          backdropClose={backdropClose}
          onClose={() => {
            if (!busy) setOpen(false);
          }}
        >
          <p>글</p>
        </Dialog>
      )}
    </>
  );
}

/** Opens [Window] by keyboard and gives its box a place on the screen, which jsdom has not. */
function openWindow(busy = false, backdropClose?: boolean) {
  render(<Window busy={busy} backdropClose={backdropClose} />);
  const opener = screen.getByRole('button', { name: '열기' });
  opener.focus();
  fireEvent.click(opener);
  const dialog = document.querySelector('dialog') as HTMLDialogElement;
  dialog.getBoundingClientRect = () => new DOMRect(100, 100, 400, 300);
  return { opener, dialog };
}

const OUTSIDE = { clientX: 10, clientY: 10 };
const INSIDE = { clientX: 110, clientY: 110 };

describe('Dialog on the backdrop', () => {
  it('closes on a press on the backdrop, the focus back on the opener', () => {
    const { opener, dialog } = openWindow();
    fireEvent.pointerDown(dialog, OUTSIDE);
    fireEvent.click(dialog, OUTSIDE);
    expect(dialog.isConnected).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it('stays on a press inside the box, its padding too', () => {
    const { dialog } = openWindow();
    const text = screen.getByText('글');
    fireEvent.pointerDown(text, INSIDE);
    fireEvent.click(text, INSIDE);
    fireEvent.pointerDown(dialog, INSIDE);
    fireEvent.click(dialog, INSIDE);
    expect(dialog.isConnected).toBe(true);
  });

  it('stays on a drag from inside the box out to the backdrop', () => {
    const { dialog } = openWindow();
    fireEvent.pointerDown(screen.getByText('글'), INSIDE);
    fireEvent.click(dialog, OUTSIDE);
    expect(dialog.isConnected).toBe(true);
  });

  it('stays on a press that starts on the backdrop and ends on the padding', () => {
    const { dialog } = openWindow();
    fireEvent.pointerDown(dialog, OUTSIDE);
    fireEvent.mouseDown(dialog, OUTSIDE);
    fireEvent.click(dialog, INSIDE);
    expect(dialog.isConnected).toBe(true);
  });

  // WebKit, after a native drag of a link: the next press brings a mousedown but no pointerdown.
  it('closes on a backdrop press that brings only a mousedown', () => {
    const { dialog } = openWindow();
    fireEvent.mouseDown(dialog, OUTSIDE);
    fireEvent.click(dialog, OUTSIDE);
    expect(dialog.isConnected).toBe(false);
  });

  it('stays on the backdrop with backdropClose off, and Esc still closes', () => {
    const { opener, dialog } = openWindow(false, false);
    fireEvent.pointerDown(dialog, OUTSIDE);
    fireEvent.click(dialog, OUTSIDE);
    expect(dialog.isConnected).toBe(true);
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    expect(dialog.isConnected).toBe(false);
    expect(document.activeElement).toBe(opener);
  });

  it('stays on the backdrop as on Esc while the caller refuses to close', () => {
    const { dialog } = openWindow(true);
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    fireEvent.pointerDown(dialog, OUTSIDE);
    fireEvent.click(dialog, OUTSIDE);
    expect(dialog.isConnected).toBe(true);
  });
});

describe('Dialog while its caller refuses to close', () => {
  // A second Esc closes a native dialog without a cancel event: the window opens again, with the
  // focus where it was (a busy yes keeps it, direction.md 5.10).
  it('opens again after the native close, the focus kept', () => {
    render(
      <Dialog title="창" onClose={() => false}>
        <button type="button">복제하는 중</button>
        <button type="button">취소</button>
      </Dialog>,
    );
    const dialog = document.querySelector('dialog') as HTMLDialogElement;
    const busy = screen.getByRole('button', { name: '복제하는 중' });
    busy.focus();
    dialog.removeAttribute('open');
    busy.blur();
    fireEvent(dialog, new Event('close'));
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(document.activeElement).toBe(busy);
  });

  // A browser's showModal focuses the first control: with 취소 before the yes (5.2a) that must not
  // take the focus from the busy yes.
  it('keeps the focus on a busy yes that stands after 취소', () => {
    Object.assign(HTMLDialogElement.prototype, {
      showModal(this: HTMLDialogElement) {
        this.setAttribute('open', '');
        this.querySelector('button')?.focus();
      },
    });
    try {
      render(
        <Dialog title="창" onClose={() => false}>
          <button type="button">취소</button>
          <button type="button">복제하는 중</button>
        </Dialog>,
      );
      const dialog = document.querySelector('dialog') as HTMLDialogElement;
      const busy = screen.getByRole('button', { name: '복제하는 중' });
      busy.focus();
      dialog.removeAttribute('open');
      fireEvent(dialog, new Event('close'));
      expect(dialog.hasAttribute('open')).toBe(true);
      expect(document.activeElement).toBe(busy);
    } finally {
      Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    }
  });
});

/** A confirm whose yes removes something ([danger]) or commits. */
function Confirm({ danger }: { danger?: boolean }) {
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <ConfirmDialog
      title="확인"
      confirm="삭제"
      danger={danger}
      onConfirm={() => {}}
      onCancel={() => {}}
      returnFocus={opener}
    >
      <p>문장</p>
    </ConfirmDialog>
  );
}

describe('ConfirmDialog (direction.md 5.2 "Four colours by role")', () => {
  it.each([
    [true, 'ig-danger is-small'],
    [false, 'ig-final is-small'],
  ])(
    'draws the yes red when it removes (%s), else yellow; 취소 white with the focus',
    (danger, yes) => {
      render(<Confirm danger={danger} />);
      const buttons = screen.getAllByRole('button');
      // 취소 first, the yes on the right (5.2a).
      expect(buttons.map((each) => [each.textContent, each.className])).toEqual([
        ['취소', 'ig-sub is-small dialog-cancel'],
        ['삭제', yes],
      ]);
      expect(document.activeElement).toBe(buttons[0]);
    },
  );
});

// A browser's close() sends its close event later, in a task of its own; jsdom has neither method.
describe('Dialog in StrictMode', () => {
  afterEach(() => {
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  });

  it("stays open: the close event of the first mount's cleanup does not close the second mount", async () => {
    Object.assign(HTMLDialogElement.prototype, {
      showModal(this: HTMLDialogElement) {
        this.setAttribute('open', '');
      },
      close(this: HTMLDialogElement) {
        this.removeAttribute('open');
        setTimeout(() => this.dispatchEvent(new Event('close')));
      },
    });
    const onClose = vi.fn();
    render(
      <StrictMode>
        <Dialog title="알림" onClose={onClose}>
          <button type="button">닫기</button>
        </Dialog>
      </StrictMode>,
    );
    await act(() => new Promise((done) => setTimeout(done, 10)));

    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: '알림' }).hasAttribute('open')).toBe(true);
  });
});
