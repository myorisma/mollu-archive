import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import { EDIT_STUDENTS } from '../testing/editorFixtures';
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
import { forgetEntryState } from '../useScrollPlace';

beforeEach(() => setCsrfCookie('list-token'));

afterEach(() => {
  forgetEntryState();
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
    expect(within(main()).getByRole('group', { name: '콘텐츠' })).toBeTruthy();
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
      within(within(main()).getByRole('group', { name: '콘텐츠' })).getByRole('button', {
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
    expect(within(main()).getByRole('combobox', { name: '파티 수 최소' }).textContent).toBe('2');
  });
});

describe('applying and the loader (direction.md 39, 40.5)', () => {
  const listPageOf = () => main().querySelector<HTMLElement>('.list-page');
  const cards = () => main().querySelector<HTMLElement>('.board-list');
  const anyList = { 'GET /api/v1/tactics?*': () => Response.json(listPage([listItem()])) };
  const flush = () => act(() => vi.advanceTimersByTimeAsync(0));
  const pick = (box: string, option: string) => {
    fireEvent.click(within(main()).getByRole('combobox', { name: box, hidden: true }));
    fireEvent.click(within(main()).getByRole('option', { name: option, hidden: true }));
  };

  it('applies every control at once, with no wait: no select box is left to wait', async () => {
    const { server, router } = await open('/tactics', () => Response.json(member()), anyList);
    vi.useFakeTimers();
    try {
      const button = (name: string | RegExp) => () =>
        fireEvent.click(within(main()).getByRole('button', { name, hidden: true }));
      const radio = (name: string) => () =>
        fireEvent.click(within(main()).getByRole('radio', { name, hidden: true }));
      const steps: [() => void, string][] = [
        [button('대결전'), 'content=grand_assault'],
        [button(/시가지/), 'terrain=street'],
        [button(/경장/), 'armorType=light'],
        [() => pick('난이도', 'INSANE인세인'), 'difficulty=insane'],
        [radio('정확히'), 'gradeMatch=exact'],
        [() => pick('파티 수 최소', '2'), 'minParties=2'],
        [button('좋아요한 택틱'), 'liked=true'],
        [radio('좋아요순'), 'sort=likes'],
      ];
      for (const [press, part] of steps) {
        const before = lists(server.requests()).length;
        press();
        await flush();
        expect(address(router)).toContain(part);
        expect(lists(server.requests()).length).toBe(before + 1);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('dims the cards from the press until the answer is drawn, under an aria-hidden bar', async () => {
    const held = heldAnswer();
    await open('/tactics', notLoggedIn, {
      [PUBLIC]: () => Response.json(listPage([listItem()])),
      'GET /api/v1/tactics?*': held.answer,
    });
    const bar = main().querySelector('.list-progress');
    expect(bar?.getAttribute('aria-hidden')).toBe('true');
    // Under the results head row, before the cards.
    expect(main().querySelector('.list-bar')?.nextElementSibling).toBe(bar);
    expect(listPageOf()?.hasAttribute('data-pending')).toBe(false);

    fireEvent.click(within(main()).getByRole('button', { name: /야외/ }));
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

describe('the filter controls (direction.md 40)', () => {
  const anyList = { 'GET /api/v1/tactics?*': () => Response.json(listPage([listItem()])) };

  it('makes 콘텐츠, 지형 and 방어 타입 toggle groups with no 전체: nothing pressed is every value', async () => {
    const { router } = await open('/tactics', notLoggedIn, anyList);
    for (const [name, count, words] of [
      ['콘텐츠', 2, '고르지 않으면 모두'],
      ['지형', 3, '고르지 않으면 모두'],
      ['방어 타입', 4, '여러 개 고를 수 있고, 고르지 않으면 모두'],
    ] as const) {
      const group = within(main()).getByRole('group', { name });
      const hint = document.getElementById(group.getAttribute('aria-describedby') ?? '');
      expect(hint?.textContent).toBe(words);
      const buttons = within(group).getAllByRole('button');
      expect(buttons).toHaveLength(count);
      expect(buttons.map((each) => each.getAttribute('aria-pressed'))).toEqual(
        Array(count).fill('false'),
      );
      expect(within(group).queryByRole('button', { name: '전체' })).toBeNull();
    }
    expect(within(main()).queryByRole('radio', { name: '전체' })).toBeNull();

    const street = () => within(main()).getByRole('button', { name: /시가지/ });
    fireEvent.click(street());
    await waitFor(() => expect(address(router)).toBe('/tactics?terrain=street'));
    await act(() => settle());
    expect(street().getAttribute('aria-pressed')).toBe('true');
    // Another moves the press; the pressed one again lets it go.
    fireEvent.click(within(main()).getByRole('button', { name: /야외/ }));
    await waitFor(() => expect(address(router)).toBe('/tactics?terrain=outdoor'));
    await act(() => settle());
    expect(street().getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(within(main()).getByRole('button', { name: /야외/ }));
    await waitFor(() => expect(address(router)).toBe('/tactics'));
  });

  it("presses several types at once, each on its own, the address in the toggles' order (40.6)", async () => {
    const { router } = await open('/tactics', notLoggedIn, anyList);
    const group = within(main()).getByRole('group', { name: '방어 타입' });
    // The label says so beside the name, for the eye: the group's name stays 방어 타입.
    const label = document.getElementById(group.getAttribute('aria-labelledby') ?? '');
    expect(label?.querySelector('.filter-label-note')?.textContent).toBe('여러 개');
    const type = (name: RegExp) => within(group).getByRole('button', { name });

    fireEvent.click(type(/중장/));
    await waitFor(() => expect(address(router)).toBe('/tactics?armorType=heavy'));
    await act(() => settle());
    fireEvent.click(type(/경장/));
    await waitFor(() => expect(address(router)).toBe('/tactics?armorType=light&armorType=heavy'));
    await act(() => settle());
    expect(type(/경장/).getAttribute('aria-pressed')).toBe('true');
    expect(type(/중장/).getAttribute('aria-pressed')).toBe('true');
    // Pressing one again lets that one go, the other stays.
    fireEvent.click(type(/중장/));
    await waitFor(() => expect(address(router)).toBe('/tactics?armorType=light'));
  });

  it('keeps the armorType address: an old link presses 경장 (direction.md 64.3)', async () => {
    await open('/tactics?armorType=light', notLoggedIn, anyList);
    const group = within(main()).getByRole('group', { name: '방어 타입' });
    await act(() => settle());
    expect(within(group).getByRole('button', { name: /경장/ }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(within(group).getByRole('button', { name: /중장/ }).getAttribute('aria-pressed')).toBe(
      'false',
    );
  });

  it('makes 난이도 the site dropdown: 전체 first, arrows on the closed box only open it', async () => {
    const { router } = await open('/tactics?difficulty=hard', notLoggedIn, anyList);
    const box = within(main()).getByRole('combobox', { name: '난이도' });
    expect(box.tagName).not.toBe('SELECT');
    expect(box.textContent).toBe('HARD하드');
    expect(box.className).toContain('is-set');
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(box.getAttribute('aria-expanded')).toBe('true');
    expect(address(router)).toBe('/tactics?difficulty=hard');
    const options = within(main()).getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual([
      '전체',
      'NORMAL노멀',
      'HARD하드',
      'VERYHARD베리하드',
      'HARDCORE하드코어',
      'EXTREME익스트림',
      'INSANE인세인',
      'TORMENT토먼트',
      'LUNATIC루나틱',
    ]);
    expect(options[2].getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(box, { key: 'Home' });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(address(router)).toBe('/tactics'));
    await act(() => settle());
    expect(box.textContent).toBe('전체');
    expect(box.className).not.toContain('is-set');
    // Typing ahead finds a row by its drawn English word: "i" lands on INSANE.
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    fireEvent.keyDown(box, { key: 'i' });
    const active = document.getElementById(box.getAttribute('aria-activedescendant') ?? '');
    expect(active?.textContent).toBe('INSANE인세인');
  });

  it("makes a chip's grade the star group: a star applies, the lit one again or Delete clears", async () => {
    const { router } = await open('/tactics?include=10001', notLoggedIn, {
      'GET /api/v1/students': () => Response.json({ students: EDIT_STUDENTS }),
      ...anyList,
    });
    const group = () => within(main()).getByRole('radiogroup', { name: /시험학생일 등급/ });
    const hint = document.getElementById(group().getAttribute('aria-describedby') ?? '');
    expect(hint?.textContent).toBe('별을 고르지 않으면 등급 조건 없음');
    expect(within(group()).getAllByRole('radio')).toHaveLength(9);
    expect(within(main()).queryByRole('combobox', { name: /등급/ })).toBeNull();

    fireEvent.click(within(group()).getByRole('radio', { name: '3성' }), { detail: 1 });
    await waitFor(() => expect(address(router)).toBe('/tactics?include=10001%3A3'));
    await act(() => settle());
    expect(within(group()).getByRole('radio', { name: '3성' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    fireEvent.click(within(group()).getByRole('radio', { name: '3성' }), { detail: 1 });
    await waitFor(() => expect(address(router)).toBe('/tactics?include=10001'));
    await act(() => settle());

    fireEvent.click(within(group()).getByRole('radio', { name: '전무 2' }), { detail: 1 });
    await waitFor(() => expect(address(router)).toBe('/tactics?include=10001%3A7'));
    await act(() => settle());
    fireEvent.keyDown(within(group()).getByRole('radio', { name: '전무 2' }), { key: 'Delete' });
    await waitFor(() => expect(address(router)).toBe('/tactics?include=10001'));
  });

  it('takes a run of arrow keys in the stars as one history entry (40.5, docs 281)', async () => {
    const { router } = await open(['/terms', '/tactics?include=10001'], notLoggedIn, {
      'GET /api/v1/students': () => Response.json({ students: EDIT_STUDENTS }),
      ...anyList,
    });
    const star = (name: string) =>
      within(within(main()).getByRole('radiogroup', { name: /시험학생일 등급/ })).getByRole(
        'radio',
        { name },
      );
    const back = async () => {
      await act(async () => {
        await router.navigate(-1);
        await settle();
      });
    };
    // From no grade, 1성 → … → 전무 2 by arrow keys.
    for (const name of ['1성', '2성', '3성', '4성', '5성', '전무 1']) {
      fireEvent.keyDown(star(name), { key: 'ArrowRight' });
      await act(() => settle());
    }
    expect(address(router)).toBe('/tactics?include=10001%3A7');
    // A press after the run is its own entry.
    fireEvent.click(star('3성'), { detail: 1 });
    await act(() => settle());
    expect(address(router)).toBe('/tactics?include=10001%3A3');
    await back();
    expect(address(router)).toBe('/tactics?include=10001%3A7');
    // One entry for the run: back returns to no grade, then to where the list began.
    await back();
    expect(address(router)).toBe('/tactics?include=10001');
    await back();
    expect(address(router)).toBe('/terms');
  });

  it("ends a key run at another group's key move: that one pushes", async () => {
    const { router } = await open('/tactics?include=10001', notLoggedIn, {
      'GET /api/v1/students': () => Response.json({ students: EDIT_STUDENTS }),
      ...anyList,
    });
    const group = within(main()).getByRole('radiogroup', { name: /시험학생일 등급/ });
    fireEvent.keyDown(within(group).getByRole('radio', { name: '1성' }), { key: 'ArrowRight' });
    await act(() => settle());
    expect(address(router)).toBe('/tactics?include=10001%3A2');
    const sort = (name: string) => within(main()).getByRole('radio', { name });
    fireEvent.keyDown(sort('최신 공개순'), { key: 'ArrowRight' });
    fireEvent.click(sort('좋아요순'));
    fireEvent.keyUp(sort('좋아요순'), { key: 'ArrowRight' });
    await act(() => settle());
    expect(address(router)).toBe('/tactics?include=10001%3A2&sort=likes');
    await act(async () => {
      await router.navigate(-1);
      await settle();
    });
    expect(address(router)).toBe('/tactics?include=10001%3A2');
  });

  it('wraps ← on 1성 to 전무 4, as a radio group does (APG)', async () => {
    const { router } = await open('/tactics?include=10001%3A1', notLoggedIn, {
      'GET /api/v1/students': () => Response.json({ students: EDIT_STUDENTS }),
      ...anyList,
    });
    const group = within(main()).getByRole('radiogroup', { name: /시험학생일 등급/ });
    fireEvent.keyDown(within(group).getByRole('radio', { name: '1성' }), { key: 'ArrowLeft' });
    await act(() => settle());
    expect(address(router)).toBe('/tactics?include=10001%3A9');
  });

  it('takes a run of arrow keys in a radio row as one history entry, a press as its own', async () => {
    const { router } = await open(['/terms', '/tactics'], notLoggedIn, anyList);
    const sort = (name: string) => within(main()).getByRole('radio', { name });
    // A browser moves a radio row's choice on an arrow key: the key, then the change.
    const arrow = async (from: string, to: string, key: string) => {
      fireEvent.keyDown(sort(from), { key });
      fireEvent.click(sort(to));
      fireEvent.keyUp(sort(to), { key });
      await act(() => settle());
    };
    await arrow('최신 공개순', '좋아요순', 'ArrowRight');
    expect(address(router)).toBe('/tactics?sort=likes');
    await arrow('좋아요순', '최신 공개순', 'ArrowLeft');
    expect(address(router)).toBe('/tactics');
    await act(async () => {
      await router.navigate(-1);
      await settle();
    });
    expect(address(router)).toBe('/tactics');
    await act(async () => {
      await router.navigate(-1);
      await settle();
    });
    expect(address(router)).toBe('/terms');

    // A press (no key before it) pushes.
    await act(async () => {
      await router.navigate(1);
      await settle();
    });
    fireEvent.click(sort('좋아요순'));
    await act(() => settle());
    fireEvent.click(sort('최신 공개순'));
    await act(() => settle());
    await act(async () => {
      await router.navigate(-1);
      await settle();
    });
    expect(address(router)).toBe('/tactics?sort=likes');
  });
});

describe('the panel while its base data loads (direction.md 5.9 "While waiting", 2026-12-12)', () => {
  const off = (element: HTMLElement) => element.getAttribute('aria-disabled') === 'true';

  it('draws the panel at once, the boss and student pickers off and the rest live', async () => {
    const held = heldAnswer();
    await open('/tactics', notLoggedIn, { 'GET /api/v1/students': held.answer });

    const panel = within(main()).getByRole('region', { name: '택틱 조건' });
    const status = within(main()).getByText('조건을 불러오는 중입니다.');
    expect(status.getAttribute('role')).toBe('status');
    expect(status.className).toBe('visually-hidden');

    fireEvent.click(within(panel).getByRole('button', { name: /^상세 조건/ }));
    const pickers = () => [
      within(panel).getByRole('combobox', { name: '보스' }),
      within(panel).getByRole('button', { name: '포함 학생 선택' }),
      within(panel).getByRole('button', { name: '제외 학생 선택' }),
      within(panel).getByRole('button', { name: '조력자 선택' }),
    ];
    expect(pickers().map(off)).toEqual([true, true, true, true]);
    // A press on an off picker opens nothing.
    fireEvent.click(pickers()[0]);
    expect(pickers()[0].getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(pickers()[1]);
    expect(screen.queryByRole('dialog')).toBeNull();

    const live = [
      ...within(within(panel).getByRole('group', { name: '콘텐츠' })).getAllByRole('button'),
      ...within(within(panel).getByRole('group', { name: '지형' })).getAllByRole('button'),
      ...within(within(panel).getByRole('group', { name: '방어 타입' })).getAllByRole('button'),
      within(panel).getByRole('combobox', { name: '난이도' }),
      ...within(panel).getAllByRole('radio'),
      within(panel).getByRole('combobox', { name: '파티 수 최소' }),
      within(panel).getByRole('combobox', { name: '파티 수 최대' }),
    ];
    for (const each of live) {
      expect(off(each)).toBe(false);
      expect((each as HTMLButtonElement).disabled ?? false).toBe(false);
    }

    await act(async () => {
      held.release(Response.json({ students: [] }));
      await settle();
    });
    expect(pickers().map(off)).toEqual([false, false, false, false]);
    expect(within(main()).queryByText('조건을 불러오는 중입니다.')).toBeNull();
  });

  it('does not call a boss in the address 전체 while the bosses load', async () => {
    const held = heldAnswer();
    await open('/tactics?boss=binah', notLoggedIn, { 'GET /api/v1/students': held.answer });
    const panel = within(main()).getByRole('region', { name: '택틱 조건' });
    fireEvent.click(within(panel).getByRole('button', { name: /^상세 조건/ }));
    const boss = within(panel).getByRole('combobox', { name: '보스' });
    expect(boss.textContent).not.toContain('전체');
    expect(boss.textContent).toContain('불러오는 중');
  });

  it('names a boss in the address 전체 again once the lists failed, beside the alert', async () => {
    await open('/tactics?boss=binah', notLoggedIn, {
      'GET /api/v1/students': () => new Response(null, { status: 500 }),
    });
    // The failure line, as the panel words it (errorMessage, 5.9).
    expect((await within(main()).findAllByRole('alert')).length).toBeGreaterThan(0);
    const panel = within(main()).getByRole('region', { name: '택틱 조건' });
    fireEvent.click(within(panel).getByRole('button', { name: /^상세 조건/ }));
    const boss = within(panel).getByRole('combobox', { name: '보스' });
    expect(boss.textContent).toContain('전체');
    expect(boss.textContent).not.toContain('불러오는 중');
    expect(off(boss)).toBe(true);
  });
});

describe('load errors on the list (rules.md §12)', () => {
  /** An answer that fails first and then gives [then]. */
  const failOnce = (then: () => Response) => {
    let calls = 0;
    return () => (calls++ === 0 ? new Response(null, { status: 500 }) : then());
  };

  it('asks the list again with 다시 불러오기 under the alert', async () => {
    const { server } = await open('/tactics', notLoggedIn, {
      [PUBLIC]: failOnce(() => Response.json(listPage([listItem()]))),
    });
    const failed = within(main()).getByRole('alert');
    expect(failed.closest('.list-failed')).not.toBeNull();
    await act(async () => {
      fireEvent.click(within(main()).getByRole('button', { name: '다시 불러오기' }));
      await settle();
    });
    expect(lists(server.requests())).toHaveLength(2);
    expect(within(main()).queryByRole('alert')).toBeNull();
    expect(main().querySelector('.list-count')?.textContent).toBe('1개');
  });

  it('asks the conditions again with 다시 불러오기 under their alert', async () => {
    const { server } = await open('/tactics', notLoggedIn, {
      'GET /api/v1/students': failOnce(() => Response.json({ students: [] })),
    });
    expect(within(main()).getByRole('alert').textContent).toContain('불러오지 못했습니다');
    await act(async () => {
      fireEvent.click(within(main()).getByRole('button', { name: '다시 불러오기' }));
      await settle();
    });
    expect(server.requests().filter((each) => each === 'GET /api/v1/students')).toHaveLength(2);
    expect(within(main()).queryByRole('alert')).toBeNull();
  });

  it('shows one 다시 불러오기 when both loads failed, and it asks both again', async () => {
    const { server } = await open('/tactics', notLoggedIn, {
      'GET /api/v1/students': failOnce(() => Response.json({ students: [] })),
      [PUBLIC]: failOnce(() => Response.json(listPage([listItem()]))),
    });
    expect(within(main()).getAllByRole('button', { name: '다시 불러오기' })).toHaveLength(1);
    await act(async () => {
      fireEvent.click(within(main()).getByRole('button', { name: '다시 불러오기' }));
      await settle();
    });
    expect(lists(server.requests())).toHaveLength(2);
    expect(server.requests().filter((each) => each === 'GET /api/v1/students')).toHaveLength(2);
    expect(within(main()).queryByRole('alert')).toBeNull();
  });

  it('announces both failures when both loads failed, with one button', async () => {
    await open('/tactics', notLoggedIn, {
      'GET /api/v1/students': () => new Response(null, { status: 500 }),
      [PUBLIC]: () => new Response(null, { status: 500 }),
    });
    const texts = within(main())
      .getAllByRole('alert')
      .map((each) => each.textContent);
    expect(texts.some((text) => text?.includes('조건 목록을 불러오지 못했습니다'))).toBe(true);
    expect(texts.some((text) => text?.includes('택틱 목록을 불러오지 못했습니다'))).toBe(true);
    expect(texts).toHaveLength(2);
    expect(within(main()).getAllByRole('button', { name: '다시 불러오기' })).toHaveLength(1);
  });

  it('moves the focus to the heading when 다시 불러오기 is pressed', async () => {
    await open('/tactics', notLoggedIn, {
      [PUBLIC]: failOnce(() => Response.json(listPage([listItem()]))),
    });
    const again = within(main()).getByRole('button', { name: '다시 불러오기' });
    again.focus();
    await act(async () => {
      fireEvent.click(again);
      await settle();
    });
    expect(document.activeElement).toBe(within(main()).getByRole('heading', { level: 1 }));
  });
});
