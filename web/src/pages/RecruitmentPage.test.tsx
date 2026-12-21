import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App, routes } from '../App';
import type { RecruitmentList, RecruitmentRecordPage, Student } from '../api';
import {
  clearCsrfCookie,
  fakeServer,
  member,
  notLoggedIn,
  problem,
  type Sent,
  setCsrfCookie,
  settle,
  signupStatus,
} from '../testing/fakeServer';
import { banner, record } from '../testing/recruitmentFixtures';
import { doneToast } from '../testing/toasts';

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  vi.unstubAllGlobals();
});

function student(id: number, name: string, starGrade = 3): Student {
  return {
    id,
    name,
    aliases: [],
    attackType: 'explosion',
    defenseType: 'light',
    exTags: [],
    hasUniqueItem: true,
    releasedGlobal: true,
    releasedJp: true,
    role: 'striker',
    tacticRole: 'dealer',
    starGrade,
  };
}

const STUDENTS = [student(101, '학생가(수영복)'), student(7, '코토네'), student(9, '별둘', 2)];

const SAVED = record({
  banner: banner({ id: 1, recorded: true, event: { id: 5, name: '시험 이벤트' } }),
  memo: '비밀',
});
const OTHER = record({
  banner: banner({ id: 2, recorded: true, pickups: [{ id: 7, name: '코토네' }] }),
  students: [],
  star3Count: 0,
  startStack: 7,
  endStack: 37,
});

function list(over: Partial<RecruitmentList> = {}): RecruitmentList {
  return {
    periods: [
      {
        id: 10,
        startsAt: '2026-12-08T02:00:00Z',
        endsAt: '2026-12-22T01:59:00Z',
        pulls: 100,
        mileageTickets: 1,
        records: [SAVED, OTHER],
      },
    ],
    pityAuto: true,
    stacks: { regular: { bannerId: 1, endStack: 7 }, special: null },
    stats: {
      records: 2,
      ceilings: 0,
      halfSuccesses: 1,
      halfFailures: 0,
      gemPulls: 50,
      ticketPulls: 10,
      freePulls: 10,
      gemsSpent: 6000,
      mileageTickets: 1,
      general: { pulls: 100, star3: 1, pickups: 1, namedPulls: 100 },
      fes: { pulls: 0, star3: 0, pickups: 0, namedPulls: 0 },
    },
    ...over,
  };
}

type Answer = (request: Sent) => Response | Promise<Response>;

function serve(answers: Record<string, Answer> = {}) {
  setCsrfCookie('token');
  return fakeServer({
    'GET /api/v1/me': () => Response.json(member()),
    'GET /api/v1/signup': () => Response.json(signupStatus()),
    'GET /api/v1/students': () => Response.json({ students: STUDENTS, anyReleasedOn: false }),
    'GET /api/v1/me/recruitment': () => Response.json(list()),
    ...answers,
  });
}

async function open(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<App router={router} />);
  await act(() => settle());
  return router;
}

const click = async (element: HTMLElement) => {
  await act(async () => {
    fireEvent.click(element);
  });
  await act(() => settle());
};

describe('the list', () => {
  it('says a stack whose last record has no end stack is not known, not 0', async () => {
    serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(
          list({ stacks: { regular: { bannerId: 1, endStack: null }, special: null } }),
        ),
    });
    await open('/me/recruitment');
    expect(screen.queryByRole('img', { name: '통상 스택 0/200' })).toBeNull();
    expect(screen.getByRole('img', { name: '통상 스택 모름' })).toBeTruthy();
    expect(screen.queryByText('반천장까지 100')).toBeNull();
  });

  it('shows the stacks, the period with its mileage, and a card per record', async () => {
    serve();
    await open('/me/recruitment');
    const main = screen.getByRole('main');
    expect(within(main).getByRole('heading', { level: 1, name: '내 모집 기록' })).toBeTruthy();
    expect(document.title).toBe('내 모집 기록 · 몰루 아카이브');
    expect(within(main).getByRole('link', { name: '기록하기' }).getAttribute('href')).toBe(
      '/me/recruitment/new',
    );

    const stacks = within(main).getByRole('region', { name: '모집 스택' });
    expect(within(stacks).getByRole('img', { name: '통상 스택 7/200' })).toBeTruthy();
    expect(within(stacks).getByRole('img', { name: '한정 스택 0/200' })).toBeTruthy();
    expect(stacks.textContent).toContain('반천장까지 93');
    expect(stacks.textContent).toContain('기록이 없어요');

    expect(main.textContent).toContain('12월 8일 ~ 12월 22일');
    expect(main.textContent).toContain('기록한 모집 100회 · 마일리지 티켓 1장');
    const card = within(main).getByRole('article', { name: '학생가(수영복)' });
    expect(
      within(card).getByRole('link', { name: '학생가(수영복) 기록 편집' }).getAttribute('href'),
    ).toBe('/me/recruitment/1');
    expect(card.textContent).toContain('시험 이벤트 픽업');
    expect(card.textContent).toContain('70회');
    expect(card.textContent).toContain('청휘석 50 · 티켓 10 · 무료 10');
    expect(card.textContent).toContain('반천장 성공');
    expect(card.textContent).toContain('✎ 메모');
    // The memo itself stays in the form.
    expect(main.textContent).not.toContain('비밀');
    const other = within(main).getByRole('article', { name: '코토네' });
    expect(other.textContent).toContain('★3 없음');
    expect(other.textContent).toContain('픽업 못 얻음');
  });

  it('finds records by student or event name', async () => {
    serve();
    await open('/me/recruitment');
    const search = screen.getByRole('textbox', { name: '학생·이벤트 이름 찾기' });
    fireEvent.change(search, { target: { value: '시험이벤트' } });
    expect(
      screen.getAllByRole('article').map((card) => card.querySelector('h3')?.textContent),
    ).toEqual(['학생가(수영복)']);
    fireEvent.change(search, { target: { value: '없는이름' } });
    expect(screen.queryAllByRole('article')).toEqual([]);
  });

  it('has one surface and 첫 기록하기 with no record, and the gauges at 0', async () => {
    serve({
      'GET /api/v1/me/recruitment': () =>
        Response.json(list({ periods: [], stacks: { regular: null, special: null } })),
    });
    await open('/me/recruitment');
    const main = screen.getByRole('main');
    expect(main.textContent).toContain('아직 모집 기록이 없어요.');
    expect(
      within(main)
        .getAllByRole('link', { name: /기록하기/ })
        .map((link) => link.textContent),
    ).toEqual(['첫 기록하기']);
    expect(within(main).getByRole('img', { name: '통상 스택 0/200' })).toBeTruthy();
  });

  it('says a load error with its status and loads again', async () => {
    let calls = 0;
    serve({
      'GET /api/v1/me/recruitment': () => {
        calls += 1;
        return calls === 1 ? problem(500) : Response.json(list());
      },
    });
    await open('/me/recruitment');
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('모집 기록을 불러오지 못했습니다.');
    expect(alert.textContent).toContain('(HTTP 500)');
    expect(screen.getByRole('link', { name: '기록하기' })).toBeTruthy();
    await click(within(alert).getByRole('button', { name: '다시 불러오기' }));
    expect(screen.getAllByRole('article')).toHaveLength(2);
  });

  it('sends a guest home with the login notice', async () => {
    fakeServer({
      'GET /api/v1/me': notLoggedIn,
      'GET /api/v1/signup': () => Response.json(signupStatus()),
    });
    const router = await open('/me/recruitment');
    expect(router.state.location.pathname).toBe('/');
    expect(screen.getByText('로그인하면 볼 수 있는 페이지예요')).toBeTruthy();
  });
});

function recordPage(over: Partial<RecruitmentRecordPage> = {}): RecruitmentRecordPage {
  return { banner: SAVED.banner, record: SAVED, prefill: { value: 37, fromBannerId: 2 }, ...over };
}

describe('the form', () => {
  it('picks a banner: a recorded one opens its record, another opens with the stack prefilled', async () => {
    const fresh = banner({ id: 3, pickups: [{ id: 7, name: '코토네' }] });
    serve({
      'GET /api/v1/me/recruitment/banners?*': () =>
        Response.json({
          hasMore: false,
          periods: [
            {
              id: 10,
              startsAt: '2026-12-08T02:00:00Z',
              endsAt: '2026-12-22T01:59:00Z',
              banners: [SAVED.banner, fresh],
            },
          ],
        }),
      'GET /api/v1/me/recruitment/records/3': () =>
        Response.json(
          recordPage({ banner: fresh, record: null, prefill: { value: 7, fromBannerId: 1 } }),
        ),
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
    });
    const router = await open('/me/recruitment/new');
    expect(screen.getByRole('heading', { level: 1, name: '모집 기록하기' })).toBeTruthy();
    expect(screen.getByText('배너를 먼저 골라 주세요')).toBeTruthy();
    const rows = screen.getAllByRole('radio');
    expect(rows).toHaveLength(2);
    expect(rows[0].closest('label')?.textContent).toContain('✓ 기록함');

    await click(rows[1]);
    expect(router.state.location.pathname).toBe('/me/recruitment/new');
    expect((screen.getByRole('textbox', { name: '시작 스택' }) as HTMLInputElement).value).toBe(
      '7',
    );
    expect(screen.getByText(/의 끝 스택에서 채웠어요/).textContent).toContain(
      '학생가(수영복) 픽업',
    );

    await click(screen.getByRole('button', { name: '바꾸기' }));
    await click(screen.getAllByRole('radio')[0]);
    expect(router.state.location.pathname).toBe('/me/recruitment/1');
    expect(await screen.findByRole('heading', { level: 1, name: '모집 기록 고치기' })).toBeTruthy();
  });

  it('asks for a banner first when 저장 is pressed with none', async () => {
    serve({
      'GET /api/v1/me/recruitment/banners?*': () => Response.json({ hasMore: false, periods: [] }),
    });
    await open('/me/recruitment/new');
    expect(screen.getByText('찾는 배너가 없어요. 이름을 줄여서 찾아보세요.')).toBeTruthy();
    await click(screen.getByRole('button', { name: '저장' }));
    expect(document.activeElement).toBe(screen.getByRole('radiogroup', { name: '배너' }));
    expect(screen.getByText('배너를 골라 주세요.')).toBeTruthy();
  });

  it('saves what was typed and opens the list with a toast', async () => {
    const server = serve({
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
      'PUT /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
    });
    const router = await open('/me/recruitment/1');
    expect(screen.getByRole('textbox', { name: '청휘석' })).toHaveProperty('value', '50');
    fireEvent.change(screen.getByRole('textbox', { name: '무료' }), { target: { value: '-2a0' } });
    fireEvent.change(screen.getByRole('textbox', { name: '메모' }), {
      target: { value: '새 메모' },
    });
    expect(screen.getByText('4 / 500')).toBeTruthy();
    await click(screen.getByRole('button', { name: '저장' }));

    const put = server.sent.find((request) => request.method === 'PUT');
    expect(put?.body).toMatchObject({
      gemPulls: 50,
      ticketPulls: 10,
      freePulls: 20,
      students: [{ studentId: 101, pityTag: null }],
      startStack: 37,
      endStack: 7,
      memo: '새 메모',
      manualHalfFailures: null,
    });
    expect(router.state.location.pathname).toBe('/me/recruitment');
    expect(doneToast()).toBe('기록을 저장했습니다.');
  });

  it('moves the focus to the first field in error and does not save', async () => {
    const server = serve({
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
    });
    await open('/me/recruitment/1');
    fireEvent.change(screen.getByRole('textbox', { name: '★3 수' }), { target: { value: '999' } });
    fireEvent.change(screen.getByRole('textbox', { name: /^끝 스택/ }), {
      target: { value: '250' },
    });
    const save = screen.getByRole('button', { name: '저장' });
    await click(save);
    expect(save.getAttribute('aria-disabled')).toBeNull();
    const field = screen.getByRole('textbox', { name: '★3 수' });
    expect(document.activeElement).toBe(field);
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('★3 수는 모집 수보다 클 수 없어요.')).toBeTruthy();
    expect(screen.getByText('0에서 199 사이로 적어 주세요.')).toBeTruthy();
    expect(server.sent.some((request) => request.method === 'PUT')).toBe(false);
  });

  it('keeps what was typed and says a save error at the top', async () => {
    serve({
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
      'PUT /api/v1/me/recruitment/records/1': () => problem(500),
    });
    await open('/me/recruitment/1');
    await click(screen.getByRole('button', { name: '저장' }));
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('기록을 저장하지 못했습니다.');
    expect(alert.textContent).toContain('(HTTP 500)');
    expect(document.activeElement).toBe(alert);
  });

  it('adds ★3 students: the pickup by its chip, another ★3 from the picker of ★3 students only', async () => {
    serve({
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
    });
    await open('/me/recruitment/1');
    await click(screen.getByRole('button', { name: '+ 학생가(수영복)' }));
    expect(screen.getAllByRole('button', { name: '학생가(수영복) 빼기' })).toHaveLength(2);
    await click(screen.getByRole('button', { name: '+ 다른 ★3 학생 고르기' }));
    const dialog = screen.getByRole('dialog', { name: '★3 학생 고르기' });
    fireEvent.change(within(dialog).getByRole('combobox'), { target: { value: '별둘' } });
    expect(within(dialog).queryByRole('option')).toBeNull();
    fireEvent.change(within(dialog).getByRole('combobox'), { target: { value: '코토네' } });
    await click(within(dialog).getByRole('option', { name: /코토네/ }));
    expect(screen.getByRole('button', { name: '코토네 빼기' })).toBeTruthy();
    expect(screen.getByText('1명 중 3명')).toBeTruthy();
  });

  it('shows the warnings and the manual tags as the server gave them, and sends the tags', async () => {
    const manual = record({
      banner: SAVED.banner,
      pityMode: 'manual',
      manualReason: 'twoPickups',
      halfFailures: 1,
      students: [
        { studentId: 101, kind: 'pickup', pityTag: 'natural', tagSource: 'manual', isNew: false },
      ],
      warnings: [{ code: 'startStackDiffers', bannerId: 2, value: 30 }],
    });
    const server = serve({
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage({ record: manual })),
      'PUT /api/v1/me/recruitment/records/1': () => Response.json(recordPage({ record: manual })),
    });
    await open('/me/recruitment/1');
    expect(screen.getByText('픽업 학생이 둘인 배너예요.')).toBeTruthy();
    expect(
      screen.getByText(/시작 스택 37이 지난 기록 코토네 픽업의 끝 스택 30과 달라요./),
    ).toBeTruthy();
    await click(screen.getByRole('button', { name: '경고 1개' }));
    expect(document.activeElement?.id).toBe('rr-warning-0');
    await click(
      within(screen.getByRole('group', { name: '학생가(수영복)' })).getByRole('button', {
        name: '천장',
      }),
    );
    await click(screen.getByRole('button', { name: '반천장 실패 늘리기' }));
    await click(screen.getByRole('button', { name: '저장' }));
    expect(server.sent.find((request) => request.method === 'PUT')?.body).toMatchObject({
      students: [{ studentId: 101, pityTag: 'ceiling' }],
      manualHalfFailures: 2,
    });
  });

  it('deletes after one question', async () => {
    const server = serve({
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
      'DELETE /api/v1/me/recruitment/records/1': () => new Response(null, { status: 204 }),
    });
    const router = await open('/me/recruitment/1');
    await click(screen.getByRole('button', { name: '삭제' }));
    const dialog = screen.getByRole('dialog', { name: '기록 삭제' });
    expect(dialog.textContent).toContain(
      '학생가(수영복) 픽업 기록을 삭제합니다. 되돌릴 수 없습니다.',
    );
    await click(within(dialog).getByRole('button', { name: '삭제' }));
    expect(server.requests()).toContain('DELETE /api/v1/me/recruitment/records/1');
    expect(router.state.location.pathname).toBe('/me/recruitment');
    expect(doneToast()).toBe('기록을 삭제했습니다.');
  });

  it('sends an address that is no banner ID home', async () => {
    serve();
    const router = await open('/me/recruitment/abc');
    expect(router.state.location.pathname).toBe('/');
  });
});

const FRESH = banner({ id: 3, pickups: [{ id: 7, name: '코토네' }] });
const FRESH_TWO = banner({ id: 4, pickups: [{ id: 101, name: '학생가(수영복)' }] });

/** The picker's one page: the saved banner, then two without a record. */
const PICKER = {
  'GET /api/v1/me/recruitment/banners?*': () =>
    Response.json({
      hasMore: false,
      periods: [
        {
          id: 10,
          startsAt: '2026-12-08T02:00:00Z',
          endsAt: '2026-12-22T01:59:00Z',
          banners: [SAVED.banner, FRESH, FRESH_TWO],
        },
      ],
    }),
};

const freshPage = (b: typeof FRESH) =>
  Response.json(recordPage({ banner: b, record: null, prefill: { value: 7, fromBannerId: 1 } }));

/** An answer that waits for [release]. */
function held() {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { gate, release: () => act(async () => release()) };
}

describe('the form, after review', () => {
  it('offers no 바꾸기 on a saved record: its banner stays its own', async () => {
    serve({ 'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage()) });
    await open('/me/recruitment/1');
    expect(screen.getByRole('textbox', { name: '청휘석' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '바꾸기' })).toBeNull();
  });

  it('works the chips out again when the banner changes', async () => {
    serve({
      ...PICKER,
      'GET /api/v1/me/recruitment/records/3': () => freshPage(FRESH),
      'GET /api/v1/me/recruitment/records/4': () => freshPage(FRESH_TWO),
    });
    await open('/me/recruitment/new');
    await click(screen.getAllByRole('radio')[1]);
    await click(screen.getByRole('button', { name: '+ 코토네' }));
    expect(
      screen.getByRole('button', { name: '코토네 빼기' }).closest('.rr-chip')?.className,
    ).toContain('is-pickup');
    await click(screen.getByRole('button', { name: '바꾸기' }));
    await click(screen.getAllByRole('radio')[2]);
    expect(
      screen.getByRole('button', { name: '코토네 빼기' }).closest('.rr-chip')?.className,
    ).toContain('is-other');
    expect(screen.getByRole('button', { name: '+ 학생가(수영복)' })).toBeTruthy();
  });

  it('picks on a click or Enter, not on an arrow key, and 취소 keeps the banner', async () => {
    const server = serve({
      ...PICKER,
      'GET /api/v1/me/recruitment/records/3': () => freshPage(FRESH),
      'GET /api/v1/me/recruitment/records/4': () => freshPage(FRESH_TWO),
    });
    const router = await open('/me/recruitment/new');
    const rows = screen.getAllByRole('radio');
    // A browser moves the check with the arrow keys and clicks the next radio: no pick.
    await act(async () => {
      fireEvent.keyDown(rows[1], { key: 'ArrowUp' });
      fireEvent.click(rows[0]);
    });
    await act(() => settle());
    expect(router.state.location.pathname).toBe('/me/recruitment/new');
    expect(screen.getAllByRole('radio')).toHaveLength(3);
    await act(async () => {
      fireEvent.keyDown(screen.getAllByRole('radio')[1], { key: 'Enter' });
    });
    await act(() => settle());
    expect(screen.queryByRole('radio')).toBeNull();
    expect(server.requests()).toContain('GET /api/v1/me/recruitment/records/3');
    await click(screen.getByRole('button', { name: '바꾸기' }));
    await click(screen.getByRole('button', { name: '취소' }));
    expect(screen.queryByRole('radio')).toBeNull();
    expect(
      within(screen.getByRole('region', { name: '배너' })).getByText('코토네', {
        selector: '.rr-pick-name',
      }),
    ).toBeTruthy();
  });

  it('keeps the last pick when an older answer comes back later', async () => {
    const slow = held();
    serve({
      ...PICKER,
      'GET /api/v1/me/recruitment/records/3': async () => {
        await slow.gate;
        return freshPage(FRESH);
      },
      'GET /api/v1/me/recruitment/records/4': () => freshPage(FRESH_TWO),
    });
    await open('/me/recruitment/new');
    await click(screen.getAllByRole('radio')[1]);
    await click(screen.getAllByRole('radio')[2]);
    await slow.release();
    await act(() => settle());
    expect(
      within(screen.getByRole('region', { name: '배너' })).getByText('학생가(수영복)', {
        selector: '.rr-pick-name',
      }),
    ).toBeTruthy();
  });

  it('keeps 저장 enabled while the save is on its way', async () => {
    const slow = held();
    serve({
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
      'PUT /api/v1/me/recruitment/records/1': async () => {
        await slow.gate;
        return Response.json(recordPage());
      },
    });
    await open('/me/recruitment/1');
    await click(screen.getByRole('button', { name: '저장' }));
    expect(
      screen.getByRole('button', { name: '저장하는 중' }).getAttribute('aria-disabled'),
    ).toBeNull();
    await slow.release();
  });

  it('names a banner the warning points at even when it has no record', async () => {
    const warned = record({
      banner: SAVED.banner,
      warnings: [{ code: 'missingRecord', bannerId: 8 }],
    });
    serve({
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage({ record: warned })),
      'GET /api/v1/me/recruitment/records/8': () =>
        Response.json(
          recordPage({
            banner: banner({ id: 8, pickups: [{ id: 7, name: '코토네' }] }),
            record: null,
          }),
        ),
    });
    await open('/me/recruitment/1');
    await act(() => settle());
    expect(screen.getByText('코토네 픽업 기록이 빠져 있어요.')).toBeTruthy();
  });

  it('asks for each warned banner once, however the answers come back', async () => {
    const slow = held();
    const warned = record({
      banner: SAVED.banner,
      warnings: [
        { code: 'missingRecord', bannerId: 8 },
        { code: 'missingRecord', bannerId: 9 },
      ],
    });
    const named = (id: number, name: string) =>
      Response.json(
        recordPage({ banner: banner({ id, pickups: [{ id: 7, name }] }), record: null }),
      );
    const server = serve({
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage({ record: warned })),
      'GET /api/v1/me/recruitment/records/8': () => named(8, '코토네'),
      'GET /api/v1/me/recruitment/records/9': async () => {
        await slow.gate;
        return named(9, '별둘');
      },
    });
    await open('/me/recruitment/1');
    await slow.release();
    await act(() => settle());
    expect(screen.getByText('코토네 픽업 기록이 빠져 있어요.')).toBeTruthy();
    expect(screen.getByText('별둘 픽업 기록이 빠져 있어요.')).toBeTruthy();
    const asked = server.requests().filter((line) => /records\/(8|9)$/.test(line));
    expect(asked.sort()).toEqual([
      'GET /api/v1/me/recruitment/records/8',
      'GET /api/v1/me/recruitment/records/9',
    ]);
  });

  it('ends the typed start stack line as the number is read', async () => {
    const typed = record({ banner: SAVED.banner, startStackTyped: true, startStack: 50 });
    serve({
      'GET /api/v1/me/recruitment/records/1': () =>
        Response.json(recordPage({ record: typed, prefill: { value: 45, fromBannerId: 2 } })),
    });
    await open('/me/recruitment/1');
    expect(screen.getByText(/직접 고친 값이에요/).textContent).toContain('의 끝 스택은 45예요.');
  });

  it('claims no fill when the last record of the scope has no end stack', async () => {
    const fresh = banner({ id: 3, pickups: [{ id: 7, name: '코토네' }] });
    serve({
      'GET /api/v1/me/recruitment/records/3': () =>
        Response.json(
          recordPage({ banner: fresh, record: null, prefill: { value: null, fromBannerId: 2 } }),
        ),
    });
    await open('/me/recruitment/3');
    const start = screen.getByRole('textbox', { name: '시작 스택' }) as HTMLInputElement;
    expect(start.value).toBe('');
    fireEvent.change(start, { target: { value: '40' } });
    const main = screen.getByRole('main').textContent ?? '';
    expect(main).not.toContain('null');
    expect(main).not.toContain('채웠어요');
    expect(screen.getByText('게임의 파란 숫자를 적어 주세요.')).toBeTruthy();
  });

  it('says nothing of a previous end stack it does not know on a typed record', async () => {
    const typed = record({ banner: SAVED.banner, startStackTyped: true, startStack: 50 });
    serve({
      'GET /api/v1/me/recruitment/records/1': () =>
        Response.json(recordPage({ record: typed, prefill: { value: null, fromBannerId: 2 } })),
    });
    await open('/me/recruitment/1');
    const main = screen.getByRole('main').textContent ?? '';
    expect(main).not.toContain('null');
    expect(main).not.toContain('직접 고친 값이에요');
  });

  it('sends one DELETE however often 삭제 is pressed', async () => {
    const slow = held();
    const server = serve({
      'GET /api/v1/me/recruitment/records/1': () => Response.json(recordPage()),
      'DELETE /api/v1/me/recruitment/records/1': async () => {
        await slow.gate;
        return new Response(null, { status: 204 });
      },
    });
    await open('/me/recruitment/1');
    await click(screen.getByRole('button', { name: '삭제' }));
    const confirm = within(screen.getByRole('dialog', { name: '기록 삭제' })).getByRole('button', {
      name: '삭제',
    });
    await act(async () => {
      fireEvent.click(confirm);
      fireEvent.click(confirm);
    });
    await act(async () => {
      fireEvent.click(screen.getAllByRole('button', { name: '삭제' })[0]);
    });
    await slow.release();
    await act(() => settle());
    expect(server.requests().filter((line) => line.startsWith('DELETE'))).toHaveLength(1);
  });
});
