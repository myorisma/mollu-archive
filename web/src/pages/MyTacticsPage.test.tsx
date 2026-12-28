import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { MyTacticItem, MyTacticList } from '../api';
import {
  clearCsrfCookie,
  fakeServer,
  heldAnswer,
  isOff,
  member,
  notLoggedIn,
  problem,
  type Sent,
  setCsrfCookie,
  settle,
  signupStatus,
} from '../testing/fakeServer';
import { myTacticItem } from '../testing/myTacticFixtures';

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  vi.unstubAllGlobals();
});

function item(number: number, changes: Partial<MyTacticItem> = {}): MyTacticItem {
  return myTacticItem({ publicId: `M${number}`, title: `내 시험 택틱 ${number}`, ...changes });
}

/** 23 tactics in all, 10 a page, as the server answers [page]. */
function listOf(page: number, totalCount = 23): MyTacticList {
  const first = (page - 1) * 10 + 1;
  const count = Math.max(0, Math.min(10, totalCount - first + 1));
  return {
    items: Array.from({ length: count }, (_, index) => item(first + index)),
    page,
    totalPages: Math.ceil(totalCount / 10),
    totalCount,
  };
}

/** The request of a page with no condition: the first has no `page`, as the list's. */
const GET = (page: number) =>
  page === 1 ? 'GET /api/v1/me/tactics' : `GET /api/v1/me/tactics?page=${page}`;

type Answer = (request: Sent) => Response | Promise<Response>;

function serve(answers: Record<string, Answer> = {}, totalCount = 23) {
  const pages: Record<string, Answer> = {};
  for (let page = 1; page <= 5; page++) {
    pages[GET(page)] = () => Response.json(listOf(page, totalCount));
  }
  return fakeServer({
    'GET /api/v1/me': () => Response.json(member()),
    'GET /api/v1/signup': () => Response.json(signupStatus()),
    'GET /api/v1/students': () => Response.json({ students: [] }),
    'GET /api/v1/bosses': () => Response.json({ bosses: [] }),
    ...pages,
    ...answers,
  });
}

/** The screen at the last of [entries], once its answers and effects have run. */
async function open(...entries: string[]) {
  const router = createMemoryRouter(routes, {
    initialEntries: entries.length ? entries : ['/me/tactics'],
    initialIndex: Math.max(entries.length - 1, 0),
  });
  render(<App router={router} />);
  await screen.findByRole('heading', { level: 1 });
  await act(() => settle());
  return router;
}

const address = (router: ReturnType<typeof createMemoryRouter>) =>
  `${router.state.location.pathname}${router.state.location.search}`;
const main = () => screen.getByRole('main');
const pager = () => screen.getByRole('navigation', { name: '페이지 이동' });
const pageLink = (name: string) => within(pager()).getByRole('link', { name });
/** The cards' titles; the panel's "조건" heading is not one. */
const titles = () =>
  Array.from(main().querySelectorAll('.board-list h2')).map((heading) => heading.textContent);
const titlesOf = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, index) => `내 시험 택틱 ${from + index}`);
const listRequests = (requests: string[]) =>
  requests.filter((request) => request.includes('/me/tactics'));
const click = async (element: HTMLElement) => {
  await act(async () => {
    fireEvent.click(element);
    await settle();
  });
};

const asked = (query: string) => `GET /api/v1/me/tactics?${query}`;

describe('My tactics with the list filter (direction.md 41)', () => {
  it('has the panel with 공개 범위, no liked toggle, and its own sorts', async () => {
    const server = serve({
      [asked('visibility=link')]: () => Response.json(listOf(1, 3)),
      [asked('visibility=link&sort=likes')]: () => Response.json(listOf(1, 3)),
    });
    const router = await open();

    const range = screen.getByRole('group', { name: '공개 범위' });
    // Toggles with no 전체: none picked is every tactic (40.3).
    expect(
      within(range)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['비공개', '링크 공유', '전체 공개']);
    expect(screen.queryByRole('button', { name: /좋아요한 택틱/ })).toBeNull();
    expect(
      within(screen.getByRole('radiogroup', { name: '정렬' }))
        .getAllByRole('radio')
        .map((radio) => radio.closest('label')?.textContent),
    ).toEqual(['최근 작성순', '좋아요순']);

    await click(within(range).getByRole('button', { name: '링크 공유' }));
    expect(address(router)).toBe('/me/tactics?visibility=link');
    expect(
      within(range).getByRole('button', { name: '링크 공유' }).getAttribute('aria-pressed'),
    ).toBe('true');

    await click(screen.getByRole('radio', { name: '좋아요순' }));
    expect(address(router)).toBe('/me/tactics?visibility=link&sort=likes');
    expect(listRequests(server.requests())).toEqual([
      GET(1),
      asked('visibility=link'),
      asked('visibility=link&sort=likes'),
    ]);
  });

  it('says that no tactic meets the conditions, with 조건 초기화', async () => {
    serve({ [asked('visibility=public')]: () => Response.json(listOf(1, 0)) });
    const router = await open('/me/tactics?visibility=public');

    expect(screen.getByText('조건에 맞는 택틱이 없습니다.')).toBeTruthy();
    expect(screen.queryByText('아직 쓴 택틱이 없습니다.')).toBeNull();
    const clear = within(main().querySelector('.list-empty') as HTMLElement).getByRole('button', {
      name: /조건 초기화/,
    });
    await click(clear);
    expect(address(router)).toBe('/me/tactics');
  });

  it('leaves a liked filter out of the request', async () => {
    const server = serve();
    await open('/me/tactics?liked=true');

    expect(listRequests(server.requests())).toEqual([GET(1)]);
  });
});

describe('MyTacticsPage', () => {
  it('shows the way to the login to a visitor, and asks for no list', async () => {
    const server = serve({ 'GET /api/v1/me': notLoggedIn });
    await open();

    // A member's page sends a guest home with the notice (spec 7, 2026-12-04).
    expect(await screen.findByText('로그인하면 볼 수 있는 페이지예요')).toBeTruthy();
    expect(listRequests(server.requests())).toEqual([]);
  });

  it('lists each tactic as one card link to its read page, newest created first', async () => {
    serve({
      [GET(1)]: () =>
        Response.json({
          items: [
            item(1, { visibility: 'public', hidden: true, hasDraft: true }),
            item(2, { title: '', content: 'grand_assault', visibility: 'link' }),
          ],
          page: 1,
          totalPages: 1,
          totalCount: 2,
        }),
    });
    await open();

    expect(document.title).toBe('내 택틱 · 몰루 아카이브');
    // The count in the results head, with the order (direction.md 41).
    expect(main().querySelector('.list-count')?.textContent).toBe('2개');
    expect((screen.getByRole('radio', { name: '최근 작성순' }) as HTMLInputElement).checked).toBe(
      true,
    );
    // No write button: writing starts from the tactic list's 작성 (direction.md 5.8).
    expect(main().querySelector('a[href="/tactics/new"]')).toBeNull();
    expect(titles()).toEqual(['내 시험 택틱 1', '(제목 없음)']);
    const [first, second] = Array.from(main().querySelectorAll<HTMLElement>('.board-list > li'));
    // The card is the link and has no other control: the tactic list's card, with the like mark
    // inside the link (direction.md 5.8, 2026-12-05).
    const link = within(first).getByRole('link');
    expect(link.getAttribute('href')).toBe('/tactics/M1');
    expect(link.textContent).toContain('시험 보스');
    expect(within(first).getAllByRole('link')).toHaveLength(1);
    expect(within(first).queryByRole('button')).toBeNull();
    expect(link.querySelector('.mine-likes')?.textContent).toBe('좋아요 0');
    // No edit or read links, no draft or content words: the card left them (v7). The range is
    // back, as a tag (direction.md 5.8).
    expect(within(main()).queryByRole('link', { name: /^(고치기|편집|읽기|미리보기)/ })).toBeNull();
    expect(within(first).getByText('전체 공개')).toBeTruthy();
    expect(within(second).getByText('링크 공유')).toBeTruthy();
    expect(first.textContent).not.toMatch(/임시저장본|총력전|수정일/);
    expect(second.textContent).not.toMatch(/대결전/);
    // A hidden tactic keeps its mark (spec 14).
    expect(within(first).getByText('숨김')).toBeTruthy();
    expect(within(second).queryByText('숨김')).toBeNull();
    // One page: no pager.
    expect(screen.queryByRole('navigation', { name: '페이지 이동' })).toBeNull();
  });

  // The read screen's 「‹ 택틱 목록」 goes back to the tactic list's entry only (direction.md 5.10c).
  it('opens a card in the app and hands the read screen no list entry', async () => {
    serve();
    const router = await open();
    const link = within(main().querySelector('.board-list > li') as HTMLElement).getByRole('link');
    await act(async () => {
      fireEvent.click(link);
      await settle();
    });
    expect(router.state.location.pathname).toBe(link.getAttribute('href'));
    expect(router.state.location.state).toBeNull();
  });

  it('says so when there is no tactic, with the way to the tactic list', async () => {
    serve({}, 0);
    await open();

    expect(screen.getByText('아직 쓴 택틱이 없습니다.')).toBeTruthy();
    expect(screen.getByRole('link', { name: '택틱 목록 보기' }).getAttribute('href')).toBe(
      '/tactics',
    );
    expect(main().querySelector('a[href="/tactics/new"]')).toBeNull();
    expect(
      within(main().querySelector('.list-empty') as HTMLElement).queryByRole('button'),
    ).toBeNull();
    expect(screen.queryByRole('navigation', { name: '페이지 이동' })).toBeNull();
  });

  it('pages by links that keep the page in the address, off at both ends', async () => {
    serve();
    const router = await open();

    expect(titles()).toEqual(titlesOf(1, 10));
    expect(pageLink('1 페이지').getAttribute('aria-current')).toBe('page');
    expect(pageLink('2 페이지').hasAttribute('aria-current')).toBe(false);
    expect(pageLink('2 페이지').getAttribute('href')).toBe('/me/tactics?page=2');
    // Off, not gone: still a link and a tab stop, with nowhere to go.
    expect(isOff(pageLink('이전'))).toBe(true);
    expect(pageLink('이전').getAttribute('tabindex')).toBe('0');
    expect(pageLink('이전').hasAttribute('href')).toBe(false);
    expect(isOff(pageLink('다음'))).toBe(false);
    await click(pageLink('이전'));
    expect(address(router)).toBe('/me/tactics');

    await click(pageLink('다음'));
    expect(address(router)).toBe('/me/tactics?page=2');
    expect(titles()).toEqual(titlesOf(11, 20));
    expect(pageLink('2 페이지').getAttribute('aria-current')).toBe('page');
    expect(pageLink('이전').getAttribute('href')).toBe('/me/tactics');
    expect(document.title).toBe('내 택틱 2페이지 · 몰루 아카이브');
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
    expect(screen.getByText('3페이지 가운데 2페이지입니다.')).toBeTruthy();

    await click(pageLink('3 페이지'));
    expect(titles()).toEqual(titlesOf(21, 23));
    expect(isOff(pageLink('다음'))).toBe(true);
    expect(pageLink('다음').hasAttribute('href')).toBe(false);
    expect(isOff(pageLink('이전'))).toBe(false);

    // Back goes to the page before, and leaves the focus alone.
    (document.activeElement as HTMLElement).blur();
    await act(async () => {
      await router.navigate(-1);
      await settle();
    });
    expect(address(router)).toBe('/me/tactics?page=2');
    expect(titles()).toEqual(titlesOf(11, 20));
    expect(document.activeElement).toBe(document.body);
  });

  it('starts at the page in the address', async () => {
    const server = serve();
    await open('/me/tactics?page=3');

    expect(titles()).toEqual(titlesOf(21, 23));
    expect(listRequests(server.requests())).toEqual([GET(3)]);
  });

  it.each(['abc', '0', '-1', '1.5', '', '9999999999'])(
    'reads ?page=%s as the first page and tidies the address',
    async (value) => {
      const server = serve();
      const router = await open('/terms', `/me/tactics?page=${value}`);

      expect(address(router)).toBe('/me/tactics');
      expect(titles()).toEqual(titlesOf(1, 10));
      expect(listRequests(server.requests())).toEqual([GET(1)]);
    },
  );

  it('goes from a page past the end to the last one, in place of that address', async () => {
    serve();
    // One past the last of the three pages: the boundary.
    const router = await open('/terms', '/me/tactics?page=4');

    expect(address(router)).toBe('/me/tactics?page=3');
    expect(titles()).toEqual(titlesOf(21, 23));
    // Replaced: back leaves the list, and does not bounce off the address past the end.
    await act(async () => {
      await router.navigate(-1);
      await settle();
    });
    expect(address(router)).toBe('/terms');
  });

  it('goes from any page of an empty list to the first one', async () => {
    serve({}, 0);
    const router = await open('/me/tactics?page=4');

    expect(address(router)).toBe('/me/tactics');
    expect(screen.getByText('아직 쓴 택틱이 없습니다.')).toBeTruthy();
  });

  it('keeps the page before, dimmed, while the next one loads (direction.md 39.2, 41)', async () => {
    const second = heldAnswer();
    serve({ [GET(2)]: second.answer });
    await open();

    await click(pageLink('2 페이지'));
    // Page 2 is still out: page 1 stays under the loader, as on the tactic list.
    expect(titles()).toEqual(titlesOf(1, 10));
    expect(main().querySelector('.list-page')?.hasAttribute('data-pending')).toBe(true);

    await act(async () => {
      second.release(Response.json(listOf(2)));
      await settle();
    });
    expect(titles()).toEqual(titlesOf(11, 20));
    expect(main().querySelector('.list-page')?.hasAttribute('data-pending')).toBe(false);
  });

  it('keeps no late answer of a page left behind', async () => {
    const second = heldAnswer();
    serve({ [GET(2)]: second.answer });
    const router = await open();
    await click(pageLink('2 페이지'));
    await act(async () => {
      await router.navigate('/me/tactics?page=3');
      await settle();
    });

    await act(async () => {
      second.release(Response.json(listOf(2)));
      await settle();
    });
    expect(titles()).toEqual(titlesOf(21, 23));
  });

  it('goes home with the login notice when the session ended (401)', async () => {
    serve({ [GET(1)]: notLoggedIn });
    const router = await open();

    expect(address(router)).toBe('/');
    expect(within(main()).getByRole('status').textContent).toBe('로그인하면 볼 수 있는 페이지예요');
    expect(within(main()).getByRole('button', { name: '로그인' })).toBeTruthy();
  });

  it('says that the list did not load', async () => {
    serve({ [GET(1)]: () => problem(500) });
    await open();

    expect(screen.getByRole('alert').textContent).toBe(
      '내 택틱을 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요. (HTTP 500)',
    );
    expect(titles()).toEqual([]);
  });

  it('takes the list off the screen at logout', async () => {
    setCsrfCookie('mine-token');
    serve({ 'POST /logout': () => new Response(null, { status: 204 }) });
    await open();
    expect(titles()).toEqual(titlesOf(1, 10));

    await click(
      within(document.querySelector('.frame-side') as HTMLElement).getByRole('button', {
        name: '로그아웃',
      }),
    );

    // Home, with no notice: logging out is no surprise.
    expect(await screen.findByRole('heading', { level: 1, name: '몰루 아카이브' })).toBeTruthy();
    expect(screen.queryByText('로그인하면 볼 수 있는 페이지예요')).toBeNull();
    expect(titles()).toEqual([]);
    expect(screen.queryByText(/최근에 고친 순서/)).toBeNull();
  });

  it('asks again when the browser shows the page as it left it', async () => {
    let answers = 0;
    serve({
      [GET(1)]: () => (answers++ === 0 ? Response.json(listOf(1)) : notLoggedIn()),
    });
    await open();

    // A first show is not a return: nothing is asked again.
    await act(async () => {
      window.dispatchEvent(new Event('pageshow'));
      await settle();
    });
    expect(answers).toBe(1);

    const restored = Object.assign(new Event('pageshow'), { persisted: true });
    await act(async () => {
      window.dispatchEvent(restored);
      await settle();
    });
    expect(titles()).toEqual([]);
    expect(within(main()).getByRole('button', { name: '로그인' })).toBeTruthy();
  });
});
