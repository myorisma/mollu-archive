import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef, useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Dialog } from './Dialog';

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

/** A window with a sentence, opened from a button; [busy] makes it refuse to close, as a save does. */
function Window({ busy = false }: { busy?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        열기
      </button>
      {open && (
        <Dialog
          title="창"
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
function openWindow(busy = false) {
  render(<Window busy={busy} />);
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

  it('stays on the backdrop as on Esc while the caller refuses to close', () => {
    const { dialog } = openWindow(true);
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    fireEvent.pointerDown(dialog, OUTSIDE);
    fireEvent.click(dialog, OUTSIDE);
    expect(dialog.isConnected).toBe(true);
  });
});
