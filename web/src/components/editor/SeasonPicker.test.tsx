import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Season } from '../../api';
import { SeasonPicker } from './SeasonPicker';

afterEach(cleanup);

const run = (display: string, startsAt: string, endsAt: string) => ({ display, startsAt, endsAt });

function season(id: number, changes: Partial<Season>): Season {
  return {
    id,
    bossKey: 'binah',
    content: 'total_assault',
    terrain: 'outdoor',
    armorTypes: [],
    jp: null,
    global: null,
    ...changes,
  };
}

// Times in UTC; the days are Korea's (UTC+9). S83 starts 2026-06-29T17:00Z = 06.30 in Korea.
const SEASONS = [
  season(83, {
    global: run('83', '2026-06-29T17:00:00Z', '2026-07-07T10:59:00Z'),
    jp: run('86', '2026-03-01T02:00:00Z', '2026-03-08T10:59:00Z'),
  }),
  season(64, {
    global: run('64', '2024-12-31T02:00:00Z', '2025-01-07T10:59:00Z'),
    jp: run('67', '2024-09-01T02:00:00Z', '2024-09-08T10:59:00Z'),
  }),
  season(39, {
    global: run('39', '2023-05-01T02:00:00Z', '2023-05-08T10:59:00Z'),
    jp: run('39', '2022-05-01T02:00:00Z', '2022-05-08T10:59:00Z'),
  }),
];

function Picker({ start = null }: { start?: number | null }) {
  const [value, setValue] = useState<number | null>(start);
  return (
    <>
      <SeasonPicker
        label="시즌"
        seasons={SEASONS}
        value={value}
        onChange={setValue}
        bossName={() => '비나'}
        unfit={(each) => each.id === 39}
      />
      <output>{value ?? 'none'}</output>
    </>
  );
}

const box = () => screen.getByRole('combobox', { name: '시즌' });
const picked = () => screen.getByRole('status').textContent;
const key = (name: string) => fireEvent.keyDown(box(), { key: name });

describe('SeasonPicker (direction.md 27)', () => {
  it('shows "선택 안 함" closed, and the list with it first', () => {
    render(<Picker />);
    expect(box().textContent).toBe('선택 안 함');
    expect(box().getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(box());
    expect(box().getAttribute('aria-expanded')).toBe('true');
    const options = screen.getAllByRole('option');
    expect(options.map((each) => each.textContent)).toEqual([
      '선택 안 함',
      'S83 비나 일본 S86 · 2026.06.30 ~ 07.07',
      'S64 비나 일본 S67 · 2024.12.31 ~ 2025.01.07',
      'S39 비나 (맞지 않음) 2023.05.01 ~ 05.08',
    ]);
    expect(options[0].getAttribute('aria-selected')).toBe('true');
  });

  it('picks with the mouse, and the closed box shows the pick with the small line', () => {
    render(<Picker />);
    fireEvent.click(box());
    fireEvent.click(screen.getByRole('option', { name: /^S64/ }));
    expect(picked()).toBe('64');
    expect(box().getAttribute('aria-expanded')).toBe('false');
    expect(box().querySelector('.season-number')?.textContent).toBe('S64');
    expect(box().querySelector('.season-number')?.className).toContain('slant');
    expect(box().querySelector('.boss-row-tags')?.textContent).toBe(
      '일본 S67 · 2024.12.31 ~ 2025.01.07',
    );
    // A drawn chevron, not "▼".
    expect(box().querySelector('.boss-picker-caret svg')).not.toBeNull();
    expect(box().textContent).not.toContain('▼');
  });

  it('keeps the keyboard row when the list opens under a resting pointer; a pointer move takes it', () => {
    render(<Picker />);
    key('ArrowDown');
    const options = screen.getAllByRole('option');
    // The browser sends mouseover/mouseenter to the row that appeared under the pointer.
    fireEvent.mouseEnter(options[2]);
    expect(box().getAttribute('aria-activedescendant')).toBe(options[0].id);
    fireEvent.mouseMove(options[2]);
    expect(box().getAttribute('aria-activedescendant')).toBe(options[2].id);
  });

  it('moves and picks with the keys as the boss picker does', () => {
    render(<Picker start={83} />);
    key('ArrowDown');
    expect(box().getAttribute('aria-expanded')).toBe('true');
    // Opens at the pick.
    expect(box().getAttribute('aria-activedescendant')).toBe(
      screen.getByRole('option', { name: /^S83/ }).id,
    );
    expect(screen.getByRole('option', { name: /^S83/ }).getAttribute('aria-selected')).toBe('true');
    key('ArrowDown');
    key('Enter');
    expect(picked()).toBe('64');
    key('Home');
    expect(box().getAttribute('aria-activedescendant')).toBe(
      screen.getByRole('option', { name: '선택 안 함' }).id,
    );
    key('End');
    key('Escape');
    expect(box().getAttribute('aria-expanded')).toBe('false');
    expect(picked()).toBe('64');
    key(' ');
    key('Home');
    key(' ');
    expect(picked()).toBe('none');
    // A letter jumps to the next number that starts with it.
    key('s');
    key('Enter');
    expect(picked()).toBe('83');
  });
});
