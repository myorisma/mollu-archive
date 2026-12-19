import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from './App';
import { member, notLoggedIn, openAt, problem, settle, signupStatus } from './testing/fakeServer';
import { listPage } from './testing/listFixtures';
import { tacticResponse } from './testing/tacticFixtures';

type Answer = () => Response | Error;

const baseAnswers: Record<string, Answer> = {
  // The account place on every screen asks who is looking: a visitor here.
  '/api/v1/me': notLoggedIn,
  '/api/v1/signup': () => Response.json(signupStatus()),
  // The list's tactics and base data.
  '/api/v1/tactics': () => Response.json(listPage([])),
  '/api/v1/bosses': () => Response.json({ bosses: [] }),
  '/api/v1/students': () => Response.json({ students: [] }),
  '/api/v1/seasons': () => Response.json({ seasons: [] }),
};

/** Answers each address with a fresh Response, since a body can be read only once. */
function stubFetch(answers: Record<string, Answer>) {
  const all = { ...baseAnswers, ...answers };
  const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
    const answer = all[String(input)];
    if (!answer) throw new Error(`Unexpected fetch: ${String(input)}`);
    const result = answer();
    if (result instanceof Error) throw result;
    return result;
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  openAt('/');
});

describe('App', () => {
  it('shows the title and the unofficial fan site notice', () => {
    stubFetch({});
    render(<App />);

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('몰루 아카이브');
    // In the footer, and on the home as its guide (direction.md 5.7); never in the header.
    expect(within(screen.getByRole('banner')).queryByText(/비공식 팬 사이트/)).toBeNull();
    expect(within(screen.getByRole('contentinfo')).getAllByText(/비공식 팬 사이트/)).toHaveLength(
      1,
    );
    expect(within(screen.getByRole('main')).getAllByText(/비공식 팬 사이트/)).toHaveLength(1);
  });

  it('shows the logo as the home link, named by its label (direction.md 5.1)', () => {
    stubFetch({});
    render(<App />);

    const home = within(screen.getByRole('banner')).getByRole('link', { name: '몰루 아카이브' });
    expect(home.getAttribute('href')).toBe('/');
    expect(home.textContent).toBe('');
    // The paper logo for light and the night one for dark; styles.css shows one of them.
    const images = [...home.querySelectorAll('img')];
    expect(images.map((image) => image.getAttribute('alt'))).toEqual(['', '']);
    expect(images.map((image) => image.className)).toEqual([
      'site-logo site-logo-paper',
      'site-logo site-logo-night',
    ]);
    expect(images[0].getAttribute('src')).toMatch(/mollu-archive-r4b-small-paper.*\.svg$/);
    expect(images[1].getAttribute('src')).toMatch(/mollu-archive-r4b-small-night.*\.svg$/);
  });

  it('names SchaleDB as the source of the base data and the student icons on the references page', () => {
    openAt('/references');
    stubFetch({});
    render(<App />);

    const source = screen.getByRole('link', { name: 'SchaleDB' });
    expect(source.getAttribute('href')).toBe('https://schaledb.com/');
    expect(source.closest('li')?.textContent).toBe(
      '학생·보스·시즌·일정 정보와 학생 아이콘·상반신 이미지, 지형·타입 아이콘: SchaleDB',
    );
    // On the references page, no longer in the footer.
    expect(screen.getByRole('main').contains(source)).toBe(true);
    expect(
      within(screen.getByRole('contentinfo')).queryByRole('link', { name: 'SchaleDB' }),
    ).toBeNull();
  });

  it('opens the home with the notice and the fixed panels when nothing is open: no guide, no write button, no tactics (5.7, 62.7)', async () => {
    const fetchMock = stubFetch({
      '/api/v1/me': () => Response.json(member()),
      '/api/v1/forecast': () =>
        Response.json({ items: [], hiddenKinds: [], lastImportAt: null, collectingSince: null }),
      '/api/v1/home': () =>
        Response.json({
          birthdays: [],
          updateNotes: [],
          mainStory: { kr: null, jp: null },
          tacticalChallengeNext: null,
        }),
    });
    render(<App />);
    await within(sidebar()).findByRole('button', { name: '로그아웃' });
    await waitFor(() =>
      expect(fetchMock.mock.calls.map(([input]) => String(input))).toContain('/api/v1/forecast'),
    );

    const main = screen.getByRole('main');
    await within(main).findByRole('region', { name: '전투 콘텐츠' });
    expect(main.querySelector('p')?.textContent).toBe(
      '몰루 아카이브는 <블루 아카이브>의 비공식 팬 사이트입니다. 넥슨 및 넥슨게임즈와 관련이 없고 상업적으로 운영하지 않습니다.',
    );
    // The slots keep their place as "일정 없음"; the only links are the official ones (new tabs)
    // and the 몰루 아카이브 소식 panel's, to /news.
    expect(within(main).getAllByText('일정 없음')).toHaveLength(6);
    expect(
      within(main)
        .getAllByRole('link')
        .every(
          (link) =>
            link.getAttribute('target') === '_blank' ||
            link.getAttribute('href')?.startsWith('/news'),
        ),
    ).toBe(true);
    expect(within(main).queryByRole('link', { name: '작성' })).toBeNull();
    // No tactics and no bosses asked for: only the frame's own requests (the account, the icons).
    const asked = fetchMock.mock.calls.map(([input]) => String(input));
    expect(asked.filter((address) => /tactics|bosses/.test(address))).toEqual([]);
  });
});

describe('the tactic list', () => {
  it('gives a member "작성", the one way into writing', async () => {
    openAt('/tactics');
    stubFetch({ '/api/v1/me': () => Response.json(member()) });
    render(<App />);

    const write = await within(screen.getByRole('main')).findByRole('link', { name: '작성' });
    expect(write.getAttribute('href')).toBe('/tactics/new');
    // The small blue ig-ok, every primary's look (direction.md 5.2).
    expect(write.className).toBe('ig-ok is-small');
  });

  it('gives a visitor no "작성"', async () => {
    openAt('/tactics');
    stubFetch({});
    render(<App />);
    await within(sidebar()).findByRole('button', { name: '로그인' });

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('택틱 목록');
    expect(within(screen.getByRole('main')).queryByRole('link', { name: '작성' })).toBeNull();
  });
});

/** The sidebar, whose foot holds the account place (direction.md 31.1). */
const sidebar = () => document.querySelector('.frame-side') as HTMLElement;

describe('the 총력전·대결전 screen', () => {
  it('is a placeholder with its title and one line, for anyone', async () => {
    openAt('/raids');
    stubFetch({});
    render(<App />);
    await within(sidebar()).findByRole('button', { name: '로그인' });

    const main = screen.getByRole('main');
    expect(within(main).getByRole('heading', { level: 1 }).textContent).toBe('시즌·보스 정보');
    expect([...main.querySelectorAll('p')].map((line) => line.textContent)).toEqual([
      '시즌 정보와 보스 스펙, 스킬을 볼 수 있는 화면을 준비하고 있습니다.',
    ]);
    expect(document.title).toBe('시즌·보스 정보 · 몰루 아카이브');
    // Opened by its address: the focus stays where the browser put it.
    expect(document.activeElement).toBe(document.body);
  });

  it('takes the focus to its heading on a move inside the app, as the list screens do', async () => {
    stubFetch({});
    const router = createMemoryRouter(routes, { initialEntries: ['/'] });
    render(<App router={router} />);
    await within(sidebar()).findByRole('button', { name: '로그인' });

    await act(() => router.navigate('/raids'));
    const heading = screen.getByRole('heading', { level: 1, name: '시즌·보스 정보' });
    expect(heading.tabIndex).toBe(-1);
    expect(document.activeElement).toBe(heading);
    // Back and forward leave the focus alone.
    (document.activeElement as HTMLElement).blur();
    await act(() => router.navigate(-1));
    await act(() => router.navigate(1));
    expect(document.activeElement).toBe(document.body);
  });
});

describe('the menu items', () => {
  /** A press on the sidebar's item, as a person makes it: the router's link takes it. */
  async function press(name: string) {
    const link = within(sidebar()).getByRole('link', { name });
    await act(async () => {
      fireEvent.click(link);
    });
  }

  it("move inside the app and take the focus to the new screen's h1", async () => {
    stubFetch({});
    const router = createMemoryRouter(routes, { initialEntries: ['/'] });
    render(<App router={router} />);
    await within(sidebar()).findByRole('button', { name: '로그인' });
    const main = screen.getByRole('main');

    // One 준비 중 page after another: the router keeps the component, the focus still moves.
    for (const [name, path] of [
      ['학생부', '/students'],
      ['쿠폰', '/coupons'],
      ['택틱', '/tactics'],
      ['홈', '/'],
    ] as const) {
      await press(name);
      expect(router.state.location.pathname).toBe(path);
      expect(router.state.historyAction).toBe('PUSH');
      const heading = await within(main).findByRole('heading', { level: 1 });
      expect(document.activeElement, name).toBe(heading);
      expect(heading.tabIndex).toBe(-1);
    }

    // Back leaves the focus alone.
    (document.activeElement as HTMLElement).blur();
    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe('/tactics');
    expect(document.activeElement).toBe(document.body);
  });

  it("take a member's focus to the h1 of 내 정보 and 내 택틱", async () => {
    stubFetch({
      '/api/v1/me': () => Response.json(member()),
      '/api/v1/me/passkeys': () => Response.json({ passkeys: [] }),
      '/api/v1/me/tactics?page=1': () => Response.json({ items: [], page: 1, totalPages: 0 }),
    });
    const router = createMemoryRouter(routes, { initialEntries: ['/'] });
    render(<App router={router} />);
    await within(sidebar()).findByRole('button', { name: '로그아웃' });
    const main = screen.getByRole('main');

    for (const [name, path] of [
      ['내 정보', '/me'],
      ['내 택틱', '/me/tactics'],
    ] as const) {
      await press(name);
      expect(router.state.location.pathname).toBe(path);
      expect(document.activeElement, name).toBe(
        within(main).getByRole('heading', { level: 1, name }),
      );
    }
  });
});

describe('the 준비 중 pages and the guards (spec 7)', () => {
  const MISSING = '없는 주소라 홈으로 왔어요';
  const LOGIN = '로그인하면 볼 수 있는 페이지예요';

  it.each([
    ['/students', '학생부'],
    ['/stories/main', '메인 스토리'],
    ['/stories/events', '이벤트 스토리'],
    ['/coupons', '쿠폰'],
  ])('opens %s as the 준비 중 page of %s, for anyone', async (path, label) => {
    openAt(path);
    stubFetch({});
    render(<App />);

    const main = screen.getByRole('main');
    expect((await within(main).findByRole('heading', { level: 1 })).textContent).toBe(label);
    expect([...main.querySelectorAll('p')].map((line) => line.textContent)).toEqual([
      '이 화면은 준비 중입니다.',
    ]);
    expect(document.title).toBe(`${label} · 몰루 아카이브`);
  });

  it("opens a member's 준비 중 page for a member, and sends a guest home with the login notice", async () => {
    openAt('/me/students');
    stubFetch({ '/api/v1/me': () => Response.json(member()) });
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: '내 학생' })).toBeTruthy();
    cleanup();

    openAt('/me/students');
    stubFetch({});
    render(<App />);
    const notice = await screen.findByText(LOGIN);
    expect(notice.getAttribute('role')).toBe('status');
    expect(window.location.pathname).toBe('/');
    // With 로그인 beside it, which opens the popup.
    const login = within(notice.parentElement as HTMLElement).getByRole('button', {
      name: '로그인',
    });
    fireEvent.click(login);
    expect(screen.getByRole('dialog', { name: '로그인' })).toBeTruthy();
  });

  it('opens an admin page for the admin alone; anyone else goes home as for an address not served', async () => {
    openAt('/admin/settings');
    stubFetch({ '/api/v1/me': () => Response.json(member({ role: 'admin' })) });
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: '설정' })).toBeTruthy();
    cleanup();

    for (const me of [() => Response.json(member()), notLoggedIn]) {
      openAt('/admin/settings');
      stubFetch({ '/api/v1/me': me });
      render(<App />);
      expect(await screen.findByText(MISSING)).toBeTruthy();
      expect(window.location.pathname).toBe('/');
      expect(screen.queryByRole('heading', { name: '설정' })).toBeNull();
      cleanup();
    }
  });

  it("waits for the account before it judges a member's page", () => {
    openAt('/me/students');
    stubFetch({ '/api/v1/me': () => new Promise<Response>(() => {}) as unknown as Response });
    render(<App />);

    expect(screen.getByText('불러오는 중입니다.').getAttribute('role')).toBe('status');
    expect(window.location.pathname).toBe('/me/students');
  });

  it('drops the home notice from the page when the viewer is a member', async () => {
    openAt('/');
    window.history.replaceState({ usr: { homeNotice: 'login' }, key: 'x', idx: 0 }, '', '/');
    stubFetch({ '/api/v1/me': () => Response.json(member()) });
    render(<App />);
    await within(sidebar()).findByRole('button', { name: '로그아웃' });

    expect(screen.queryByText(LOGIN)).toBeNull();
  });
});

describe('App by address', () => {
  const heading = () => screen.getByRole('heading', { level: 1 }).textContent;

  it.each([
    ['/', '몰루 아카이브'],
    ['/terms', '서비스 이용 약관'],
    ['/privacy', '개인정보 처리방침'],
    ['/references', '참고 자료'],
    ['/tactics', '택틱 목록'],
    ['/raids', '시즌·보스 정보'],
  ])('%s shows %s', (path, title) => {
    openAt(path);
    stubFetch({});
    render(<App />);

    expect(heading()).toBe(title);
  });

  it.each([
    // The old screens are gone: the login is a popup, the bookmarks a filter of the list (likes now).
    '/login',
    '/login?error',
    '/signup',
    '/bookmarks',
    '/References',
    '/Raids',
    '/tactics/abc/edit/more',
    '/login/oauth2',
    // The routes are case sensitive: without `caseSensitive` this would be the member screen.
    '/ME',
    // Without it this would be the read screen asking the server for the tactic "abc".
    '/Tactics/abc',
  ])('sends %s home with "없는 주소라 홈으로 왔어요"', async (path) => {
    openAt(path);
    stubFetch({});
    render(<App />);

    const notice = await screen.findByText('없는 주소라 홈으로 왔어요');
    expect(notice.getAttribute('role')).toBe('status');
    expect(heading()).toBe('몰루 아카이브');
    expect(window.location.pathname).toBe('/');
    // In place of the entry: back does not come here again.
    expect(window.history.length).toBe(1);
  });

  it.each(['/me', '/me/', '/me/tactics', '/tactics/new', '/tactics/abc/edit'])(
    'sends a guest from %s home with "로그인하면 볼 수 있는 페이지예요"',
    async (path) => {
      openAt(path);
      stubFetch({});
      render(<App />);

      expect(await screen.findByText('로그인하면 볼 수 있는 페이지예요')).toBeTruthy();
      expect(window.location.pathname).toBe('/');
    },
  );

  it('shows the home notice once: it leaves the history entry, so a refresh does not bring it back', async () => {
    openAt('/me');
    stubFetch({});
    render(<App />);
    expect(await screen.findByText('로그인하면 볼 수 있는 페이지예요')).toBeTruthy();
    await act(() => settle());

    // Still on screen, but no longer in the entry.
    expect(screen.getByText('로그인하면 볼 수 있는 페이지예요')).toBeTruthy();
    expect(JSON.stringify(window.history.state ?? null)).not.toContain('homeNotice');
    expect(window.history.length).toBe(1);

    // The refresh: the same entry, a new page.
    cleanup();
    render(<App />);
    await act(() => settle());
    expect(heading()).toBe('몰루 아카이브');
    expect(screen.queryByText('로그인하면 볼 수 있는 페이지예요')).toBeNull();
  });

  it('shows the read screen at /tactics/{id}, and the missing tactic for an id the server does not know', async () => {
    openAt('/tactics/e2eReadExample00000001');
    stubFetch({
      '/api/v1/tactics/e2eReadExample00000001': () => Response.json(tacticResponse()),
    });
    render(<App />);
    expect((await screen.findByRole('heading', { level: 1, name: '시험 택틱' })).textContent).toBe(
      '시험 택틱',
    );
    expect(screen.getByRole('tablist', { name: '파티' })).toBeTruthy();
    cleanup();

    openAt('/tactics/abc');
    stubFetch({ '/api/v1/tactics/abc': () => problem(404, 'tacticNotFound') });
    render(<App />);
    // In place, at its own address (spec 7).
    expect(
      await screen.findByRole('heading', { level: 1, name: '없거나 볼 수 없는 택틱입니다' }),
    ).toBeTruthy();
    expect(window.location.pathname).toBe('/tactics/abc');
  });

  it('puts the account place in the menu and the notice with the legal links below, everywhere', async () => {
    for (const path of ['/', '/terms', '/tactics/abc']) {
      openAt(path);
      stubFetch({
        '/api/v1/tactics/abc': () => problem(404, 'tacticNotFound'),
      });
      render(<App />);

      expect(await within(sidebar()).findByRole('button', { name: '로그인' })).toBeTruthy();
      expect(within(screen.getByRole('banner')).queryByText(/비공식 팬 사이트/)).toBeNull();
      const footer = screen.getByRole('contentinfo');
      expect(within(footer).getAllByText(/비공식 팬 사이트/)).toHaveLength(1);
      const legal = within(footer).getByRole('navigation', { name: '약관' });
      expect(
        within(legal).getByRole('link', { name: '서비스 이용 약관' }).getAttribute('href'),
      ).toBe('/terms');
      expect(
        within(legal).getByRole('link', { name: '개인정보처리방침' }).getAttribute('href'),
      ).toBe('/privacy');
      expect(within(legal).getByRole('link', { name: '참고 자료' }).getAttribute('href')).toBe(
        '/references',
      );
      cleanup();
    }
  });

  it('puts the notices in the footer, in this order, and links the references page after them', () => {
    openAt('/terms');
    stubFetch({});
    render(<App />);

    const footer = screen.getByRole('contentinfo');
    const lines = [...footer.querySelectorAll('p')].map((line) => line.textContent);
    expect(lines).toEqual([
      '몰루 아카이브',
      '몰루 아카이브는 <블루 아카이브>의 비공식 팬 사이트입니다. 넥슨 및 넥슨게임즈와 관련이 없고 상업적으로 운영하지 않습니다.',
      '게임 <블루 아카이브>의 게임 이미지와 콘텐츠에 대한 권리는 넥슨 및 넥슨게임즈에 있습니다.',
      '© 2026 Myorisma. All rights reserved.',
    ]);
    expect(footer.querySelector('a[href^="mailto:"]')).toBeNull();
    // The data source and the font license are on the references page, not here.
    expect(footer.textContent).not.toContain('SchaleDB');
    expect(footer.textContent).not.toContain('분류 글자 그림');
    const legal = within(footer).getByRole('navigation', { name: '약관' });
    expect([...legal.querySelectorAll('a')].map((link) => link.textContent)).toEqual([
      '서비스 이용 약관',
      '개인정보처리방침',
      '참고 자료',
    ]);
    expect(legal.textContent).toBe('서비스 이용 약관개인정보처리방침참고 자료');
  });

  it('opens the terms with the service and its rights holders (spec 7)', () => {
    openAt('/terms');
    stubFetch({});
    render(<App />);

    const intro = screen.getByRole('heading', { name: '서비스와 이 약관' }).nextElementSibling;
    expect(intro?.querySelector('li')?.textContent).toContain(
      '넥슨, 넥슨게임즈 등 <블루 아카이브>의 권리자와 관련이 없습니다.',
    );
  });

  it('parts the menu and the legal links by space, with no separator', async () => {
    openAt('/terms');
    stubFetch({ '/api/v1/me': () => Response.json(member()) });
    render(<App />);

    const header = screen.getByRole('banner');
    await within(sidebar()).findByRole('button', { name: '로그아웃' });
    const footer = screen.getByRole('contentinfo');
    for (const part of [header, footer]) {
      // A separator hidden from screen readers would be text with aria-hidden. The theme button's
      // moon is a picture, not a separator.
      expect(part.querySelectorAll('[aria-hidden="true"]:not(svg)')).toHaveLength(0);
      // " · " with its spaces: a middle dot inside a word is wording, not a separator.
      expect(part.textContent).not.toContain(' · ');
    }
  });

  // The router's path is tidied, so "/me/" marks the item of "/me".
  it('marks the sidebar item of /me/ as the current page', async () => {
    openAt('/me/');
    stubFetch({ '/api/v1/me': () => Response.json(member()) });
    render(<App />);

    await within(sidebar()).findByRole('button', { name: '로그아웃' });
    const marked = [...document.querySelectorAll('.frame-side [aria-current]')];
    expect(marked.map((link) => link.textContent)).toEqual(['내 정보']);
  });

  it('marks no item on a screen that has none', async () => {
    openAt('/terms');
    stubFetch({ '/api/v1/me': () => Response.json(member()) });
    render(<App />);

    await within(sidebar()).findByRole('button', { name: '로그아웃' });
    expect(document.querySelector('.frame-side')).not.toBeNull();
    expect(document.querySelectorAll('[aria-current]')).toHaveLength(0);
  });

  it('shows a member in the account place on any screen', async () => {
    openAt('/terms');
    stubFetch({ '/api/v1/me': () => Response.json(member()) });
    render(<App />);

    expect(await within(sidebar()).findByText('테스트선생 선생님')).toBeTruthy();
  });

  it('opens the login popup with the failure line for ?login=error, and takes the flag off the address', async () => {
    openAt('/tactics?login=error');
    stubFetch({});
    render(<App />);

    const dialog = await screen.findByRole('dialog', { name: '로그인' });
    expect(within(dialog).getByRole('alert').textContent).toBe(
      '로그인하지 못했어요. 다시 시도해 주세요.',
    );
    expect(window.location.pathname + window.location.search).toBe('/tactics');
  });

  it('shows the terms and privacy policy of edition 3, with no draft line', () => {
    for (const [path, h2, start] of [
      ['/terms', '권리 침해 신고', '시행일: 2026년 12월 20일'],
      ['/privacy', '국외 이전', '시행일: 2026년 12월 20일'],
    ]) {
      openAt(path);
      stubFetch({});
      render(<App />);

      const page = screen.getByRole('article');
      expect(page.querySelector('.draft')).toBeNull();
      expect(within(page).getByRole('heading', { level: 2, name: h2 })).toBeTruthy();
      expect(within(page).getByText('판: 3')).toBeTruthy();
      // The 시행일 line has the filled date (edition 3, the 제안/문의 release).
      expect(within(page).getByText(start)).toBeTruthy();
      // The contact is a mail link.
      const mail = within(page).getAllByRole('link', { name: 'molluarchive.app@gmail.com' })[0];
      expect(mail.getAttribute('href')).toBe('mailto:molluarchive.app@gmail.com');
      cleanup();
    }
  });

  it("draws the privacy policy's sub-headings, bold lead, nested list and table", () => {
    openAt('/privacy');
    stubFetch({});
    render(<App />);
    const page = screen.getByRole('article');
    expect(within(page).getByRole('heading', { level: 3, name: '회원 정보' })).toBeTruthy();
    expect(page.querySelector('strong')?.textContent).toBe('SESSION');
    expect(
      within(page)
        .getByText(/그림 지우기: 그림이 붙은 택틱의 공개 번호와 제목/)
        .closest('ul')?.parentElement?.tagName,
    ).toBe('LI');
    const table = within(page).getByRole('table');
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['맡는 곳', '맡기는 일', '처리 위치']);
    expect(within(table).getAllByRole('row')).toHaveLength(3);
  });

  it('ends the privacy policy with its earlier editions, each kept at /privacy/{n} (spec 7)', () => {
    openAt('/privacy');
    stubFetch({});
    render(<App />);
    const page = screen.getByRole('article');
    const headings = within(page).getAllByRole('heading', { level: 2 });
    expect(headings.at(-1)?.textContent).toBe('이전 판');
    const list = headings.at(-1)?.nextElementSibling as HTMLElement;
    expect(list.tagName).toBe('UL');
    const [second, item] = list.querySelectorAll<HTMLElement>(':scope > li');
    expect(second.firstChild?.textContent).toBe('판 2 (2026년 12월 18일~2026년 12월 19일)');
    expect(within(second).getByRole('link', { name: '판 2 보기' }).getAttribute('href')).toBe(
      '/privacy/2',
    );
    expect(item.firstChild?.textContent).toBe('판 1 (2026년 12월 1일~2026년 12월 17일)');
    expect(item.textContent).toContain(
      '가입을 열기 전의 임시본이었습니다. 판 2에서 전체를 새로 썼습니다.',
    );
    expect(within(item).getByRole('link', { name: '판 1 보기' }).getAttribute('href')).toBe(
      '/privacy/1',
    );
    cleanup();

    // The kept text, word for word, under a note that points to the current edition.
    openAt('/privacy/1');
    stubFetch({});
    render(<App />);
    expect(document.title).toBe('개인정보처리방침(판 1) · 몰루 아카이브');
    const kept = screen.getByRole('article');
    expect(within(kept).getByRole('heading', { level: 1 }).textContent).toBe('개인정보처리방침');
    expect(within(kept).getByText('임시본(버전 1). 공개 전에 바뀝니다.')).toBeTruthy();
    expect(
      within(kept).getByRole('heading', { level: 2, name: '수집·저장하는 항목' }),
    ).toBeTruthy();
    expect(within(kept).getByRole('link', { name: '개인정보 처리방침' }).getAttribute('href')).toBe(
      '/privacy',
    );
    cleanup();

    // Edition 2 the same way, drawn from its kept file.
    openAt('/privacy/2');
    stubFetch({});
    render(<App />);
    expect(document.title).toBe('개인정보 처리방침(판 2) · 몰루 아카이브');
    const kept2 = screen.getByRole('article');
    expect(within(kept2).getByText('판: 2')).toBeTruthy();
    expect(within(kept2).getByText('시행일: 2026년 12월 18일')).toBeTruthy();
  });

  it('titles the terms and the privacy policy tab after their h1', () => {
    for (const [path, title] of [
      ['/terms', '서비스 이용 약관'],
      ['/privacy', '개인정보 처리방침'],
    ]) {
      openAt(path);
      stubFetch({});
      render(<App />);

      expect(document.title).toBe(`${title} · 몰루 아카이브`);
      cleanup();
    }
  });

  it('lists the data source and the font license on the references page, and nothing more', () => {
    openAt('/references');
    stubFetch({});
    render(<App />);

    const page = screen.getByRole('article');
    // The license text carries the credit of GyeonggiTitle's rights holder, Gyeonggi Province, as
    // the KOGL type 1 mark on the official page asks, and the OFL 1.1 text for Pretendard.
    expect(within(page).getByRole('link', { name: '폰트 라이선스' }).getAttribute('href')).toBe(
      '/licenses/fonts.txt',
    );
    expect(within(page).getByRole('link', { name: 'SchaleDB' }).getAttribute('href')).toBe(
      'https://schaledb.com/',
    );
    expect(within(page).getAllByRole('listitem')).toHaveLength(2);
    // The unofficial notice stays in the footer, the one place it is in.
    expect(page.textContent).not.toContain('비공식 팬 사이트');
    expect(page.textContent).not.toContain('분류 글자 그림');
    expect(page.textContent).not.toContain('보스 배너');
  });

  it('names both cookies and the backups in the privacy policy', () => {
    openAt('/privacy');
    stubFetch({});
    render(<App />);

    const policy = screen.getByRole('article');
    expect(within(policy).getByText('SESSION')).toBeTruthy();
    expect(within(policy).getByText('XSRF-TOKEN')).toBeTruthy();
    expect(policy.textContent).toContain('로그인 세션은 백업에 넣지 않습니다.');
    expect(policy.textContent).toContain('스냅샷에는 DB(세션 포함)');
    expect(policy.textContent).toContain('회원의 이메일, 실명, 전화번호는 받지 않습니다.');
  });
});
