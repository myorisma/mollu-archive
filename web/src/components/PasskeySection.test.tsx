import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
import { doneToast } from '../testing/toasts';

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

/** Opens the 패스키 추가 dialog: its name field and 등록. */
function openAdd() {
  fireEvent.click(within(section()).getByRole('button', { name: '+ 패스키 추가' }));
  const dialog = screen.getByRole('dialog', { name: '패스키 추가' });
  return {
    dialog,
    name: within(dialog).getByRole('textbox', { name: '패스키 이름' }) as HTMLInputElement,
    register: () => within(dialog).getByRole('button', { name: /등록/ }),
  };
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
  it('lists the passkeys with their names, ✎ and days, each with its 삭제', async () => {
    await openMe(() =>
      Response.json([
        KEY,
        { ...KEY, id: 'b3RoZXI', label: '노트북', lastUsedAt: '2026-12-17T03:00:00Z' },
      ]),
    );

    const rows = within(section()).getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      '휴대폰✎2026.12.01 등록 · 사용 기록 없음삭제',
      '노트북✎2026.12.01 등록 · 2026.12.17 사용삭제',
    ]);
    expect(within(rows[0]).getByRole('button', { name: '패스키 이름 수정' })).toBeTruthy();
    expect(within(rows[0]).getByRole('button', { name: '삭제: 휴대폰' })).toBeTruthy();
    // No add field on the page: adding is the dialog's.
    expect(within(section()).queryByRole('textbox')).toBeNull();
  });

  it('offers 다시 불러오기 when the list cannot be read, and keeps the focus in the area', async () => {
    let reads = 0;
    await openMe(() => (reads++ < 2 ? problem(500) : Response.json([KEY])));
    const retry = () => within(section()).getByRole('button', { name: '다시 불러오기' });

    // A second failure keeps the button, and the focus on it.
    fireEvent.click(retry());
    await act(() => settle());
    expect(document.activeElement).toBe(retry());

    fireEvent.click(retry());
    await act(() => settle());
    await act(() => settle());
    expect(within(section()).queryByRole('alert')).toBeNull();
    expect(within(section()).getByRole('listitem').textContent).toContain('휴대폰');
    expect(document.activeElement).toBe(
      within(section()).getByRole('button', { name: '+ 패스키 추가' }),
    );
  });

  it('says there is none with no passkey', async () => {
    await openMe(() => Response.json([]));

    expect(within(section()).queryByRole('list')).toBeNull();
    expect(within(section()).getByText('등록한 패스키가 없습니다.')).toBeTruthy();
    expect(within(section()).getByRole('button', { name: '+ 패스키 추가' })).toBeTruthy();
  });

  it('renames one in place, and gives the focus back to its ✎', async () => {
    const server = await openMe(undefined, {
      [`PATCH /api/v1/me/passkeys/${KEY.id}`]: () => new Response(null, { status: 204 }),
    });
    fireEvent.click(within(section()).getByRole('button', { name: '패스키 이름 수정' }));
    const field = within(section()).getByRole('textbox', {
      name: '패스키 이름',
    }) as HTMLInputElement;
    await act(() => settle());
    expect(document.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 3]);
    // 삭제 steps aside while the row is a field.
    expect(within(section()).queryByRole('button', { name: '삭제: 휴대폰' })).toBeNull();

    fireEvent.change(field, { target: { value: ' 노트북 ' } });
    fireEvent.click(within(section()).getByRole('button', { name: '저장' }));
    await act(() => settle());

    const sent = server.sent.find((request) => request.method === 'PATCH');
    expect(sent?.body).toEqual({ label: '노트북' });
    expect(sent?.headers.get('X-XSRF-TOKEN')).toBe('passkey-token');
    expect(within(section()).getByRole('listitem').textContent).toContain('노트북');
    expect(doneToast()).toBe('패스키 이름을 수정했습니다.');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('패스키 이름 수정');
  });

  it('keeps the field with the reason for a name the rule refuses, and Escape cancels', async () => {
    const server = await openMe();
    fireEvent.click(within(section()).getByRole('button', { name: '패스키 이름 수정' }));
    const field = within(section()).getByRole('textbox', { name: '패스키 이름' });

    fireEvent.change(field, { target: { value: '가'.repeat(41) } });
    const save = within(section()).getByRole('button', { name: '저장' });
    expect(save.getAttribute('aria-disabled')).toBeNull();
    // 저장 sits inside the field's plate (direction.md 51.2a, 65.1).
    expect(save.parentElement).toBe(field.parentElement);
    expect(field.parentElement?.className).toBe('ig-field');
    fireEvent.click(save);
    await act(() => settle());
    const reason = within(section()).getByRole('alert');
    expect(reason.textContent).toContain('쓸 수 없는 패스키 이름입니다.');
    expect(field.getAttribute('aria-describedby')).toBe(reason.id);
    expect(server.sent.some((request) => request.method === 'PATCH')).toBe(false);

    fireEvent.keyDown(field, { key: 'Escape' });
    await act(() => settle());
    expect(within(section()).queryByRole('textbox')).toBeNull();
    expect(document.activeElement?.getAttribute('aria-label')).toBe('패스키 이름 수정');
  });

  it("takes a failed rename's toast away at the next 저장 and at Escape", async () => {
    await openMe(undefined, {
      [`PATCH /api/v1/me/passkeys/${KEY.id}`]: () => problem(500),
    });
    const failure = () => document.querySelector('.toast.is-error');
    fireEvent.click(within(section()).getByRole('button', { name: '패스키 이름 수정' }));
    const field = within(section()).getByRole('textbox', { name: '패스키 이름' });
    fireEvent.change(field, { target: { value: '노트북' } });
    fireEvent.click(within(section()).getByRole('button', { name: '저장' }));
    await act(() => settle());
    expect(failure()).not.toBeNull();

    // A name the rule refuses: its reason by the field, and the old toast goes.
    fireEvent.change(field, { target: { value: '가'.repeat(41) } });
    fireEvent.click(within(section()).getByRole('button', { name: '저장' }));
    await act(() => settle());
    await waitFor(() => expect(failure()).toBeNull());

    fireEvent.change(field, { target: { value: '노트북' } });
    fireEvent.click(within(section()).getByRole('button', { name: '저장' }));
    await act(() => settle());
    expect(failure()).not.toBeNull();
    fireEvent.keyDown(field, { key: 'Escape' });
    await waitFor(() => expect(failure()).toBeNull());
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
    expect(doneToast()).toBe('패스키를 삭제했습니다.');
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

    // An error toast, which stays until 닫기 (direction.md 65.4).
    expect(document.querySelector('.toast.is-error [role="alert"]')?.textContent).toBe(
      '패스키를 삭제하지 못했습니다. 이미 삭제한 패스키입니다.',
    );
  });

  it('registers under the typed name from the dialog, and lists again', async () => {
    passkeyBrowser(() => Promise.resolve());
    let lists = 0;
    const server = await openMe(() => Response.json(lists++ === 0 ? [] : [KEY]), {
      ...REGISTER_OPTIONS,
      'POST /webauthn/register': () => Response.json({ success: true }),
    });
    const { dialog, name, register } = openAdd();
    expect(dialog.textContent).toContain(
      '등록하면 다음부터 로그인 팝업의 "패스키로 로그인"으로 로그인할 수 있습니다.',
    );
    expect(name.value).toBe('패스키 1');
    // rules §11: 취소 first, the yes on the right (5.2a).
    expect(
      [...dialog.querySelectorAll('.dialog-actions button')].map((button) => button.textContent),
    ).toEqual(['취소', '등록']);
    expect(name.getAttribute('aria-describedby')).toBeTruthy();

    fireEvent.change(name, { target: { value: ' 노트북 ' } });
    fireEvent.click(register());
    expect(register().textContent).toBe('등록하는 중');
    expect(within(dialog).getByRole('status').textContent).toBe(
      '브라우저 창에서 패스키를 만들어 주세요',
    );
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
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(doneToast()).toBe('패스키를 등록했습니다.');
    expect(within(section()).getAllByRole('listitem')).toHaveLength(1);
  });

  it('suggests the first free 패스키 N, and holds a name the rule refuses', async () => {
    const taken = [KEY, { ...KEY, id: 'Mg', label: '패스키 3' }];
    const server = await openMe(() => Response.json(taken));
    const { name, register } = openAdd();
    expect(name.value).toBe('패스키 4');

    // 21 emoji are 42 UTF-16 units but 21 code points: within the 40.
    fireEvent.change(name, { target: { value: '가'.repeat(41) } });
    expect(register().getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(register());
    await act(() => settle());
    expect(screen.getByRole('dialog').querySelector('[role="alert"]')?.textContent).toContain(
      '쓸 수 없는 패스키 이름입니다.',
    );
    expect(server.sent.some((request) => request.url.startsWith('/webauthn'))).toBe(false);
  });

  it('keeps the dialog with the line and 다시 등록 when the browser did not finish', async () => {
    passkeyBrowser(() => Promise.reject(new DOMException('no', 'NotAllowedError')));
    await openMe(undefined, REGISTER_OPTIONS);
    const { dialog, register } = openAdd();
    fireEvent.click(register());
    await act(() => settle());

    expect(within(dialog).getByRole('alert').textContent).toBe(
      '패스키를 등록하지 않았습니다. 다시 누르면 등록할 수 있습니다.',
    );
    expect(register().textContent).toBe('다시 등록');
    expect(screen.getByRole('dialog', { name: '패스키 추가' })).toBeTruthy();
  });

  it('says this browser cannot do passkeys, and this device already has one', async () => {
    await openMe();
    let add = openAdd();
    fireEvent.click(add.register());
    await act(() => settle());
    expect(within(add.dialog).getByRole('alert').textContent).toBe(
      '이 브라우저에서는 패스키를 쓸 수 없습니다.',
    );
    cleanup();

    passkeyBrowser(() => Promise.reject(new DOMException('excluded', 'InvalidStateError')));
    const server = await openMe(undefined, REGISTER_OPTIONS);
    add = openAdd();
    fireEvent.click(add.register());
    await act(() => settle());
    expect(within(add.dialog).getByRole('alert').textContent).toBe(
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
