import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Dropdown, MultiDropdown } from './Dropdown';

afterEach(cleanup);

describe('Dropdown', () => {
  it('keeps the keyboard row when the list opens under a resting pointer; a pointer move takes it', () => {
    render(
      <Dropdown
        label="난이도"
        value={null}
        empty="전체"
        options={[
          { value: 'normal', label: '노멀' },
          { value: 'hard', label: '하드' },
        ]}
        onChange={() => {}}
      />,
    );
    const box = screen.getByRole('combobox', { name: '난이도' });
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    const options = screen.getAllByRole('option');
    // The browser sends mouseover/mouseenter to the row that appeared under the pointer.
    fireEvent.mouseEnter(options[2]);
    expect(box.getAttribute('aria-activedescendant')).toBe(options[0].id);
    fireEvent.mouseMove(options[2]);
    expect(box.getAttribute('aria-activedescendant')).toBe(options[2].id);
  });
});

const FRUITS = [
  { value: 'apple', name: '사과' },
  { value: 'pear', name: '배' },
  { value: 'plum', name: '자두', label: <b>자두</b> },
] as const;

function Fruits({ start = [] }: { start?: readonly string[] }) {
  const [values, setValues] = useState<readonly string[]>(start);
  return <MultiDropdown label="과일" values={values} options={FRUITS} onChange={setValues} />;
}

describe('MultiDropdown (direction.md 82.6)', () => {
  const box = () => screen.getByRole('combobox', { name: '과일' });
  const picked = () =>
    screen
      .getAllByRole('option')
      .filter((row) => row.getAttribute('aria-selected') === 'true')
      .map((row) => row.textContent);

  it('reads 전체 with none, the name with one, "{first} 외 {n}" with more, in the options order', () => {
    render(<Fruits />);
    expect(box().textContent).toBe('전체');
    expect(box().className).not.toContain('is-set');
    cleanup();
    render(<Fruits start={['pear']} />);
    expect(box().textContent).toBe('배');
    expect(box().className).toContain('is-set');
    cleanup();
    render(<Fruits start={['plum', 'apple', 'pear']} />);
    expect(box().textContent).toBe('사과 외 2');
  });

  it('is a multi-select listbox whose rows toggle and keep it open on a press', () => {
    render(<Fruits />);
    fireEvent.click(box());
    const list = screen.getByRole('listbox');
    expect(list.getAttribute('aria-multiselectable')).toBe('true');
    expect(screen.getAllByRole('option').map((row) => row.textContent)).toEqual([
      '사과',
      '배',
      '자두',
    ]);
    fireEvent.click(screen.getByRole('option', { name: '배' }));
    fireEvent.click(screen.getByRole('option', { name: '자두' }));
    expect(box().getAttribute('aria-expanded')).toBe('true');
    expect(picked()).toEqual(['배', '자두']);
    fireEvent.click(screen.getByRole('option', { name: '배' }));
    expect(picked()).toEqual(['자두']);
    // The box again closes it.
    fireEvent.click(box());
    expect(box().getAttribute('aria-expanded')).toBe('false');
  });

  it('takes the keys: arrows move, Enter and Space toggle and stay open, Esc and Tab close without a pick', () => {
    const outer: string[] = [];
    document.addEventListener('keydown', (event) => outer.push(event.key), { once: false });
    render(<Fruits />);
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    expect(box().getAttribute('aria-expanded')).toBe('true');
    const rows = screen.getAllByRole('option');
    expect(box().getAttribute('aria-activedescendant')).toBe(rows[0].id);
    fireEvent.keyDown(box(), { key: 'Enter' });
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    fireEvent.keyDown(box(), { key: ' ' });
    expect(box().getAttribute('aria-expanded')).toBe('true');
    expect(picked()).toEqual(['사과', '배']);
    expect(box().textContent).toBe('사과 외 1');
    // Esc closes the list only: a panel around it stays open.
    fireEvent.keyDown(box(), { key: 'Escape' });
    expect(box().getAttribute('aria-expanded')).toBe('false');
    expect(outer).not.toContain('Escape');
    fireEvent.keyDown(box(), { key: 'End' });
    fireEvent.keyDown(box(), { key: 'Tab' });
    expect(box().getAttribute('aria-expanded')).toBe('false');
    expect(box().textContent).toBe('사과 외 1');
  });
});
