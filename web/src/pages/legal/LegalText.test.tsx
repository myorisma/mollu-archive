import { fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { LegalText } from './LegalText';

describe('LegalText', () => {
  it('draws [text](/path) as a link that moves inside the site', async () => {
    const router = createMemoryRouter([
      {
        path: '/',
        element: <LegalText source="이의는 [제안/문의](/inquiry) 페이지로 보내 주세요." />,
      },
      { path: '/inquiry', element: <p>문의 페이지</p> },
    ]);
    render(<RouterProvider router={router} />);

    const link = screen.getByRole('link', { name: '제안/문의' });
    expect(link.getAttribute('href')).toBe('/inquiry');
    expect(link.parentElement?.textContent).toBe('이의는 제안/문의 페이지로 보내 주세요.');

    fireEvent.click(link);
    expect(await screen.findByText('문의 페이지')).toBeTruthy();
  });
});
