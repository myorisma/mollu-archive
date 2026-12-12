import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Timing } from '../../api';
import { TimingInput } from './TimingInput';

afterEach(cleanup);

/** The input under a parent that keeps the timing, as the editor does. */
function Harness({ start, onChange }: { start: Timing; onChange: (timing: Timing) => void }) {
  const [timing, setTiming] = useState(start);
  return (
    <TimingInput
      timing={timing}
      errors={[]}
      focusKey="k"
      onChange={(next) => {
        setTiming(next);
        onChange(next);
      }}
    />
  );
}

function renderTime(start: Timing = { type: 'timeRemaining', value: '01:00.000' }) {
  const onChange = vi.fn();
  render(<Harness start={start} onChange={onChange} />);
  const field = screen.getByLabelText('남은 시간 값') as HTMLInputElement;
  const hint = () => document.getElementById(field.getAttribute('aria-describedby') as string);
  return { field, hint, onChange };
}

describe('TimingInput time field', () => {
  it('is a decimal keypad field with the 3:30 placeholder', () => {
    render(<Harness start={{ type: 'none' }} onChange={vi.fn()} />);
    fireEvent.click(screen.getByRole('radio', { name: '시간' }));
    const field = screen.getByLabelText('남은 시간 값') as HTMLInputElement;
    expect(field.inputMode).toBe('decimal');
    expect(field.placeholder).toBe('3:30');
  });

  it('shows the reading in the hint and stores it', () => {
    const { field, hint, onChange } = renderTime();
    fireEvent.change(field, { target: { value: '330.5' } });
    expect(hint()?.textContent).toContain('→ 03:30.500');
    expect(onChange).toHaveBeenLastCalledWith({ type: 'timeRemaining', value: '03:30.500' });
    expect(field.value).toBe('330.5');
  });

  it('shows no reading when the text is already the stored form', () => {
    const { field, hint } = renderTime();
    fireEvent.change(field, { target: { value: '03:30.500' } });
    expect(hint()?.textContent).not.toContain('→');
  });

  it('rewrites a reading value to the stored form on blur', () => {
    const { field, hint } = renderTime();
    fireEvent.change(field, { target: { value: '330' } });
    fireEvent.blur(field);
    expect(field.value).toBe('03:30.000');
    expect(hint()?.textContent).not.toContain('→');
  });

  it('leaves a value that does not read as typed, with the error', () => {
    const { field, hint } = renderTime();
    fireEvent.change(field, { target: { value: '90' } });
    fireEvent.blur(field);
    expect(field.value).toBe('90');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(hint()?.textContent).toContain(
      '초는 59까지입니다. 1분 30초는 1:30, 130 또는 90초로 입력하세요.',
    );
    fireEvent.change(field, { target: { value: 'abc' } });
    expect(hint()?.textContent).toContain(
      '시간으로 읽을 수 없습니다. 3:30이나 330처럼 입력하세요.',
    );
  });
});

describe('TimingInput cost field', () => {
  it('reads a comma as the point, shows the reading and rewrites on blur', () => {
    const onChange = vi.fn();
    render(<Harness start={{ type: 'cost', value: 1 }} onChange={onChange} />);
    const field = screen.getByLabelText('코스트 값') as HTMLInputElement;
    fireEvent.change(field, { target: { value: '6,5' } });
    expect(onChange).toHaveBeenLastCalledWith({ type: 'cost', value: 6.5 });
    const hint = document.getElementById(field.getAttribute('aria-describedby') as string);
    expect(hint?.textContent).toContain('→ 6.5');
    fireEvent.blur(field);
    expect(field.value).toBe('6.5');
  });
});
