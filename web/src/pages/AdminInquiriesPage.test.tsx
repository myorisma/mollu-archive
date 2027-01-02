import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { AdminInquiry } from '../api';
import {
  clearCsrfCookie,
  fakeServer,
  member,
  openAt,
  problem,
  setCsrfCookie,
  settle,
} from '../testing/fakeServer';
import { doneToast } from '../testing/toasts';

// 문의 (direction.md 66.6; spec 8): the admin's list per status, 처리 완료, and the menu's badge.

const LIST = (status: string) => `GET /api/v1/admin/inquiries?status=${status}`;
const SUMMARY = 'GET /api/v1/admin/inquiries/summary';
const HANDLE = 'POST /api/v1/admin/inquiries/7/handle';

function inquiry(changes: Partial<AdminInquiry> = {}): AdminInquiry {
  return {
    id: 7,
    kind: 'content_report',
    body: '그림이 이상합니다\n두 번째 줄',
    url: 'http://localhost:3000/tactics/AbC123',
    reportReason: 'picture',
    fromPath: '/tactics/AbC123?party=2',
    replyEmail: 'me@example.com',
    memberId: 3,
    displayName: '보낸이',
    createdAt: '2026-12-19T05:05:00Z',
    status: 'received',
    ...changes,
  };
}

let received = 1;

function serve() {
  received = 1;
  return fakeServer({
    'GET /api/v1/me': () => Response.json(member({ role: 'admin' })),
    'GET /api/v1/icons': () => problem(404),
    [SUMMARY]: () => Response.json({ received }),
    [LIST('received')]: () => Response.json({ items: [inquiry()] }),
    [LIST('handled')]: () => Response.json({ items: [] }),
    [HANDLE]: () => {
      received = 0;
      return new Response(null, { status: 204 });
    },
  });
}

const section = () => screen.getByRole('region', { name: /보낸이 선생님/ });
// The done toasts are read through one live region (65.4).
const toastText = doneToast;

async function open() {
  render(<App />);
  await screen.findByRole('heading', { level: 1, name: '문의' });
  await act(() => settle());
}

beforeEach(() => {
  openAt('/admin/inquiries');
  setCsrfCookie('inquiries-token');
});

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  vi.unstubAllGlobals();
  openAt('/');
});

describe('AdminInquiriesPage', () => {
  it('is 문의 in 관리 with its count badge, and the two status segments', async () => {
    serve();
    await open();
    const link = screen.getByRole('link', { name: '문의 1' });
    expect(link.getAttribute('aria-current')).toBe('page');
    expect(link.querySelector('.nav-badge')?.textContent).toBe('1');
    const group = screen.getByRole('group', { name: '상태' });
    expect(
      within(group)
        .getAllByRole('button')
        .map((each) => each.textContent),
    ).toEqual(['접수 1', '처리 완료']);
  });

  it('shows the sender, the time, the full body and the meta lines', async () => {
    serve();
    await open();
    const head = section().querySelector('h2') as HTMLElement;
    expect(head.textContent).toBe('콘텐츠 신고 보낸이 선생님 2026.12.19 14:05');
    expect(section().querySelector('.inquiry-item-body')?.textContent).toBe(
      '그림이 이상합니다\n두 번째 줄',
    );
    const meta = [...section().querySelectorAll('.inquiry-meta > div')].map((each) => [
      each.querySelector('dt')?.textContent,
      each.querySelector('dd')?.textContent,
    ]);
    expect(meta).toEqual([
      ['보낸 곳', '/tactics/AbC123?party=2'],
      ['신고할 주소', 'http://localhost:3000/tactics/AbC123'],
      ['신고 이유', '부적절한 그림'],
      ['답장 받을 메일', 'me@example.com'],
    ]);
    expect(within(section()).getByRole('button', { name: '메일 복사' }).className).toBe(
      'copy-button',
    );
  });

  it('moves one to 처리 완료 at once, and the badge drops', async () => {
    const server = serve();
    await open();
    fireEvent.click(within(section()).getByRole('button', { name: '처리 완료' }));
    await act(() => settle());
    expect(server.requests()).toContain(HANDLE);
    expect(screen.getByText('접수된 문의가 없습니다.')).toBeTruthy();
    expect(toastText()).toBe('처리 완료로 옮겼습니다.');
    expect(screen.getByRole('link', { name: '문의' }).querySelector('.nav-badge')).toBeNull();
    expect(
      within(screen.getByRole('group', { name: '상태' })).getAllByRole('button')[0].textContent,
    ).toBe('접수 0');
  });

  it('keeps the inquiry and says why in an error toast when 처리 완료 fails', async () => {
    fakeServer({
      'GET /api/v1/me': () => Response.json(member({ role: 'admin' })),
      'GET /api/v1/icons': () => problem(404),
      [SUMMARY]: () => Response.json({ received: 1 }),
      [LIST('received')]: () => Response.json({ items: [inquiry()] }),
      [HANDLE]: () => new Response('', { status: 500 }),
    });
    await open();
    fireEvent.click(within(section()).getByRole('button', { name: '처리 완료' }));
    await act(() => settle());
    // A failure is an error toast, not a line in the section (65.5, from 2027-01-02).
    const alert = screen.getByRole('alert');
    expect(alert.closest('.toast.is-error')).not.toBeNull();
    expect(alert.textContent).toBe('처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요. (HTTP 500)');
    expect(within(section()).queryByRole('alert')).toBeNull();
  });

  it('says when nothing is handled yet', async () => {
    serve();
    await open();
    fireEvent.click(
      within(screen.getByRole('group', { name: '상태' })).getByRole('button', {
        name: '처리 완료',
      }),
    );
    await act(() => settle());
    expect(screen.getByText('처리한 문의가 없습니다.')).toBeTruthy();
  });
});
