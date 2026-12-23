import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { InlineHelp } from './InlineHelp';

describe('InlineHelp (direction.md 70, 52.8)', () => {
  it('opens on a click only, not on hover, and closes on a press outside (2026-12-23)', () => {
    render(
      <p>
        <span>바깥</span>
        <InlineHelp label="시험" lines={['한 줄']} example="예시" />
      </p>,
    );
    const help = screen.getByRole('button', { name: '시험 도움말' });
    fireEvent.pointerEnter(help, { pointerType: 'mouse' });
    expect(screen.queryByRole('note')).toBeNull();
    fireEvent.click(help);
    expect(screen.getByRole('note').textContent).toBe('한 줄예시');
    fireEvent.pointerLeave(help, { pointerType: 'mouse' });
    fireEvent.pointerDown(screen.getByRole('note'), { pointerType: 'mouse' });
    expect(screen.queryByRole('note')).not.toBeNull();
    fireEvent.pointerDown(screen.getByText('바깥'), { pointerType: 'mouse' });
    expect(screen.queryByRole('note')).toBeNull();
  });
});
