import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { TacticResponse } from '../api';
import { PHONE } from '../components/tactic/TacticHead';
import { fakeServer, heldAnswer, notLoggedIn, problem, settle } from '../testing/fakeServer';
import { readFixture, tacticResponse } from '../testing/tacticFixtures';

const ID = 'e2eReadExample00000001';
const TACTIC = `GET /api/v1/tactics/${ID}`;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

/** The app at [path] in a memory router, which the test can read the address of. */
function openAt(path = `/tactics/${ID}`) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App router={router} />);
  return router;
}

function serve(answer: () => Response | Promise<Response>) {
  return fakeServer({ 'GET /api/v1/me': notLoggedIn, [TACTIC]: answer });
}

const loaded =
  (changes: Partial<TacticResponse> = {}) =>
  () =>
    Response.json(tacticResponse(changes));

/**
 * Makes window.matchMedia answer as a window [width] px wide (1rem = 16px) would; jsdom has none.
 * It reads only the `(width < Nrem)` form and the formation cards' motion question (motion is
 * fine), so a query of another form fails the test.
 */
function screenIs(width: number) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => {
      if (query === '(prefers-reduced-motion: reduce)') {
        return {
          matches: false,
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
        };
      }
      const below = /^\(width < (\d+(?:\.\d+)?)rem\)$/.exec(query);
      if (!below) throw new Error(`Cannot read the media query ${query}`);
      return { matches: width < Number(below[1]) * 16, media: query };
    }),
  );
}

const WIDE = 1280;
const PHONE_WIDTH = 375;

describe('TacticPage', () => {
  it('says that it loads, then shows the tactic under its title', async () => {
    const held = heldAnswer();
    const server = serve(held.answer);
    openAt();

    expect(screen.getByRole('status').textContent).toBe('불러오는 중입니다.');
    held.release(Response.json(tacticResponse()));

    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('시험 택틱');
    expect(document.title).toBe('시험 택틱 · 몰루 아카이브');
    expect(server.requests()).toContain(TACTIC);
  });

  it('asks for the id as one path segment', async () => {
    const server = fakeServer({
      'GET /api/v1/me': notLoggedIn,
      'GET /api/v1/tactics/a%3Fb': () => problem(404, 'tacticNotFound'),
    });
    openAt('/tactics/a%3Fb');

    await screen.findByRole('heading', { name: '없는 택틱입니다' });
    expect(server.requests()).toContain('GET /api/v1/tactics/a%3Fb');
  });

  it('shows the boss line, the byline and only the facts that have a value', async () => {
    serve(loaded());
    openAt();

    await screen.findByRole('heading', { level: 1 });
    expect(document.querySelector('.read-meta')?.textContent).toBe(
      '시험 보스 총력전, 인세인, 시가지, 신비(특수장갑 보스)(부 폭발(경장갑))',
    );
    expect(document.querySelector('.read-byline')?.textContent).toBe('글쓴이 시험선생 선생님');
    const facts = screen.getByRole('region', { name: '택틱 정보' });
    expect([...facts.querySelectorAll('dt')].map((name) => name.textContent)).toEqual(['고친 날']);
    expect(facts.querySelector('dd')?.textContent).toBe('2026년 11월 28일');
  });

  it('puts the score, the clear time and the video first, the video as a link', async () => {
    serve(
      loaded({
        season: { id: 7, jpDisplay: '94', globalDisplay: '91' },
        tactic: {
          ...tacticResponse().tactic,
          score: 41_235_120,
          clearTimeMs: 209_500,
          videoUrl: 'https://www.youtube.com/watch?v=abc',
          originalAuthor: '원작선생',
        },
      }),
    );
    openAt();

    const facts = await screen.findByRole('region', { name: '택틱 정보' });
    expect(
      [...facts.querySelectorAll('dt')].map(
        (name) => `${name.textContent} ${name.nextElementSibling?.textContent}`,
      ),
    ).toEqual([
      '점수 41,235,120',
      '클리어 타임 03:29.500',
      '참고 영상 youtube.com (새 탭에서 열림)',
      '시즌 S91 (일본 S94) 시험 보스',
      '고친 날 2026년 11월 28일',
    ]);
    const video = within(facts).getByRole('link', { name: /youtube\.com/ });
    expect(video.getAttribute('href')).toBe('https://www.youtube.com/watch?v=abc');
    expect(video.getAttribute('target')).toBe('_blank');
    expect(video.getAttribute('rel')).toBe('noopener noreferrer nofollow ugc');
    expect(document.querySelector('.read-byline')?.textContent).toBe(
      '글쓴이 시험선생 선생님 · 원작 원작선생',
    );
  });

  it('keeps the headings in the order of the screen', async () => {
    serve(loaded());
    openAt();

    await screen.findByRole('heading', { level: 1 });
    expect(
      screen.getAllByRole('heading').map((heading) => `${heading.tagName} ${heading.textContent}`),
    ).toEqual(['H1 시험 택틱', 'H2 택틱 정보', 'H2 파티']);
  });

  it('shows a 404 as the tactic that is not there, also under the title', async () => {
    serve(() => problem(404, 'tacticNotFound'));
    openAt();

    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('없는 택틱입니다');
    expect(screen.getByText(/비공개 택틱은 글쓴이만 볼 수 있습니다/)).toBeTruthy();
    expect(screen.getByRole('link', { name: '홈으로 가기' }).getAttribute('href')).toBe('/');
    expect(document.title).toBe('없는 택틱 · 몰루 아카이브');
  });

  it('says a failed load, and loads again on the button, which stays while it loads', async () => {
    let calls = 0;
    const held = heldAnswer();
    serve(() => {
      calls++;
      return calls === 1 ? Promise.reject(new TypeError('Failed to fetch')) : held.answer();
    });
    openAt();

    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(
      '택틱을 불러오지 못했습니다',
    );
    expect(screen.getByRole('alert').textContent).toContain('서버에 연결하지 못했습니다');
    // The failed screen can be found before its effects have run. A click then would let its own
    // focus effect spend the retry's focus move on the old heading.
    await act(() => settle());
    const again = screen.getByRole('button', { name: '다시 불러오기' });
    again.focus();
    fireEvent.click(again);
    await settle();

    expect(calls).toBe(2);
    expect(again.isConnected).toBe(true);
    expect(again.getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByRole('status').textContent).toBe('다시 불러오는 중입니다.');
    fireEvent.click(again);
    await settle();
    expect(calls).toBe(2);

    await act(async () => held.release(Response.json(tacticResponse())));
    const title = await screen.findByRole('heading', { level: 1, name: '시험 택틱' });
    // The focus moves in an effect, which may run after the heading is found.
    await waitFor(() => expect(document.activeElement).toBe(title));
  });

  it('says a stored document the server cannot read (500) as a failure, not as not there', async () => {
    serve(() => new Response('', { status: 500 }));
    openAt();

    expect((await screen.findByRole('alert')).textContent).toContain('HTTP 500');
  });

  it.each([
    [{ mine: true, visibility: 'private' as const }, ['비공개 택틱입니다. 나만 볼 수 있습니다.']],
    [
      { mine: true, visibility: 'link' as const, hidden: true },
      ['관리자가 숨긴 택틱입니다. 다른 사람에게는 보이지 않습니다.'],
    ],
    [
      { mine: true, visibility: 'private' as const, hidden: true },
      [
        '관리자가 숨긴 택틱입니다. 다른 사람에게는 보이지 않습니다.',
        '비공개 택틱입니다. 나만 볼 수 있습니다.',
      ],
    ],
    [{ mine: false, visibility: 'link' as const }, []],
  ])('puts the notice for %o above the title', async (changes, notes) => {
    serve(loaded(changes));
    openAt();

    const title = await screen.findByRole('heading', { level: 1 });
    const shown = screen.queryAllByRole('note');
    expect(shown.map((note) => note.textContent)).toEqual(notes);
    for (const note of shown) {
      expect(note.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it('names the loading screen in the tab', () => {
    serve(heldAnswer().answer);
    openAt();

    expect(document.title).toBe('택틱을 불러오는 중 · 몰루 아카이브');
  });

  it.each(['', '  '])('shows a private tactic titled %j as (제목 없음)', async (empty) => {
    serve(
      loaded({
        mine: true,
        visibility: 'private',
        tactic: { ...tacticResponse().tactic, title: empty },
      }),
    );
    openAt();

    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('(제목 없음)');
    expect(document.title).toBe('(제목 없음) · 몰루 아카이브');
  });
});

describe('the address of the read screen', () => {
  it('stays as it is while parties and cards change, and each party keeps its card', async () => {
    serve(
      loaded({ tactic: { ...tacticResponse().tactic, document: readFixture('read-two-parties') } }),
    );
    const router = openAt();

    fireEvent.click(await screen.findByRole('button', { name: '코스트 3' }));
    fireEvent.click(screen.getByRole('tab', { name: '파티2' }));
    fireEvent.click(screen.getByRole('button', { name: '시점 없음' }));
    fireEvent.click(screen.getByRole('tab', { name: '앞 파티' }));
    expect(screen.getByRole('button', { name: '코스트 3' }).getAttribute('aria-pressed')).toBe(
      'true',
    );

    const { location } = router.state;
    expect(location.pathname).toBe(`/tactics/${ID}`);
    expect(location.search).toBe('');
    expect(location.hash).toBe('');
    expect(router.state.historyAction).toBe('POP');
  });

  it('reads neither a party nor a card from the address', async () => {
    fakeServer({
      'GET /api/v1/me': notLoggedIn,
      [`GET /api/v1/tactics/${ID}`]: () =>
        Response.json(
          tacticResponse({
            tactic: {
              ...tacticResponse().tactic,
              document: {
                schemaVersion: 1,
                parties: [
                  { members: [], startSkills: [], steps: [] },
                  {
                    members: [],
                    startSkills: [],
                    steps: [{ kind: 'card', id: 's2', timing: { type: 'none' }, blocks: [] }],
                  },
                ],
              },
            },
          }),
        ),
    });
    openAt(`/tactics/${ID}?party=2#card-s2`);

    const first = await screen.findByRole('tab', { name: '파티1' });
    expect(first.getAttribute('aria-selected')).toBe('true');
    expect(document.querySelectorAll('.tactic-card.is-pressed')).toHaveLength(0);
  });
});

describe('a long description', () => {
  const long = '긴설명'.repeat(60);
  const withDescription = (description: string) =>
    loaded({ tactic: { ...tacticResponse().tactic, description } });

  it('starts open on a wide screen', async () => {
    screenIs(WIDE);
    serve(withDescription(long));
    openAt();

    const details = (await screen.findByText('설명 보기')).closest('details');
    expect(details?.open).toBe(true);
  });

  it('starts closed on a phone, and opens on its summary', async () => {
    screenIs(PHONE_WIDTH);
    serve(withDescription(long));
    openAt();

    const summary = await screen.findByText('설명 보기');
    const details = summary.closest('details');
    expect(details?.open).toBe(false);
    expect(details?.textContent).toContain(long);
  });

  it('stays a paragraph up to 160 letters and three lines', async () => {
    screenIs(PHONE_WIDTH);
    serve(withDescription('한 줄\n두 줄\n세 줄'));
    openAt();

    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByText('설명 보기')).toBeNull();
    expect(document.querySelector('p.read-description')?.textContent).toBe('한 줄\n두 줄\n세 줄');
  });

  it.each([
    [479, false],
    [480, true],
  ])('at %ipx starts open: %s (the phone ends at 30rem)', async (width, open) => {
    screenIs(width);
    serve(withDescription(long));
    openAt();

    const details = (await screen.findByText('설명 보기')).closest('details');
    expect(details?.open).toBe(open);
  });

  it('asks for the phone with the media query of the phone rules in styles.css', () => {
    const css = readFileSync(join(import.meta.dirname, '..', 'styles.css'), 'utf8');
    const phoneRules = [...css.matchAll(/@media ([^{]*30rem[^{]*)\{/g)].map((at) => at[1].trim());

    expect(phoneRules.length).toBeGreaterThan(0);
    expect(new Set(phoneRules)).toEqual(new Set([PHONE]));
  });

  it('folds four lines', async () => {
    screenIs(WIDE);
    serve(withDescription('1\n2\n3\n4'));
    openAt();

    expect(await screen.findByText('설명 보기')).toBeTruthy();
  });
});
