import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import type { Icons } from '../../api';
import { EMPTY_FILTER } from '../../myStudents';
import { IconsGiven } from '../GameIcons';
import { DropdownFilters, type FilterState, SheetFilters } from './StudentFilters';

afterEach(cleanup);

it('lays the game pattern over the 필터 및 정렬 openers, as on every ig-sub (51.2c, 5.2)', () => {
  const icons = {
    terrain: {},
    type: {},
    button: { subPattern: '/images/ui/button/sub.png', okPattern: null, finalPattern: null },
  } as Icons;
  const state: FilterState = {
    filter: EMPTY_FILTER,
    setFilter: () => {},
    order: 'name',
    setOrder: () => {},
    view: 'cards',
    setView: () => {},
    openImport: () => true,
    groups: null,
    count: 0,
    reset: () => {},
  };
  render(
    <IconsGiven icons={icons}>
      <DropdownFilters state={state} />
      <SheetFilters state={state} shown={1} />
    </IconsGiven>,
  );
  const openers = screen.getAllByRole('button', { name: '필터 및 정렬' });
  expect(openers).toHaveLength(2);
  for (const button of openers) {
    expect(button.classList.contains('has-art')).toBe(true);
    expect(button.style.getPropertyValue('--icon')).toBe('url("/images/ui/button/sub.png")');
  }
});
