import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { Me } from '../api';
import {
  clearCsrfCookie,
  fakeServer,
  member,
  openAt,
  setCsrfCookie,
  settle,
  suspendedMember,
} from '../testing/fakeServer';

// The member's notice after the admin's 닉네임 초기화 (direction.md 75.2; spec 11.4).

const RESET = { at: '2026-12-23T03:00:00Z', reason: '욕설이 들어간 닉네임' };
const renamed = (changes: Partial<Me> = {}) =>
  member({ displayName: '블평4821', displayNameReset: RESET, ...changes });

beforeEach(() => setCsrfCookie('reset-token'));

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  vi.unstubAllGlobals();
  openAt('/');
});

function serve(me: Me) {
  return fakeServer({
    'GET /api/v1/me': () => Response.json(me),
    'DELETE /api/v1/me/display-name-reset': () => new Response(null, { status: 204 }),
    'GET /api/v1/me/passkeys': () => Response.json([]),
    'GET /api/v1/students': () => Response.json({ students: [] }),
  });
}

async function open(path: string, me: Me) {
  openAt(path);
  const server = serve(me);
  render(<App />);
  await act(() => settle());
  return server;
}

const notice = () => screen.getByRole('dialog', { name: '닉네임이 바뀌었습니다' });

describe('the display name reset notice', () => {
  it('opens over any page with the new name and the reason verbatim, focus on the way to 내 정보', async () => {
    await open('/terms', renamed());

    const dialog = notice();
    expect(dialog.textContent).toContain(
      '이용 규칙에 맞지 않아 관리자가 닉네임을 블평4821로 바꿨습니다.',
    );
    expect(within(dialog).getByText('바꾼 이유')).toBeTruthy();
    expect(within(dialog).getByText('욕설이 들어간 닉네임')).toBeTruthy();
    expect(dialog.textContent).toContain('내 정보에서 새 닉네임을 정할 수 있습니다.');
    const go = within(dialog).getByRole('link', { name: '닉네임 바꾸러 가기' });
    expect(go.className).toContain('ig-ok');
    expect(document.activeElement).toBe(go);
    expect(within(dialog).getByRole('button', { name: '닫기' }).className).toContain('ig-sub');
    // 닫기 first, the yes on the right (direction.md 5.2a).
    expect(
      [...dialog.querySelectorAll('.dialog-actions > *')].map((each) => each.textContent),
    ).toEqual(['닫기', '닉네임 바꾸러 가기']);
  });

  it('is not drawn without a reset', async () => {
    await open('/terms', member());
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes for good with 닫기', async () => {
    const server = await open('/terms', renamed());

    fireEvent.click(within(notice()).getByRole('button', { name: '닫기' }));
    await act(() => settle());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(server.requests()).toContain('DELETE /api/v1/me/display-name-reset');
  });

  it('closes with Escape too', async () => {
    const server = await open('/terms', renamed());

    fireEvent(notice(), new Event('cancel'));
    await act(() => settle());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(server.requests()).toContain('DELETE /api/v1/me/display-name-reset');
  });

  it('닉네임 바꾸러 가기 clears it and opens 내 정보 with the 닉네임 field open', async () => {
    const server = await open('/terms', renamed());

    fireEvent.click(within(notice()).getByRole('link', { name: '닉네임 바꾸러 가기' }));
    await act(() => settle());
    expect(window.location.pathname).toBe('/me');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(server.requests()).toContain('DELETE /api/v1/me/display-name-reset');
    const field = screen.getByRole('textbox', { name: '닉네임' }) as HTMLInputElement;
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe('블평4821');
    // The name selected whole, to type over.
    expect(field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0)).toBe('블평4821');
  });

  it('while writing is suspended, says the name waits for the suspension and offers only 확인', async () => {
    await open(
      '/terms',
      suspendedMember('도배', { displayName: '블평4821', displayNameReset: RESET }),
    );

    const dialog = notice();
    expect(dialog.textContent).toContain(
      '글쓰기가 정지된 동안에는 닉네임을 바꿀 수 없습니다. 정지가 풀리면 내 정보에서 새 닉네임을 정할 수 있습니다.',
    );
    expect(within(dialog).queryByRole('link')).toBeNull();
    const ok = within(dialog).getByRole('button', { name: '확인' });
    expect(ok.className).toContain('ig-sub');
    expect(document.activeElement).toBe(ok);
    expect(
      within(dialog)
        .getAllByRole('button')
        .map((each) => each.textContent),
    ).toEqual(['확인']);
  });
});
