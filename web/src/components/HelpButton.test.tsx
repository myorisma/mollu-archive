import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { HelpButton } from './HelpButton';

afterEach(cleanup);

function Toggle() {
  const [open, setOpen] = useState(false);
  return <HelpButton label="시험 도움말" expanded={open} onClick={() => setOpen(!open)} />;
}

describe('the shared help button (2026-12-22, direction A "버튼 판")', () => {
  it('is named by its label, draws a hidden "?" plate, and says whether its help is open', () => {
    render(<Toggle />);
    const button = screen.getByRole('button', { name: '시험 도움말' });
    expect(button.getAttribute('type')).toBe('button');
    expect(button.className).toBe('help-button');
    const face = button.querySelector('.help-button-face');
    expect(face?.getAttribute('aria-hidden')).toBe('true');
    expect(face?.textContent).toBe('?');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  it('takes the small size beside a small label', () => {
    render(<HelpButton label="시험 도움말" expanded={false} size="s" />);
    expect(screen.getByRole('button', { name: '시험 도움말' }).className).toBe('help-button is-s');
  });
});
