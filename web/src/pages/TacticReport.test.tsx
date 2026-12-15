import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { TacticResponse } from '../api';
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

// The read screen's report (direction.md 59.1; spec 11.3): "신고" last in the utility row, and the
// "택틱 신고" window with its reasons, its note and its answers.

const ID = 'e2eReadExample00000001';
const TACTIC = `GET /api/v1/tactics/${ID}`;
const REPORT = `POST /api/v1/tactics/${ID}/reports`;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  clearCsrfCookie();
});

type Routes = Parameters<typeof fakeServer>[0];

async function openRead(
  changes: Partial<TacticResponse> = {},
  routesToo: Routes = {},
  me: () => Response = () => Response.json(member()),
) {
  setCsrfCookie('token-1');
  const server = fakeServer({
    'GET /api/v1/me': me,
    [TACTIC]: () => Response.json(tacticResponse(changes)),
    [REPORT]: () => new Response(null, { status: 201 }),
    ...routesToo,
  });
  render(<App router={createMemoryRouter(routes, { initialEntries: [`/tactics/${ID}`] })} />);
  await screen.findByRole('heading', { level: 1 });
  await act(() => settle());
  return server;
}

const reportButton = () => screen.getByRole('button', { name: '신고' });
const dialog = () => screen.getByRole('dialog', { name: '택틱 신고' });
const note = () => within(dialog()).getByRole('textbox', { name: '자세한 내용 (선택)' });
const radio = (name: string) => within(dialog()).getByRole('radio', { name });
const inDialog = (name: string) => within(dialog()).getByRole('button', { name });
const describedBy = (element: HTMLElement) =>
  (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent);

describe('the report button', () => {
  it('is a quiet tool button with a flag, last in the row, for a member', async () => {
    await openRead();
    const row = document.querySelector('.read-actions-row') as HTMLElement;
    const buttons = within(row).getAllByRole('button');
    expect(buttons.at(-1)).toBe(reportButton());
    expect(reportButton().className).toBe('tool-button');
    expect(reportButton().getAttribute('aria-haspopup')).toBe('dialog');
    expect(reportButton().querySelector('svg.tool-icon')).toBeTruthy();
  });

  it('is not there for the author', async () => {
    await openRead({ mine: true });
    expect(screen.queryByRole('button', { name: '신고' })).toBeNull();
  });

  it('opens the login popup for a visitor, and sends nothing', async () => {
    const server = await openRead({}, {}, notLoggedIn);
    fireEvent.click(reportButton());
    const login = screen.getByRole('dialog', { name: '로그인' });
    expect(within(login).getByText('로그인하면 신고할 수 있습니다.')).toBeTruthy();
    await act(() => settle());
    expect(server.requests()).not.toContain(REPORT);
    expect(screen.queryByRole('dialog', { name: '택틱 신고' })).toBeNull();
  });
});

describe('the report window', () => {
  it('lists the five reasons in order with none chosen, the note with its counter and the hint', async () => {
    await openRead();
    fireEvent.click(reportButton());

    const group = within(dialog()).getByRole('group', { name: '신고 이유' });
    const radios = within(group).getAllByRole('radio') as HTMLInputElement[];
    expect(radios.map((each) => each.labels?.[0]?.textContent)).toEqual([
      '부적절한 내용',
      '부적절한 그림',
      '저작권·초상권',
      '스팸·도배',
      '기타',
    ]);
    expect(radios.some((each) => each.checked)).toBe(false);
    // The share window's radio rows (59.1).
    expect(radios[0].closest('label')?.className).toBe('visibility');

    expect(note().tagName).toBe('TEXTAREA');
    expect(note().getAttribute('maxlength')).toBe('500');
    expect(describedBy(note())).toEqual([
      '0 / 500',
      '관리자만 봅니다. 작성자에게 신고한 사람을 알리지 않습니다.',
    ]);
    fireEvent.change(note(), { target: { value: '부적절합니다' } });
    expect(within(dialog()).getByText('6 / 500')).toBeTruthy();

    expect(
      within(dialog())
        .getAllByRole('button')
        .map((each) => each.getAttribute('aria-label') ?? each.textContent),
    ).toEqual(['닫기', '신고하기', '취소']);
    expect(inDialog('취소').className).toBe('button dialog-cancel');
    expect(inDialog('신고하기').className).toBe('tool-button');
  });

  it('asks for a reason first: the error describes the group and the focus goes there', async () => {
    const server = await openRead();
    fireEvent.click(reportButton());
    fireEvent.click(inDialog('신고하기'));

    expect(within(dialog()).getByText('신고 이유를 골라 주세요.')).toBeTruthy();
    expect(document.activeElement).toBe(radio('부적절한 내용'));
    expect(describedBy(radio('부적절한 내용'))).toContain('신고 이유를 골라 주세요.');
    expect(server.requests()).not.toContain(REPORT);

    // Choosing one takes the error away.
    fireEvent.click(radio('스팸·도배'));
    expect(within(dialog()).queryByText('신고 이유를 골라 주세요.')).toBeNull();
  });

  it('asks for the note when 기타 is chosen without one', async () => {
    const server = await openRead();
    fireEvent.click(reportButton());
    fireEvent.click(radio('기타'));
    fireEvent.change(note(), { target: { value: '   ' } });
    fireEvent.click(inDialog('신고하기'));

    expect(document.activeElement).toBe(note());
    expect(note().getAttribute('aria-invalid')).toBe('true');
    expect(describedBy(note())).toContain('기타를 고르면 자세한 내용을 적어 주세요.');
    expect(server.requests()).not.toContain(REPORT);
  });

  it('sends the reason and the note, reads 보내는 중, then says it was sent', async () => {
    const held = heldAnswer();
    const server = await openRead({}, { [REPORT]: held.answer });
    fireEvent.click(reportButton());
    fireEvent.click(radio('부적절한 그림'));
    fireEvent.change(note(), { target: { value: '카드 그림이 문제입니다' } });
    fireEvent.click(inDialog('신고하기'));

    const busy = inDialog('보내는 중');
    expect(isOff(busy)).toBe(true);
    fireEvent.click(busy);
    expect(server.requests().filter((each) => each === REPORT)).toHaveLength(1);
    expect(server.sent.find((each) => `${each.method} ${each.url}` === REPORT)?.body).toEqual({
      reason: 'picture',
      note: '카드 그림이 문제입니다',
    });

    await act(async () => held.release(new Response(null, { status: 201 })));
    await act(() => settle());
    const done = within(dialog()).getByText('신고를 보냈습니다. 관리자가 확인하고 처리합니다.');
    expect(done.className).toContain('done');
    expect(within(dialog()).queryByRole('radio')).toBeNull();
    // The × and the one action.
    const closers = within(dialog()).getAllByRole('button', { name: '닫기' });
    expect(closers).toHaveLength(2);
    fireEvent.click(closers[1]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(reportButton());
  });

  it('sends no note when the note is empty', async () => {
    const server = await openRead();
    fireEvent.click(reportButton());
    fireEvent.click(radio('스팸·도배'));
    fireEvent.click(inDialog('신고하기'));
    await act(() => settle());
    expect(server.sent.find((each) => `${each.method} ${each.url}` === REPORT)?.body).toEqual({
      reason: 'spam',
    });
  });

  it('says a report of the member is already waiting (409)', async () => {
    await openRead({}, { [REPORT]: () => problem(409, 'alreadyReported') });
    fireEvent.click(reportButton());
    fireEvent.click(radio('부적절한 내용'));
    fireEvent.click(inDialog('신고하기'));
    await act(() => settle());

    const notice = within(dialog()).getByText(
      '이미 신고한 택틱입니다. 관리자가 확인하고 있습니다.',
    );
    expect(notice.className).toContain('read-notice');
    expect(within(dialog()).getAllByRole('button', { name: '닫기' })).toHaveLength(2);
    expect(within(dialog()).queryByRole('radio')).toBeNull();
  });

  it('says a suspended member cannot report (403 writeSuspended)', async () => {
    await openRead({}, { [REPORT]: () => problem(403, 'writeSuspended') });
    fireEvent.click(reportButton());
    fireEvent.click(radio('부적절한 내용'));
    fireEvent.click(inDialog('신고하기'));
    await act(() => settle());

    const line = within(dialog()).getByRole('alert');
    expect(line.textContent).toBe('글쓰기가 정지된 계정이라 신고할 수 없습니다.');
    expect(line.className).toContain('inline-error');
    // The window stays, with the choice, for another try.
    expect((radio('부적절한 내용') as HTMLInputElement).checked).toBe(true);
    expect(isOff(inDialog('신고하기'))).toBe(false);
  });

  it('says the wait of a 429', async () => {
    await openRead(
      {},
      {
        [REPORT]: () =>
          new Response(JSON.stringify({ status: 429, code: 'tooManyRequests' }), {
            status: 429,
            headers: { 'Content-Type': 'application/problem+json', 'Retry-After': '30' },
          }),
      },
    );
    fireEvent.click(reportButton());
    fireEvent.click(radio('부적절한 내용'));
    fireEvent.click(inDialog('신고하기'));
    await act(() => settle());
    expect(within(dialog()).getByRole('alert').textContent).toBe(
      '요청이 많습니다. 30초 뒤에 다시 해 주세요.',
    );
  });

  it('closes with × and with 취소, the focus back on 신고', async () => {
    await openRead();
    fireEvent.click(reportButton());
    fireEvent.click(inDialog('닫기'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(reportButton());

    fireEvent.click(reportButton());
    fireEvent.click(inDialog('취소'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(reportButton());
  });
});
