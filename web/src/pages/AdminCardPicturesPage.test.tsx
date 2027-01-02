import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { FoundCardPicture } from '../api';
import {
  clearCsrfCookie,
  fakeServer,
  isOff,
  member,
  openAt,
  problem,
  type Sent,
  setCsrfCookie,
  settle,
} from '../testing/fakeServer';
import { doneToast, toastTexts } from '../testing/toasts';

// The page's live region repeats the visible lines: queries look at the visible ones.
configure({ defaultIgnore: 'script, style, .visually-hidden[aria-live]' });

// 그림 지우기 (design standard 54; spec 7 `/admin/card-pictures`, 8): find a card picture by its
// address, see only its thumbnail, the tactic's ID and the family's size, and remove it after one
// confirm.

const ADDRESS = 'https://assets.example/user/card-pictures/0123456789abcdef0123456789abcdef.webp';
const FOUND: FoundCardPicture = {
  pictureId: 'p_0123456789abcdef',
  thumbUrl: 'https://assets.example/user/card-pictures/thumb/0123456789abcdef0123456789abcdef.webp',
  url: ADDRESS,
  tacticPublicId: 'tc_private1',
  familySize: 3,
};
const FIND = 'POST /api/v1/admin/card-pictures/find-by-address';
const REMOVE = 'POST /api/v1/admin/card-pictures/remove';

type Answer = (request: Sent) => Response | Promise<Response>;

function serve(routes: Record<string, Answer> = {}) {
  return fakeServer({
    'GET /api/v1/me': () => Response.json(member({ role: 'admin' })),
    'GET /api/v1/icons': () => problem(404),
    [FIND]: () => Response.json(FOUND),
    [REMOVE]: () => Response.json({ removed: 3 }),
    ...routes,
  });
}

/** The page's one live region (always there; the same words again are emptied and set anew). */
const said = () => document.querySelector('[aria-live="polite"].visually-hidden')?.textContent;

const field = () => screen.getByRole('textbox', { name: '그림 주소' }) as HTMLInputElement;
const button = (name: string, root: HTMLElement = document.body) =>
  within(root).getByRole('button', { name });

async function findAddress(address = ADDRESS) {
  fireEvent.change(field(), { target: { value: address } });
  fireEvent.click(button('찾기'));
  await act(() => settle());
}

beforeEach(() => {
  openAt('/admin/card-pictures');
  setCsrfCookie('pictures-token');
});

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  vi.unstubAllGlobals();
  openAt('/');
});

describe('AdminCardPicturesPage', () => {
  it('finds a picture by its address and shows only its thumbnail, the tactic ID and the family', async () => {
    const server = serve();
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: '그림 지우기' })).toBeTruthy();
    expect(screen.getByRole('link', { name: '그림 지우기' }).getAttribute('aria-current')).toBe(
      'page',
    );

    await findAddress();
    expect(server.sent.find((each) => each.url.endsWith('/find-by-address'))?.body).toEqual({
      url: ADDRESS,
    });
    const image = screen.getByRole('img', { name: '찾은 그림' });
    expect(image.getAttribute('src')).toBe(FOUND.thumbUrl);
    expect(screen.getByText('택틱 tc_private1')).toBeTruthy();
    expect(screen.getByText('같은 그림 3장을 함께 지웁니다.')).toBeTruthy();
    // The region says what was found, in the order it shows.
    await waitFor(() =>
      expect(said()).toBe('찾았습니다. 택틱 tc_private1. 같은 그림 3장을 함께 지웁니다.'),
    );
    // The ID is text: the admin cannot read a private tactic.
    expect(screen.queryByRole('link', { name: /tc_private1/ })).toBe(null);
  });

  it('says 첨부 전 그림 and 이 그림 1장 for a lone picture not attached yet', async () => {
    serve({ [FIND]: () => Response.json({ ...FOUND, tacticPublicId: null, familySize: 1 }) });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '그림 지우기' });
    await findAddress();
    expect(screen.getByText('첨부 전 그림')).toBeTruthy();
    expect(screen.getByText('이 그림 1장을 지웁니다.')).toBeTruthy();
  });

  it('keeps 찾기 on with the field empty: a press focuses the field and says why', async () => {
    const server = serve();
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '그림 지우기' });
    fireEvent.click(button('찾기'));
    expect(document.activeElement).toBe(field());
    expect(field().getAttribute('aria-invalid')).toBe('true');
    const described = document.getElementById(field().getAttribute('aria-describedby') ?? '');
    expect(described?.textContent).toBe('그림 주소를 넣어 주세요.');
    expect(server.requests()).not.toContain(FIND);
  });

  it('says why a find found nothing', async () => {
    serve({ [FIND]: () => problem(400, 'notPictureAddress') });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '그림 지우기' });
    await findAddress('https://example.com/x.png');
    expect(screen.getByText('카드 그림 주소가 아닙니다.')).toBeTruthy();
    // Said, and the focus back on the field, whose description it is.
    await waitFor(() => expect(said()).toBe('카드 그림 주소가 아닙니다.'));
    expect(document.activeElement).toBe(field());
    // The same refusal again is said again: the region empties, the words come back.
    fireEvent.click(button('찾기'));
    await act(() => settle());
    await waitFor(() => expect(said()).toBe('카드 그림 주소가 아닙니다.'));

    serve({ [FIND]: () => problem(404, 'pictureNotFound') });
    await findAddress();
    expect(screen.getByText('이 주소의 그림이 없습니다. 이미 지워졌을 수 있습니다.')).toBeTruthy();
  });

  it('reads 찾는 중 while finding, and a second press sends nothing', async () => {
    let answer: (response: Response) => void = () => {};
    const server = serve({ [FIND]: () => new Promise<Response>((resolve) => (answer = resolve)) });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '그림 지우기' });
    fireEvent.change(field(), { target: { value: ADDRESS } });
    fireEvent.click(button('찾기'));
    const busy = button('찾는 중');
    expect(isOff(busy)).toBe(true);
    fireEvent.click(busy);
    expect(server.requests().filter((each) => each === FIND)).toHaveLength(1);
    answer(Response.json(FOUND));
    await act(() => settle());
    expect(isOff(button('찾기'))).toBe(false);
  });

  it('removes after one confirm, says how many and empties the field', async () => {
    const server = serve();
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '그림 지우기' });
    await findAddress();
    fireEvent.click(button('지우기'));
    const dialog = screen.getByRole('dialog', { name: '이 그림을 지울까요?' });
    expect(within(dialog).getByText('같은 그림 3장이 지워지고 되돌릴 수 없습니다.')).toBeTruthy();
    const actions = within(dialog)
      .getAllByRole('button')
      .map((each) => each.textContent);
    // 취소, then the confirm on the right, as the other dialogs (ConfirmDialog; 5.2a).
    expect(actions.slice(-2)).toEqual(['취소', '지우기']);
    fireEvent.click(button('지우기', dialog));
    await act(() => settle());
    expect(server.sent.find((each) => each.url.endsWith('/remove'))?.body).toEqual({
      pictureId: FOUND.pictureId,
    });
    expect(
      server.sent.find((each) => each.url.endsWith('/remove'))?.headers.get('X-XSRF-TOKEN'),
    ).toBe('pictures-token');
    expect(screen.queryByRole('dialog')).toBe(null);
    // The result is a done toast (65.5, from 2027-01-02), read through the toasts' live region.
    expect(toastTexts()).toEqual([
      '3장을 지웠습니다. CDN에서 사라지기까지 몇 분 걸릴 수 있습니다.',
    ]);
    await waitFor(() =>
      expect(doneToast()).toBe('3장을 지웠습니다. CDN에서 사라지기까지 몇 분 걸릴 수 있습니다.'),
    );
    expect(screen.queryByRole('img', { name: '찾은 그림' })).toBe(null);
    expect(field().value).toBe('');
  });

  it('keeps the result and says why when the removal fails', async () => {
    serve({ [REMOVE]: () => problem(404, 'pictureNotFound') });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '그림 지우기' });
    await findAddress();
    fireEvent.click(button('지우기'));
    fireEvent.click(button('지우기', screen.getByRole('dialog')));
    await act(() => settle());
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe('이미 지워진 그림입니다.');
    expect(alert.closest('.toast.is-error')).not.toBeNull();
    expect(screen.getByRole('img', { name: '찾은 그림' })).toBeTruthy();
    // A new find makes that failure stale: its toast goes.
    await findAddress();
    await waitFor(() => expect(screen.queryByRole('alert')).toBe(null));
  });
});
