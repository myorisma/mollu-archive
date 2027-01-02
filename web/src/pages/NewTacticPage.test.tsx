import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { Boss } from '../api';
import { pickBoss } from '../testing/bossPicker';
import { editServer } from '../testing/editorFixtures';
import { fakeServer, isOff, member, notLoggedIn, problem, settle } from '../testing/fakeServer';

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
  stats: [],
  battleSeconds: [],
};

function openNew(address = '/tactics/new') {
  const router = createMemoryRouter(routes, { initialEntries: [address] });
  render(<App router={router} />);
  return router;
}

const create = () => screen.getByRole('button', { name: '파티 편성으로' });
/** The description of [element]: the texts its aria-describedby names, joined. */
const described = (element: Element) =>
  (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');
const radio = (legend: string, label: string) =>
  within(screen.getByRole('group', { name: legend })).getByRole('radio', { name: label });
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

  it('reads the bosses again from 다시 불러오기, and puts the focus on the h1', async () => {
    let reads = 0;
    fakeServer({
      'GET /api/v1/me': () => Response.json(member()),
      'GET /api/v1/bosses': () =>
        reads++ === 0 ? problem(500) : Response.json({ bosses: [ALPHA] }),
    });
    openNew();

    fireEvent.click(await screen.findByRole('button', { name: '다시 불러오기' }));

    await screen.findByRole('button', { name: '파티 편성으로' });
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 })),
    );
  });

  // direction.md 51.2c: the 콘텐츠 and 지형 rows are joined toggle plates; 난이도 keeps its boxes (the
  // game-font cells, 51.0).
  it('draws the 콘텐츠 and 지형 rows as joined plates and keeps the 난이도 boxes', async () => {
    fakeServer({
      'GET /api/v1/me': () => Response.json(member()),
      'GET /api/v1/bosses': () => Response.json({ bosses: [ALPHA] }),
    });
    openNew();

    const content = await screen.findByRole('group', { name: '콘텐츠' });
    expect(content.querySelector('.segments.is-plate')).toBeTruthy();
    expect(content.querySelectorAll('.segment')).toHaveLength(2);
    // Equal columns under 40rem, so the plate never runs past a phone's form (51.2c).
    const plate = content.querySelector<HTMLElement>('.segments');
    expect(plate?.classList.contains('toggle-segments')).toBe(true);
    expect(plate?.style.getPropertyValue('--columns')).toBe('2');
    expect(content.querySelector('.choice')).toBeNull();
    pick('콘텐츠', '대결전');
    expect(
      within(content).getByText('대결전').closest('.segment')?.classList.contains('is-on'),
    ).toBe(true);
    const terrain = screen.getByRole('group', { name: '지형' });
    expect(terrain.querySelector('.segments.is-plate')).toBeTruthy();
    expect(terrain.querySelector('.choice')).toBeNull();
    const difficulty = screen.getByRole('group', { name: '난이도' });
    expect(difficulty.querySelector('.segments')).toBeNull();
    expect(difficulty.querySelector('.choice')).toBeTruthy();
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
    expect(screen.getByText(/콘텐츠, 보스, 지형, 난이도, 방어 타입을 고르면 파티/)).toBeTruthy();
  });

  // direction.md 51.4: the button stays on; a press focuses the first missing condition, its error
  // its description, and sends nothing.
  it("shows the boss's 공격 타입 for the chosen difficulty, read only (direction.md 64.3)", async () => {
    fakeServer({
      'GET /api/v1/me': () => Response.json(member()),
      'GET /api/v1/bosses': () =>
        Response.json({
          bosses: [{ ...ALPHA, attackType: 'normal', attackTypeInsane: 'explosion' }],
        }),
    });
    openNew();

    await screen.findByRole('group', { name: '콘텐츠' });
    pick('콘텐츠', '총력전');
    pickBoss(document.body, '알파');
    expect(screen.queryByText('공격 타입')).toBeNull();
    pick('난이도', 'EXTREME익스트림');
    expect(screen.getByTitle('공격 타입 일반')).toBeTruthy();
    pick('난이도', 'INSANE인세인');
    expect(screen.getByTitle('공격 타입 폭발')).toBeTruthy();
    expect(screen.queryByRole('radio', { name: '폭발' })).toBeNull();
  });

  it('keeps 파티 편성으로 on; a press focuses the first missing condition and says why', async () => {
    const server = fakeServer({
      'GET /api/v1/me': () => Response.json(member()),
      'GET /api/v1/bosses': () => Response.json({ bosses: [ALPHA] }),
    });
    openNew();

    await screen.findByRole('group', { name: '콘텐츠' });
    expect(isOff(create())).toBe(false);
    fireEvent.click(create());
    await act(() => settle());
    expect(document.activeElement).toBe(radio('콘텐츠', '총력전'));
    expect(described(screen.getByRole('group', { name: '콘텐츠' }))).toContain(
      '콘텐츠를 골라 주세요.',
    );
    // The focus lands on a radio: it carries the error too.
    expect(described(radio('콘텐츠', '총력전'))).toBe('콘텐츠를 골라 주세요.');
    expect(screen.getByRole('combobox', { name: '보스' }).getAttribute('aria-invalid')).toBe(
      'true',
    );
    expect(server.requests()).not.toContain('POST /api/v1/tactics');

    pick('콘텐츠', '총력전');
    pickBoss(document.body, '알파');
    pick('지형', '야외');
    expect(screen.queryByText('콘텐츠를 골라 주세요.')).toBeNull();
    fireEvent.click(create());
    await act(() => settle());
    // 노멀 is the first difficulty the boss has.
    expect(document.activeElement).toBe(radio('난이도', 'NORMAL노멀'));
    expect(described(screen.getByRole('group', { name: '난이도' }))).toContain(
      '난이도를 골라 주세요.',
    );

    // The boss has insane at most: lunatic and torment are off, with the reason.
    const lunatic = within(screen.getByRole('group', { name: '난이도' })).getByRole('radio', {
      name: 'LUNATIC루나틱',
    });
    expect(isOff(lunatic)).toBe(true);
    // The English word drawn, the Korean heard (direction.md 100 "Mixed wordings").
    const why = screen
      .getByRole('group', { name: '난이도' })
      .parentElement?.querySelector('.choice-why');
    expect(why?.querySelector('[lang="en"][aria-hidden="true"]')?.textContent).toBe('INSANE');
    expect(why?.textContent).toBe(
      '이 보스는 INSANE인세인까지 있습니다. 더 높은 난이도는 고를 수 없습니다.',
    );
    pick('난이도', 'LUNATIC루나틱');
    expect(radio('난이도', 'LUNATIC루나틱')).toHaveProperty('checked', false);

    pick('난이도', 'INSANE인세인');
    // A total assault takes the boss's own 방어 타입, its armor's name (direction.md 64.1).
    expect(screen.getByTitle('방어 타입 중장')).toBeTruthy();

    // A wrong video: the press focuses the video field, its error its description.
    const video = screen.getByLabelText(/참고 영상/);
    fireEvent.change(video, { target: { value: 'youtube' } });
    expect(isOff(create())).toBe(false);
    fireEvent.click(create());
    await act(() => settle());
    expect(document.activeElement).toBe(video);
    expect(described(video)).toBe('http나 https로 시작하는 링크를 입력해 주세요.');
    expect(server.requests()).not.toContain('POST /api/v1/tactics');
  });

  it('fills the conditions 보스 통계 writes in the address, leaving out what does not fit', async () => {
    fakeServer({
      'GET /api/v1/me': () => Response.json(member()),
      'GET /api/v1/bosses': () => Response.json({ bosses: [ALPHA] }),
    });
    openNew('/tactics/new?boss=alpha&content=total_assault&terrain=street&difficulty=insane');

    await screen.findByRole('group', { name: '콘텐츠' });
    expect(radio('콘텐츠', '총력전')).toHaveProperty('checked', true);
    expect(radio('지형', '시가지')).toHaveProperty('checked', true);
    expect(radio('난이도', 'INSANE인세인')).toHaveProperty('checked', true);
    cleanup();

    // LUNATIC is past the boss's INSANE: left out, the rest kept.
    openNew('/tactics/new?boss=alpha&content=total_assault&terrain=street&difficulty=lunatic');
    await screen.findByRole('group', { name: '콘텐츠' });
    expect(radio('지형', '시가지')).toHaveProperty('checked', true);
    expect(radio('난이도', 'LUNATIC루나틱')).toHaveProperty('checked', false);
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

  it('offers the four attack types and no 복합', async () => {
    fakeServer({
      'GET /api/v1/me': () => Response.json(member()),
      'GET /api/v1/bosses': () => Response.json({ bosses: [ALPHA] }),
    });
    openNew();

    await screen.findByRole('group', { name: '콘텐츠' });
    pick('콘텐츠', '대결전');
    const types = within(screen.getByRole('group', { name: '방어 타입' }))
      .getAllByRole('radio')
      .map((each) => (each.closest('label') as HTMLElement).textContent);
    expect(types).toEqual(['경장', '중장', '특수', '탄력']);
    expect(screen.queryByText('복합')).toBeNull();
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
    pick('난이도', 'EXTREME익스트림');

    // Past the limit the hint says why, and a press focuses the name and sends nothing.
    fireEvent.change(name, { target: { value: '가'.repeat(101) } });
    expect(name.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('택틱 제목은 100자까지입니다.')).toBeTruthy();
    fireEvent.click(create());
    await act(() => settle());
    expect(document.activeElement).toBe(name);
    expect(server.sent.some((request) => request.method === 'POST')).toBe(false);

    fireEvent.change(name, { target: { value: '  알파 4006+ 택틱 ' } });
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
    pick('난이도', 'EXTREME익스트림');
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
    pick('난이도', 'EXTREME익스트림');
    fireEvent.click(create());
    await act(() => settle());
    expect(document.activeElement).toBe(radio('방어 타입', '경장'));
    expect(described(screen.getByRole('group', { name: '방어 타입' }))).toContain(
      '방어 타입을 골라 주세요.',
    );
    pick('방어 타입', '탄력');
    expect(screen.queryByText('방어 타입을 골라 주세요.')).toBeNull();
  });

  it('says a grand assault has no LUNATIC, after the boss highest TORMENT', async () => {
    fakeServer({
      'GET /api/v1/me': () => Response.json(member()),
      'GET /api/v1/bosses': () =>
        Response.json({ bosses: [{ ...ALPHA, maxDifficultyJp: 'lunatic' }] }),
    });
    openNew();

    await screen.findByRole('group', { name: '콘텐츠' });
    pick('콘텐츠', '대결전');
    pickBoss(document.body, '알파');
    const why = screen
      .getByRole('group', { name: '난이도' })
      .parentElement?.querySelector('.choice-why');
    expect(why?.textContent).toBe(
      '이 보스는 TORMENT토먼트까지 있습니다. 더 높은 난이도는 고를 수 없습니다. 대결전에는 LUNATIC루나틱 난이도가 없습니다.',
    );
    expect(
      [...(why?.querySelectorAll('[lang="en"][aria-hidden="true"]') ?? [])].map(
        (each) => each.textContent,
      ),
    ).toEqual(['TORMENT', 'LUNATIC']);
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
    pick('난이도', 'EXTREME익스트림');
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
    pick('난이도', 'EXTREME익스트림');
    fireEvent.click(create());
    await settle();

    const alert = screen.getByRole('alert');
    expect(alert.querySelectorAll('.error-line').length).toBe(2);
    expect(alert.textContent).toContain('수정할 곳이 있어');
  });

  it('says a failure with no list in an error toast (direction.md 65.5)', async () => {
    editServer({
      'GET /api/v1/bosses': () => Response.json({ bosses: [ALPHA] }),
      'POST /api/v1/tactics': () => new Response('', { status: 502 }),
    });
    openNew();

    await screen.findByRole('group', { name: '콘텐츠' });
    pick('콘텐츠', '총력전');
    pickBoss(document.body, '알파');
    pick('지형', '야외');
    pick('난이도', 'EXTREME익스트림');
    fireEvent.click(create());
    await settle();

    const alert = screen.getByRole('alert');
    expect(alert.textContent).toMatch(/^택틱을 저장하지 못했습니다\. /);
    expect(alert.closest('.toast.is-error')).not.toBeNull();
    expect(document.querySelector('form .error')).toBeNull();
  });
});
