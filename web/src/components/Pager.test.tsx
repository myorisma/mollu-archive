import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { Pager } from './Pager';

afterEach(() => {
  cleanup();
});

function draw(page: number, totalPages: number) {
  const router = createMemoryRouter(
    [
      {
        path: '*',
        element: (
          <Pager page={page} totalPages={totalPages} addressOf={(to) => `/list?page=${to}`} />
        ),
      },
    ],
    { initialEntries: ['/list'] },
  );
  render(<RouterProvider router={router} />);
}

describe('Pager', () => {
  it('drops each page number to the middle of its box with .num, not 이전 and 다음 (3.4)', () => {
    draw(2, 3);
    const items = [...document.querySelectorAll('.pager-item')];
    expect(items.map((item) => item.querySelector('.num')?.textContent ?? null)).toEqual([
      null,
      '1',
      '2',
      '3',
      null,
    ]);
    // The box is the link: the number moves inside it, the link keeps its name.
    expect(screen.getByRole('link', { name: '2 페이지' }).getAttribute('aria-current')).toBe(
      'page',
    );
  });
});
