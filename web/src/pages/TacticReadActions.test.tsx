import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { TacticResponse } from '../api';
import { FORK_TEXT } from '../components/tactic/ReadActions';
import {
  clearCsrfCookie,
  fakeServer,
  heldAnswer,
  isOff,
  member,
  notLoggedIn,
  problem,
  setCsrfCookie,
  settle,
} from '../testing/fakeServer';
import { tacticResponse } from '../testing/tacticFixtures';

// The read screen's step 11 parts (direction.md 5.10, 5.10c; plan step 11, sections 6 and 7): the
// like on the head's strip, the button row, the original of a fork, the reference video's player
// and the popup window.

const ID = 'e2eReadExample00000001';
const TACTIC = `GET /api/v1/tactics/${ID}`;
const LIKE = `/api/v1/tactics/${ID}/like`;
const FORK = `POST /api/v1/tactics/${ID}/fork`;
const VIDEO = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m5s';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  clearCsrfCookie();
});

function openAt(path = `/tactics/${ID}`) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App router={router} />);
  return router;
}

type Routes = Parameters<typeof fakeServer>[0];

/** The read screen for a member (or [me] for another viewer) with [changes] to the tactic. */
async function openRead(
  changes: Partial<TacticResponse> = {},
  routesToo: Routes = {},
  me: () => Response = () => Response.json(member()),
) {
  setCsrfCookie('token-1');
  const server = fakeServer({
    'GET /api/v1/me': me,
    [TACTIC]: () => Response.json(tacticResponse(changes)),
    ...routesToo,
  });
  const router = openAt();
  await screen.findByRole('heading', { level: 1 });
  await act(() => settle());
  return { server, router };
}

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const likeButton = () => screen.getByRole('button', { name: /^좋아요, / });

describe('the read screen’s button row', () => {
  it('has a quiet fork and the popup, and the like on the head band, for a member', async () => {
    await openRead({ likeCount: 128, liked: true });

    const row = document.querySelector('.read-actions-row') as HTMLElement;
    expect(
      within(row)
        .getAllByRole('button')
        .map((each) => each.getAttribute('aria-label') ?? each.textContent),
    ).toEqual(['복제해서 쓰기', '팝업 창으로 보기 (새 창에서 열림)', '신고']);
    // The fork is a compact white plate with its copy picture (direction.md 5.10c).
    expect(button('복제해서 쓰기').className).toBe('ig-sub is-compact');
    expect(button('복제해서 쓰기').querySelector('svg.tool-icon rect')).toBeTruthy();
    expect(row.classList.contains('read-utilities')).toBe(true);
    expect(button(/^팝업 창으로 보기/).className).toBe('ig-sub is-compact read-popup');
    // Bookmarks were merged into likes (5.10, 2026-12-05).
    expect(screen.queryByRole('button', { name: /북마크/ })).toBeNull();
    // The like is on the band (5.10c), not in the row.
    expect(likeButton().closest('header.read-band')).toBeTruthy();
    expect(likeButton().getAttribute('aria-pressed')).toBe('true');
    // After the byline, before the party tabs.
    const actions = document.querySelector('.read-actions') as HTMLElement;
    const byline = document.querySelector('.read-byline') as HTMLElement;
    const tabs = screen.getByRole('tablist', { name: '파티' });
    expect(byline.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(actions.compareDocumentPosition(tabs) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The label and the rule of the author's old second line are gone (5.10c).
    expect(screen.queryByText('내가 쓴 택틱')).toBeNull();
    expect(screen.queryByRole('link', { name: '편집' })).toBeNull();
  });

  const HEART = '/images/ui/sprite/heart-0123456789ab.png';
  const heartIcons = () =>
    Response.json({
      terrain: { street: null, outdoor: null, indoor: null },
      type: { attack: null, defense: null },
      role: { striker: null, special: null },
      spec: { star: null, weaponStar: null },
      startSkill: { button: null, frameHand: null, frameNext: null },
      tacticRole: { dealer: null, tanker: null, healer: null, supporter: null, vehicle: null },
      card: { roleTab: null, assist: null, digits: null, ground: null },
      common: { undo: null, heart: HEART },
      block: { manualControl: null },
      button: { subPattern: null, okPattern: null, finalPattern: null, dangerPattern: null },
    });

  it('draws the game heart when the like is on (5.10)', async () => {
    await openRead({ likeCount: 3, liked: true }, { 'GET /api/v1/icons': heartIcons });

    const on = likeButton().querySelector<HTMLElement>('.like-heart');
    expect(on?.style.backgroundImage).toBe(`url("${HEART}")`);
    expect(on?.getAttribute('aria-hidden')).toBe('true');
    expect(likeButton().querySelector('svg')).toBeNull();
    expect(likeButton().getAttribute('aria-label')).toBe('좋아요, 3 개');
  });

  it('drops the count to the heart’s middle with .num, the word 좋아요 not (3.4)', async () => {
    await openRead({ likeCount: 3, liked: true }, { 'GET /api/v1/icons': heartIcons });
    expect(likeButton().querySelector('.react-count')?.className).toBe('react-count num');
    expect([...likeButton().querySelectorAll('.num')].map((each) => each.textContent)).toEqual([
      '3',
    ]);
  });

  it('keeps the drawn outline heart when the like is off, even with the game heart (5.10)', async () => {
    await openRead({ likeCount: 3, liked: false }, { 'GET /api/v1/icons': heartIcons });
    expect(likeButton().querySelector('.like-heart')).toBeNull();
    expect(likeButton().querySelector('svg.react-icon path')?.getAttribute('fill')).toBe('none');
  });

  it('likes at once, then takes the count of the answer', async () => {
    const held = heldAnswer();
    const { server } = await openRead({ likeCount: 4 }, { [`PUT ${LIKE}`]: held.answer });

    fireEvent.click(likeButton());
    expect(likeButton().getAttribute('aria-pressed')).toBe('true');
    expect(likeButton().getAttribute('aria-label')).toBe('좋아요, 5 개');
    // A press while the answer is out is let go.
    fireEvent.click(likeButton());
    await act(() => settle());
    expect(server.requests().filter((each) => each.endsWith('/like'))).toEqual([`PUT ${LIKE}`]);
    expect(server.sent.at(-1)?.headers.get('X-XSRF-TOKEN')).toBe('token-1');

    await act(async () => {
      held.release(Response.json({ liked: true, likeCount: 9 }));
      await settle();
    });
    expect(likeButton().getAttribute('aria-label')).toBe('좋아요, 9 개');
    // The word is in the name only; the button shows the count (5.10c).
    expect(likeButton().textContent).toBe('9');
  });

  it('takes a like back with DELETE', async () => {
    const { server } = await openRead(
      { likeCount: 3, liked: true },
      { [`DELETE ${LIKE}`]: () => Response.json({ liked: false, likeCount: 2 }) },
    );

    fireEvent.click(likeButton());
    await act(() => settle());
    expect(server.requests()).toContain(`DELETE ${LIKE}`);
    expect(likeButton().getAttribute('aria-pressed')).toBe('false');
    expect(likeButton().getAttribute('aria-label')).toBe('좋아요, 2 개');
  });

  it('goes back and says why when the like fails, until the next press', async () => {
    let presses = 0;
    await openRead(
      { likeCount: 4 },
      {
        [`PUT ${LIKE}`]: () =>
          ++presses === 1
            ? problem(404, 'tacticNotFound')
            : Response.json({ liked: true, likeCount: 5 }),
      },
    );

    fireEvent.click(likeButton());
    expect((await screen.findByRole('alert')).textContent).toBe(
      '이 택틱을 더 볼 수 없습니다. 화면을 새로 고쳐 주세요.',
    );
    expect(likeButton().getAttribute('aria-pressed')).toBe('false');
    expect(likeButton().getAttribute('aria-label')).toBe('좋아요, 4 개');

    fireEvent.click(likeButton());
    expect(screen.queryByRole('alert')).toBeNull();
    await act(() => settle());
    expect(likeButton().getAttribute('aria-pressed')).toBe('true');
  });

  it.each([
    [
      () => problem(403, 'csrf'),
      '요청을 확인하지 못했습니다. 화면을 새로 고친 뒤 다시 시도해 주세요.',
    ],
    [
      () => new Response('', { status: 502 }),
      '요청을 처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요. (HTTP 502)',
    ],
  ])('says a failed like in the common sentence (%#)', async (answer, text) => {
    await openRead({}, { [`PUT ${LIKE}`]: answer, 'GET /api/v1/signup': () => Response.json({}) });

    fireEvent.click(likeButton());
    expect(likeButton().getAttribute('aria-pressed')).toBe('true');
    expect((await screen.findByRole('alert')).textContent).toBe(text);
    expect(likeButton().getAttribute('aria-pressed')).toBe('false');
  });

  it('says a like that got no answer', async () => {
    // No route for the like: the fake fails it as a network error would.
    await openRead();

    fireEvent.click(likeButton());
    expect((await screen.findByRole('alert')).textContent).toBe(
      '서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
    );
    expect(likeButton().getAttribute('aria-pressed')).toBe('false');
  });

  it.each([
    ['좋아요', '로그인하면 좋아요를 누를 수 있습니다.'],
    ['복제해서 쓰기', '로그인하면 복제해서 쓸 수 있습니다.'],
  ])('opens the login popup for a visitor who presses %s', async (name, text) => {
    const { server } = await openRead({}, {}, notLoggedIn);
    const pressed = name === '좋아요' ? likeButton() : button(name);

    fireEvent.click(pressed);
    const dialog = screen.getByRole('dialog', { name: '로그인' });
    // The press's line over the ways to log in (5.10), the way back to this tactic in each.
    expect(within(dialog).getByText(text)).toBeTruthy();
    expect(
      within(dialog).getByRole('link', { name: 'Google 계정으로 계속하기' }).getAttribute('href'),
    ).toBe(`/oauth2/authorization/google?return=${encodeURIComponent(`/tactics/${ID}`)}`);
    await act(() => settle());
    // Nothing is sent for the press; the popup asks only whether Discord is offered.
    expect(server.requests().toSorted()).toEqual(
      [TACTIC, 'GET /api/v1/me', 'GET /api/v1/icons', 'GET /api/v1/signup'].toSorted(),
    );
    expect(likeButton().getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(within(dialog).getByRole('button', { name: '닫기' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(pressed);
  });

  it('opens the login window, not the line, when the session ended', async () => {
    await openRead({ likeCount: 1 }, { [`PUT ${LIKE}`]: notLoggedIn });

    fireEvent.click(likeButton());
    const dialog = await screen.findByRole('dialog', { name: '로그인' });
    expect(
      within(dialog).getByText('로그인이 만료되었습니다. 로그인하면 좋아요를 누를 수 있습니다.'),
    ).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(likeButton().getAttribute('aria-label')).toBe('좋아요, 1 개');
  });

  it('asks first, and sends nothing before the yes (direction.md 5.10)', async () => {
    const { server } = await openRead({}, { [FORK]: heldAnswer().answer });

    fireEvent.click(button('복제해서 쓰기'));
    const dialog = screen.getByRole('dialog', { name: '택틱을 복제할까요?' });
    expect([...dialog.querySelectorAll('.dialog-body p')].map((p) => p.textContent)).toEqual([
      '시험 택틱',
      FORK_TEXT,
    ]);
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: '취소' }));
    expect(within(dialog).getByRole('button', { name: '복제' }).className).toContain('ig-ok');
    await act(() => settle());
    expect(server.requests()).not.toContain(FORK);
    fireEvent.click(within(dialog).getByRole('button', { name: '취소' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('forks once for a double yes, holds the window while it runs, then opens the editor', async () => {
    const held = heldAnswer();
    const { server, router } = await openRead({}, { [FORK]: held.answer });

    fireEvent.click(button('복제해서 쓰기'));
    const dialog = screen.getByRole('dialog');
    const yes = within(dialog).getByRole('button', { name: '복제' });
    fireEvent.click(yes);
    fireEvent.click(yes);
    await act(() => settle());
    expect(server.requests().filter((each) => each === FORK)).toHaveLength(1);
    expect([yes.textContent, isOff(yes)]).toEqual(['복제하는 중', true]);
    // Esc, 취소 and the native close of a second Esc keep the window while it runs.
    fireEvent(dialog, new Event('cancel', { cancelable: true }));
    fireEvent.click(within(dialog).getByRole('button', { name: '취소' }));
    dialog.removeAttribute('open');
    fireEvent(dialog, new Event('close'));
    expect([dialog.isConnected, dialog.hasAttribute('open')]).toEqual([true, true]);
    // A press leaves the focus on the busy yes, also where a click focuses nothing (WebKit, here).
    expect(document.activeElement).toBe(yes);

    await act(async () => {
      held.release(Response.json({ publicId: 'NEW1', revision: 0 }, { status: 201 }));
      await settle();
    });
    expect(router.state.location.pathname).toBe('/tactics/NEW1/edit');
  });

  it('turns the fork on again and says why when it fails', async () => {
    const { server } = await openRead({}, { [FORK]: () => new Response('', { status: 500 }) });

    fireEvent.click(button('복제해서 쓰기'));
    const dialog = screen.getByRole('dialog');
    const yes = within(dialog).getByRole('button', { name: '복제' });
    fireEvent.click(yes);
    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).toBe(
      '요청을 처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요. (HTTP 500)',
    );
    expect(alert.className).toBe('error dialog-error');
    expect(alert.nextElementSibling?.className).toBe('dialog-actions');
    expect(isOff(yes)).toBe(false);
    // The next yes takes the line away and asks again.
    fireEvent.click(yes);
    expect(within(dialog).queryByRole('alert')).toBeNull();
    await act(() => settle());
    expect(server.requests().filter((each) => each === FORK)).toHaveLength(2);
  });

  it('turns the fork of a hidden tactic off, with the reason', async () => {
    const { server } = await openRead({ hidden: true, mine: true });

    const fork = button('복제해서 쓰기');
    expect(isOff(fork)).toBe(true);
    const note = document.getElementById(fork.getAttribute('aria-describedby') ?? '');
    expect(note?.textContent).toBe('숨긴 택틱은 복제할 수 없습니다.');
    fireEvent.click(fork);
    await act(() => settle());
    expect(server.requests()).not.toContain(FORK);
  });

  it('turns the fork off when the tactic was hidden after it opened', async () => {
    await openRead({}, { [FORK]: () => problem(403, 'tacticHidden') });

    fireEvent.click(button('복제해서 쓰기'));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '복제' }));
    const alert = await screen.findByRole('alert');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(alert.textContent).toBe('숨긴 택틱은 복제할 수 없습니다.');
    const fork = button('복제해서 쓰기');
    expect(isOff(fork)).toBe(true);
    expect(fork.getAttribute('aria-describedby')).toBe(alert.id);

    // The next press takes the line away; the note under the row keeps the reason.
    fireEvent.click(fork);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(document.getElementById(fork.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      '숨긴 택틱은 복제할 수 없습니다.',
    );
  });

  it('puts the author’s 편집, 공유 설정, the fork and the popup in the row', async () => {
    await openRead({ mine: true, visibility: 'private' });

    const row = document.querySelector('.read-actions-row') as HTMLElement;
    expect(
      [...row.querySelectorAll('a, button')].map((each) =>
        each.textContent?.replace(/\s*\(.*\)$/, ''),
      ),
    ).toEqual(['편집', '공유 설정', '복제해서 쓰기', '팝업 창으로 보기']);
    expect(button('복제해서 쓰기').className).toBe('ig-sub is-compact');
    expect(screen.queryByText('내가 쓴 택틱')).toBeNull();
    // 편집 is the row's first tool, before 공유 설정 (strip "s1", 2026-12-07).
    const edit = within(row).getByRole('link', { name: '편집' });
    expect(edit.getAttribute('href')).toBe(`/tactics/${ID}/edit`);
    expect(edit.className).toBe('ig-sub is-compact');
    expect(screen.queryByRole('link', { name: '고치기' })).toBeNull();
    const share = within(row).getByRole('button', { name: '공유 설정' });
    expect(share.getAttribute('aria-haspopup')).toBe('dialog');
  });

  it('draws no strip for the author with no score and no video: the like ends line 3', async () => {
    // The fixture has neither a score nor a video.
    await openRead({ mine: true });
    expect(document.querySelector('.read-strip')).toBeNull();
    expect(likeButton().closest('.read-band .ig-meta .read-like-end')).toBeTruthy();
  });

  it('shows 편집 to the author only', async () => {
    await openRead({ mine: false });
    expect(screen.getByRole('button', { name: '복제해서 쓰기' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: '편집' })).toBeNull();
    expect(document.querySelector('.read-actions-own')).toBeNull();
  });

  it('shows 편집 to no visitor', async () => {
    await openRead({ mine: false }, {}, notLoggedIn);
    expect(screen.getByRole('button', { name: '복제해서 쓰기' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: '편집' })).toBeNull();
  });

  it('shares from the read screen, and the private notice goes', async () => {
    await openRead(
      { mine: true, visibility: 'private' },
      {
        [`PATCH /api/v1/tactics/${ID}/visibility`]: () =>
          Response.json({ visibility: 'link', publishedAt: null }),
      },
    );
    expect(screen.getByText('비공개 택틱입니다. 나만 볼 수 있습니다.')).toBeTruthy();

    button('공유 설정').focus();
    fireEvent.click(button('공유 설정'));
    const dialog = screen.getByRole('dialog', { name: '공유 설정' });
    fireEvent.click(within(dialog).getByRole('radio', { name: /^링크 공유/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: '바꾸기' }));
    expect(await within(dialog).findByText('링크 공유로 바꿨습니다.')).toBeTruthy();
    expect(screen.queryByText('비공개 택틱입니다. 나만 볼 수 있습니다.')).toBeNull();
    expect(within(dialog).getByRole('textbox', { name: '링크' })).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: '닫기' }));
    expect(document.activeElement).toBe(button('공유 설정'));
  });
});

// direction.md 29.7: 「삭제」 at the very end of the read screen, author only, not in the popup
// (user 2026-12-28: "그냥 삭제 폰트만 남기고 누르면 안내창 띄우는 걸로").
describe('the tactic delete', () => {
  const DELETE = `DELETE /api/v1/tactics/${ID}`;
  const MY_TACTICS = {
    'GET /api/v1/me/tactics?page=1': () =>
      Response.json({ items: [], page: 1, totalPages: 0, totalCount: 0 }),
  };
  const removeButton = () => button('택틱 삭제');

  it('is the word 삭제 alone, last on the author’s read screen, after a rule', async () => {
    await openRead({ mine: true });
    const section = removeButton().parentElement as HTMLElement;
    expect(section.className).toBe('read-delete');
    // The word alone: no heading and no line; the dialog says what the delete does.
    expect(section.textContent).toBe('삭제');
    expect(screen.queryByRole('heading', { name: '택틱 삭제' })).toBeNull();
    expect(removeButton().className).toBe('text-action text-action-danger');
    expect(removeButton().textContent).toBe('삭제');
    // After the parties and the clear time: nothing of the tactic follows it.
    const view = document.querySelector('.tactic-view') as HTMLElement;
    expect(view.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(section.nextElementSibling).toBeNull();
  });

  it('is not there for anyone else', async () => {
    await openRead({ mine: false });
    expect(screen.queryByRole('button', { name: '택틱 삭제' })).toBeNull();
  });

  it('is not in the popup, and neither is 편집', async () => {
    fakeServer({
      'GET /api/v1/me': () => Response.json(member()),
      [TACTIC]: () => Response.json(tacticResponse({ mine: true, ...withVideoTactic() })),
    });
    openAt(`/tactics/${ID}/popup`);
    await screen.findByRole('heading', { level: 1 });
    await act(() => settle());
    expect(screen.queryByRole('button', { name: '택틱 삭제' })).toBeNull();
    expect(screen.queryByRole('link', { name: '편집' })).toBeNull();
    // No footer in the popup window (user request 2026-12-15).
    expect(screen.queryByRole('contentinfo')).toBeNull();
    expect(screen.queryByText(/비공식 팬 사이트/)).toBeNull();
  });

  it('asks with the tactic’s title, 취소 first, and sends nothing on 취소', async () => {
    const { server } = await openRead(
      { mine: true },
      { [DELETE]: () => new Response(null, { status: 204 }) },
    );
    removeButton().focus();
    fireEvent.click(removeButton());
    const dialog = screen.getByRole('dialog', { name: '택틱을 삭제할까요?' });
    expect(dialog.className).toBe('dialog delete-dialog');
    const title = within(dialog).getByText('시험 택틱');
    expect(title.className).toBe('delete-dialog-title');
    expect(dialog.textContent).toContain(
      '삭제하면 내 택틱에서 사라지고 링크로도 볼 수 없습니다. 되돌릴 수 없습니다.',
    );
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: '취소' }));

    fireEvent.click(within(dialog).getByRole('button', { name: '취소' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(server.requests()).not.toContain(DELETE);
    expect(document.activeElement).toBe(removeButton());
  });

  it('opens My tactics with the done toast in place of the read screen after the delete', async () => {
    setCsrfCookie('token-1');
    const server = fakeServer({
      'GET /api/v1/me': () => Response.json(member()),
      [TACTIC]: () => Response.json(tacticResponse({ mine: true })),
      [DELETE]: () => new Response(null, { status: 204 }),
      ...MY_TACTICS,
    });
    const router = createMemoryRouter(routes, {
      initialEntries: ['/terms', `/tactics/${ID}`],
      initialIndex: 1,
    });
    render(<App router={router} />);
    await screen.findByRole('heading', { level: 1 });
    await act(() => settle());

    fireEvent.click(removeButton());
    const dialog = screen.getByRole('dialog', { name: '택틱을 삭제할까요?' });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: '삭제' }));
      await settle();
    });

    expect(server.requests()).toContain(DELETE);
    expect(router.state.location.pathname).toBe('/me/tactics');
    // The result is a toast (rules.md §10, direction.md 65.4), not a panel that pushes the filter
    // down; the focus goes to the list's heading.
    const toast = await screen.findByText('택틱을 삭제했습니다.', { selector: '.toast-text' });
    expect(toast.closest('.toast')?.classList.contains('is-done')).toBe(true);
    expect(document.querySelector('.done')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: '내 택틱' }));
    // In place of the read screen: back goes to the screen before it.
    await act(async () => {
      await router.navigate(-1);
      await settle();
    });
    expect(router.state.location.pathname).toBe('/terms');
  });

  it('takes a 404 as deleted', async () => {
    const { router } = await openRead(
      { mine: true },
      { [DELETE]: () => problem(404, 'tacticNotFound'), ...MY_TACTICS },
    );
    fireEvent.click(removeButton());
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '삭제' }));
      await settle();
    });
    expect(router.state.location.pathname).toBe('/me/tactics');
    expect(
      await screen.findByText('택틱을 삭제했습니다.', { selector: '.toast-text' }),
    ).toBeTruthy();
  });

  it('opens the login popup when the session ended', async () => {
    const { router } = await openRead(
      { mine: true },
      { [DELETE]: () => problem(401, 'unauthenticated') },
    );
    fireEvent.click(removeButton());
    await act(async () => {
      fireEvent.click(
        within(screen.getByRole('dialog', { name: '택틱을 삭제할까요?' })).getByRole('button', {
          name: '삭제',
        }),
      );
      await settle();
    });
    expect(router.state.location.pathname).toBe(`/tactics/${ID}`);
    const login = await screen.findByRole('dialog', { name: '로그인' });
    expect(login.textContent).toContain('로그인하면 택틱을 삭제할 수 있습니다.');
  });

  it('sends no second DELETE after a 401: the next press opens the login popup again', async () => {
    const { server } = await openRead(
      { mine: true },
      { [DELETE]: () => problem(401, 'unauthenticated') },
    );
    fireEvent.click(removeButton());
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '삭제' }));
      await settle();
    });
    const login = await screen.findByRole('dialog', { name: '로그인' });
    fireEvent.click(within(login).getByRole('button', { name: '닫기' }));
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(removeButton());
    expect(screen.queryByRole('dialog', { name: '택틱을 삭제할까요?' })).toBeNull();
    const again = screen.getByRole('dialog', { name: '로그인' });
    expect(again.textContent).toContain(
      '로그인이 만료되었습니다. 로그인하면 택틱을 삭제할 수 있습니다.',
    );
    await act(() => settle());
    expect(server.requests().filter((each) => each === DELETE)).toHaveLength(1);
  });

  it('says it failed under the button for anything else', async () => {
    const { router } = await openRead(
      { mine: true },
      { [DELETE]: () => problem(500, 'internalError') },
    );
    fireEvent.click(removeButton());
    await act(async () => {
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '삭제' }));
      await settle();
    });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(router.state.location.pathname).toBe(`/tactics/${ID}`);
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe('택틱을 삭제하지 못했습니다.');
    expect(removeButton().parentElement?.contains(alert)).toBe(true);
    // The next press takes the line away.
    fireEvent.click(removeButton());
    expect(screen.queryByText('택틱을 삭제하지 못했습니다.')).toBeNull();
  });
});

describe('the original of a fork', () => {
  it('links to an original the viewer may read', async () => {
    await openRead({
      isFork: true,
      forkedFrom: { available: true, publicId: 'ORIG1', title: '원본 택틱' },
    });
    const line = document.querySelector('.read-fork') as HTMLElement;
    expect(line.textContent).toBe('복제한 택틱입니다. 원본: 원본 택틱');
    expect(within(line).getByRole('link', { name: '원본 택틱' }).getAttribute('href')).toBe(
      '/tactics/ORIG1',
    );
    // Under the byline.
    const byline = document.querySelector('.read-byline') as HTMLElement;
    expect(byline.nextElementSibling).toBe(line);
  });

  it('says that the original cannot be seen', async () => {
    await openRead({ isFork: true, forkedFrom: { available: false } });
    expect(document.querySelector('.read-fork')?.textContent).toBe(
      '복제한 택틱입니다. 원본은 볼 수 없습니다.',
    );
    expect(screen.queryByRole('link', { name: /원본/ })).toBeNull();
  });

  it('has no line for a tactic that is not a fork', async () => {
    await openRead();
    expect(document.querySelector('.read-fork')).toBeNull();
  });
});

describe('the reference video’s player', () => {
  const withVideo = (videoUrl: string | null) => ({
    tactic: { ...tacticResponse().tactic, videoUrl },
  });

  it('makes no player before the press, then plays under the band where the address said', async () => {
    await openRead(withVideo(VIDEO));

    expect(document.querySelector('iframe')).toBeNull();
    const play = button('참고 영상');
    expect(play.closest('.read-strip')).toBeTruthy();
    expect(play.getAttribute('aria-expanded')).toBe('false');
    expect(play.getAttribute('aria-controls')).toBeNull();
    play.focus();
    fireEvent.click(play);

    const frame = screen.getByTitle('참고 영상') as HTMLIFrameElement;
    expect(frame.tagName).toBe('IFRAME');
    expect(frame.getAttribute('src')).toBe(
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&start=65',
    );
    expect(frame.getAttribute('referrerpolicy')).toBe('strict-origin-when-cross-origin');
    expect(frame.getAttribute('allow')).toBe(
      'autoplay; encrypted-media; picture-in-picture; fullscreen',
    );
    expect(document.activeElement).toBe(frame);
    // The button stays, as a toggle that names the player.
    expect(play.getAttribute('aria-expanded')).toBe('true');
    const player = document.getElementById(play.getAttribute('aria-controls') ?? '');
    expect(player?.contains(frame)).toBe(true);
    // Under the band, before the byline.
    const slot = player?.parentElement as HTMLElement;
    expect(slot.previousElementSibling?.tagName).toBe('HEADER');
    expect(slot.nextElementSibling?.className).toBe('read-byline');
    // The bar: the address in a new tab, and the close.
    const bar = document.querySelector('.video-bar') as HTMLElement;
    expect(bar.textContent).toBe('YouTube에서 보기 (새 탭에서 열림)× 영상 닫기');
    const watch = within(bar).getByRole('link', { name: 'YouTube에서 보기 (새 탭에서 열림)' });
    expect(watch.firstElementChild?.matches('svg.external-icon[aria-hidden="true"]')).toBe(true);
    expect(watch.getAttribute('href')).toBe(VIDEO);
    expect(watch.getAttribute('target')).toBe('_blank');
    expect(watch.getAttribute('rel')).toBe('noopener noreferrer nofollow ugc');

    const focus = vi.spyOn(play, 'focus');
    fireEvent.click(button('영상 닫기'));
    expect(document.querySelector('iframe')).toBeNull();
    expect(play.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(play);
    // The way back does not scroll: a close from the mini player leaves the page where it is.
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  });

  it('closes the player at a second press of 참고 영상', async () => {
    await openRead(withVideo(VIDEO));
    fireEvent.click(button('참고 영상'));
    expect(document.querySelector('iframe')).toBeTruthy();
    fireEvent.click(button('참고 영상'));
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('links an address that is not YouTube’s, with no player', async () => {
    await openRead(withVideo('https://example.com/watch?v=dQw4w9WgXcQ'));
    expect(screen.queryByRole('button', { name: '참고 영상' })).toBeNull();
    const link = screen.getByRole('link', { name: '참고 영상 (새 탭에서 열림)' });
    expect(link.closest('.read-strip')).toBeTruthy();
    expect(link.getAttribute('rel')).toBe('noopener noreferrer nofollow ugc');
  });
});

describe('the popup window', () => {
  it('opens a narrow window, and brings it to the front at the next press', async () => {
    const opened = { closed: false, focus: vi.fn() };
    const open = vi.fn(() => opened);
    vi.stubGlobal('open', open);
    await openRead();

    fireEvent.click(button(/^팝업 창으로 보기/));
    fireEvent.click(button(/^팝업 창으로 보기/));
    expect(open).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledWith(
      `/tactics/${ID}/popup`,
      `tactic-${ID}`,
      'popup,width=520,height=800',
    );
    expect(opened.focus).toHaveBeenCalledTimes(2);
  });

  it('offers a new tab when the browser blocks it', async () => {
    vi.stubGlobal(
      'open',
      vi.fn(() => null),
    );
    await openRead();

    fireEvent.click(button(/^팝업 창으로 보기/));
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe('브라우저가 팝업 창을 막았습니다. 새 탭에서 팝업 창 열기');
    const link = within(alert).getByRole('link');
    expect(link.getAttribute('href')).toBe(`/tactics/${ID}/popup`);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.firstElementChild?.matches('svg.external-icon[aria-hidden="true"]')).toBe(true);
  });

  it('draws the tactic with no header, no account and no button row', async () => {
    const server = fakeServer({
      [TACTIC]: () =>
        Response.json(
          tacticResponse({
            isFork: true,
            forkedFrom: { available: false },
            ...withVideoTactic(),
          }),
        ),
    });
    openAt(`/tactics/${ID}/popup`);

    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe('시험 택틱');
    // The tactic, and the addresses of the UI icons (step 11d).
    expect(server.requests().toSorted()).toEqual([TACTIC, 'GET /api/v1/icons'].toSorted());
    expect(document.querySelector('.site-header')).toBeNull();
    expect(document.querySelector('.frame-side')).toBeNull();
    expect(document.querySelector('.read-actions')).toBeNull();
    expect(document.querySelector('.read-fork')).toBeNull();
    expect(screen.getAllByRole('img', { name: '몰루 아카이브' })).toHaveLength(2);
    expect(screen.queryByRole('link', { name: '몰루 아카이브' })).toBeNull();
    const back = screen.getByRole('link', { name: /^택틱 페이지에서 열기/ });
    expect(back.getAttribute('href')).toBe(`/tactics/${ID}`);
    expect(back.getAttribute('target')).toBe('_blank');
    expect(back.firstElementChild?.matches('svg.external-icon[aria-hidden="true"]')).toBe(true);
    // The player is the same there.
    expect(screen.getByRole('button', { name: '참고 영상' })).toBeTruthy();
    // The like is the card's text mark, not a button (5.10c "Popup").
    expect(screen.queryByRole('button', { name: /좋아요/ })).toBeNull();
    expect(document.querySelector('.read-strip .read-like-mark')?.textContent).toBe('좋아요 0');
    // A window with the tactic only: no footer (user request 2026-12-15).
    expect(screen.queryByRole('contentinfo')).toBeNull();
    expect(document.title).toBe('시험 택틱 · 몰루 아카이브');
  });

  it('says in the like mark that the viewer liked it', async () => {
    fakeServer({
      [TACTIC]: () =>
        Response.json(tacticResponse({ likeCount: 3, liked: true, ...withVideoTactic() })),
    });
    openAt(`/tactics/${ID}/popup`);

    await screen.findByRole('heading', { level: 1 });
    expect(document.querySelector('.read-strip .read-like-mark')?.textContent).toBe(
      '좋아요 3, 내가 누름',
    );
  });

  it('says when the tactic is not there', async () => {
    fakeServer({ [TACTIC]: () => problem(404, 'tacticNotFound') });
    openAt(`/tactics/${ID}/popup`);
    expect(
      await screen.findByRole('heading', { name: '없거나 볼 수 없는 택틱입니다' }),
    ).toBeTruthy();
  });
});

function withVideoTactic() {
  return { tactic: { ...tacticResponse().tactic, videoUrl: VIDEO } };
}
