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

describe('the page window (88.14 "Pager")', () => {
  const shown = () =>
    [...document.querySelectorAll('.pager-num')].map((item) => item.textContent ?? '');

  it('keeps the first, the last and two on each side of the page, with 「…」 between', () => {
    draw(1, 222);
    expect(shown()).toEqual(['1', '2', '3', '…', '222']);
    cleanup();
    draw(100, 222);
    expect(shown()).toEqual(['1', '…', '98', '99', '100', '101', '102', '…', '222']);
    cleanup();
    draw(222, 222);
    expect(shown()).toEqual(['1', '…', '220', '221', '222']);
  });

  it('draws one left-out page as its number, and no 「…」 with few pages', () => {
    draw(4, 7);
    expect(shown()).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    cleanup();
    draw(1, 5);
    expect(shown()).toEqual(['1', '2', '3', '4', '5']);
  });

  it('makes 「…」 plain text, and says the page in words for the narrow form', () => {
    draw(100, 222);
    const gaps = [...document.querySelectorAll('.pager-num')].filter(
      (item) => item.textContent === '…',
    );
    expect(gaps.every((gap) => gap.querySelector('a') === null)).toBe(true);
    expect(screen.getByText('222페이지 가운데 100페이지')).toBeTruthy();
    expect(document.querySelector('.pager-count [aria-hidden="true"]')?.textContent).toBe(
      '100 / 222',
    );
  });
});
