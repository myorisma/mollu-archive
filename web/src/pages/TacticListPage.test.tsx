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
  entry: string,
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
  const router = createMemoryRouter(routes, { initialEntries: [entry] });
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
    expect(within(main()).getByText('읽기 화면의 "좋아요"를 누르면 여기에 모입니다.')).toBeTruthy();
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
