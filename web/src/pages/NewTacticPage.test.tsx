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
  bannerFace: { x: 50, y: 50, scale: 1 },
  insaneFace: { x: 50, y: 50, scale: 1 },
  lobbyBackgrounds: [],
};

function openNew() {
  const router = createMemoryRouter(routes, { initialEntries: ['/tactics/new'] });
  render(<App router={router} />);
  return router;
}

const create = () => screen.getByRole('button', { name: '파티 편성으로' });
const pick = (legend: string, label: string) =>
  fireEvent.click(
    within(screen.getByRole('group', { name: legend })).getByRole('radio', { name: label }),
  );

describe('NewTacticPage', () => {
  it('shows the way to the login to a visitor', async () => {
    fakeServer({ 'GET /api/v1/me': notLoggedIn });
    openNew();

    // A member's page sends a guest home with the notice (spec 7, 2026-12-04).
    expect(await screen.findByText('로그인하면 볼 수 있는 페이지예요')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '파티 편성으로' })).toBeNull();
  });

  // direction.md 51.2 (docs PR 335): the 콘텐츠 row is a word toggle in the field look; 지형 and
  // 난이도 beside it keep their boxes (51.0).
  it('draws the 콘텐츠 row as a word toggle and keeps the 지형 and 난이도 boxes', async () => {
    fakeServer({
      'GET /api/v1/me': () => Response.json(member()),
      'GET /api/v1/bosses': () => Response.json({ bosses: [ALPHA] }),
    });
    openNew();

    const content = await screen.findByRole('group', { name: '콘텐츠' });
    expect(content.querySelector('.segments.is-words')).toBeTruthy();
    expect(content.querySelectorAll('.segment')).toHaveLength(2);
    expect(content.querySelector('.choice')).toBeNull();
    pick('콘텐츠', '대결전');
    expect(
      within(content).getByText('대결전').closest('.segment')?.classList.contains('is-on'),
    ).toBe(true);
    for (const name of ['지형', '난이도']) {
      const row = screen.getByRole('group', { name });
      expect(row.querySelector('.segments'), name).toBeNull();
      expect(row.querySelector('.choice'), name).toBeTruthy();
    }
  });

  it('joins the hint particle to the last condition as it is read', async () => {
    fakeServer({
      'GET /api/v1/me': () => Response.json(member()),
      'GET /api/v1/bosses': () => Response.json({ bosses: [ALPHA] }),
    });
    openNew();

    await screen.findByRole('group', { name: '콘텐츠' });
    pick('콘텐츠', '총력전');
    expect(screen.getByText(/콘텐츠, 보스, 지형, 난이도를 고르면 파티/)).toBeTruthy();
    pick('콘텐츠', '대결전');
    expect(screen.getByText(/콘텐츠, 보스, 지형, 난이도, 타입을 고르면 파티/)).toBeTruthy();
  });

  it('keeps 파티 편성으로 off until the conditions are there, and off for a wrong video', async () => {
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
    expect(screen.getByText('http나 https로 시작하는 링크를 입력해 주세요.')).toBeTruthy();
  });

  it('shows the h1 "택틱" with the subtitle "보스 정보" and the document title', async () => {
    fakeServer({
      'GET /api/v1/me': () => Response.json(member()),
      'GET /api/v1/bosses': () => Response.json({ bosses: [ALPHA] }),
    });
    openNew();

    await screen.findByRole('group', { name: '콘텐츠' });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('택틱');
    expect(screen.getByRole('heading', { level: 2, name: '보스 정보' })).toBeTruthy();
    expect(document.title).toBe('택틱 · 보스 정보 · 몰루 아카이브');
    expect(screen.getByRole('combobox', { name: '보스' }).textContent).toContain('보스 선택');
  });

  it('says what "파티 편성으로" does and links the note to the button', async () => {
    fakeServer({
      'GET /api/v1/me': () => Response.json(member()),
      'GET /api/v1/bosses': () => Response.json({ bosses: [ALPHA] }),
    });
    openNew();

    await screen.findByRole('group', { name: '콘텐츠' });
    expect(screen.queryByRole('button', { name: '만들기' })).toBeNull();
    const note = screen.getByText(/누르면 택틱이 비공개로 바로 저장됩니다/);
    expect(note.textContent).toContain('자동으로 임시저장됩니다');
    expect(create().getAttribute('aria-describedby')?.split(' ')).toContain(note.id);
  });

  it('offers the four attack types and no 복합장갑', async () => {
    fakeServer({
      'GET /api/v1/me': () => Response.json(member()),
      'GET /api/v1/bosses': () => Response.json({ bosses: [ALPHA] }),
    });
    openNew();

    await screen.findByRole('group', { name: '콘텐츠' });
    pick('콘텐츠', '대결전');
    const types = within(screen.getByRole('group', { name: '타입' }))
      .getAllByRole('radio')
      .map((each) => (each.closest('label') as HTMLElement).textContent);
    expect(types).toEqual(['폭발', '관통', '신비', '진동']);
    expect(screen.queryByText('복합장갑')).toBeNull();
  });

  it('sends the typed name as the title, and says what an empty name becomes', async () => {
    const server = editServer({
      'GET /api/v1/bosses': () => Response.json({ bosses: [ALPHA] }),
      'POST /api/v1/tactics': () => Response.json({ publicId: 'T1', revision: 0 }),
    });
    openNew();

    await screen.findByRole('group', { name: '콘텐츠' });
    const name = screen.getByRole('textbox', { name: /택틱 제목/ });
    expect(
      document.getElementById(name.getAttribute('aria-describedby') as string)?.textContent,
    ).toContain("'비나 택틱'처럼 보스 이름으로 저장됩니다");
    pick('콘텐츠', '총력전');
    pickBoss(document.body, '알파');
    expect(screen.getByText(/비우면 '알파 택틱'으로 저장됩니다/)).toBeTruthy();
    pick('지형', '야외');
    pick('난이도', '익스트림');

    // Past the limit the button is off and the hint says why.
    fireEvent.change(name, { target: { value: '가'.repeat(101) } });
    expect(isOff(create())).toBe(true);
    expect(name.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('택틱 제목은 100자까지입니다.')).toBeTruthy();

    fireEvent.change(name, { target: { value: '  알파 4006+ 택틱 ' } });
    expect(isOff(create())).toBe(false);
    fireEvent.click(create());

    await screen.findByRole('textbox', { name: '택틱 제목' });
    const post = server.sent.find((request) => request.method === 'POST');
    expect(post?.body).toEqual({
      bossKey: 'alpha',
      content: 'total_assault',
      terrain: 'outdoor',
      armorType: 'heavy',
      difficulty: 'extreme',
      title: '알파 4006+ 택틱',
    });
  });

  it('sends no title for a name of spaces only', async () => {
    const server = editServer({
      'GET /api/v1/bosses': () => Response.json({ bosses: [ALPHA] }),
      'POST /api/v1/tactics': () => Response.json({ publicId: 'T1', revision: 0 }),
    });
    openNew();

    await screen.findByRole('group', { name: '콘텐츠' });
    fireEvent.change(screen.getByRole('textbox', { name: /택틱 제목/ }), {
      target: { value: '   ' },
    });
    pick('콘텐츠', '총력전');
    pickBoss(document.body, '알파');
    pick('지형', '야외');
    pick('난이도', '익스트림');
    fireEvent.click(create());

    await screen.findByRole('textbox', { name: '택틱 제목' });
    const post = server.sent.find((request) => request.method === 'POST');
    expect(post?.body).not.toHaveProperty('title');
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
    // No name typed: no title, so the server names it after the boss.
    const post = server.sent.find((request) => request.method === 'POST');
    expect(post?.body).toEqual({
      bossKey: 'alpha',
      content: 'total_assault',
      terrain: 'outdoor',
      armorType: 'heavy',
      difficulty: 'extreme',
    });
    // The video is an edit not saved yet: the editor says so and the cover holds it.
    expect(screen.getByText('저장하지 않은 편집 내용이 있습니다')).toBeTruthy();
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
    expect(alert.textContent).toContain('수정할 곳이 있어');
  });
});
