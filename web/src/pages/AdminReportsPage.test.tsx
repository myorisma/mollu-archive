import { act, cleanup, configure, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import {
  clearCsrfCookie,
  fakeServer,
  heldAnswer,
  isOff,
  member,
  openAt,
  problem,
  type Sent,
  setCsrfCookie,
  settle,
} from '../testing/fakeServer';
import { adminReports, reportedTactic } from '../testing/reportFixtures';

// The page's live region repeats the visible lines: queries look at the visible ones.
configure({ defaultIgnore: 'script, style, .visually-hidden[aria-live]' });

// 신고 (direction.md 59.2; spec 11.3): one section per reported tactic, its reports grouped, with
// 숨기기, 기각, 작성자 글쓰기 정지 and 그림 지우기; the 숨김 처리 tab with 숨김 풀기.

const LIST = (status: string) => `GET /api/v1/admin/reports?status=${status}`;
const HIDE = 'POST /api/v1/admin/tactics/tc_reported1/hide';
const UNHIDE = 'POST /api/v1/admin/tactics/tc_reported1/unhide';
const DISMISS = 'POST /api/v1/admin/reports/12/dismiss';
const SUSPEND = 'POST /api/v1/admin/users/42/suspend';
const REMOVE = 'POST /api/v1/admin/reports/12/card-pictures/p_0123456789abcdef/remove';

type Answer = (request: Sent) => Response | Promise<Response>;

function serve(routes: Record<string, Answer> = {}) {
  return fakeServer({
    'GET /api/v1/me': () => Response.json(member({ role: 'admin' })),
    'GET /api/v1/icons': () => problem(404),
    [LIST('pending')]: () => Response.json(adminReports()),
    [LIST('hidden')]: () =>
      Response.json(
        adminReports(
          [
            reportedTactic({
              hiddenAt: '2026-12-14T06:00:00Z',
              hiddenReason: '부적절한 그림',
              reports: [
                {
                  id: 11,
                  reason: 'picture',
                  createdAt: '2026-12-14T05:30:00Z',
                  handledAt: '2026-12-14T06:00:00Z',
                },
              ],
            }),
          ],
          1,
        ),
      ),
    [LIST('rejected')]: () => Response.json(adminReports([], 1)),
    [HIDE]: () => new Response(null, { status: 204 }),
    [UNHIDE]: () => new Response(null, { status: 204 }),
    [DISMISS]: () => new Response(null, { status: 204 }),
    [SUSPEND]: () => Response.json({}),
    [REMOVE]: () => Response.json({ removed: 2 }),
    ...routes,
  });
}

const button = (name: string, root: HTMLElement = document.body) =>
  within(root).getByRole('button', { name });
const section = () => screen.getByRole('region', { name: '신고된 택틱' });
const sentTo = (server: ReturnType<typeof serve>, route: string) =>
  server.sent.filter((each) => `${each.method} ${each.url}` === route);

async function open() {
  render(<App />);
  await screen.findByRole('heading', { level: 1, name: '신고' });
  await act(() => settle());
}

beforeEach(() => {
  openAt('/admin/reports');
  setCsrfCookie('reports-token');
});

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  vi.unstubAllGlobals();
  openAt('/');
});

describe('AdminReportsPage', () => {
  it('is a menu item of 관리 now, with its title and hint', async () => {
    serve();
    await open();
    expect(screen.getByRole('link', { name: '신고' }).getAttribute('aria-current')).toBe('page');
    expect(
      screen.getByText(
        '택틱마다 신고를 모아 보여 줍니다. 숨기면 그 택틱의 대기 중인 신고가 모두 숨김 처리로 바뀝니다.',
      ),
    ).toBeTruthy();
  });

  it('has the three status segments, 대기 with its count pressed first', async () => {
    const server = serve();
    await open();
    const group = screen.getByRole('group', { name: '상태' });
    const segments = within(group).getAllByRole('button');
    expect(segments.map((each) => each.textContent)).toEqual(['대기 1', '숨김 처리', '기각']);
    expect(segments.map((each) => each.getAttribute('aria-pressed'))).toEqual([
      'true',
      'false',
      'false',
    ]);
    expect(group.className).toContain('toggle-segments');

    fireEvent.click(segments[2]);
    await act(() => settle());
    expect(server.requests()).toContain(LIST('rejected'));
    expect(button('기각', group).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('기각한 신고가 없습니다.')).toBeTruthy();
    // Pressing the pressed one keeps it: one is always pressed.
    fireEvent.click(button('기각', group));
    expect(button('기각', group).getAttribute('aria-pressed')).toBe('true');
  });

  it('shows a tactic with its link, meta line, reason chips, notes and pictures', async () => {
    serve();
    await open();
    const link = within(section()).getByRole('link', { name: '신고된 택틱' });
    expect(link.getAttribute('href')).toBe('/tactics/tc_reported1');

    const meta = section().querySelector('.report-meta') as HTMLElement;
    expect([...meta.querySelectorAll('.report-meta-part')].map((each) => each.textContent)).toEqual(
      ['비나', '작성자 작성자 선생님', '신고 3건', '마지막 12.14 14:30'],
    );
    // The most first: 부적절한 그림 twice, then 부적절한 내용 once.
    expect([...section().querySelectorAll('.report-chip')].map((each) => each.textContent)).toEqual(
      ['부적절한 그림 2', '부적절한 내용 1'],
    );
    const notes = [...section().querySelectorAll('.report-quote')];
    expect(notes.map((each) => each.textContent)).toEqual(['“카드 그림이 문제입니다” 12.14 14:30']);

    const picture = within(section()).getByRole('img', { name: '카드 그림 1' });
    expect(picture.getAttribute('src')).toBe(
      'https://assets.example/user/card-pictures/thumb/a.webp',
    );
    expect(button('그림 지우기', section())).toBeTruthy();
    const actions = section().querySelector('.report-actions') as HTMLElement;
    expect(
      within(actions)
        .getAllByRole('button')
        .map((each) => each.textContent),
    ).toEqual(['숨기기', '기각', '작성자 글쓰기 정지']);
    expect(button('숨기기', actions).className).toBe('tool-button danger');
    expect(button('작성자 글쓰기 정지', actions).className).toBe('tool-button danger');
  });

  it('says when nothing waits', async () => {
    serve({ [LIST('pending')]: () => Response.json(adminReports([], 0)) });
    await open();
    expect(screen.getByText('대기 중인 신고가 없습니다.')).toBeTruthy();
    expect(button('대기 0')).toBeTruthy();
  });

  it('hides with the top reason prefilled, the notes above the field, then lists again', async () => {
    let lists = 0;
    const server = serve({
      [LIST('pending')]: () => {
        lists += 1;
        return Response.json(lists === 1 ? adminReports() : adminReports([], 0));
      },
    });
    await open();
    fireEvent.click(button('숨기기', section()));
    const dialog = screen.getByRole('dialog', { name: '이 택틱을 숨길까요?' });
    expect(
      within(dialog).getByText(
        '작성자 말고는 볼 수 없게 됩니다. 대기 중인 신고 3건은 숨김 처리로 바뀝니다.',
      ),
    ).toBeTruthy();
    const field = within(dialog).getByRole('textbox', {
      name: '숨긴 이유 (작성자에게 그대로 보입니다)',
    }) as HTMLTextAreaElement;
    expect(field.value).toBe('부적절한 그림');
    expect(field.getAttribute('maxlength')).toBe('500');
    const note = within(dialog).getByText('“카드 그림이 문제입니다”');
    expect(note.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      within(dialog)
        .getAllByRole('button')
        .map((each) => each.textContent),
    ).toEqual(['숨기기', '취소']);

    fireEvent.change(field, { target: { value: '부적절한 그림입니다' } });
    fireEvent.click(button('숨기기', dialog));
    await act(() => settle());
    expect(sentTo(server, HIDE)[0]?.body).toEqual({ reason: '부적절한 그림입니다' });
    expect(sentTo(server, HIDE)[0]?.headers.get('X-XSRF-TOKEN')).toBe('reports-token');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('숨겼습니다.')).toBeTruthy();
    expect(screen.getByText('대기 중인 신고가 없습니다.')).toBeTruthy();
  });

  it('needs a hide reason: an empty one says why and sends nothing', async () => {
    const server = serve();
    await open();
    fireEvent.click(button('숨기기', section()));
    const dialog = screen.getByRole('dialog', { name: '이 택틱을 숨길까요?' });
    const field = within(dialog).getByRole('textbox');
    fireEvent.change(field, { target: { value: '  ' } });
    fireEvent.click(button('숨기기', dialog));
    expect(document.activeElement).toBe(field);
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(field.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
      '숨긴 이유를 적어 주세요.',
    );
    expect(sentTo(server, HIDE)).toHaveLength(0);
  });

  it('says a private tactic cannot be hidden (404)', async () => {
    serve({ [HIDE]: () => problem(404, 'tacticNotFound') });
    await open();
    fireEvent.click(button('숨기기', section()));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(button('숨기기', dialog));
    await act(() => settle());
    expect(within(dialog).getByRole('alert').textContent).toBe(
      '없거나 비공개인 택틱이라 숨길 수 없습니다.',
    );
  });

  it('reads 숨기는 중 while hiding, and a second press sends nothing', async () => {
    const held = heldAnswer();
    const server = serve({ [HIDE]: held.answer });
    await open();
    fireEvent.click(button('숨기기', section()));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(button('숨기기', dialog));
    const busy = button('숨기는 중', dialog);
    expect(isOff(busy)).toBe(true);
    fireEvent.click(busy);
    expect(sentTo(server, HIDE)).toHaveLength(1);
    await act(async () => held.release(new Response(null, { status: 204 })));
  });

  it('dismisses with no dialog', async () => {
    const server = serve();
    await open();
    fireEvent.click(button('기각', section()));
    await act(() => settle());
    expect(sentTo(server, DISMISS)).toHaveLength(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('기각했습니다.')).toBeTruthy();
  });

  it('suspends the author with the top reason prefilled', async () => {
    const server = serve();
    await open();
    fireEvent.click(button('작성자 글쓰기 정지', section()));
    const dialog = screen.getByRole('dialog', { name: '이 회원의 글쓰기를 정지할까요?' });
    const field = within(dialog).getByRole('textbox', {
      name: '정지 이유 (회원에게 그대로 보입니다)',
    }) as HTMLTextAreaElement;
    expect(field.value).toBe('부적절한 그림');
    expect(field.getAttribute('maxlength')).toBe('500');
    expect(
      within(dialog)
        .getAllByRole('button')
        .map((each) => each.textContent),
    ).toEqual(['정지', '취소']);
    expect(button('정지', dialog).className).toBe('tool-button danger');
    fireEvent.click(button('정지', dialog));
    await act(() => settle());
    expect(sentTo(server, SUSPEND)[0]?.body).toEqual({ reason: '부적절한 그림' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByText('작성자 선생님의 글쓰기를 정지했습니다.')).toBeTruthy();
  });

  it('removes a reported picture after the confirm, with the top reason as the reason', async () => {
    const server = serve();
    await open();
    fireEvent.click(button('그림 지우기', section()));
    const dialog = screen.getByRole('dialog', { name: '이 그림을 지울까요?' });
    expect(
      within(dialog)
        .getAllByRole('button')
        .map((each) => each.textContent),
    ).toEqual(['지우기', '취소']);
    fireEvent.click(button('지우기', dialog));
    await act(() => settle());
    expect(sentTo(server, REMOVE)[0]?.body).toEqual({ reason: '부적절한 그림' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(
      screen.getByText('2장을 지웠습니다. CDN에서 사라지기까지 몇 분 걸릴 수 있습니다.'),
    ).toBeTruthy();
  });

  it('shows the hidden tab with the hide time, the reason and 숨김 풀기', async () => {
    const server = serve();
    await open();
    fireEvent.click(button('숨김 처리', screen.getByRole('group', { name: '상태' })));
    await act(() => settle());
    expect(section().querySelector('.report-hidden')?.textContent).toBe(
      '12.14 15:00 숨김 · 부적절한 그림',
    );
    const actions = section().querySelector('.report-actions') as HTMLElement;
    expect(
      within(actions)
        .getAllByRole('button')
        .map((each) => each.textContent),
    ).toEqual(['숨김 풀기']);
    fireEvent.click(button('숨김 풀기', actions));
    await act(() => settle());
    expect(sentTo(server, UNHIDE)[0]?.body).toEqual({});
    expect(screen.getByText('숨김을 풀었습니다.')).toBeTruthy();
  });

  it('shows a tactic hidden from the 기각 tab with its reason only: no count, chips or picture removal', async () => {
    serve({
      [LIST('hidden')]: () =>
        Response.json(
          adminReports(
            [
              reportedTactic({
                hiddenAt: '2026-12-14T06:00:00Z',
                hiddenReason: '부적절한 그림',
                reports: [],
              }),
            ],
            0,
          ),
        ),
    });
    await open();
    fireEvent.click(button('숨김 처리', screen.getByRole('group', { name: '상태' })));
    await act(() => settle());
    const meta = section().querySelector('.report-meta') as HTMLElement;
    expect([...meta.querySelectorAll('.report-meta-part')].map((each) => each.textContent)).toEqual(
      ['비나', '작성자 작성자 선생님'],
    );
    expect(section().querySelector('.report-hidden')?.textContent).toBe(
      '12.14 15:00 숨김 · 부적절한 그림',
    );
    expect(section().querySelector('.report-chips')).toBeNull();
    expect(within(section()).queryByRole('button', { name: '그림 지우기' })).toBeNull();
    expect(button('숨김 풀기', section())).toBeTruthy();
  });

  it('ties each action to its tactic: the buttons are described by the section title', async () => {
    serve();
    await open();
    const title = section().querySelector('.report-title') as HTMLElement;
    for (const name of ['숨기기', '기각', '작성자 글쓰기 정지', '그림 지우기']) {
      expect(button(name, section()).getAttribute('aria-describedby')).toBe(title.id);
    }
  });

  it('offers 숨기기 again in the 기각 tab, with no 기각', async () => {
    serve({ [LIST('rejected')]: () => Response.json(adminReports([reportedTactic()], 0)) });
    await open();
    fireEvent.click(button('기각', screen.getByRole('group', { name: '상태' })));
    await act(() => settle());
    const actions = section().querySelector('.report-actions') as HTMLElement;
    expect(
      within(actions)
        .getAllByRole('button')
        .map((each) => each.textContent),
    ).toEqual(['숨기기', '작성자 글쓰기 정지']);
    fireEvent.click(button('숨기기', actions));
    // No report waits in this tab: the dialog does not count any.
    expect(
      within(screen.getByRole('dialog')).getByText('작성자 말고는 볼 수 없게 됩니다.'),
    ).toBeTruthy();
  });
});
