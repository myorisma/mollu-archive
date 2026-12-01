import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { Boss } from '../api';
import { pickBoss } from '../testing/bossPicker';
import { editServer } from '../testing/editorFixtures';
import { fakeServer, isOff, member, notLoggedIn, settle } from '../testing/fakeServer';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ALPHA: Boss = {
  key: 'alpha',
  name: '알파',
  supportsTotalAssault: true,
  supportsGrandAssault: true,
  armorType: 'heavy',
  subArmorType: null,
  terrains: ['outdoor', 'street'],
  maxDifficultyJp: 'insane',
  maxDifficultyGlobal: 'extreme',
};

function openNew() {
  const router = createMemoryRouter(routes, { initialEntries: ['/tactics/new'] });
  render(<App router={router} />);
  return router;
}

const create = () => screen.getByRole('button', { name: '만들기' });
const pick = (legend: string, label: string) =>
  fireEvent.click(
    within(screen.getByRole('group', { name: legend })).getByRole('radio', { name: label }),
  );

describe('NewTacticPage', () => {
  it('shows the way to the login to a visitor', async () => {
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    openNew();

    expect(await screen.findByRole('link', { name: '로그인 화면으로 가기' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '만들기' })).toBeNull();
  });

  it('keeps 만들기 off until the conditions are there, and off for a wrong video', async () => {
    fakeServer({
      'GET /api/v1/me': () => Response.json(member()),
      'GET /api/v1/bosses': () => Response.json({ bosses: [ALPHA] }),
    });
    openNew();

    await screen.findByRole('group', { name: '콘텐츠' });
    expect(isOff(create())).toBe(true);
    pick('콘텐츠', '총력전');
    pickBoss(document.body, '알파');
    pick('지형', '야외');
    expect(isOff(create())).toBe(true);

    // The boss has insane at most: lunatic and torment are off, with the reason.
    const lunatic = within(screen.getByRole('group', { name: '난이도' })).getByRole('radio', {
      name: '루나틱',
    });
    expect(isOff(lunatic)).toBe(true);
    expect(screen.getByText(/인세인까지 있습니다/)).toBeTruthy();
    pick('난이도', '루나틱');
    expect(isOff(create())).toBe(true);

    pick('난이도', '인세인');
    // A total assault takes the boss's own type, written out with its armor.
    expect(screen.getByTitle('관통(중장갑 보스)')).toBeTruthy();
    expect(isOff(create())).toBe(false);

    fireEvent.change(screen.getByLabelText(/참고 영상/), { target: { value: 'youtube' } });
    expect(isOff(create())).toBe(true);
    expect(screen.getByText('http나 https로 시작하는 링크를 적어 주세요.')).toBeTruthy();
  });

  it('asks for the armor type of a grand assault', async () => {
    fakeServer({
      'GET /api/v1/me': () => Response.json(member()),
      'GET /api/v1/bosses': () => Response.json({ bosses: [ALPHA] }),
    });
    openNew();

    await screen.findByRole('group', { name: '콘텐츠' });
    pick('콘텐츠', '대결전');
    pickBoss(document.body, '알파');
    pick('지형', '시가지');
    pick('난이도', '익스트림');
    expect(isOff(create())).toBe(true);
    pick('타입', '진동');
    expect(isOff(create())).toBe(false);
  });

  it('makes the tactic without the video and hands the video to the editor', async () => {
    const server = editServer({
      'GET /api/v1/bosses': () => Response.json({ bosses: [ALPHA] }),
      'POST /api/v1/tactics': () => Response.json({ publicId: 'T1', revision: 0 }),
    });
    const router = openNew();

    await screen.findByRole('group', { name: '콘텐츠' });
    pick('콘텐츠', '총력전');
    pickBoss(document.body, '알파');
    pick('지형', '야외');
    pick('난이도', '익스트림');
    fireEvent.change(screen.getByLabelText(/참고 영상/), {
      target: { value: 'https://www.youtube.com/watch?v=abc' },
    });
    fireEvent.click(create());

    await screen.findByRole('textbox', { name: '택틱 제목' });
    expect(router.state.location.pathname).toBe('/tactics/T1/edit');
    const post = server.sent.find((request) => request.method === 'POST');
    expect(post?.body).toEqual({
      bossKey: 'alpha',
      content: 'total_assault',
      terrain: 'outdoor',
      armorType: 'heavy',
      difficulty: 'extreme',
    });
    // The video is an edit not saved yet: the editor says so and the cover holds it.
    expect(screen.getByText('저장하지 않은 편집이 있습니다')).toBeTruthy();
    expect(
      (screen.getByLabelText('참고 영상', { selector: 'input' }) as HTMLInputElement).value,
    ).toBe('https://www.youtube.com/watch?v=abc');
    // The hand-over leaves the history entry, so a reload does not put the video in again.
    await settle();
    expect(router.state.location.state).toBeNull();
    expect(router.state.location.pathname).toBe('/tactics/T1/edit');
    expect(
      (screen.getByLabelText('참고 영상', { selector: 'input' }) as HTMLInputElement).value,
    ).toBe('https://www.youtube.com/watch?v=abc');
  });

  it('lists the reasons when the server refuses the conditions', async () => {
    editServer({
      'GET /api/v1/bosses': () => Response.json({ bosses: [ALPHA] }),
      'POST /api/v1/tactics': () =>
        new Response(
          JSON.stringify({
            status: 400,
            code: 'tacticRejected',
            detail: 'A fixed English text.',
            errors: [{ path: '/bossKey', reason: 'bossNotReleased' }],
          }),
          { status: 400, headers: { 'Content-Type': 'application/problem+json' } },
        ),
    });
    openNew();

    await screen.findByRole('group', { name: '콘텐츠' });
    pick('콘텐츠', '총력전');
    pickBoss(document.body, '알파');
    pick('지형', '야외');
    pick('난이도', '익스트림');
    fireEvent.click(create());
    await settle();

    const alert = screen.getByRole('alert');
    expect(alert.querySelectorAll('.error-line').length).toBe(2);
    expect(alert.textContent).toContain('고칠 곳이 있어');
  });
});
