import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TreasurePage } from './TreasurePage';

function renderPage() {
  const router = createMemoryRouter([{ path: '/', element: <TreasurePage /> }]);
  return render(<RouterProvider router={router} />);
}

/** A field by its accessible name, or the board's 가로 and 세로 by id. */
function type(label: string, value: string) {
  const board = { 가로: '#tr-cols', 세로: '#tr-rows' }[label];
  const field = board
    ? document.querySelector(board)
    : screen.getByRole('textbox', { name: label });
  fireEvent.change(field as Element, { target: { value } });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('TreasurePage', () => {
  it('shows the empty board until a size and an item are typed', () => {
    renderPage();
    expect(screen.getByText('판 크기와 보물을 적으면 여기에 판이 나타납니다.')).toBeTruthy();
    expect(screen.queryByRole('grid')).toBeNull();
  });

  it('counts a 1×3 board with one 1×2 item, marks a cell and moves by arrows', () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    renderPage();
    type('가로', '3');
    type('세로', '1');
    fireEvent.click(screen.getByRole('button', { name: '+ 보물 추가' }));
    type('보물 A 가로', '2');
    type('보물 A 세로', '1');

    expect(screen.getByRole('button', { name: '1줄 1칸, 50%' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '1줄 2칸, 100%, 추천' })).toBeTruthy();
    expect(screen.getAllByText('남은 보물 1개, 남은 칸 3개').length).toBeGreaterThan(0);

    // Arrows move the focus between cells; a press opens the menu.
    const first = screen.getByRole('button', { name: '1줄 1칸, 50%' });
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(document.activeElement?.getAttribute('aria-label')).toBe('1줄 2칸, 100%, 추천');
    fireEvent.click(first);
    expect(screen.getByRole('menuitem', { name: '지우기' }).getAttribute('aria-disabled')).toBe(
      'true',
    );
    fireEvent.click(screen.getByRole('menuitem', { name: '빈 칸' }));

    expect(screen.getByRole('button', { name: '1줄 1칸, 빈 칸' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '1줄 3칸, 100%' })).toBeTruthy();
    expect(screen.getAllByText('남은 보물 1개, 남은 칸 2개').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: '처음부터' }));
    expect(screen.getByRole('button', { name: '1줄 1칸, 50%' })).toBeTruthy();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('says so when no layout fits', () => {
    renderPage();
    type('가로', '1');
    type('세로', '1');
    fireEvent.click(screen.getByRole('button', { name: '+ 보물 추가' }));
    type('보물 A 가로', '2');
    type('보물 A 세로', '1');
    expect(screen.getAllByText('배치할 수 없습니다. 입력을 확인해 주세요.').length).toBeGreaterThan(
      0,
    );
  });

  it('counts tickets down per opened cell', () => {
    renderPage();
    type('가로', '3');
    type('세로', '1');
    fireEvent.click(screen.getByRole('button', { name: '+ 보물 추가' }));
    type('보물 A 가로', '1');
    type('보물 A 세로', '1');
    type('티켓 (선택)', '5');
    fireEvent.click(screen.getByRole('button', { name: /^1줄 1칸/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: '빈 칸' }));
    expect(screen.getAllByText('남은 보물 1개, 남은 칸 2개, 남은 티켓 4장').length).toBeGreaterThan(
      0,
    );
  });

  it("lists a certain open cell as the item's best cell, and reads the status out", () => {
    const { container } = renderPage();
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('');
    type('가로', '3');
    type('세로', '1');
    fireEvent.click(screen.getByRole('button', { name: '+ 보물 추가' }));
    type('보물 A 가로', '2');
    type('보물 A 세로', '1');
    const best = container.querySelector('.tr-best li');
    expect(best?.textContent).toContain('1줄 2칸');
    expect(best?.textContent).toContain('100%');
    expect(status.textContent).toBe('남은 보물 1개, 남은 칸 3개');
  });

  it('marks a size out of range with its error line', () => {
    renderPage();
    type('가로', '12');
    const field = document.querySelector('#tr-cols') as HTMLInputElement;
    expect(field.getAttribute('aria-invalid')).toBe('true');
    const hint = document.getElementById(field.getAttribute('aria-describedby') ?? '');
    expect(hint?.className).toBe('hint error');
    type('가로', '9');
    expect(field.getAttribute('aria-invalid')).toBeNull();
  });

  it('keeps 남은 티켓 0장 for a ticket count of 0', () => {
    renderPage();
    type('가로', '2');
    type('세로', '1');
    fireEvent.click(screen.getByRole('button', { name: '+ 보물 추가' }));
    type('보물 A 가로', '1');
    type('보물 A 세로', '1');
    type('티켓 (선택)', '0');
    expect(screen.getAllByText('남은 보물 1개, 남은 칸 2개, 남은 티켓 0장').length).toBeGreaterThan(
      0,
    );
  });

  it('shows the top cell in the legend', () => {
    const { container } = renderPage();
    type('가로', '3');
    type('세로', '1');
    fireEvent.click(screen.getByRole('button', { name: '+ 보물 추가' }));
    type('보물 A 가로', '2');
    type('보물 A 세로', '1');
    const legend = container.querySelector('.tr-board-sec .tr-legend');
    const top = [...(legend?.querySelectorAll('li') ?? [])].find((li) =>
      li.querySelector('.tr-top-sample'),
    );
    expect(top?.textContent?.trim()).toBe('추천');
  });
});
