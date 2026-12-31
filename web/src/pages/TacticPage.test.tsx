import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { TacticResponse } from '../api';
import { PHONE } from '../components/tactic/TacticHead';
import { fromList } from '../tactic/listFilter';
import { fakeServer, heldAnswer, notLoggedIn, problem, settle } from '../testing/fakeServer';
import { readStyles } from '../testing/styles';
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
 * It reads only the `(width < Nrem)` and `(width >= Nrem)` forms and the formation cards' motion question (motion is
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
      const rule = /^\(width (<|>=) (\d+(?:\.\d+)?)rem\)$/.exec(query);
      if (!rule) throw new Error(`Cannot read the media query ${query}`);
      const edge = Number(rule[2]) * 16;
      return {
        matches: rule[1] === '<' ? width < edge : width >= edge,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      };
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

    expect(screen.getByText('불러오는 중입니다.').getAttribute('role')).toBe('status');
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

    await screen.findByRole('heading', { name: '없거나 볼 수 없는 택틱입니다' });
    expect(server.requests()).toContain('GET /api/v1/tactics/a%3Fb');
  });

  it('draws the head band: boss, difficulty and content, the title, terrain and type', async () => {
    serve(loaded());
    openAt();

    const title = await screen.findByRole('heading', { level: 1 });
    const band = document.querySelector('header.read-band') as HTMLElement;
    expect(band.contains(title)).toBe(true);
    const top = band.querySelector('.ig-top') as HTMLElement;
    expect(top.textContent).toBe('시험 보스 INSANE인세인 총력전');
    expect(within(top).getByText('INSANE').getAttribute('aria-hidden')).toBe('true');
    // Line 3: the terrain and the type, then the like (no score and no video: no strip).
    expect(band.querySelector('.ig-meta')?.textContent).toBe('시가지 방어 타입 특수 0');
    // The pictures are decoration.
    for (const layer of band.querySelectorAll('.ig-bg, .ig-art, .ig-scrim')) {
      expect(layer.getAttribute('aria-hidden')).toBe('true');
    }
    expect(document.querySelector('.read-byline')?.textContent).toBe(
      '작성자 시험선생 선생님 · 수정일 2026.11.28',
    );
    expect(document.querySelector('.read-byline time')?.getAttribute('datetime')).toBe(
      '2026-11-28T01:00:00Z',
    );
    expect(screen.queryByRole('region', { name: '택틱 정보' })).toBeNull();
  });

  it('with neither a score nor a video has no strip, and ends line 3 with the like', async () => {
    serve(loaded({ likeCount: 5, season: { id: 7, jpDisplay: '94', globalDisplay: '91' } }));
    openAt();

    await screen.findByRole('heading', { level: 1 });
    expect(document.querySelector('.read-strip')).toBeNull();
    const meta = document.querySelector('.read-band .ig-meta') as HTMLElement;
    expect([...meta.children].map((part) => part.className)).toEqual([
      'ig-where',
      'ig-score read-season',
      'read-like-end',
    ]);
    expect(meta.querySelector('.read-season')?.textContent).toBe('시즌 S91 (일본 S94)');
    const like = within(meta).getByRole('button', { name: '좋아요, 5 개' });
    expect(like.getAttribute('aria-pressed')).toBe('false');
  });

  it('puts the grouped score, the like and the video on the strip', async () => {
    serve(
      loaded({
        likeCount: 128,
        tactic: {
          ...tacticResponse().tactic,
          score: '39528000',
          videoUrl: 'https://www.youtube.com/watch?v=abcdefghijk',
        },
      }),
    );
    openAt();

    await screen.findByRole('heading', { level: 1 });
    const strip = document.querySelector('.read-band .read-strip') as HTMLElement;
    expect(strip.querySelector('.read-score')?.textContent).toBe('점수 39,528,000');
    expect(strip.querySelector('.read-score-value .num')?.textContent).toBe('39,528,000');
    const like = within(strip).getByRole('button', { name: '좋아요, 128 개' });
    // The visible text is the count alone: the word "좋아요" is in the name only.
    expect(like.textContent).toBe('128');
    const play = within(strip).getByRole('button', { name: '참고 영상' });
    expect(play.getAttribute('aria-expanded')).toBe('false');
    // Nothing of YouTube before the press.
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('shows the score as written when it is not a plain number, and the like at the left', async () => {
    serve(loaded({ tactic: { ...tacticResponse().tactic, score: '4006+' } }));
    openAt();

    await screen.findByRole('heading', { level: 1 });
    const strip = document.querySelector('.read-strip') as HTMLElement;
    expect(strip.querySelector('.read-score')?.textContent).toBe('점수 4006+');
    expect(strip.querySelector('.read-play')).toBeNull();
    expect(within(strip).getByRole('button', { name: '좋아요, 0 개' })).toBeTruthy();
  });

  it("links an address that is not YouTube's from the strip, with no player", async () => {
    serve(
      loaded({ tactic: { ...tacticResponse().tactic, videoUrl: 'https://example.com/run.mp4' } }),
    );
    openAt();

    await screen.findByRole('heading', { level: 1 });
    const strip = document.querySelector('.read-strip') as HTMLElement;
    const link = within(strip).getByRole('link', { name: '참고 영상 (새 탭에서 열림)' });
    expect(link.getAttribute('href')).toBe('https://example.com/run.mp4');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer nofollow ugc');
    expect(screen.queryByRole('button', { name: '참고 영상' })).toBeNull();
  });

  it('keeps the headings in the order of the screen', async () => {
    serve(loaded());
    openAt();

    await screen.findByRole('heading', { level: 1 });
    expect(
      screen.getAllByRole('heading').map((heading) => `${heading.tagName} ${heading.textContent}`),
    ).toEqual(['H1 시험 택틱', 'H2 파티', 'H3 학생 상세 스펙']);
  });

  it('closes each party tab with its own clear time, the score on the last party only', async () => {
    const two = readFixture('read-two-parties');
    const times = ['0:52.300', '0:47.666'];
    serve(
      loaded({
        tactic: {
          ...tacticResponse().tactic,
          score: '4010+',
          document: {
            ...two,
            parties: two.parties.map((party, index) => ({ ...party, clearTime: times[index] })),
          },
        },
      }),
    );
    openAt();

    await screen.findByRole('heading', { level: 1 });
    // The shown panel's line, right after its cards (user decision 2026-12-11).
    const line = () =>
      document.querySelector('[role="tabpanel"]:not([hidden]) .read-clear-time') as HTMLElement;
    expect(line().textContent).toBe('클리어 타임 0:52.300');
    expect(line().querySelector('.num')?.textContent).toBe('0:52.300');
    expect(line().previousElementSibling?.classList.contains('step-list')).toBe(true);
    fireEvent.click(screen.getByRole('tab', { name: '파티2' }));
    expect(line().textContent).toBe('점수 4010+ 클리어 타임 0:47.666');
  });

  it('draws no line on a party with neither a time nor the score (38.5)', async () => {
    serve(
      loaded({
        tactic: {
          ...tacticResponse().tactic,
          score: '4010+',
          document: readFixture('read-two-parties'),
        },
      }),
    );
    openAt();

    await screen.findByRole('heading', { level: 1 });
    expect(document.querySelector('[role="tabpanel"]:not([hidden]) .read-clear-time')).toBeNull();
  });

  it('puts the score and the clear time in the closing line, centred (38.5)', async () => {
    const one = tacticResponse().tactic.document;
    serve(
      loaded({
        tactic: {
          ...tacticResponse().tactic,
          score: '39528000',
          document: {
            ...one,
            parties: one.parties.map((party) => ({ ...party, clearTime: '03:12.345' })),
          },
        },
      }),
    );
    openAt();

    await screen.findByRole('heading', { level: 1 });
    const line = document.querySelector('.read-clear-time') as HTMLElement;
    const pieces = [...line.querySelectorAll('.closing-piece')].map((piece) => piece.textContent);
    expect(pieces).toEqual(['점수 39,528,000', '클리어 타임 03:12.345']);
    // The score also stays on the head's strip (5.10c).
    expect(document.querySelector('.read-strip .read-score')?.textContent).toBe('점수 39,528,000');
  });

  it('draws the closing line with the score alone (38.5)', async () => {
    serve(loaded({ tactic: { ...tacticResponse().tactic, score: '4006+' } }));
    openAt();

    await screen.findByRole('heading', { level: 1 });
    expect(document.querySelector('.read-clear-time')?.textContent).toBe('점수 4006+');
  });

  it('draws no clear time line without a clear time', async () => {
    serve(loaded());
    openAt();

    await screen.findByRole('heading', { level: 1 });
    expect(document.querySelector('.read-clear-time')).toBeNull();
    expect(document.body.textContent).not.toContain('클리어 타임');
  });

  it('shows a 404 in place as the tactic that is not there, also under the title (spec 7)', async () => {
    serve(() => problem(404, 'tacticNotFound'));
    openAt();

    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(
      '없거나 볼 수 없는 택틱입니다',
    );
    expect(screen.getByRole('link', { name: '택틱 목록으로 가기' }).getAttribute('href')).toBe(
      '/tactics',
    );
    expect(document.title).toBe('없거나 볼 수 없는 택틱 · 몰루 아카이브');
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
    expect(screen.getByText('다시 불러오는 중입니다.').getAttribute('role')).toBe('status');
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

  it('gives the hidden notice the admin’s reason on a second line (59.3)', async () => {
    serve(loaded({ mine: true, visibility: 'link', hidden: true, hiddenReason: '부적절한 그림' }));
    openAt();

    await screen.findByRole('heading', { level: 1 });
    const note = screen.getByRole('note');
    expect(note.textContent).toBe(
      '관리자가 숨긴 택틱입니다. 다른 사람에게는 보이지 않습니다.숨긴 이유: 부적절한 그림',
    );
    expect(note.querySelector('.read-notice-reason')?.textContent).toBe('숨긴 이유: 부적절한 그림');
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

// User 2026-12-28: "택틱 상세에서 택틱 목록으로 돌아가는 버튼이 없다." (direction.md 5.10c "Back link").
describe('「‹ 택틱 목록」', () => {
  const back = () => within(screen.getByRole('main')).queryByRole('link', { name: '택틱 목록' });

  it('is first in the column, above the notice and the head, and opens the plain list', async () => {
    serve(loaded({ mine: true, visibility: 'private' }));
    openAt();
    const title = await screen.findByRole('heading', { level: 1 });
    const link = back();
    expect(link?.getAttribute('href')).toBe('/tactics');
    expect(link?.textContent).toBe('‹ 택틱 목록');
    expect(document.querySelector('.read > :not(title)')).toBe(link);
    const note = screen.getByRole('note');
    expect(link?.compareDocumentPosition(note)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(link?.compareDocumentPosition(title)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('is there while it loads', () => {
    serve(heldAnswer().answer);
    openAt();
    expect(screen.getByRole('status').textContent).toBe('불러오는 중입니다.');
    expect(back()?.getAttribute('href')).toBe('/tactics');
  });

  it('stays the same link from loading to loaded, so a focus on it is kept', async () => {
    const held = heldAnswer();
    serve(held.answer);
    openAt();
    const link = back() as HTMLElement;
    link.focus();
    await act(async () => held.release(Response.json(tacticResponse())));
    await screen.findByRole('heading', { level: 1, name: '시험 택틱' });
    expect(back()).toBe(link);
    expect(document.activeElement).toBe(link);
  });

  it('is there on the error panel', async () => {
    serve(() => Promise.reject(new TypeError('Failed to fetch')));
    openAt();
    await screen.findByRole('heading', { level: 1, name: '택틱을 불러오지 못했습니다' });
    expect(back()?.getAttribute('href')).toBe('/tactics');
  });

  it('is not on the not-found page, which keeps its one link', async () => {
    serve(() => problem(404, 'tacticNotFound'));
    openAt();
    await screen.findByRole('heading', { level: 1, name: '없거나 볼 수 없는 택틱입니다' });
    expect(back()).toBeNull();
    expect(within(screen.getByRole('main')).getAllByRole('link')).toHaveLength(1);
  });

  it('is not in the popup', async () => {
    serve(loaded());
    openAt(`/tactics/${ID}/popup`);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('link', { name: '택틱 목록' })).toBeNull();
  });

  it('opened from the list, goes back to its conditions and names its entry for the scroll place', async () => {
    serve(loaded());
    const router = openAt();
    await act(async () => {
      await router.navigate(`/tactics/${ID}`, {
        state: fromList({ key: 'list-key', search: '?sort=likes' }),
      });
      await settle();
    });
    await screen.findByRole('heading', { level: 1, name: '시험 택틱' });
    const link = back();
    expect(link?.getAttribute('href')).toBe('/tactics?sort=likes');
    // Only where it goes: the list's own requests are not served here.
    await act(async () => {
      fireEvent.click(link as HTMLElement);
      await settle();
    });
    expect(router.state.location.pathname).toBe('/tactics');
    expect(router.state.location.search).toBe('?sort=likes');
    expect(router.state.location.state).toEqual({ scrollOf: 'list-key' });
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
                schemaVersion: 2,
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
    // The folds' one summary look, with its drawn chevron (direction.md 29.2).
    expect(summary.className).toBe('fold-summary');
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
    const css = readStyles();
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
