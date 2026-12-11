import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { Passkey } from '../api';
import { fromBase64Url, toBase64Url } from '../passkey';
import {
  clearCsrfCookie,
  fakeServer,
  member,
  notLoggedIn,
  problem,
  setCsrfCookie,
  settle,
} from '../testing/fakeServer';

beforeEach(() => setCsrfCookie('passkey-token'));

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'credentials');
});

const KEY: Passkey = {
  id: 'Y3JlZA',
  label: '휴대폰',
  createdAt: '2026-12-01T03:00:00Z',
  lastUsedAt: null,
};

async function openMe(
  list: () => Response = () => Response.json([KEY]),
  answers: Record<string, () => Response> = {},
) {
  const server = fakeServer({
    'GET /api/v1/me': () => Response.json(member()),
    'GET /api/v1/me/passkeys': list,
    ...answers,
  });
  render(<App router={createMemoryRouter(routes, { initialEntries: ['/me'] })} />);
  await screen.findByRole('heading', { level: 3, name: '패스키' });
  await act(() => settle());
  return server;
}

const section = () =>
  screen.getByRole('heading', { level: 3, name: '패스키' }).closest('section') as HTMLElement;

/** A browser with passkeys whose `create` does [create]. */
function passkeyBrowser(create: () => Promise<unknown>) {
  class FakeCredential {
    id = 'new';
    type = 'public-key';
    rawId = new Uint8Array([9]).buffer;
    authenticatorAttachment = 'platform';
    response = {
      attestationObject: new Uint8Array([7]).buffer,
      clientDataJSON: new Uint8Array([8]).buffer,
      getTransports: () => ['internal'],
    };
    getClientExtensionResults() {
      return {};
    }
  }
  vi.stubGlobal('PublicKeyCredential', FakeCredential);
  Object.defineProperty(navigator, 'credentials', {
    configurable: true,
    value: {
      get: vi.fn(),
      create: vi.fn(async () => create().then(() => new FakeCredential())),
    },
  });
}

const REGISTER_OPTIONS = {
  'POST /webauthn/register/options': () =>
    Response.json({
      challenge: 'AQID',
      rp: { id: 'localhost', name: 'mollu' },
      user: { id: 'BAU', name: '1', displayName: '테스트선생' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      excludeCredentials: [{ id: 'Y3JlZA', type: 'public-key' }],
    }),
};

describe('PasskeySection (내 정보)', () => {
  it('lists the passkeys with their names and days, each with its 지우기', async () => {
    await openMe();

    const rows = within(section()).getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual(['휴대폰2026년 12월 1일 등록삭제']);
    expect(within(rows[0]).getByRole('button', { name: '삭제: 휴대폰' })).toBeTruthy();
  });

  it('draws no list with no passkey', async () => {
    await openMe(() => Response.json([]));

    expect(within(section()).queryByRole('list')).toBeNull();
    expect(within(section()).getByRole('button', { name: '패스키 등록' })).toBeTruthy();
  });

  it('deletes one after the confirm, and lists again', async () => {
    let lists = 0;
    const server = await openMe(() => Response.json(lists++ === 0 ? [KEY] : []), {
      [`DELETE /api/v1/me/passkeys/${KEY.id}`]: () => new Response(null, { status: 204 }),
    });

    fireEvent.click(within(section()).getByRole('button', { name: '삭제: 휴대폰' }));
    const confirm = screen.getByRole('dialog', { name: '패스키 삭제' });
    expect(confirm.textContent).toContain(
      '휴대폰: 삭제하면 이 패스키로는 더 로그인할 수 없습니다.',
    );
    fireEvent.click(within(confirm).getByRole('button', { name: '삭제' }));
    await act(() => settle());

    expect(server.requests()).toContain(`DELETE /api/v1/me/passkeys/${KEY.id}`);
    expect(within(section()).getByRole('status').textContent).toBe('패스키를 삭제했습니다.');
    expect(within(section()).queryByRole('list')).toBeNull();
  });

  it('says a passkey that was gone already', async () => {
    await openMe(undefined, {
      [`DELETE /api/v1/me/passkeys/${KEY.id}`]: () => problem(404, 'passkeyNotFound'),
    });

    fireEvent.click(within(section()).getByRole('button', { name: '삭제: 휴대폰' }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: '패스키 삭제' })).getByRole('button', {
        name: '삭제',
      }),
    );
    await act(() => settle());

    expect(within(section()).getByRole('alert').textContent).toBe(
      '패스키를 삭제하지 못했습니다. 이미 삭제한 패스키입니다.',
    );
  });

  it('registers under the typed name through the framework, and lists again', async () => {
    passkeyBrowser(() => Promise.resolve());
    let lists = 0;
    const server = await openMe(() => Response.json(lists++ === 0 ? [] : [KEY]), {
      ...REGISTER_OPTIONS,
      'POST /webauthn/register': () => Response.json({ success: true }),
    });
    const name = within(section()).getByRole('textbox', { name: '패스키 이름' });
    expect(name.getAttribute('placeholder')).toBe('패스키 1');

    fireEvent.change(name, { target: { value: ' 노트북 ' } });
    fireEvent.click(within(section()).getByRole('button', { name: '패스키 등록' }));
    await act(() => settle());

    const sent = server.sent.find((request) => request.url === '/webauthn/register');
    expect(sent?.body).toEqual({
      publicKey: {
        credential: {
          id: 'new',
          rawId: 'CQ',
          type: 'public-key',
          response: { attestationObject: 'Bw', clientDataJSON: 'CA', transports: ['internal'] },
          clientExtensionResults: {},
          authenticatorAttachment: 'platform',
        },
        label: '노트북',
      },
    });
    expect(sent?.headers.get('X-XSRF-TOKEN')).toBe('passkey-token');
    const options = vi.mocked(navigator.credentials.create).mock.calls[0][0]?.publicKey;
    expect(new Uint8Array(options?.challenge as ArrayBuffer)).toEqual(new Uint8Array([1, 2, 3]));
    expect(new Uint8Array(options?.user.id as ArrayBuffer)).toEqual(new Uint8Array([4, 5]));
    expect(within(section()).getByRole('status').textContent).toBe('패스키를 등록했습니다.');
    expect((name as HTMLInputElement).value).toBe('');
    expect(within(section()).getAllByRole('listitem')).toHaveLength(1);
  });

  it('counts the name in code points as the server does, and holds a longer one', async () => {
    const server = await openMe();
    const name = within(section()).getByRole('textbox', { name: '패스키 이름' });
    const register = within(section()).getByRole('button', { name: '패스키 등록' });

    // 21 emoji are 42 UTF-16 units but 21 code points: whole, and no line.
    fireEvent.change(name, { target: { value: '😀'.repeat(21) } });
    expect((name as HTMLInputElement).value).toBe('😀'.repeat(21));
    expect(within(section()).queryByRole('alert')).toBeNull();

    fireEvent.change(name, { target: { value: '가'.repeat(41) } });
    expect(within(section()).getByRole('alert').textContent).toBe('이름은 40자까지입니다.');
    expect(register.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(register);
    await act(() => settle());
    expect(server.sent.some((request) => request.url.startsWith('/webauthn'))).toBe(false);
  });

  it('names an unnamed passkey by its number', async () => {
    passkeyBrowser(() => Promise.resolve());
    const server = await openMe(undefined, {
      ...REGISTER_OPTIONS,
      'POST /webauthn/register': () => Response.json({ success: true }),
    });

    fireEvent.click(within(section()).getByRole('button', { name: '패스키 등록' }));
    await act(() => settle());

    const sent = server.sent.find((request) => request.url === '/webauthn/register');
    expect(sent?.body).toMatchObject({ publicKey: { label: '패스키 2' } });
  });

  it('says a registration the browser did not finish, and one this browser cannot do', async () => {
    passkeyBrowser(() => Promise.reject(new DOMException('no', 'NotAllowedError')));
    await openMe(undefined, REGISTER_OPTIONS);
    fireEvent.click(within(section()).getByRole('button', { name: '패스키 등록' }));
    await act(() => settle());
    expect(within(section()).getByRole('alert').textContent).toBe(
      '패스키를 등록하지 않았습니다. 다시 누르면 등록할 수 있습니다.',
    );
    cleanup();
    Reflect.deleteProperty(navigator, 'credentials');
    vi.unstubAllGlobals();

    await openMe();
    fireEvent.click(within(section()).getByRole('button', { name: '패스키 등록' }));
    await act(() => settle());
    expect(within(section()).getByRole('alert').textContent).toBe(
      '이 브라우저에서는 패스키를 쓸 수 없습니다.',
    );
  });

  it('says this device already has a passkey when the browser refuses a second one', async () => {
    passkeyBrowser(() => Promise.reject(new DOMException('excluded', 'InvalidStateError')));
    const server = await openMe(undefined, REGISTER_OPTIONS);
    fireEvent.click(within(section()).getByRole('button', { name: '패스키 등록' }));
    await act(() => settle());

    expect(within(section()).getByRole('alert').textContent).toBe(
      '이 기기에는 이미 등록한 패스키가 있습니다.',
    );
    expect(server.sent.some((request) => request.url === '/webauthn/register')).toBe(false);
  });

  it('ends the session on a 401 of the list: home, with the login notice (spec 7)', async () => {
    await openMe(notLoggedIn);

    const main = screen.getByRole('main');
    expect(within(main).getByRole('status').textContent).toBe('로그인하면 볼 수 있는 페이지예요');
    expect(within(main).getByRole('button', { name: '로그인' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: '패스키' })).toBeNull();
  });
});

describe('base64url', () => {
  it('goes both ways without padding', () => {
    for (const bytes of [[], [1], [1, 2], [1, 2, 3], [251, 255, 191]]) {
      const text = toBase64Url(new Uint8Array(bytes).buffer);
      expect(text).not.toMatch(/[+/=]/);
      expect([...new Uint8Array(fromBase64Url(text))]).toEqual(bytes);
    }
    expect(toBase64Url(new Uint8Array([251, 255, 191]).buffer)).toBe('-_-_');
  });
});
