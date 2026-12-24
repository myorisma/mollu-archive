import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GrowthField } from './GrowthField';

// The − n + stepper (direction.md 68.18) on a made-up 1–90 level.

afterEach(cleanup);

function Level({ describedBy }: { describedBy?: string }) {
  const [value, setValue] = useState(50);
  return (
    <>
      <GrowthField
        label="레벨"
        value={value}
        min={1}
        max={90}
        onChange={setValue}
        describedBy={describedBy}
      />
      <p id="hint">힌트</p>
    </>
  );
}

const field = () => screen.getByRole('textbox', { name: '레벨' }) as HTMLInputElement;
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;

describe('GrowthField', () => {
  it('steps by one with − and +, aria-disabled (never disabled) and still at each end', () => {
    render(<Level />);
    fireEvent.click(button('레벨 높이기'));
    expect(field().value).toBe('51');
    fireEvent.click(button('레벨 낮추기'));
    fireEvent.click(button('레벨 낮추기'));
    expect(field().value).toBe('49');
    fireEvent.change(field(), { target: { value: '90' } });
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(button('레벨 높이기').getAttribute('aria-disabled')).toBe('true');
    expect(button('레벨 낮추기').getAttribute('aria-disabled')).toBe('false');
    // Focusable at its limit, and a press there changes nothing.
    expect(button('레벨 높이기').disabled).toBe(false);
    fireEvent.click(button('레벨 높이기'));
    expect(field().value).toBe('90');
  });

  it('calls nothing at a limit', () => {
    const onChange = vi.fn();
    render(<GrowthField label="인연" value={50} min={1} max={50} onChange={onChange} />);
    fireEvent.click(button('인연 높이기'));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(button('인연 낮추기'));
    expect(onChange).toHaveBeenCalledWith(49);
  });

  it('draws one joined plate split in three: − | value | +', () => {
    render(<Level />);
    const plate = field().closest('.segments.is-plate');
    expect(
      [...(plate?.children ?? [])].map((part) => part.getAttribute('aria-label') ?? 'value'),
    ).toEqual(['레벨 낮추기', 'value', '레벨 높이기']);
  });

  it('commits a typed number on Enter or on leaving, clamped to the range', () => {
    render(<Level />);
    fireEvent.change(field(), { target: { value: '120' } });
    // Not yet committed: the typed text shows.
    expect(field().value).toBe('120');
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(field().value).toBe('90');
    fireEvent.change(field(), { target: { value: '0' } });
    fireEvent.blur(field());
    expect(field().value).toBe('1');
  });

  it('keeps the value when the field is left empty, and takes digits only', () => {
    render(<Level />);
    fireEvent.change(field(), { target: { value: '' } });
    fireEvent.blur(field());
    expect(field().value).toBe('50');
    fireEvent.change(field(), { target: { value: '4a2' } });
    expect(field().value).toBe('42');
  });

  it('steps with the arrow keys, within the range', () => {
    render(<Level />);
    fireEvent.keyDown(field(), { key: 'ArrowUp' });
    expect(field().value).toBe('51');
    fireEvent.keyDown(field(), { key: 'ArrowDown' });
    fireEvent.keyDown(field(), { key: 'ArrowDown' });
    expect(field().value).toBe('49');
  });

  it('reads out the range, and a hint when given', () => {
    render(<Level describedBy="hint" />);
    const ids = field().getAttribute('aria-describedby')?.split(' ') ?? [];
    expect(ids.map((id) => document.getElementById(id)?.textContent)).toEqual([
      '1부터 90까지',
      '힌트',
    ]);
  });
});
