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
