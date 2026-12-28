import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import {
  clearCsrfCookie,
  fakeServer,
  member,
  openAt,
  problem,
  setCsrfCookie,
  settle,
} from '../testing/fakeServer';
import { adminReports, reportedTactic } from '../testing/reportFixtures';

// 지난 신고 (direction.md 59.2, 66.6; spec 11.3): the reports from before 제안/문의, one section per
// reported tactic with its reports grouped, read-only.

const LIST = (status: string) => `GET /api/v1/admin/reports?status=${status}`;

function serve() {
  return fakeServer({
    'GET /api/v1/me': () => Response.json(member({ role: 'admin' })),
    'GET /api/v1/icons': () => problem(404),
    'GET /api/v1/admin/inquiries/summary': () => Response.json({ received: 0 }),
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
  });
}

const section = () => screen.getByRole('region', { name: '신고된 택틱' });

async function open() {
  render(<App />);
  await screen.findByRole('heading', { level: 1, name: '지난 신고' });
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
  it('is 지난 신고 in 관리, read-only, with its hint', async () => {
    serve();
    await open();
    expect(screen.getByRole('link', { name: '지난 신고' }).getAttribute('aria-current')).toBe(
      'page',
    );
    expect(
      screen.getByText('새 신고는 문의로 받습니다. 지난 신고는 볼 수만 있습니다.'),
    ).toBeTruthy();
    expect(within(section()).queryAllByRole('button')).toEqual([]);
  });

  it('has the three status segments, 대기 with its count pressed first', async () => {
    const server = serve();
    await open();
    const group = screen.getByRole('group', { name: '상태' });
    const segments = within(group).getAllByRole('button');
    expect(segments.map((each) => each.textContent)).toEqual(['대기 1', '숨김 처리', '기각']);
    expect(segments[0].getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(segments[2]);
    await act(() => settle());
    expect(server.requests()).toContain(LIST('rejected'));
    expect(screen.getByText('기각한 신고가 없습니다.')).toBeTruthy();
  });

  it('shows a tactic with its link, meta line, reason chips, notes and pictures', async () => {
    serve();
    await open();
    const link = within(section()).getByRole('link', { name: '신고된 택틱' });
    expect(link.getAttribute('href')).toBe('/tactics/tc_reported1');
    const meta = section().querySelector('.report-meta') as HTMLElement;
    expect([...meta.querySelectorAll('.report-meta-part')].map((each) => each.textContent)).toEqual(
      ['비나', '작성자 작성자 선생님', '신고 3건', '마지막 2026.12.14 14:30'],
    );
    const reasons = [...section().querySelectorAll('.report-chips .plate-tag')];
    expect(reasons.map((each) => each.textContent)).toEqual(['부적절한 그림 2', '부적절한 내용 1']);
    // Display-only labels: the shared tag, muted soft m (direction.md 69).
    expect(reasons[0].className).toBe('plate-tag is-muted is-soft is-m is-plain');
    expect(
      [...section().querySelectorAll('.report-quote')].map((each) => each.textContent),
    ).toEqual(['“카드 그림이 문제입니다” 2026.12.14 14:30']);
    expect(within(section()).getByRole('img', { name: '카드 그림 1' })).toBeTruthy();
  });

  it('shows a tactic made private by its public ID only, with no link, boss, author or pictures', async () => {
    fakeServer({
      'GET /api/v1/me': () => Response.json(member({ role: 'admin' })),
      'GET /api/v1/icons': () => problem(404),
      'GET /api/v1/admin/inquiries/summary': () => Response.json({ received: 0 }),
      // As the server answers it: no title, boss, author or pictures.
      [LIST('pending')]: () =>
        Response.json(
          adminReports([
            reportedTactic({
              title: undefined,
              bossName: undefined,
              authorId: undefined,
              authorName: undefined,
              visibility: 'private',
              pictures: [],
            }),
          ]),
        ),
    });
    await open();
    const region = screen.getByRole('region', { name: 'tc_reported1' });
    expect(within(region).queryByRole('link')).toBeNull();
    expect(within(region).queryByRole('img')).toBeNull();
    const meta = region.querySelector('.report-meta') as HTMLElement;
    expect([...meta.querySelectorAll('.report-meta-part')].map((each) => each.textContent)).toEqual(
      ['비공개로 바뀐 택틱', '신고 3건', '마지막 2026.12.14 14:30'],
    );
    expect(within(region).getAllByText('부적절한 그림 2')).toHaveLength(1);
    expect([...region.querySelectorAll('.report-quote')].map((each) => each.textContent)).toEqual([
      '“카드 그림이 문제입니다” 2026.12.14 14:30',
    ]);
  });

  it('shows the hidden tab with the hide time and the reason', async () => {
    serve();
    await open();
    fireEvent.click(
      within(screen.getByRole('group', { name: '상태' })).getByRole('button', {
        name: '숨김 처리',
      }),
    );
    await act(() => settle());
    expect(section().querySelector('.report-hidden')?.textContent).toBe(
      '2026.12.14 15:00 숨김 · 부적절한 그림',
    );
  });
});
