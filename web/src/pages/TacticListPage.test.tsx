import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import {
  clearCsrfCookie,
  fakeServer,
  heldAnswer,
  member,
  notLoggedIn,
  setCsrfCookie,
  settle,
} from '../testing/fakeServer';
import { listItem, listPage } from '../testing/listFixtures';
import { APPLY_DELAY_MS } from './TacticListPage';

beforeEach(() => setCsrfCookie('list-token'));

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  vi.unstubAllGlobals();
});

const PUBLIC = 'GET /api/v1/tactics';
const LIKED = 'GET /api/v1/tactics?liked=true';

/** The list at [entry] for [me], with the list answers given. */
async function open(
  entry: string | string[],
  me: () => Response | Promise<Response>,
  answers: Record<string, () => Response | Promise<Response>> = {},
) {
  const server = fakeServer({
    'GET /api/v1/me': me,
    'GET /api/v1/students': () => Response.json({ students: [] }),
    'GET /api/v1/bosses': () => Response.json({ bosses: [] }),
    [PUBLIC]: () => Response.json(listPage([listItem()])),
    ...answers,
  });
  const entries = typeof entry === 'string' ? [entry] : entry;
  const router = createMemoryRouter(routes, {
    initialEntries: entries,
    initialIndex: entries.length - 1,
  });
  render(<App router={router} />);
  await act(() => settle());
  return { server, router };
}

const address = (router: ReturnType<typeof createMemoryRouter>) =>
  `${router.state.location.pathname}${router.state.location.search}`;
const main = () => screen.getByRole('main');
const lists = (requests: string[]) => requests.filter((each) => each.startsWith(PUBLIC));

describe('the cards of the list (direction.md 5.9, 2026-12-05; spec 8)', () => {
  it('draws each tactic as the My tactics card with the like mark, no author and no date', async () => {
    await open('/tactics', notLoggedIn, {
      [PUBLIC]: () =>
        Response.json(
          listPage([
            listItem({ score: '12,345,678' }),
            listItem({ publicId: 'L2', title: '둘째', likeCount: 0 }),
          ]),
        ),
    });
    const list = within(main())
      .getAllByRole('list')
      .find((each) => each.classList.contains('board-list'));
    if (!list) throw new Error('no card list');
    expect(list.className).toBe('mine-list board-list');
    const [first, second] = [...list.querySelectorAll<HTMLElement>(':scope > li.mine-item')];
    const link = within(first).getByRole('link', { name: /공개 택틱/ });
    expect(link.getAttribute('href')).toBe('/tactics/L1');
    expect(within(first).getByRole('heading', { level: 2 }).textContent).toBe('공개 택틱');
    expect(first.querySelector('.ig-score-value')?.textContent).toBe('12,345,678');
    expect(first.querySelector('.mine-likes')?.textContent).toBe('좋아요 3');
    expect(second.querySelector('.mine-likes')?.textContent).toBe('좋아요 0');
    // No author, no date, and no button: liking stays on the read screen.
    expect(within(list).queryByText(/작성자/)).toBeNull();
    expect(list.querySelector('time')).toBeNull();
    expect(within(list).queryByRole('button')).toBeNull();
  });
});

describe('the liked filter of the list (direction.md 5.9; spec 7)', () => {
  it("is a member's toggle that asks the list with liked=true", async () => {
    const { server, router } = await open('/tactics', () => Response.json(member()), {
      [LIKED]: () =>
        Response.json(listPage([listItem({ publicId: 'B1', title: '좋아한 택틱 하나' })])),
    });
    const toggle = within(main()).getByRole('button', { name: '좋아요한 택틱' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(toggle);
    await waitFor(() => expect(address(router)).toBe('/tactics?liked=true'));
    await act(() => settle());

    expect(
      within(main()).getByRole('button', { name: '좋아요한 택틱' }).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(lists(server.requests())).toEqual([PUBLIC, LIKED]);
    // The list's card, with no remove button: unliking is done on the read screen (5.9).
    expect(within(main()).getByRole('link', { name: /좋아한 택틱 하나/ })).toBeTruthy();
    expect(within(main()).queryByRole('button', { name: /빼기/ })).toBeNull();
  });

  it('gives a guest no toggle, and drops liked=true from the request', async () => {
    const { server } = await open('/tactics?liked=true', notLoggedIn);

    expect(within(main()).queryByRole('button', { name: '좋아요한 택틱' })).toBeNull();
    expect(lists(server.requests())).toEqual([PUBLIC]);
  });

  it('waits for the account before it asks a liked link, so a member gets no public list first', async () => {
    const held = heldAnswer();
    const { server } = await open('/tactics?liked=true', held.answer, {
      [LIKED]: () => Response.json(listPage([])),
    });
    expect(lists(server.requests())).toEqual([]);

    await act(async () => {
      held.release(Response.json(member()));
      await settle();
    });

    expect(lists(server.requests())).toEqual([LIKED]);
    expect(within(main()).getByText('아직 좋아요한 택틱이 없습니다.')).toBeTruthy();
    expect(
      within(main()).getByText('택틱 페이지의 "좋아요"를 누르면 여기에 모입니다.'),
    ).toBeTruthy();
  });

  it('turns to the public list when the session ended (401)', async () => {
    const { server } = await open('/tactics?liked=true', () => Response.json(member()), {
      [LIKED]: notLoggedIn,
    });

    expect(lists(server.requests())).toEqual([LIKED, PUBLIC]);
    expect(within(main()).queryByRole('button', { name: '좋아요한 택틱' })).toBeNull();
    expect(within(main()).getByRole('heading', { level: 2, name: '공개 택틱' })).toBeTruthy();
  });
});

describe('the detail fold of the panel (direction.md 5.9 "Detail fold"; spec 14 item 76)', () => {
  const answers = Object.fromEntries(
    [
      'gradeMatch=exact',
      'minParties=2',
      'content=total_assault',
      'content=total_assault&gradeMatch=exact',
    ].map((query) => [`${PUBLIC}?${query}`, () => Response.json(listPage([listItem()]))]),
  );
  const toggle = () => within(main()).getByRole('button', { name: /^상세 조건/ });
  const rows = () => {
    const id = toggle().getAttribute('aria-controls');
    const rows = id ? document.getElementById(id) : null;
    if (!rows) throw new Error('no rows for the toggle');
    return rows;
  };

  it('starts closed, a button with aria-expanded and aria-controls over the detailed rows', async () => {
    await open('/tactics', notLoggedIn, answers);
    expect(toggle().tagName).toBe('BUTTON');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(toggle().textContent).toBe('상세 조건');
    // The drawn chevron, not a ▸ or ▾ letter (direction.md 29.2).
    expect(toggle().querySelector('.filter-detail-chevron')?.textContent).toBe('');
    expect(rows().hidden).toBe(true);
    // The first group stays open; the student rows are out of sight.
    expect(within(main()).getByRole('radiogroup', { name: '콘텐츠' })).toBeTruthy();
    expect(within(main()).queryByRole('button', { name: '포함 학생 선택' })).toBeNull();

    fireEvent.click(toggle());

    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(toggle().textContent).toBe('상세 조건');
    expect(rows().hidden).toBe(false);
    expect(within(rows()).getByRole('button', { name: '포함 학생 선택' })).toBeTruthy();
    expect(within(rows()).getByRole('group', { name: '파티 수' })).toBeTruthy();
  });

  it('opens on its own when the page loads with a detailed condition, and counts the rows', async () => {
    await open('/tactics?gradeMatch=exact', notLoggedIn, answers);
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(toggle().textContent).toBe('상세 조건 · 1개 선택');
    expect(rows().hidden).toBe(false);
  });

  it('stays closed for a first-group condition alone', async () => {
    await open('/tactics?content=total_assault', notLoggedIn, answers);
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(toggle().textContent).toBe('상세 조건');
  });

  it('never closes on its own; an address from outside the panel opens it again', async () => {
    const { router } = await open('/tactics?gradeMatch=exact', notLoggedIn, answers);
    fireEvent.click(toggle());
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    // Closed with a condition set: the count keeps it in sight.
    expect(toggle().textContent).toBe('상세 조건 · 1개 선택');

    // A change in the panel leaves it closed.
    fireEvent.click(
      within(within(main()).getByRole('radiogroup', { name: '콘텐츠' })).getByRole('radio', {
        name: '총력전',
      }),
    );
    await waitFor(() =>
      expect(address(router)).toBe('/tactics?content=total_assault&gradeMatch=exact'),
    );
    await act(() => settle());
    expect(toggle().getAttribute('aria-expanded')).toBe('false');

    // Back, from outside the panel, to the same detailed conditions: still closed.
    await act(async () => {
      await router.navigate(-1);
      await settle();
    });
    expect(address(router)).toBe('/tactics?gradeMatch=exact');
    expect(toggle().getAttribute('aria-expanded')).toBe('false');

    // A link that brings other detailed conditions: open.
    await act(async () => {
      await router.navigate('/tactics?minParties=2');
      await settle();
    });
    expect(toggle().getAttribute('aria-expanded')).toBe('true');

    // A link to a plain address leaves it open.
    await act(async () => {
      await router.navigate('/tactics');
      await settle();
    });
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(toggle().textContent).toBe('상세 조건');
  });

  it('a link with a detailed condition opens a closed fold', async () => {
    const { router } = await open('/tactics', notLoggedIn, answers);
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    await act(async () => {
      await router.navigate('/tactics?minParties=2');
      await settle();
    });
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(toggle().textContent).toBe('상세 조건 · 1개 선택');
  });

  it('stays closed when a pager link keeps the detailed conditions', async () => {
    const { router } = await open('/tactics?gradeMatch=exact', notLoggedIn, {
      [`${PUBLIC}?gradeMatch=exact`]: () => Response.json(listPage([listItem()], 1, 25)),
      [`${PUBLIC}?gradeMatch=exact&page=2`]: () => Response.json(listPage([listItem()], 2, 25)),
    });
    fireEvent.click(toggle());
    expect(toggle().getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(within(main()).getByRole('link', { name: '2 페이지' }));
    await waitFor(() => expect(address(router)).toBe('/tactics?gradeMatch=exact&page=2'));
    await act(() => settle());

    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(toggle().textContent).toBe('상세 조건 · 1개 선택');
  });

  it('stays closed when the page replaces a page past the last one', async () => {
    const { router } = await open('/tactics?gradeMatch=exact', notLoggedIn, {
      ...answers,
      [`${PUBLIC}?gradeMatch=exact&page=9`]: () => Response.json(listPage([], 9, 1)),
    });
    fireEvent.click(toggle());
    expect(toggle().getAttribute('aria-expanded')).toBe('false');

    // A link to page 9 of one page: the page goes to the first page, in place of the entry.
    await act(async () => {
      await router.navigate('/tactics?gradeMatch=exact&page=9');
      await settle();
    });
    await waitFor(() => expect(address(router)).toBe('/tactics?gradeMatch=exact'));
    await act(() => settle());

    expect(toggle().getAttribute('aria-expanded')).toBe('false');
  });

  it('opens again when back brings other detailed conditions, though they were set before', async () => {
    const { router } = await open('/tactics?gradeMatch=exact', notLoggedIn, answers);
    await act(async () => {
      await router.navigate('/tactics?minParties=2');
      await settle();
    });
    fireEvent.click(toggle());
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    await act(async () => {
      await router.navigate(-1);
      await settle();
    });
    expect(address(router)).toBe('/tactics?gradeMatch=exact');
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
  });

  it('"조건 초기화" clears the conditions and leaves the fold as it is', async () => {
    const { router } = await open('/tactics?gradeMatch=exact', notLoggedIn, answers);
    const clear = () => within(main()).getAllByRole('button', { name: /조건 초기화/ })[0];
    fireEvent.click(clear());
    await waitFor(() => expect(address(router)).toBe('/tactics'));
    await act(() => settle());
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(toggle().textContent).toBe('상세 조건');

    // Closed with a condition, cleared: still closed.
    await act(async () => {
      await router.navigate('/tactics?minParties=2');
      await settle();
    });
    fireEvent.click(toggle());
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(clear());
    await waitFor(() => expect(address(router)).toBe('/tactics'));
    await act(() => settle());
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(toggle().textContent).toBe('상세 조건');
  });

  it('opens on a back pressed at once after "조건 초기화", before the cleared list is drawn', async () => {
    // Loaded on the address, as a browser does: back to it later restores the same key and the
    // same POP, so the router hands the screen nothing new if the cleared address was never drawn.
    const { router } = await open('/tactics?minParties=2', notLoggedIn, answers);
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggle());
    expect(toggle().getAttribute('aria-expanded')).toBe('false');

    // One act: the router takes the cleared address and then goes back before React draws the
    // cleared address, so the screen never runs an effect for it.
    await act(async () => {
      fireEvent.click(within(main()).getAllByRole('button', { name: /조건 초기화/ })[0]);
      for (let tries = 0; address(router) !== '/tactics' && tries < 50; tries++) {
        await Promise.resolve();
      }
      expect(address(router)).toBe('/tactics');
      await router.navigate(-1);
    });
    await act(() => settle());

    expect(address(router)).toBe('/tactics?minParties=2');
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(toggle().textContent).toBe('상세 조건 · 1개 선택');
    // The panel shows the address again, not the cleared draft of the move never drawn.
    expect(
      (within(main()).getByRole('combobox', { name: '파티 수 최소' }) as HTMLSelectElement).value,
    ).toBe('2');
  });
});

describe('applying and the loader (direction.md 39)', () => {
  const listPageOf = () => main().querySelector<HTMLElement>('.list-page');
  const cards = () => main().querySelector<HTMLElement>('.board-list');
  /** The list answers for any query, held until [held] is released. */
  const heldList = (held: ReturnType<typeof heldAnswer>) => ({
    'GET /api/v1/tactics?*': held.answer,
  });
  const flush = () => act(() => vi.advanceTimersByTimeAsync(0));

  it('applies every button-type choice at once, with no wait', async () => {
    const { server, router } = await open('/tactics', () => Response.json(member()), {
      'GET /api/v1/tactics?*': () => Response.json(listPage([listItem()])),
    });
    vi.useFakeTimers();
    try {
      const steps: [() => HTMLElement, string][] = [
        [() => within(main()).getByRole('radio', { name: '대결전' }), 'content=grand_assault'],
        [() => within(main()).getByRole('radio', { name: /시가지/ }), 'terrain=street'],
        [() => within(main()).getByRole('radio', { name: /폭발/ }), 'armorType=light'],
        [
          () => within(main()).getByRole('radio', { name: '정확히', hidden: true }),
          'gradeMatch=exact',
        ],
        [() => within(main()).getByRole('button', { name: '좋아요한 택틱' }), 'liked=true'],
        [() => within(main()).getByRole('radio', { name: '좋아요순' }), 'sort=likes'],
      ];
      for (const [control, part] of steps) {
        const before = lists(server.requests()).length;
        fireEvent.click(control());
        await flush();
        expect(address(router)).toContain(part);
        expect(lists(server.requests()).length).toBe(before + 1);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the 0.5s wait on a select box, pending (dimmed and busy) from the change', async () => {
    const { router } = await open('/tactics', notLoggedIn, {
      'GET /api/v1/tactics?*': () => Response.json(listPage([listItem()])),
    });
    vi.useFakeTimers();
    try {
      const difficulty = within(main()).getByRole('combobox', { name: '난이도' });
      fireEvent.change(difficulty, { target: { value: 'insane' } });
      await flush();
      expect(address(router)).toBe('/tactics');
      expect(listPageOf()?.hasAttribute('data-pending')).toBe(true);
      expect(cards()?.getAttribute('aria-busy')).toBe('true');

      await act(() => vi.advanceTimersByTimeAsync(APPLY_DELAY_MS - 1));
      expect(address(router)).toBe('/tactics');
      await act(() => vi.advanceTimersByTimeAsync(1));
      expect(address(router)).toBe('/tactics?difficulty=insane');
    } finally {
      vi.useRealTimers();
    }
    await act(() => settle());
    expect(listPageOf()?.hasAttribute('data-pending')).toBe(false);
    expect(cards()?.hasAttribute('aria-busy')).toBe(false);
  });

  it('dims the cards from the press until the answer is drawn, under an aria-hidden bar', async () => {
    const held = heldAnswer();
    await open('/tactics', notLoggedIn, {
      [PUBLIC]: () => Response.json(listPage([listItem()])),
      ...heldList(held),
    });
    const bar = main().querySelector('.list-progress');
    expect(bar?.getAttribute('aria-hidden')).toBe('true');
    // Under the results head row, before the cards.
    expect(main().querySelector('.list-bar')?.nextElementSibling).toBe(bar);
    expect(listPageOf()?.hasAttribute('data-pending')).toBe(false);

    fireEvent.click(within(main()).getByRole('radio', { name: /야외/ }));
    expect(listPageOf()?.hasAttribute('data-pending')).toBe(true);
    expect(cards()?.getAttribute('aria-busy')).toBe('true');

    await act(async () => {
      held.release(Response.json(listPage([listItem({ title: '야외 택틱' })])));
      await settle();
    });
    expect(within(main()).getByRole('heading', { level: 2, name: '야외 택틱' })).toBeTruthy();
    expect(listPageOf()?.hasAttribute('data-pending')).toBe(false);
    expect(cards()?.hasAttribute('aria-busy')).toBe(false);
  });

  it('is not pending on the first load, which says 불러오는 중입니다 instead', async () => {
    const held = heldAnswer();
    await open('/tactics', notLoggedIn, { [PUBLIC]: held.answer });
    expect(within(main()).getByText('불러오는 중입니다.')).toBeTruthy();
    expect(listPageOf()?.hasAttribute('data-pending')).toBe(false);
  });
});
