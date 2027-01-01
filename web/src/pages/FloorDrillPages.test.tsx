import { act, cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { App, routes } from '../App';
import { fakeServer, notLoggedIn, problem, settle, signupStatus } from '../testing/fakeServer';

afterEach(() => cleanup());

describe('the 제약해제결전 page', () => {
  it('gives 「없는 보스」 the arrival focus after a move to it', async () => {
    fakeServer({
      'GET /api/v1/me': notLoggedIn,
      'GET /api/v1/signup': () => Response.json(signupStatus()),
      'GET /api/v1/multi-floor-raids/first': () => problem(404),
      'GET /api/v1/multi-floor-raids/nobody': () => problem(404),
    });
    const router = createMemoryRouter(routes, { initialEntries: ['/raids/floor/first'] });
    render(<App router={router} />);
    await screen.findByRole('heading', { level: 1, name: '없는 보스입니다.' });
    await act(() => router.navigate('/raids/floor/nobody'));
    await act(() => settle());
    const heading = await screen.findByRole('heading', { level: 1, name: '없는 보스입니다.' });
    expect(document.activeElement).toBe(heading);
  });
});
