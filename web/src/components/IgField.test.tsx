import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IgField, IgTextArea } from './IgField';

afterEach(cleanup);

function Search({ onClear }: { onClear?: () => void }) {
  const [value, setValue] = useState('');
  return (
    <>
      <label htmlFor="q">이름으로 찾기</label>
      <IgField
        id="q"
        search
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onClear={() => {
          onClear?.();
          setValue('');
        }}
      />
    </>
  );
}

describe('IgField (direction.md 51.2a)', () => {
  it('puts the input on the plate, named by its label, the caller class on the plate', () => {
    const ref = createRef<HTMLInputElement>();
    render(
      <>
        <label htmlFor="n">닉네임</label>
        <IgField ref={ref} id="n" className="wide" value="" onChange={() => {}} />
      </>,
    );
    const input = screen.getByRole('textbox', { name: '닉네임' });
    expect(input).toBe(ref.current);
    expect(input.getAttribute('type')).toBe('text');
    expect(input.className).toBe('ig-field-input');
    expect(input.parentElement?.className).toBe('ig-field wide');
  });

  it('passes the error and hint wiring through to the input', () => {
    render(
      <>
        <IgField aria-label="패스키 이름" aria-invalid aria-describedby="why" readOnly value="" />
        <p id="why">이름을 입력해 주세요.</p>
      </>,
    );
    const input = screen.getByRole('textbox', { name: '패스키 이름' }) as HTMLInputElement;
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('why');
    expect(input.readOnly).toBe(true);
    // The plate draws these states from the input (styles/controls.test.ts), so the input is its child.
    expect(input.matches('.ig-field > .ig-field-input[aria-invalid="true"]:read-only')).toBe(true);
  });

  it('keeps a disabled input disabled and read-only for the plate', () => {
    render(<IgField aria-label="주소" disabled value="" onChange={() => {}} />);
    const input = screen.getByRole('textbox', { name: '주소' }) as HTMLInputElement;
    expect(input.disabled).toBe(true);
    expect(input.matches(':read-only')).toBe(true);
  });

  it('has no magnifier or 지우기 on a text field', () => {
    const { container } = render(<IgField aria-label="제목" value="글" onChange={() => {}} />);
    expect(container.querySelector('svg')).toBeNull();
    expect(screen.queryByRole('button', { name: '지우기' })).toBeNull();
  });

  it('search kind: a hidden magnifier first, 지우기 only while filled', () => {
    const { container } = render(<Search />);
    const input = screen.getByRole('textbox', { name: '이름으로 찾기' });
    const icon = container.querySelector('.ig-field > svg');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(icon?.nextElementSibling).toBe(input);
    expect(screen.queryByRole('button', { name: '지우기' })).toBeNull();
    fireEvent.change(input, { target: { value: '호시노' } });
    expect(screen.getByRole('button', { name: '지우기' })).toBeTruthy();
  });

  it('지우기 empties the field and gives the focus back to it', () => {
    const onClear = vi.fn();
    render(<Search onClear={onClear} />);
    const input = screen.getByRole('textbox', { name: '이름으로 찾기' }) as HTMLInputElement;
    fireEvent.change(input, { target: { value: '호시노' } });
    const clear = screen.getByRole('button', { name: '지우기' });
    clear.focus();
    fireEvent.click(clear);
    expect(onClear).toHaveBeenCalledOnce();
    expect(input.value).toBe('');
    expect(document.activeElement).toBe(input);
    expect(screen.queryByRole('button', { name: '지우기' })).toBeNull();
  });

  it('puts [end] inside the plate after the input', () => {
    render(
      <IgField
        aria-label="닉네임"
        value=""
        onChange={() => {}}
        end={<button type="submit">저장</button>}
      />,
    );
    const save = screen.getByRole('button', { name: '저장' });
    expect(save.parentElement?.className).toBe('ig-field');
    expect(save.previousElementSibling).toBe(screen.getByRole('textbox', { name: '닉네임' }));
  });

  it('multi-line kind: the textarea on the plate with its ring layer, label and aria passed', () => {
    const ref = createRef<HTMLTextAreaElement>();
    render(
      <>
        <label htmlFor="d">설명</label>
        <IgTextArea ref={ref} id="d" className="wide" aria-invalid value="" onChange={() => {}} />
      </>,
    );
    const area = screen.getByRole('textbox', { name: '설명' });
    expect(area).toBe(ref.current);
    expect(area.tagName).toBe('TEXTAREA');
    expect(area.getAttribute('aria-invalid')).toBe('true');
    expect(area.parentElement?.className).toBe('ig-field is-multi wide');
    const ring = area.previousElementSibling;
    expect([ring?.className, ring?.getAttribute('aria-hidden')]).toEqual(['ig-field-ring', 'true']);
  });
});
