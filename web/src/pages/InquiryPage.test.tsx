import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { MyInquiry } from '../api';
import {
  clearCsrfCookie,
  fakeServer,
  member,
  notLoggedIn,
  problem,
  setCsrfCookie,
  settle,
  suspendedMember,
} from '../testing/fakeServer';
import { doneToast } from '../testing/toasts';

// 제안/문의 (direction.md 66.2 to 66.4; spec 8, Step 11k): the member's form and 보낸 문의, the
// guest's surface.

const SEND = 'POST /api/v1/inquiries';
const MINE = (page: number) => `GET /api/v1/me/inquiries?page=${page}`;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  clearCsrfCookie();
});

function sentItem(changes: Partial<MyInquiry> = {}): MyInquiry {
  return {
    id: 1,
    kind: 'suggestion',
    body: '첫 줄입니다\n둘째 줄',
    createdAt: '2026-12-19T03:00:00Z',
    status: 'received',
    ...changes,
  };
}

type Routes = Parameters<typeof fakeServer>[0];

async function open(
  routesToo: Routes = {},
  me: () => Response = () => Response.json(member()),
  state?: unknown,
) {
  setCsrfCookie('token-1');
  const server = fakeServer({
    'GET /api/v1/me': me,
    [MINE(0)]: () => Response.json({ items: [], hasMore: false }),
    [SEND]: (request) =>
      Response.json(sentItem({ id: 99, ...(request.body as object) }), { status: 201 }),
    ...routesToo,
  });
  const router = createMemoryRouter(routes, {
    initialEntries: [{ pathname: '/inquiry', state }],
  });
  render(<App router={router} />);
  await screen.findByRole('heading', { level: 1, name: '제안/문의' });
  await act(() => settle());
  return server;
}

const chip = (name: string) => screen.getByRole('radio', { name });
const body = () => screen.getByRole('textbox', { name: '내용' }) as HTMLTextAreaElement;
const sendButton = () => screen.getByRole('button', { name: '보내기' });
// The done toasts are read through one live region (65.4).
const toastText = doneToast;
const errorsOf = (field: HTMLElement) =>
  (field.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id))
    .filter((each) => each?.classList.contains('error'))
    .map((each) => each?.textContent);

describe('the member form', () => {
  it('has the lead, the seven kinds with none chosen, and the optional fields', async () => {
    await open();
    expect(
      screen.getByText('운영자만 읽습니다. 답이 필요하면 적어 주신 메일로 드립니다.'),
    ).toBeTruthy();
    const kinds = within(screen.getByRole('group', { name: '종류' })).getAllByRole('radio');
    expect(kinds.map((each) => each.closest('label')?.textContent)).toEqual([
      '제안',
      '버그',
      '데이터 오류',
      '콘텐츠 신고',
      '권리·삭제 요청',
      '개인정보 문의',
      '기타',
    ]);
    expect(kinds.every((each) => !(each as HTMLInputElement).checked)).toBe(true);
    expect(screen.getByRole('textbox', { name: '관련 주소 (선택)' })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: '답장 받을 메일 (선택)' })).toBeTruthy();
    expect(screen.queryByRole('group', { name: '신고 이유' })).toBeNull();
    expect(screen.getByText('0 / 2000')).toBeTruthy();
  });

  it('names what is missing and focuses the first, sending nothing', async () => {
    const server = await open();
    fireEvent.click(sendButton());
    await act(() => settle());
    expect(server.requests()).not.toContain(SEND);
    expect(errorsOf(chip('제안'))).toEqual(['종류를 골라 주세요.']);
    expect(errorsOf(body())).toEqual(['내용을 적어 주세요.']);
    // The focus moves on the next frame (the fields drawn first): wait for that frame, not timers.
    await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
    expect(document.activeElement).toBe(chip('제안'));
  });

  it('checks a related address and a reply email', async () => {
    await open();
    fireEvent.click(chip('버그'));
    fireEvent.change(body(), { target: { value: '버튼이 안 눌립니다' } });
    const url = screen.getByRole('textbox', { name: '관련 주소 (선택)' });
    const mail = screen.getByRole('textbox', { name: '답장 받을 메일 (선택)' });
    fireEvent.change(url, { target: { value: 'not an address' } });
    fireEvent.change(mail, { target: { value: 'me@' } });
    fireEvent.click(sendButton());
    await act(() => settle());
    expect(errorsOf(url)).toEqual(['주소를 확인해 주세요.']);
    expect(errorsOf(mail)).toEqual(['메일 주소를 확인해 주세요.']);
  });

  it('leaves out a 보낸 곳 longer than the server takes, so the inquiry still goes', async () => {
    const long = `/tactics?q=${'%ED%95%9C'.repeat(60)}`;
    const server = await open({}, undefined, { from: long });
    fireEvent.click(chip('제안'));
    fireEvent.change(body(), { target: { value: '긴 검색에서 보냄' } });
    fireEvent.click(sendButton());
    await act(() => settle());
    expect(server.sent.find((each) => each.method === 'POST')?.body).toEqual({
      kind: 'suggestion',
      body: '긴 검색에서 보냄',
    });
  });

  it('sends, says so in a toast, empties the form and puts it on top of 보낸 문의', async () => {
    const server = await open({}, undefined, { from: '/tactics?boss=binah' });
    expect(screen.getByText('보낸 곳: /tactics?boss=binah')).toBeTruthy();
    fireEvent.click(chip('제안'));
    fireEvent.change(body(), { target: { value: '  편성 복사 기능이 있으면 좋겠습니다  ' } });
    fireEvent.change(screen.getByRole('textbox', { name: '답장 받을 메일 (선택)' }), {
      target: { value: 'me@example.com' },
    });
    fireEvent.click(sendButton());
    await act(() => settle());
    expect(server.sent.find((each) => each.method === 'POST')?.body).toEqual({
      kind: 'suggestion',
      body: '편성 복사 기능이 있으면 좋겠습니다',
      replyEmail: 'me@example.com',
      fromPath: '/tactics?boss=binah',
    });
    expect(toastText()).toBe('문의를 보냈습니다.');
    expect(body().value).toBe('');
    const row = document.querySelector('.inquiry-row') as HTMLElement;
    expect(row.querySelector('.inquiry-kind')?.textContent).toBe('제안');
    expect(row.querySelector('.inquiry-kind .plate-tag')?.className).toBe(
      'plate-tag is-muted is-soft is-m is-plain',
    );
    expect(row.querySelector('.inquiry-row-line')?.textContent).toBe(
      '편성 복사 기능이 있으면 좋겠습니다',
    );
    expect(row.querySelector('.inquiry-status')?.textContent).toBe('접수');
  });

  it('asks for a reason and an address of this site for a content report', async () => {
    const server = await open();
    fireEvent.click(chip('콘텐츠 신고'));
    const reasons = within(screen.getByRole('group', { name: '신고 이유' })).getAllByRole('radio');
    expect(reasons).toHaveLength(5);
    const url = screen.getByRole('textbox', { name: '신고할 주소' });
    fireEvent.change(url, { target: { value: 'https://elsewhere.example/tactics/1' } });
    fireEvent.click(sendButton());
    await act(() => settle());
    expect(server.requests()).not.toContain(SEND);
    expect(errorsOf(reasons[0])).toEqual(['신고 이유를 골라 주세요.']);
    expect(errorsOf(url)).toEqual(['몰루 아카이브 주소를 넣어 주세요.']);
    expect(errorsOf(body())).toEqual(['내용을 적어 주세요.']);
    // A reason other than 기타 needs no body.
    fireEvent.click(reasons[3]);
    fireEvent.click(sendButton());
    await act(() => settle());
    expect(errorsOf(body())).toEqual([]);
  });

  it('says a failed send once, with what to do next only from its reason', async () => {
    const own = `${window.location.origin}/tactics/AbC123`;
    await open({ [SEND]: () => problem(500) }, undefined, { report: own });
    fireEvent.click(screen.getAllByRole('radio', { name: '스팸·도배' })[0]);
    fireEvent.click(sendButton());
    await act(() => settle());
    expect(screen.getByRole('alert').textContent).toBe(
      '보내지 못했습니다. 잠시 뒤 다시 시도해 주세요. (HTTP 500)',
    );
  });

  it('says a report of the same address is waiting (409) and the day is full (429)', async () => {
    const own = `${window.location.origin}/tactics/AbC123`;
    let answer = () =>
      Response.json(
        { status: 409, code: 'alreadyReported' },
        { status: 409, headers: { 'Content-Type': 'application/problem+json' } },
      );
    await open({ [SEND]: () => answer() }, undefined, { report: own });
    fireEvent.click(screen.getAllByRole('radio', { name: '스팸·도배' })[0]);
    fireEvent.click(sendButton());
    await act(() => settle());
    expect(screen.getByRole('alert').textContent).toBe(
      '이미 신고한 주소입니다. 관리자가 확인하고 있습니다.',
    );
    answer = () =>
      Response.json(
        { status: 429, code: 'tooManyRequests' },
        {
          status: 429,
          headers: { 'Content-Type': 'application/problem+json', 'Retry-After': '40000' },
        },
      );
    fireEvent.click(sendButton());
    await act(() => settle());
    // The first error toast goes at the press (its fade out), the new one stays.
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toBe(
        '오늘은 더 보낼 수 없습니다. 내일 다시 보내 주세요.',
      ),
    );
  });

  it('tells a suspended member an objection can come here', async () => {
    await open({}, () => Response.json(suspendedMember()));
    expect(
      screen.getByText('글쓰기 정지에 대한 이의도 여기로 보낼 수 있습니다.').className,
    ).toContain('read-notice');
    expect(sendButton()).toBeTruthy();
  });
});

describe('보낸 문의', () => {
  it('says there is none yet', async () => {
    await open();
    expect(screen.getByText('보낸 문의가 없습니다.')).toBeTruthy();
  });

  it('shows a row once when the next page repeats it (one sent on this visit shifts the pages)', async () => {
    const first = Array.from({ length: 20 }, (_, index) => sentItem({ id: 100 - index }));
    await open({
      [MINE(0)]: () => Response.json({ items: first, hasMore: true }),
      [MINE(1)]: () =>
        Response.json({ items: [sentItem({ id: 81 }), sentItem({ id: 80 })], hasMore: false }),
    });
    fireEvent.click(screen.getByRole('button', { name: '더 보기' }));
    await act(() => settle());
    expect(document.querySelectorAll('.inquiry-row')).toHaveLength(21);
    const added = [...document.querySelectorAll('.inquiry-row')].at(-1) as HTMLElement;
    expect(document.activeElement).toBe(added.querySelector('summary'));
  });

  it('moves the focus to 보낸 문의 when 더 보기 brings only rows already shown', async () => {
    const first = Array.from({ length: 20 }, (_, index) => sentItem({ id: 100 - index }));
    await open({
      [MINE(0)]: () => Response.json({ items: first, hasMore: true }),
      [MINE(1)]: () => Response.json({ items: [sentItem({ id: 81 })], hasMore: false }),
    });
    fireEvent.click(screen.getByRole('button', { name: '더 보기' }));
    await act(() => settle());
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: '보낸 문의' }));
  });

  it('asks for the page that failed again from 다시 불러오기, and focuses its first row', async () => {
    let reads = 0;
    const server = await open({
      [MINE(0)]: () => Response.json({ items: [sentItem({ id: 2 })], hasMore: true }),
      [MINE(1)]: () =>
        reads++ === 0
          ? problem(500)
          : Response.json({ items: [sentItem({ id: 1 })], hasMore: false }),
    });
    fireEvent.click(screen.getByRole('button', { name: '더 보기' }));
    await act(() => settle());
    const retry = screen.getByRole('button', { name: '다시 불러오기' });
    fireEvent.click(retry);
    await act(() => settle());

    expect(server.requests().filter((each) => each.endsWith('page=1'))).toHaveLength(2);
    expect(screen.queryByRole('alert')).toBeNull();
    const added = [...document.querySelectorAll('.inquiry-row')].at(-1) as HTMLElement;
    expect(document.activeElement).toBe(added.querySelector('summary'));
  });

  it('lists 20 at a time with 더 보기, each row opening to the full text', async () => {
    const first = Array.from({ length: 20 }, (_, index) => sentItem({ id: 100 - index }));
    const server = await open({
      [MINE(0)]: () => Response.json({ items: first, hasMore: true }),
      [MINE(1)]: () =>
        Response.json({
          items: [
            sentItem({
              id: 50,
              kind: 'content_report',
              body: '',
              url: 'https://x/tactics/1',
              reportReason: 'spam',
              status: 'handled',
            }),
          ],
          hasMore: false,
        }),
    });
    expect(document.querySelectorAll('.inquiry-row')).toHaveLength(20);
    const row = document.querySelector('.inquiry-row') as HTMLElement;
    expect(row.querySelector('.inquiry-row-line')?.textContent).toBe('첫 줄입니다');
    expect(row.querySelector('.inquiry-row-date')?.textContent).toBe('2026.12.19');
    expect(row.querySelector('.inquiry-row-body')?.textContent).toBe('첫 줄입니다\n둘째 줄');

    fireEvent.click(screen.getByRole('button', { name: '더 보기' }));
    await act(() => settle());
    expect(server.requests()).toContain(MINE(1));
    const last = [...document.querySelectorAll('.inquiry-row')].at(-1) as HTMLElement;
    expect(last.querySelector('.inquiry-row-line')?.textContent).toBe('스팸·도배');
    expect(last.querySelector('.inquiry-status')?.textContent).toBe('처리 완료');
    expect(screen.queryByRole('button', { name: '더 보기' })).toBeNull();
    // The button went with the last page: the focus is on the first row it brought, not the body.
    expect(document.activeElement).toBe(last.querySelector('summary'));
  });
});

describe('the guest', () => {
  it('can sign in or write to the address, with its copy icon', async () => {
    await open({}, notLoggedIn);
    expect(screen.getByText('제안/문의는 회원이 보낼 수 있습니다.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '보내기' })).toBeNull();
    const mail = screen.getByRole('link', { name: 'molluarchive.app@gmail.com' });
    expect(mail.getAttribute('href')).toBe('mailto:molluarchive.app@gmail.com');
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    fireEvent.click(screen.getByRole('button', { name: '주소 복사' }));
    await act(() => settle());
    expect(writeText).toHaveBeenCalledWith('molluarchive.app@gmail.com');
    expect(toastText()).toBe('주소를 복사했습니다.');
    const guest = document.querySelector('.inquiry-guest') as HTMLElement;
    fireEvent.click(within(guest).getByRole('button', { name: '로그인' }));
    expect(screen.getByRole('dialog', { name: '로그인' })).toBeTruthy();
  });
});
