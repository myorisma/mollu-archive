import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PopupButton } from './PopupButton';

// The popup button (direction.md 5.2 "Popup button"): one component for the My tactics card, the
// read screen's "팝업 창으로 보기" and the editor's "미리보기".

afterEach(cleanup);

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

  it('is the picture alone with a name of its own', () => {
    render(<PopupButton label="팝업 창으로 보기: 택틱 (새 창에서 열림)" onClick={() => {}} />);
    const button = screen.getByRole('button', { name: '팝업 창으로 보기: 택틱 (새 창에서 열림)' });
    expect(button.className).toBe('popup-button is-icon-only');
    expect(button.textContent).toBe('');
  });
});
