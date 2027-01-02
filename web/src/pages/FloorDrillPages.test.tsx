import { act, cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { App, routes } from '../App';
import type { MultiFloorRaid } from '../api';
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

  it('with no 구간 draws no tab row: the 시즌 panel alone, also for an old ?tab=skills', async () => {
    const floor: MultiFloorRaid = {
      boss: {
        bossKey: 'fake',
        name: '가짜 층 보스',
        armorTypes: ['heavy'],
        terrains: ['indoor'],
        portraitUrl: null,
        lobbyBgUrl: null,
        portraitFace: { x: 50, y: 50, scale: 1 },
      },
      sections: [],
      seasons: [],
    };
    fakeServer({
      'GET /api/v1/me': notLoggedIn,
      'GET /api/v1/signup': () => Response.json(signupStatus()),
      'GET /api/v1/multi-floor-raids/fake': () => Response.json(floor),
    });
    for (const at of ['/raids/floor/fake', '/raids/floor/fake?tab=skills']) {
      const router = createMemoryRouter(routes, { initialEntries: [at] });
      render(<App router={router} />);
      await screen.findByRole('heading', { level: 1, name: '가짜 층 보스' });
      await act(() => settle());
      expect(screen.queryByRole('tablist'), at).toBeNull();
      expect(
        screen.getByRole('heading', { level: 2, name: '시즌' }).closest('.raid-panel'),
        at,
      ).toBeTruthy();
      expect(screen.getByText('이 보스의 시즌이 아직 없습니다.')).toBeTruthy();
      cleanup();
    }
  });
});
