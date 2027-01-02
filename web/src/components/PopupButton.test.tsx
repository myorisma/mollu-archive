import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PopupButton, usePopupWindow } from './PopupButton';
import { ToastProvider } from './Toast';

// The popup button (direction.md 5.2 "Popup button"): one component for the read screen's
// "팝업 창으로 보기" and the editor's "미리보기".

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('PopupButton', () => {
  it('shows the word after the picture, and says the window in the name', () => {
    const press = vi.fn();
    render(<PopupButton word="미리보기" onClick={press} />);
    const button = screen.getByRole('button', { name: /^미리보기/ });
    expect(button.textContent).toBe('미리보기 (새 창에서 열림)');
    expect(button.getAttribute('type')).toBe('button');
    expect(button.className).toBe('popup-button');
    expect(button.hasAttribute('aria-label')).toBe(false);
    const icon = button.querySelector('svg.popup-icon') as SVGElement;
    expect(icon.getAttribute('aria-hidden')).toBe('true');
    expect(icon.getAttribute('width')).toBe('20');
    fireEvent.click(button);
    expect(press).toHaveBeenCalledTimes(1);
  });
});

function Opener() {
  const open = usePopupWindow('새 탭에서 열기');
  return (
    <button type="button" onClick={() => open('/p', 'p', 'popup')}>
      열기
    </button>
  );
}
function Screen() {
  const [shown, setShown] = useState(true);
  return (
    <ToastProvider>
      {shown && <Opener />}
      <button type="button" onClick={() => setShown(false)}>
        떠나기
      </button>
    </ToastProvider>
  );
}

describe('usePopupWindow', () => {
  it('takes the blocked toast away with the screen that raised it', async () => {
    vi.stubGlobal('open', () => null);
    render(<Screen />);
    fireEvent.click(screen.getByRole('button', { name: '열기' }));
    expect(screen.getByRole('link', { name: '새 탭에서 열기 (새 탭)' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '떠나기' }));
    await waitFor(() => expect(document.querySelector('.toast')).toBeNull());
  });
});
