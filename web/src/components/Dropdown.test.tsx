import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Dropdown } from './Dropdown';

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

  it('has no empty row without [empty]: every row is a value', () => {
    render(
      <Dropdown
        label="모자"
        value={2}
        options={[
          { value: 1, label: 'T1' },
          { value: 2, label: 'T2' },
        ]}
        onChange={() => {}}
      />,
    );
    const box = screen.getByRole('combobox', { name: '모자' });
    expect(box.textContent).toBe('T2');
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(screen.getAllByRole('option').map((each) => each.textContent)).toEqual(['T1', 'T2']);
  });
});
