import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TogglePlate } from './TogglePlate';

afterEach(cleanup);

const PARTS = ['딜러', '탱커', '힐러', '서포터', '택티컬 서포트'].map((label) => ({
  value: label,
  label,
}));

describe('TogglePlate (direction.md 51.2c, 67.1a)', () => {
  it('is one named plate of toggle buttons; a press gives the value', () => {
    const onPress = vi.fn();
    render(
      <TogglePlate
        role="group"
        aria-labelledby="name"
        parts={[
          { value: 'light', label: '경장', type: 'red' },
          { value: 'heavy', label: '중장', type: 'amber' },
        ]}
        isOn={(value) => value === 'light'}
        onPress={onPress}
      />,
    );
    const group = screen.getByRole('group');
    expect(group.className).toBe('segments toggle-segments is-plate');
    const [light, heavy] = screen.getAllByRole('button');
    expect([light.className, light.getAttribute('aria-pressed')]).toEqual([
      'segment is-type type-red is-on',
      'true',
    ]);
    expect(heavy.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(heavy);
    expect(onPress).toHaveBeenCalledWith('heavy');
  });

  it('breaks a wide group into rows of equal columns, 3 + 2', () => {
    const { container } = render(
      <TogglePlate parts={PARTS} perRow={3} isOn={() => false} onPress={() => {}} />,
    );
    const rows = [...container.querySelectorAll<HTMLElement>('.plate-rows > .segments.is-plate')];
    expect(rows.map((row) => row.children.length)).toEqual([3, 2]);
    expect(rows.map((row) => row.style.getPropertyValue('--columns'))).toEqual(['3', '2']);
  });

  it('joinWide keeps the 3 + 2 rows inside one plate that is drawn from 20rem', () => {
    const { container } = render(
      <TogglePlate parts={PARTS} perRow={3} joinWide isOn={() => false} onPress={() => {}} />,
    );
    const joined = container.querySelector<HTMLElement>(
      '.plate-place > .segments.is-plate.is-join',
    );
    expect(joined?.style.getPropertyValue('--columns')).toBe('5');
    expect([...(joined?.children ?? [])].map((row) => row.children.length)).toEqual([3, 2]);
  });
});
