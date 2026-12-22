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
});
