import {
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
import type {
  Baselines,
  CouponNotice,
  ForecastItem,
  OfficialPictureRequest,
  ScheduleList,
  ScheduleNotice,
  SchedulePreview,
  UpdateNotice,
} from '../api';
import {
  clearCsrfCookie,
  fakeServer,
  isOff,
  member,
  openAt,
  problem,
  type Sent,
  setCsrfCookie,
} from '../testing/fakeServer';
import { item, sampleForecast } from '../testing/forecastFixtures';
import { anchorOptions, withAnchor, withCouponPicture, withTerrain } from './AdminSchedulePage';

// The page's live region repeats the visible lines: queries look at the visible ones.
configure({ defaultIgnore: 'script, style, .visually-hidden[aria-live]' });

const URL_1 = 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=1';

const NOTICE: ScheduleNotice = {
  sourceUrl: URL_1,
  noticeDate: '2026-01-01',
  region: 'kr',
  savedAt: null,
  entries: [
    {
      kind: 'pickup',
      startsAt: '2026-01-02T15:00+09:00',
      endsAt: '2026-01-16T10:59+09:00',
      afterMaintenance: true,
      studentIds: [10001],
      runType: 'rerun',
      eventBound: null,
    },
    {
      kind: 'total_assault',
      startsAt: '2026-01-09T11:00+09:00',
      endsAt: '2026-01-16T03:59+09:00',
      afterMaintenance: false,
      bossKey: 'binah',
      terrain: 'outdoor',
    },
  ],
};

const NAMES = {
  students: [{ id: 10001, name: '시로코' }],
  bosses: [{ key: 'binah', name: '비나' }],
  events: [],
  multiFloorRaids: [],
};

const PREVIEW: SchedulePreview = { notice: NOTICE, names: NAMES };

const DRAFT = JSON.stringify({ sourceUrl: URL_1, noticeDate: '2026-01-01', entries: [] });

const EMPTY_LIST: ScheduleList = {
  notices: [],
  names: { students: [], bosses: [], events: [], multiFloorRaids: [] },
  unreadable: 0,
};

const BASELINES: Baselines = {
  firstRecordedDay: '2026-03-10',
  kinds: [
    { kind: 'time_attack', jpBackfillFrom: null, backfilledCount: 0, ignored: false },
    { kind: 'multi_floor_raid', jpBackfillFrom: '2026-02-01', backfilledCount: 2, ignored: false },
    { kind: 'pickup', jpBackfillFrom: '2026-01-20', backfilledCount: 0, ignored: true },
  ],
};

type Answer = (request: Sent) => Response | Promise<Response>;

function serve(routes: Record<string, Answer> = {}, list: () => ScheduleList = () => EMPTY_LIST) {
  return fakeServer({
    'GET /api/v1/me': () => Response.json(member({ role: 'admin' })),
    'GET /api/v1/icons': () => problem(404),
    'GET /api/v1/admin/schedule': () => Response.json(list()),
    'GET /api/v1/admin/schedule/baselines': () => Response.json(BASELINES),
    'GET /api/v1/admin/schedule/notices': () => Response.json([]),
    'GET /api/v1/admin/coupons': () => Response.json({ notices: [] }),
    'GET /api/v1/admin/official-pictures': () => Response.json({ requests: [], hostStops: [] }),
    'GET /api/v1/admin/schedule/main-story-pictures': () =>
      Response.json([
        {
          key: 'stories/main-chapter/kr-p2-vol2-fake-c1',
          url: '/images/stories/main-chapter/kr-p2-vol2-fake-c1-0.webp',
        },
        {
          key: 'stories/main-chapter/kr-p2-vol2-fake-c2-first',
          url: '/images/stories/main-chapter/kr-p2-vol2-fake-c2-first-0.webp',
        },
      ]),
    ...routes,
  });
}

function draftField(): HTMLTextAreaElement {
  return screen.getByRole('textbox', { name: '초안(JSON)' }) as HTMLTextAreaElement;
}

function button(name: string): HTMLElement {
  return screen.getByRole('button', { name });
}

/** The description of [element]: the texts its aria-describedby names, joined. */
function described(element: Element): string {
  return (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((id) => document.getElementById(id)?.textContent ?? '')
    .join(' ');
}

beforeEach(() => {
  openAt('/admin/schedule');
  setCsrfCookie('schedule-token');
});

afterEach(() => {
  cleanup();
  clearCsrfCookie();
  vi.unstubAllGlobals();
  openAt('/');
});

describe('AdminSchedulePage', () => {
  it('shows the admin the three parts, with the saved entries and the base dates', async () => {
    serve();
    render(<App />);

    expect(await screen.findByRole('heading', { level: 1, name: '확정 일정' })).toBeTruthy();
    expect(await screen.findByText('저장한 일정이 없습니다.')).toBeTruthy();
    expect(await screen.findByText('기록 시작일 2026-03-10')).toBeTruthy();
    const rows = screen
      .getAllByRole('listitem')
      .filter((item) => item.className === 'baseline-row');
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain('기록 시작일 2026-03-10 · 채운 일본 항목 0개');
    expect(rows[1].textContent).toContain('지금 2026-02-01 · 채운 일본 항목 2개');
    expect(rows[2].textContent).toContain('채운 항목이 없어 기록 시작일을 씁니다');
  });

  it('saves only the draft the preview showed, as the text it is', async () => {
    let saved = false;
    const server = serve(
      {
        'POST /api/v1/admin/schedule/preview': () => Response.json(PREVIEW),
        'PUT /api/v1/admin/schedule': () => {
          saved = true;
          return Response.json({ ...PREVIEW, replaced: 3 });
        },
      },
      () =>
        saved
          ? {
              notices: [{ ...NOTICE, savedAt: '2026-01-01T00:00:00Z' }],
              names: NAMES,
              unreadable: 0,
            }
          : EMPTY_LIST,
    );
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '확정 일정' });

    // The looks by role (direction.md 5.2, 51.3).
    expect([button('미리보기').className, button('저장').className]).toEqual([
      'ig-sub is-small',
      'ig-final is-small',
    ]);
    // Both stay on (51.4): 미리보기 with no draft focuses the field, its error its description.
    expect(isOff(button('미리보기'))).toBe(false);
    fireEvent.click(button('미리보기'));
    expect(document.activeElement).toBe(draftField());
    expect(draftField().getAttribute('aria-invalid')).toBe('true');
    expect(described(draftField())).toBe('초안을 입력해 주세요.');
    fireEvent.change(draftField(), { target: { value: DRAFT } });
    expect(draftField().getAttribute('aria-invalid')).toBeNull();
    // 저장 before a preview sends nothing and moves the focus to 미리보기, which says why.
    expect(isOff(button('저장'))).toBe(false);
    fireEvent.click(button('저장'));
    expect(document.activeElement).toBe(button('미리보기'));
    expect(described(button('미리보기'))).toContain('미리보기로 확인한 초안만 저장할 수 있습니다.');
    expect(server.requests()).not.toContain('PUT /api/v1/admin/schedule');
    fireEvent.click(button('미리보기'));

    const table = await screen.findByRole('table', { name: /미리보기/ });
    const cells = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((row) =>
        within(row)
          .getAllByRole('cell')
          .map((cell) => cell.textContent),
      );
    expect(cells).toEqual([
      ['점검 후 2026년 1월 2일 (금) 15:00 ~ 2026년 1월 16일 (금) 10:59', '픽업', '시로코 · 복각'],
      ['2026년 1월 9일 (금) 11:00 ~ 2026년 1월 16일 (금) 03:59', '총력전', '비나 · 야외'],
    ]);
    expect(within(table).getByText('한국 공지 · 확정')).toBeTruthy();
    expect(isOff(button('저장'))).toBe(false);

    // An edit after the preview asks for a new one.
    fireEvent.change(draftField(), { target: { value: `${DRAFT} ` } });
    fireEvent.click(button('저장'));
    expect(document.activeElement).toBe(button('미리보기'));
    expect(saved).toBe(false);
    fireEvent.change(draftField(), { target: { value: DRAFT } });
    fireEvent.click(button('미리보기'));
    await waitFor(() => expect(isOff(button('저장'))).toBe(false));

    fireEvent.click(button('저장'));
    expect(
      await screen.findByText('저장했습니다. 이 공지의 항목 3개를 새 항목 2개로 바꿨습니다.'),
    ).toBeTruthy();
    const put = server.sent.find((request) => request.method === 'PUT');
    expect(put?.body).toEqual(JSON.parse(DRAFT));
    expect(put?.headers.get('X-XSRF-TOKEN')).toBe('schedule-token');
    expect(draftField().value).toBe('');
    expect(await screen.findByRole('table', { name: /저장한 공지/ })).toBeTruthy();
  });

  it('picks a chapter picture per main story entry by name, with no fill-in, and a pick previews again', async () => {
    const story = (chapter: number, more: Record<string, unknown> = {}) => ({
      kind: 'main_story' as const,
      startsAt: `2026-01-0${chapter}T11:00+09:00`,
      part: 2,
      volume: 'Vol.2 가짜 편',
      chapter,
      ...more,
    });
    // A saved entry of the same volume with a picture: no longer copied to a new entry (spec 11.1).
    const savedList: ScheduleList = {
      ...EMPTY_LIST,
      notices: [
        {
          ...NOTICE,
          sourceUrl: `${URL_1}0`,
          entries: [story(1, { pictureKey: 'stories/main-chapter/kr-p2-vol2-fake-c1' })],
        },
      ],
    };
    const server = serve(
      {
        'POST /api/v1/admin/schedule/preview': (request) =>
          Response.json({
            notice: { ...NOTICE, entries: (request.body as { entries: unknown[] }).entries },
            names: NAMES,
          }),
        'PUT /api/v1/admin/schedule': () => Response.json({ ...PREVIEW, replaced: 0 }),
      },
      () => savedList,
    );
    render(<App />);
    await screen.findAllByRole('table', { name: /저장한 공지/ });
    const draft = {
      sourceUrl: URL_1,
      noticeDate: '2026-01-01',
      entries: [story(2, { half: 'first' }), story(3)],
    };
    fireEvent.change(draftField(), { target: { value: JSON.stringify(draft) } });
    fireEvent.click(button('미리보기'));

    // One pick per entry, by chapter; each lists the chapter pictures by name; none is filled in.
    const second = await screen.findByRole('group', { name: '2부 Vol.2 가짜 편 2장 전반 그림' });
    const third = screen.getByRole('group', { name: '2부 Vol.2 가짜 편 3장 그림' });
    const chosen = (pick: HTMLElement) =>
      within(pick)
        .getAllByRole('radio')
        .filter((radio) => (radio as HTMLInputElement).checked)
        .map((radio) => radio.parentElement?.textContent);
    expect(
      within(third)
        .getAllByRole('radio')
        .map((radio) => radio.parentElement?.textContent),
    ).toEqual(['그림 없음', 'kr-p2-vol2-fake-c1', 'kr-p2-vol2-fake-c2-first']);
    expect([chosen(second), chosen(third)]).toEqual([['그림 없음'], ['그림 없음']]);
    const previews = () =>
      server.sent.filter((request) => request.method === 'POST').map((request) => request.body);
    expect(previews()).toEqual([draft]);

    // A pick sets that entry's key only and previews again.
    fireEvent.click(within(second).getByRole('radio', { name: 'kr-p2-vol2-fake-c2-first' }));
    await waitFor(() => expect(previews()).toHaveLength(2));
    const picked = {
      ...draft,
      entries: [
        story(2, { half: 'first', pictureKey: 'stories/main-chapter/kr-p2-vol2-fake-c2-first' }),
        story(3),
      ],
    };
    expect(previews()[1]).toEqual(picked);
    expect(JSON.parse(draftField().value)).toEqual(picked);
    await waitFor(() => expect(chosen(second)).toEqual(['kr-p2-vol2-fake-c2-first']));
    expect(chosen(third)).toEqual(['그림 없음']);

    // 그림 없음 takes it out again.
    fireEvent.click(within(second).getByRole('radio', { name: '그림 없음' }));
    await waitFor(() => expect(previews()).toHaveLength(3));
    expect(previews()[2]).toEqual(draft);
    await waitFor(() => expect(isOff(button('저장'))).toBe(false));
    fireEvent.click(button('저장'));
    await screen.findByText(/저장했습니다/);
    expect(server.sent.find((request) => request.method === 'PUT')?.body).toEqual(draft);
  });

  describe('the main chapter picture picker', () => {
    const KR_C1 = 'stories/main-chapter/kr-p2-vol2-fake-c1';
    const JP_C1 = 'stories/main-chapter/jp-p2-vol2-fake-c1';
    const picture = (key: string) => ({ key, url: `/images/${key}-0.webp` });
    const entry = (more: Record<string, unknown> = {}) => ({
      kind: 'main_story' as const,
      startsAt: '2026-01-02T11:00+09:00',
      part: 2,
      volume: 'Vol.2 가짜 편',
      chapter: 1,
      ...more,
    });
    const GROUP = '2부 Vol.2 가짜 편 1장 그림';

    async function previewOne(
      region: 'kr' | 'jp',
      pictures: { key: string; url: string }[],
      more: Record<string, unknown> = {},
      preview: Answer = (request) =>
        Response.json({
          notice: { ...NOTICE, region, entries: (request.body as { entries: unknown[] }).entries },
          names: NAMES,
        }),
    ) {
      const server = serve({
        'GET /api/v1/admin/schedule/main-story-pictures': () => Response.json(pictures),
        'POST /api/v1/admin/schedule/preview': preview,
      });
      render(<App />);
      await screen.findByRole('textbox', { name: '초안(JSON)' });
      const draft = { sourceUrl: URL_1, noticeDate: '2026-01-01', entries: [entry(more)] };
      fireEvent.change(draftField(), { target: { value: JSON.stringify(draft) } });
      fireEvent.click(button('미리보기'));
      const group = await screen.findByRole('group', { name: GROUP });
      return { server, group };
    }
    const names = (group: HTMLElement) =>
      within(group)
        .getAllByRole('radio')
        .map((radio) => radio.parentElement?.textContent);

    it('keeps a clicked choice selected while its preview is on the way', async () => {
      let release: (answer: Response) => void = () => {};
      let calls = 0;
      const { group } = await previewOne('kr', [picture(KR_C1)], {}, (request) => {
        calls += 1;
        const answer = Response.json({
          notice: { ...NOTICE, entries: (request.body as { entries: unknown[] }).entries },
          names: NAMES,
        });
        if (calls === 1) return answer;
        return new Promise<Response>((resolve) => {
          release = resolve;
        }).then(() => answer);
      });
      const radio = within(group).getByRole('radio', { name: 'kr-p2-vol2-fake-c1' });
      fireEvent.click(radio);
      await waitFor(() => expect(calls).toBe(2));
      expect((radio as HTMLInputElement).checked).toBe(true);
      expect(
        (within(group).getByRole('radio', { name: '그림 없음' }) as HTMLInputElement).checked,
      ).toBe(false);
      release(new Response());
      await waitFor(() => expect(draftField().value).toContain(KR_C1));
      expect((radio as HTMLInputElement).checked).toBe(true);
    });

    it('shows only the own region by default, the other one behind the checkbox with its region named', async () => {
      const { group } = await previewOne('kr', [picture(JP_C1), picture(KR_C1)]);
      expect(names(group)).toEqual(['그림 없음', 'kr-p2-vol2-fake-c1']);
      const check = within(group).getByRole('checkbox', {
        name: '다른 지역 그림도 보기',
      }) as HTMLInputElement;
      expect(check.checked).toBe(false);
      // The site's drawn check box row (rules §9), not the browser's own box.
      expect(check.parentElement?.classList.contains('check')).toBe(true);
      fireEvent.click(check);
      expect(names(group)).toEqual(['그림 없음', 'kr-p2-vol2-fake-c1', 'jp-p2-vol2-fake-c1 일본']);
    });

    it('gives a JP entry the JP pictures and labels the Korean ones', async () => {
      const { group } = await previewOne('jp', [picture(KR_C1), picture(JP_C1)]);
      expect(names(group)).toEqual(['그림 없음', 'jp-p2-vol2-fake-c1']);
      fireEvent.click(within(group).getByRole('checkbox', { name: '다른 지역 그림도 보기' }));
      expect(names(group)).toEqual(['그림 없음', 'jp-p2-vol2-fake-c1', 'kr-p2-vol2-fake-c1 한국']);
    });

    it('starts with the checkbox on when the entry uses the other region picture', async () => {
      const { group } = await previewOne('kr', [picture(KR_C1), picture(JP_C1)], {
        pictureKey: JP_C1,
      });
      const check = within(group).getByRole('checkbox', {
        name: '다른 지역 그림도 보기',
      }) as HTMLInputElement;
      expect(check.checked).toBe(true);
      const used = within(group).getByRole('radio', { name: /jp-p2-vol2-fake-c1/ });
      expect((used as HTMLInputElement).checked).toBe(true);
    });

    it('keeps the picked other-region picture listed and selected when the checkbox is turned off', async () => {
      const { group } = await previewOne('kr', [picture(KR_C1), picture(JP_C1)], {
        pictureKey: JP_C1,
      });
      const check = within(group).getByRole('checkbox', { name: '다른 지역 그림도 보기' });
      fireEvent.click(check);
      expect((check as HTMLInputElement).checked).toBe(false);
      expect(names(group)).toEqual(['그림 없음', 'kr-p2-vol2-fake-c1', 'jp-p2-vol2-fake-c1 일본']);
      const used = within(group).getByRole('radio', { name: /jp-p2-vol2-fake-c1/ });
      expect((used as HTMLInputElement).checked).toBe(true);
    });

    it('says so above the checkbox when the region has no picture', async () => {
      const { group } = await previewOne('kr', [picture(JP_C1)]);
      expect(names(group)).toEqual(['그림 없음']);
      const line = within(group).getByText('이 지역 그림이 아직 없어요.');
      const check = within(group).getByRole('checkbox', { name: '다른 지역 그림도 보기' });
      expect(line.compareDocumentPosition(check) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('shows the error and keeps the last answer when the preview of a pick fails', async () => {
      let calls = 0;
      const { group } = await previewOne('kr', [picture(KR_C1)], {}, (request) => {
        calls += 1;
        if (calls === 2) return problem(500);
        return Response.json({
          notice: { ...NOTICE, entries: (request.body as { entries: unknown[] }).entries },
          names: NAMES,
        });
      });
      fireEvent.click(within(group).getByRole('radio', { name: 'kr-p2-vol2-fake-c1' }));
      expect((await screen.findByRole('alert')).textContent).toContain(
        '미리보기를 불러오지 못했습니다.',
      );
      // The pick is not shown as made: no preview of it came back.
      expect(screen.queryByRole('radio', { checked: true, name: 'kr-p2-vol2-fake-c1' })).toBeNull();
    });
  });

  it('leaves a draft it cannot rewrite exactly as it is, and says so on a pick', async () => {
    const story =
      '{"kind":"main_story","startsAt":"2026-01-03T11:00+09:00","part":2,"volume":"Vol.2 가짜 편","chapter":1.0}';
    const text = `{"sourceUrl":"${URL_1}","noticeDate":"2026-01-01","noticeDate":"2026-01-01","entries":[${story}]}`;
    const server = serve({
      'POST /api/v1/admin/schedule/preview': (request) =>
        Response.json({
          notice: { ...NOTICE, entries: (request.body as { entries: unknown[] }).entries },
          names: NAMES,
        }),
    });
    render(<App />);
    await screen.findByRole('textbox', { name: '초안(JSON)' });
    fireEvent.change(draftField(), { target: { value: text } });
    fireEvent.click(button('미리보기'));
    const pick = await screen.findByRole('group', { name: '2부 Vol.2 가짜 편 1장 그림' });
    expect(draftField().value).toBe(text);
    expect(screen.queryByText(/그림을 넣지 못했습니다/)).toBeNull();

    fireEvent.click(within(pick).getByRole('radio', { name: 'kr-p2-vol2-fake-c1' }));
    expect(await screen.findByText(/그림을 넣지 못했습니다/)).toBeTruthy();
    expect(draftField().value).toBe(text);
    expect(server.sent.filter((request) => request.method === 'POST')).toHaveLength(1);
  });

  it('lists every refused field of a draft', async () => {
    serve({
      'POST /api/v1/admin/schedule/preview': () =>
        Response.json(
          {
            title: 'Bad Request',
            status: 400,
            detail: 'The draft breaks the rules.',
            code: 'scheduleRejected',
            errors: [
              { reason: 'invalidSourceUrl', path: '/sourceUrl' },
              { reason: 'unknownStudent', path: '/entries/0/studentIds/1' },
            ],
          },
          { status: 400, headers: { 'Content-Type': 'application/problem+json' } },
        ),
    });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '확정 일정' });
    fireEvent.change(draftField(), { target: { value: DRAFT } });
    fireEvent.click(button('미리보기'));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(
      '미리보기를 불러오지 못했습니다. 초안에 수정할 곳이 있습니다.',
    );
    expect(
      within(alert)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'sourceUrl: 공지 주소가 그 지역의 공식 공지 주소로 시작하지 않습니다.',
      '항목 1 · studentIds[1]: 없는 학생입니다.',
    ]);
    expect(draftField().getAttribute('aria-invalid')).toBe('true');
    fireEvent.click(button('저장'));
    expect(document.activeElement).toBe(button('미리보기'));
  });

  it('deletes a notice after asking', async () => {
    let deleted = false;
    const server = serve(
      {
        [`DELETE /api/v1/admin/schedule?${new URLSearchParams({ sourceUrl: URL_1 })}`]: () => {
          deleted = true;
          return new Response(null, { status: 204 });
        },
      },
      () => (deleted ? EMPTY_LIST : { notices: [NOTICE], names: NAMES, unreadable: 0 }),
    );
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: '이 공지 삭제' }));
    const dialog = screen.getByRole('dialog', { name: '이 공지의 일정을 삭제할까요?' });
    expect(dialog.textContent).toContain('항목 2개가 삭제되고 되돌릴 수 없습니다');
    fireEvent.click(within(dialog).getByRole('button', { name: '삭제' }));

    expect(await screen.findByText('공지 2026-01-01의 항목 2개를 삭제했습니다.')).toBeTruthy();
    // Said by the page's one live region, not a status inserted already filled.
    await waitFor(() =>
      expect(document.querySelector('[aria-live="polite"].visually-hidden')?.textContent).toBe(
        '공지 2026-01-01의 항목 2개를 삭제했습니다.',
      ),
    );
    expect(
      screen.getByText('공지 2026-01-01의 항목 2개를 삭제했습니다.').closest('[role="status"]'),
    ).toBe(null);
    expect(await screen.findByText('저장한 일정이 없습니다.')).toBeTruthy();
    expect(server.requests()).toContain(
      `DELETE /api/v1/admin/schedule?${new URLSearchParams({ sourceUrl: URL_1 })}`,
    );
  });

  it('sends the three base dates with one changed, and clears one', async () => {
    const server = serve({
      'PUT /api/v1/admin/schedule/baselines': () => Response.json(BASELINES),
    });
    render(<App />);
    await screen.findByText('기록 시작일 2026-03-10');

    const field = screen.getByLabelText('종합전술시험') as HTMLInputElement;
    // An empty day stays pressable (51.4): the press focuses the field and says why.
    expect(isOff(button('종합전술시험 기준일 저장'))).toBe(false);
    fireEvent.click(button('종합전술시험 기준일 저장'));
    expect(document.activeElement).toBe(field);
    expect(described(field)).toContain('날짜를 YYYY-MM-DD로 적어 주세요.');
    fireEvent.change(field, { target: { value: '2026-01-05' } });
    fireEvent.click(button('종합전술시험 기준일 저장'));
    await screen.findByText('저장했습니다.');
    // The time attack row has nothing to clear.
    const clears = screen.getAllByRole('button', { name: '비우기' });
    expect(button('종합전술시험 기준일 저장').className).toBe('text-action');
    expect(clears[0].className).toBe('text-action text-action-danger');
    expect(isOff(clears[0])).toBe(true);
    fireEvent.click(clears[2]);
    await screen.findByText('비웠습니다.');

    const puts = server.sent
      .filter((request) => request.method === 'PUT')
      .map((request) => request.body);
    expect(puts).toEqual([
      { timeAttack: '2026-01-05', multiFloorRaid: '2026-02-01', pickup: '2026-01-20' },
      { timeAttack: null, multiFloorRaid: '2026-02-01', pickup: null },
    ]);
  });

  it('shows the stored date the server answers, after a save and after a clear', async () => {
    serve({
      'PUT /api/v1/admin/schedule/baselines': (request) => {
        const body = request.body as { timeAttack: string | null; multiFloorRaid: string | null };
        return Response.json({
          ...BASELINES,
          kinds: [
            // The server stores another day than the one sent.
            {
              kind: 'time_attack',
              jpBackfillFrom: body.timeAttack === null ? null : '2026-01-04',
              backfilledCount: 0,
              ignored: false,
            },
            {
              kind: 'multi_floor_raid',
              jpBackfillFrom: body.multiFloorRaid,
              backfilledCount: 2,
              ignored: false,
            },
            BASELINES.kinds[2],
          ],
        } satisfies Baselines);
      },
    });
    render(<App />);
    await screen.findByText('기록 시작일 2026-03-10');

    const timeAttack = screen.getByLabelText('종합전술시험') as HTMLInputElement;
    fireEvent.change(timeAttack, { target: { value: '2026-01-05' } });
    fireEvent.click(button('종합전술시험 기준일 저장'));
    await screen.findByText('저장했습니다.');
    await waitFor(() => expect(timeAttack.value).toBe('2026-01-04'));

    const raid = screen.getByLabelText('제약해제결전') as HTMLInputElement;
    expect(raid.value).toBe('2026-02-01');
    fireEvent.click(screen.getAllByRole('button', { name: '비우기' })[1]);
    await screen.findByText('비웠습니다.');
    await waitFor(() => expect(raid.value).toBe(''));
  });

  it('takes the base date as text "YYYY-MM-DD", not a native date box, and checks it on save', async () => {
    const server = serve({
      'PUT /api/v1/admin/schedule/baselines': () => Response.json(BASELINES),
    });
    render(<App />);
    await screen.findByText('기록 시작일 2026-03-10');
    const field = screen.getByLabelText('종합전술시험') as HTMLInputElement;
    expect(field.type).toBe('text');
    const hints = (field.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent ?? '');
    expect(hints.join(' ')).toContain('YYYY-MM-DD');

    for (const typed of ['2026-1-5', '2026-02-30', '어제']) {
      fireEvent.change(field, { target: { value: typed } });
      fireEvent.click(button('종합전술시험 기준일 저장'));
      expect((await screen.findByRole('alert')).textContent).toBe(
        '날짜를 YYYY-MM-DD로 적어 주세요.',
      );
      expect(field.getAttribute('aria-invalid')).toBe('true');
    }
    expect(server.sent.filter((request) => request.method === 'PUT')).toEqual([]);

    fireEvent.change(field, { target: { value: '2026-01-05' } });
    fireEvent.click(button('종합전술시험 기준일 저장'));
    await screen.findByText('저장했습니다.');
  });

  it('trims a pasted base date, and takes the error away once the field changes', async () => {
    const server = serve({
      'PUT /api/v1/admin/schedule/baselines': () => Response.json(BASELINES),
    });
    render(<App />);
    await screen.findByText('기록 시작일 2026-03-10');
    const field = screen.getByLabelText('종합전술시험') as HTMLInputElement;
    fireEvent.change(field, { target: { value: '어제' } });
    fireEvent.click(button('종합전술시험 기준일 저장'));
    await screen.findByRole('alert');

    fireEvent.change(field, { target: { value: ' 2026-01-05 ' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(field.hasAttribute('aria-invalid')).toBe(false);
    expect(field.value).toBe('2026-01-05');
    fireEvent.click(button('종합전술시험 기준일 저장'));
    await screen.findByText('저장했습니다.');
    const put = server.sent.find((request) => request.method === 'PUT');
    expect(put?.body).toMatchObject({ timeAttack: '2026-01-05' });
  });

  it('says why a base date was refused', async () => {
    serve({
      'PUT /api/v1/admin/schedule/baselines': () =>
        Response.json(
          {
            title: 'Bad Request',
            status: 400,
            detail: 'A Japan base date breaks the rules.',
            code: 'baselinesRejected',
            errors: [{ reason: 'notBeforeFirstRecordedDay', path: '/timeAttack' }],
          },
          { status: 400, headers: { 'Content-Type': 'application/problem+json' } },
        ),
    });
    render(<App />);
    await screen.findByText('기록 시작일 2026-03-10');
    fireEvent.change(screen.getByLabelText('종합전술시험'), { target: { value: '2026-03-11' } });
    fireEvent.click(button('종합전술시험 기준일 저장'));

    expect((await screen.findByRole('alert')).textContent).toBe(
      '기록 시작일보다 이른 날이어야 합니다.',
    );
  });

  it('sends anyone but the admin home, as for an address not served', async () => {
    fakeServer({
      'GET /api/v1/me': () => Response.json(member()),
      'GET /api/v1/icons': () => problem(404),
    });
    render(<App />);
    expect(await screen.findByText('없는 주소라 홈으로 왔어요')).toBeTruthy();
    expect(window.location.pathname).toBe('/');
  });
});

describe('AdminSchedulePage update notices', () => {
  const STORED: UpdateNotice = {
    id: 7,
    title: '12월 3일 업데이트 안내',
    region: 'kr',
    noticeDate: '2026-12-03',
    sourceUrl: URL_1,
    itemCount: 3,
  };

  function section(): HTMLElement {
    return screen.getByRole('region', { name: '업데이트 소식' });
  }

  function fill(title: string, url = URL_1) {
    const area = within(section());
    fireEvent.change(area.getByRole('textbox', { name: '제목' }), { target: { value: title } });
    fireEvent.change(area.getByRole('textbox', { name: '공지 날짜' }), {
      target: { value: '2026-12-05' },
    });
    fireEvent.change(area.getByRole('textbox', { name: '공지 주소' }), { target: { value: url } });
  }

  it("shows each Korean notice's schedule item count, and says when none is linked", async () => {
    serve({
      'GET /api/v1/admin/schedule/notices': () =>
        Response.json([
          STORED,
          { ...STORED, id: 8, title: '주소가 다른 공지', sourceUrl: `${URL_1}/`, itemCount: 0 },
          {
            ...STORED,
            id: 9,
            title: '日本',
            region: 'jp',
            sourceUrl: 'https://bluearchive.jp/news/newsJump/1',
            itemCount: 0,
          },
        ]),
    });
    render(<App />);
    await within(await screen.findByRole('region', { name: '업데이트 소식' })).findByText(
      STORED.title,
    );
    const rows = [...section().querySelectorAll('.update-notice-row')];
    expect(
      rows.map((row) => row.querySelector('.update-notice-count')?.textContent ?? null),
    ).toEqual([
      '일정 3개',
      '연결된 일정 없음',
      // Japanese notices stay titles only on the home: no count.
      null,
    ]);
    // The shared tag (direction.md 69): the server, 한국 info and 일본 warn, soft, size m, no glyph.
    expect(rows.map((row) => row.querySelector('.plate-tag')?.className)).toEqual([
      'plate-tag is-info is-soft is-m is-plain',
      'plate-tag is-info is-soft is-m is-plain',
      'plate-tag is-warn is-soft is-m is-plain',
    ]);
  });

  it('says a stored address is taken, naming the stored notice', async () => {
    serve({
      'GET /api/v1/admin/schedule/notices': () => Response.json([STORED]),
      'POST /api/v1/admin/schedule/notices': () =>
        Response.json(
          {
            title: 'Conflict',
            status: 409,
            detail: 'An update notice of that address is stored.',
            code: 'updateNoticeDuplicate',
            existing: STORED,
          },
          { status: 409, headers: { 'Content-Type': 'application/problem+json' } },
        ),
    });
    render(<App />);
    await within(await screen.findByRole('region', { name: '업데이트 소식' })).findByText(
      STORED.title,
    );
    fill('다른 제목');
    fireEvent.click(within(section()).getByRole('button', { name: '추가' }));

    const alert = await within(section()).findByRole('alert');
    expect(alert.textContent).toBe(
      '저장하지 못했습니다. 이미 등록된 공지 주소입니다: 2026-12-03 12월 3일 업데이트 안내. 고치려면 목록에서 수정을 눌러 주세요.',
    );
  });

  it('names the notice the 409 carries when the list on the screen does not have it', async () => {
    serve({
      // A list from before someone else stored the address.
      'GET /api/v1/admin/schedule/notices': () => Response.json([]),
      'POST /api/v1/admin/schedule/notices': () =>
        Response.json(
          {
            title: 'Conflict',
            status: 409,
            code: 'updateNoticeDuplicate',
            existing: { ...STORED, title: '다른 사람이 올린 안내' },
          },
          { status: 409, headers: { 'Content-Type': 'application/problem+json' } },
        ),
    });
    render(<App />);
    await within(await screen.findByRole('region', { name: '업데이트 소식' })).findByText(
      '등록한 업데이트 소식이 없습니다.',
    );
    fill('다른 제목');
    fireEvent.click(within(section()).getByRole('button', { name: '추가' }));

    const alert = await within(section()).findByRole('alert');
    expect(alert.textContent).toBe(
      '저장하지 못했습니다. 이미 등록된 공지 주소입니다: 2026-12-03 다른 사람이 올린 안내. 고치려면 목록에서 수정을 눌러 주세요.',
    );
  });

  it('picks the 서버 on the plate radio row, locked by aria-disabled while sending (51.4)', async () => {
    let answer: (response: Response) => void = () => {};
    serve({
      'POST /api/v1/admin/schedule/notices': () =>
        new Promise<Response>((resolve) => {
          answer = resolve;
        }),
    });
    render(<App />);
    await within(await screen.findByRole('region', { name: '업데이트 소식' })).findByText(
      '등록한 업데이트 소식이 없습니다.',
    );
    const servers = within(section()).getByRole('group', { name: '서버' });
    expect(servers.querySelector('.segments.is-plate')).toBeTruthy();
    const jp = within(servers).getByRole('radio', { name: '일본' }) as HTMLInputElement;
    fireEvent.click(jp);
    expect(jp.checked).toBe(true);

    fill('가');
    fireEvent.click(within(section()).getByRole('button', { name: '추가' }));
    await waitFor(() => expect(jp.getAttribute('aria-disabled')).toBe('true'));
    // The button says it is sending; both words stay in it (it keeps its width), only the shown
    // one is announced.
    const sending = within(section()).getByRole('button', { name: '추가하는 중' });
    expect(isOff(sending)).toBe(true);
    expect(
      [...sending.querySelectorAll('.notice-submit-words > span')].map((s) => [
        s.textContent,
        s.getAttribute('aria-hidden'),
      ]),
    ).toEqual([
      ['추가', 'true'],
      ['추가하는 중', null],
    ]);
    const kr = within(servers).getByRole('radio', { name: '한국' }) as HTMLInputElement;
    expect(kr.disabled).toBe(false);
    fireEvent.click(kr);
    expect(jp.checked).toBe(true);
    answer(Response.json({ ...STORED, region: 'jp' }, { status: 201 }));
    expect(await within(section()).findByText('추가했습니다.')).toBeTruthy();
    const idle = within(section()).getByRole('button', { name: '추가' });
    expect(
      [...idle.querySelectorAll('.notice-submit-words > span')].map((s) =>
        s.getAttribute('aria-hidden'),
      ),
    ).toEqual([null, 'true']);
  });

  it('keeps 저장하는 중 on the button until the list is back after an edit', async () => {
    let lists = 0;
    let listBack: (response: Response) => void = () => {};
    serve({
      'GET /api/v1/admin/schedule/notices': () => {
        lists++;
        if (lists === 1) return Response.json([STORED]);
        return new Promise<Response>((resolve) => {
          listBack = resolve;
        });
      },
      'PUT /api/v1/admin/schedule/notices/7': () =>
        Response.json({ ...STORED, title: '고친 제목' }),
    });
    render(<App />);
    await within(await screen.findByRole('region', { name: '업데이트 소식' })).findByText(
      STORED.title,
    );
    fireEvent.click(within(section()).getByRole('button', { name: '수정' }));
    fireEvent.change(within(section()).getByRole('textbox', { name: '제목' }), {
      target: { value: '고친 제목' },
    });
    fireEvent.click(within(section()).getByRole('button', { name: '수정 저장' }));
    await waitFor(() => expect(lists).toBe(2));
    expect(within(section()).getByRole('button', { name: '저장하는 중' })).toBeTruthy();
    listBack(Response.json([{ ...STORED, title: '고친 제목' }]));
    expect(await within(section()).findByText('수정했습니다.')).toBeTruthy();
    expect(within(section()).getByRole('button', { name: '추가' })).toBeTruthy();
  });

  it('takes a title of 1 to 200 characters, and stops 0 and 201 on the screen', async () => {
    const sent: unknown[] = [];
    const server = serve({
      'POST /api/v1/admin/schedule/notices': (request) => {
        sent.push(request.body);
        return Response.json({ ...STORED, id: sent.length }, { status: 201 });
      },
    });
    render(<App />);
    await within(await screen.findByRole('region', { name: '업데이트 소식' })).findByText(
      '등록한 업데이트 소식이 없습니다.',
    );
    const add = () => fireEvent.click(within(section()).getByRole('button', { name: '추가' }));

    fill('');
    add();
    expect((await within(section()).findByRole('alert')).textContent).toBe('제목을 입력해 주세요.');
    fill('가'.repeat(201));
    add();
    expect((await within(section()).findByRole('alert')).textContent).toBe(
      '제목은 200자까지입니다. 지금 201자입니다.',
    );
    expect(server.requests()).not.toContain('POST /api/v1/admin/schedule/notices');

    fill('가');
    add();
    expect(await within(section()).findByText('추가했습니다.')).toBeTruthy();
    fill('가'.repeat(200));
    add();
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent).toEqual([
      { title: '가', region: 'kr', noticeDate: '2026-12-05', sourceUrl: URL_1 },
      { title: '가'.repeat(200), region: 'kr', noticeDate: '2026-12-05', sourceUrl: URL_1 },
    ]);
  });
});

// Plan 2026-12-22-tactical-challenge-jp-forecast 3.4 "Admin".
describe('the 전술 대회 anchor pick', () => {
  const JP_URL = 'https://bluearchive.jp/news/newsJump/1';
  const season = (anchor?: { eventId?: number; pickupStudents?: number[] }) => ({
    kind: 'tactical_challenge',
    startsAt: '2026-10-01T11:00+09:00',
    season: 20,
    mapKey: null,
    ...(anchor ? { anchor } : {}),
  });
  const draft = (anchor?: { eventId?: number; pickupStudents?: number[] }) =>
    JSON.stringify({
      sourceUrl: JP_URL,
      noticeDate: '2026-10-01',
      region: 'jp',
      entries: [season(anchor)],
    });

  it('writes exactly one anchor into the season, or none', () => {
    expect(JSON.parse(withAnchor(draft(), 0, { eventId: 10844 }) ?? '').entries[0].anchor).toEqual({
      eventId: 10844,
    });
    expect(
      JSON.parse(withAnchor(draft({ eventId: 10844 }), 0, { pickupStudents: [10001] }) ?? '')
        .entries[0].anchor,
    ).toEqual({ pickupStudents: [10001] });
    expect(
      JSON.parse(withAnchor(draft({ eventId: 1 }), 0, undefined) ?? '').entries[0],
    ).not.toHaveProperty('anchor');
    // No such entry, or no change: the text as it is.
    expect(withAnchor(draft(), 1, { eventId: 1 })).toBe(draft());
    expect(withAnchor(draft({ eventId: 1 }), 0, { eventId: 1 })).toBe(draft({ eventId: 1 }));
    // A text the rewrite would not keep (a repeated field): null.
    expect(
      withAnchor(draft().replace('"season":20', '"season":20,"season":20'), 0, { eventId: 1 }),
    ).toBeNull();
  });

  it('writes the nth season by start only, when two entries share a season', () => {
    const two = JSON.stringify({
      sourceUrl: JP_URL,
      noticeDate: '2026-10-01',
      region: 'jp',
      entries: [
        { ...season(), startsAt: '2026-10-08T11:00+09:00' },
        { ...season(), startsAt: '2026-10-01T11:00+09:00' },
      ],
    });
    // The preview lists 10-01 first: its second pick is the draft's first entry.
    const entries = JSON.parse(withAnchor(two, 1, { eventId: 1 }) ?? '').entries;
    expect(entries[0].anchor).toEqual({ eventId: 1 });
    expect(entries[1]).not.toHaveProperty('anchor');
  });

  it('offers the 미래시 events and pickups and the draft pickups, a rerun by its own ID', () => {
    const options = anchorOptions(
      [
        item({
          kind: 'event',
          startsAt: '2026-12-20T02:00:00Z',
          event: { eventId: 844, name: '시험이벤트', runType: 'rerun' },
          pickups: [
            {
              state: 'forecast',
              startsAt: '2026-12-20T02:00:00Z',
              endsAt: null,
              afterMaintenance: false,
              late: false,
              students: [{ id: 10002, name: '학생나', runType: 'first' }],
            },
          ],
        } as Partial<ForecastItem>),
      ],
      [
        {
          kind: 'pickup',
          startsAt: '2026-10-01T11:00+09:00',
          endsAt: '2026-10-15T11:00+09:00',
          afterMaintenance: false,
          studentIds: [10001],
          runType: 'first',
          eventBound: null,
        },
      ],
      NAMES,
    );
    expect(options.map((option) => [option.label, option.anchor])).toEqual([
      ['기준 없음', undefined],
      ['픽업 · 시로코 · 이 초안 2026년 10월 1일 (목) 11:00', { pickupStudents: [10001] }],
      ['이벤트 · 시험이벤트 · 복각 · 한국 2026.12.20', { eventId: 10844 }],
      ['픽업 · 학생나 · 한국 2026.12.20', { pickupStudents: [10002] }],
    ]);
  });

  it('previews the draft again with the picked anchor', async () => {
    const jpNotice = (anchor?: { eventId?: number }) =>
      ({
        sourceUrl: JP_URL,
        noticeDate: '2026-10-01',
        region: 'jp',
        savedAt: null,
        entries: [{ ...season(anchor), endsAt: null, afterMaintenance: false }],
      }) as ScheduleNotice;
    const server = serve({
      'POST /api/v1/admin/schedule/preview': (request) => {
        const anchor = (request.body as { entries: { anchor?: { eventId?: number } }[] }).entries[0]
          .anchor;
        return Response.json({ notice: jpNotice(anchor), names: NAMES });
      },
      'GET /api/v1/forecast': () =>
        Response.json(
          sampleForecast({
            items: [
              item({
                kind: 'event',
                startsAt: '2026-12-20T02:00:00Z',
                event: { eventId: 900, name: '시험이벤트', runType: 'first' },
              } as Partial<ForecastItem>),
            ],
          }),
        ),
    });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '확정 일정' });
    fireEvent.change(draftField(), { target: { value: draft() } });
    fireEvent.click(button('미리보기'));

    const pick = await screen.findByRole('group', { name: '전술 대회 시즌 20 기준' });
    expect(
      (within(pick).getByRole('radio', { name: '기준 없음' }) as HTMLInputElement).checked,
    ).toBe(true);
    fireEvent.click(await within(pick).findByRole('radio', { name: /시험이벤트/ }));
    await waitFor(() =>
      expect(
        (
          within(screen.getByRole('group', { name: '전술 대회 시즌 20 기준' })).getByRole('radio', {
            name: /시험이벤트/,
          }) as HTMLInputElement
        ).checked,
      ).toBe(true),
    );
    const sent = server.sent.filter((request) => request.url.endsWith('/preview'));
    const last = sent.at(-1);
    expect(((last as Sent).body as { entries: { anchor?: unknown }[] }).entries[0].anchor).toEqual({
      eventId: 900,
    });
    expect(screen.getByRole('table', { name: /미리보기/ }).textContent).toContain(
      '기준 이벤트 900 (900)',
    );
  });

  it('hides the picks once the draft is edited, until the next preview', async () => {
    serve({
      'POST /api/v1/admin/schedule/preview': () =>
        Response.json({
          notice: {
            sourceUrl: JP_URL,
            noticeDate: '2026-10-01',
            region: 'jp',
            savedAt: null,
            entries: [{ ...season(), endsAt: null, afterMaintenance: false }],
          },
          names: NAMES,
        }),
      'GET /api/v1/forecast': () => Response.json(sampleForecast({ items: [] })),
    });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '확정 일정' });
    fireEvent.change(draftField(), { target: { value: draft() } });
    fireEvent.click(button('미리보기'));
    await screen.findByRole('group', { name: '전술 대회 시즌 20 기준' });

    fireEvent.change(draftField(), { target: { value: `${draft()} ` } });
    expect(screen.queryByRole('group', { name: '전술 대회 시즌 20 기준' })).toBeNull();
    fireEvent.click(button('미리보기'));
    await screen.findByRole('group', { name: '전술 대회 시즌 20 기준' });
  });
});

// Spec 4.1 "전술 대회 terrain": an optional terrain per season, written into the draft.
describe('the 전술 대회 terrain pick', () => {
  const KR_URL = 'https://forum.nexon.com/bluearchive/board_view?board=1076&thread=1';
  const season = (terrain?: string) => ({
    kind: 'tactical_challenge',
    startsAt: '2026-09-08T11:00+09:00',
    season: 11,
    mapKey: null,
    ...(terrain ? { terrain } : {}),
  });
  const draft = (terrain?: string) =>
    JSON.stringify({ sourceUrl: KR_URL, noticeDate: '2026-09-08', entries: [season(terrain)] });

  it('writes the picked terrain into the season, or takes it out', () => {
    expect(JSON.parse(withTerrain(draft(), 0, 'street') ?? '').entries[0].terrain).toBe('street');
    expect(
      JSON.parse(withTerrain(draft('street'), 0, undefined) ?? '').entries[0],
    ).not.toHaveProperty('terrain');
    expect(withTerrain(draft('indoor'), 0, 'indoor')).toBe(draft('indoor'));
  });

  it('previews the draft again with the picked terrain and shows it in the table', async () => {
    const server = serve({
      'POST /api/v1/admin/schedule/preview': (request) => {
        const terrain = (request.body as { entries: { terrain?: string }[] }).entries[0].terrain;
        return Response.json({
          notice: {
            sourceUrl: KR_URL,
            noticeDate: '2026-09-08',
            region: 'kr',
            savedAt: null,
            entries: [{ ...season(terrain), endsAt: null, afterMaintenance: false }],
          },
          names: NAMES,
        });
      },
    });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '확정 일정' });
    fireEvent.change(draftField(), { target: { value: draft() } });
    fireEvent.click(button('미리보기'));

    const pick = await screen.findByRole('group', { name: '전술 대회 시즌 11 지형' });
    const radios = within(pick).getAllByRole('radio') as HTMLInputElement[];
    expect(radios.map((radio) => radio.labels?.[0]?.textContent)).toEqual([
      '지형 없음',
      '시가지',
      '야외',
      '실내',
    ]);
    expect(radios.map((radio) => radio.checked)).toEqual([true, false, false, false]);
    fireEvent.click(within(pick).getByRole('radio', { name: '야외' }));
    await waitFor(() =>
      expect(
        (
          within(screen.getByRole('group', { name: '전술 대회 시즌 11 지형' })).getByRole('radio', {
            name: '야외',
          }) as HTMLInputElement
        ).checked,
      ).toBe(true),
    );
    const last = server.sent.filter((request) => request.url.endsWith('/preview')).at(-1);
    expect(((last as Sent).body as { entries: { terrain?: string }[] }).entries[0].terrain).toBe(
      'outdoor',
    );
    expect(screen.getByRole('table', { name: /미리보기/ }).textContent).toContain(
      '시즌 11 · 맵 없음 · 야외',
    );
  });

  // schedule-entry.md: the terrain is entered whenever the notice states it, map key or not.
  it('shows the stored terrain on a season with a map key and sends a pick that matches it', async () => {
    const mapped = (terrain?: string) => ({ ...season(terrain), mapKey: 'Street_02' });
    const server = serve({
      'POST /api/v1/admin/schedule/preview': (request) => {
        const terrain = (request.body as { entries: { terrain?: string }[] }).entries[0].terrain;
        return Response.json({
          notice: {
            sourceUrl: KR_URL,
            noticeDate: '2026-09-08',
            region: 'kr',
            savedAt: null,
            entries: [{ ...mapped(terrain), endsAt: null, afterMaintenance: false }],
          },
          names: NAMES,
        });
      },
    });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '확정 일정' });
    fireEvent.change(draftField(), {
      target: {
        value: JSON.stringify({
          sourceUrl: KR_URL,
          noticeDate: '2026-09-08',
          entries: [mapped()],
        }),
      },
    });
    fireEvent.click(button('미리보기'));

    const pick = await screen.findByRole('group', { name: '전술 대회 시즌 11 지형' });
    fireEvent.click(within(pick).getByRole('radio', { name: '시가지' }));
    await waitFor(() => {
      const radios = within(
        screen.getByRole('group', { name: '전술 대회 시즌 11 지형' }),
      ).getAllByRole('radio') as HTMLInputElement[];
      expect(radios.map((radio) => radio.checked)).toEqual([false, true, false, false]);
    });
    const last = server.sent.filter((request) => request.url.endsWith('/preview')).at(-1);
    expect(((last as Sent).body as { entries: { terrain?: string }[] }).entries[0]).toMatchObject({
      mapKey: 'Street_02',
      terrain: 'street',
    });
  });
});

describe('AdminSchedulePage 쿠폰', () => {
  const COUPON_URL = 'https://forum.nexon.com/bluearchive/board_view?board=1039&thread=1';
  const COUPON_NOTICE: CouponNotice = {
    sourceUrl: COUPON_URL,
    noticeDate: '2026-01-01',
    savedAt: null,
    coupons: [
      {
        code: 'FAKECODE1',
        startsAt: '2026-01-02T11:00+09:00',
        endsAt: '2026-01-31T23:59+09:00',
        rewards: [
          { item: 'pyroxene', amount: 300 },
          { item: 'other', label: '활동 보고서', amount: 5 },
        ],
        pictureKey: 'coupons/picture/fake-1.webp',
        pictureSourceUrl: 'https://example.com/fake-1.png',
        pictureUrl: null,
      },
    ],
  };
  const COUPON_DRAFT = JSON.stringify({
    sourceUrl: COUPON_URL,
    noticeDate: '2026-01-01',
    coupons: [],
  });

  const couponField = () =>
    screen.getByRole('textbox', { name: '쿠폰 초안(JSON)' }) as HTMLTextAreaElement;

  it('previews a coupon draft as a table, saves it with PUT and lists it with its address', async () => {
    let saved = false;
    const server = serve({
      'GET /api/v1/admin/coupons': () =>
        Response.json({
          notices: saved ? [{ ...COUPON_NOTICE, savedAt: '2026-01-01T00:00:00Z' }] : [],
        }),
      'POST /api/v1/admin/coupons/preview': () => Response.json(COUPON_NOTICE),
      'PUT /api/v1/admin/coupons': () => {
        saved = true;
        return Response.json({ notice: COUPON_NOTICE, replaced: 0 });
      },
    });
    render(<App />);
    expect(await screen.findByText('저장한 쿠폰이 없습니다.')).toBeTruthy();

    fireEvent.change(couponField(), { target: { value: COUPON_DRAFT } });
    fireEvent.click(button('쿠폰 미리보기'));
    const table = await screen.findByRole('table', { name: /쿠폰 미리보기/ });
    const cells = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((row) =>
        within(row)
          .getAllByRole('cell')
          .map((cell) => cell.textContent),
      );
    expect(cells).toEqual([
      [
        'FAKECODE1',
        '청휘석 ×300, 활동 보고서 ×5',
        '2026년 1월 2일 (금) 11:00 ~ 2026년 1월 31일 (토) 23:59',
        'coupons/picture/fake-1.webp',
      ],
    ]);

    fireEvent.click(button('쿠폰 저장'));
    expect(await screen.findByText('저장했습니다. 새 공지의 쿠폰 1개입니다.')).toBeTruthy();
    const put = server.sent.find((request) => request.method === 'PUT');
    expect(put?.url).toContain('/api/v1/admin/coupons');
    expect(put?.body).toEqual(JSON.parse(COUPON_DRAFT));
    expect(put?.headers.get('X-XSRF-TOKEN')).toBe('schedule-token');
    const list = await screen.findByRole('table', { name: /저장한 쿠폰/ });
    expect(
      within(list).getByRole('link', { name: new RegExp(COUPON_URL.replace(/[?]/g, '\\?')) }),
    ).toBeTruthy();
  });

  it('says before a save that the notice address already has saved coupons', async () => {
    serve({
      'GET /api/v1/admin/coupons': () =>
        Response.json({ notices: [{ ...COUPON_NOTICE, savedAt: '2026-01-01T00:00:00Z' }] }),
      'POST /api/v1/admin/coupons/preview': () => Response.json(COUPON_NOTICE),
    });
    render(<App />);
    await screen.findByRole('table', { name: /저장한 쿠폰/ });
    fireEvent.change(couponField(), { target: { value: COUPON_DRAFT } });
    fireEvent.click(button('쿠폰 미리보기'));
    expect(
      await screen.findByText(
        '이 공지 주소로 저장한 쿠폰 1개가 있습니다. 저장하면 모두 이 초안으로 바뀝니다.',
      ),
    ).toBeTruthy();
  });

  it('names only the saved parts: a notice with a gift and no coupon reads 「접속 선물이」', async () => {
    const gift = {
      title: '시험 선물',
      startsAt: '2026-01-01T10:00+09:00',
      endsAt: '2026-01-08T23:59+09:00',
      rewards: [{ item: 'pyroxene' as const, amount: 100 }],
      pictureKey: null,
      pictureSourceUrl: null,
      pictureUrl: null,
    };
    serve({
      'GET /api/v1/admin/coupons': () =>
        Response.json({
          notices: [{ ...COUPON_NOTICE, coupons: [], gift, savedAt: '2026-01-01T00:00:00Z' }],
        }),
      'POST /api/v1/admin/coupons/preview': () => Response.json(COUPON_NOTICE),
    });
    render(<App />);
    await screen.findByRole('table', { name: '접속 선물' });
    fireEvent.change(couponField(), { target: { value: COUPON_DRAFT } });
    fireEvent.click(button('쿠폰 미리보기'));
    expect(
      await screen.findByText(
        '이 공지 주소로 저장한 접속 선물이 있습니다. 저장하면 모두 이 초안으로 바뀝니다. 이 초안에는 접속 선물이 없어 저장한 접속 선물은 지워집니다.',
      ),
    ).toBeTruthy();
  });

  it('lists a saved gift, and says before a save that a draft without one removes it', async () => {
    const gift = {
      title: '시험 선물',
      startsAt: '2026-01-01T10:00+09:00',
      endsAt: '2026-01-08T23:59+09:00',
      rewards: [{ item: 'pyroxene' as const, amount: 100 }],
      pictureKey: null,
      pictureSourceUrl: null,
      pictureUrl: null,
    };
    serve({
      'GET /api/v1/admin/coupons': () =>
        Response.json({ notices: [{ ...COUPON_NOTICE, gift, savedAt: '2026-01-01T00:00:00Z' }] }),
      'POST /api/v1/admin/coupons/preview': () => Response.json(COUPON_NOTICE),
    });
    render(<App />);
    const table = await screen.findByRole('table', { name: '접속 선물' });
    expect(
      within(table)
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual([
      '시험 선물',
      '청휘석 ×100',
      '2026년 1월 1일 (목) 10:00 ~ 2026년 1월 8일 (목) 23:59',
      '—없음',
    ]);
    fireEvent.change(couponField(), { target: { value: COUPON_DRAFT } });
    fireEvent.click(button('쿠폰 미리보기'));
    expect(
      await screen.findByText(
        '이 공지 주소로 저장한 쿠폰 1개와 접속 선물이 있습니다. 저장하면 모두 이 초안으로 바뀝니다. 이 초안에는 접속 선물이 없어 저장한 접속 선물은 지워집니다.',
      ),
    ).toBeTruthy();
  });

  it.each([
    [0, '접속 선물을 저장했습니다.'],
    [2, '접속 선물을 저장하고 이 공지의 쿠폰 2개를 지웠습니다.'],
  ])('words a save of a gift alone (replacing %i coupons)', async (replaced, words) => {
    const notice: CouponNotice = {
      ...COUPON_NOTICE,
      coupons: [],
      gift: {
        title: '시험 선물',
        startsAt: '2026-01-01T10:00+09:00',
        endsAt: '2026-01-08T23:59+09:00',
        rewards: [{ item: 'pyroxene', amount: 100 }],
        pictureKey: null,
        pictureSourceUrl: null,
        pictureUrl: null,
      },
    };
    serve({
      'GET /api/v1/admin/coupons': () => Response.json({ notices: [] }),
      'POST /api/v1/admin/coupons/preview': () => Response.json(notice),
      'PUT /api/v1/admin/coupons': () => Response.json({ notice, replaced }),
    });
    render(<App />);
    await screen.findByText('저장한 쿠폰이 없습니다.');
    fireEvent.change(couponField(), { target: { value: COUPON_DRAFT } });
    fireEvent.click(button('쿠폰 미리보기'));
    await screen.findByRole('table', { name: '접속 선물' });
    fireEvent.click(button('쿠폰 저장'));
    expect(await screen.findByText(words)).toBeTruthy();
  });

  it('shows a refused coupon draft with its fields, the taken code with its other notice', async () => {
    serve({
      'POST /api/v1/admin/coupons/preview': () =>
        new Response(
          JSON.stringify({
            status: 400,
            detail: 'The coupon draft breaks the rules.',
            code: 'couponRejected',
            errors: [
              { reason: 'codeTaken', path: '/coupons/0/code', sourceUrl: URL_1 },
              { reason: 'endRequired', path: '/coupons/1/endsAt' },
            ],
          }),
          { status: 400, headers: { 'Content-Type': 'application/problem+json' } },
        ),
    });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '확정 일정' });
    fireEvent.change(couponField(), { target: { value: COUPON_DRAFT } });
    fireEvent.click(button('쿠폰 미리보기'));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('쿠폰 초안에 수정할 곳이 있습니다.');
    expect(
      within(alert)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      `쿠폰 1 · code: 다른 공지에 이미 있는 쿠폰 코드입니다. (${URL_1})`,
      '쿠폰 2 · endsAt: 이 종류는 종료 시각이 있어야 합니다.',
    ]);
    expect(screen.queryByRole('table', { name: /쿠폰 미리보기/ })).toBeNull();
  });
});

describe('공식 그림 받기', () => {
  const PICTURE = 'https://dszw1qtcnsa5e.cloudfront.net/made-up/a.png';
  const PAGE = 'https://forum.nexon.com/bluearchive/board_view?board=1039&thread=1';
  const KEY = 'coupons/picture/0123456789ab.webp';
  const request = (over: Partial<OfficialPictureRequest> = {}): OfficialPictureRequest => ({
    id: 1,
    kind: 'coupon',
    target: null,
    pictureUrl: PICTURE,
    pageUrl: PAGE,
    state: 'waiting',
    reason: null,
    storageKey: null,
    imageUrl: null,
    createdAt: '2026-01-01T00:00:00Z',
    ...over,
  });
  const couponBox = () =>
    screen.getByRole('heading', { level: 2, name: '쿠폰' }).closest('section') as HTMLElement;
  const scheduleBox = () => screen.getByRole('region', { name: '일정 공식 그림' });

  it('sets the picture on each coupon without one, keeps the text when nothing changes', () => {
    const draft = JSON.stringify({
      sourceUrl: PAGE,
      coupons: [{ code: 'A' }, { code: 'B', pictureKey: 'k' }],
    });
    expect(JSON.parse(withCouponPicture(draft, KEY, PAGE) ?? '')).toEqual({
      sourceUrl: PAGE,
      coupons: [
        { code: 'A', pictureKey: KEY, pictureSourceUrl: PAGE },
        { code: 'B', pictureKey: 'k' },
      ],
    });
    const full = JSON.stringify({ coupons: [{ code: 'B', pictureKey: 'k' }] });
    expect(withCouponPicture(full, KEY, PAGE)).toBe(full);
    expect(withCouponPicture('not json', KEY, PAGE)).toBe('not json');
    // A repeated field the rewrite would drop.
    expect(withCouponPicture('{"coupons":[{"code":"A","code":"B"}]}', KEY, PAGE)).toBeNull();
  });

  it('puts the done key into the gift too, when it has no picture (spec 11.1 접속 선물 pictures)', () => {
    const draft = JSON.stringify({ coupons: [], gift: { title: '시험 선물' } });
    expect(JSON.parse(withCouponPicture(draft, KEY, PAGE) ?? '')).toEqual({
      coupons: [],
      gift: { title: '시험 선물', pictureKey: KEY, pictureSourceUrl: PAGE },
    });
    const kept = JSON.stringify({ coupons: [], gift: { title: '시험 선물', pictureKey: 'k' } });
    expect(withCouponPicture(kept, KEY, PAGE)).toBe(kept);
  });

  it('sends a coupon request and puts the done key into the coupon draft', async () => {
    let list: OfficialPictureRequest[] = [];
    const server = serve({
      'GET /api/v1/admin/official-pictures': () => Response.json({ requests: list, hostStops: [] }),
      'POST /api/v1/admin/official-pictures': () => {
        list = [request({ state: 'done', storageKey: KEY, imageUrl: '/images/a.webp' })];
        return Response.json(request(), { status: 201 });
      },
    });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '확정 일정' });
    const box = couponBox();
    fireEvent.change(within(box).getByRole('textbox', { name: '쿠폰 초안(JSON)' }), {
      target: { value: JSON.stringify({ sourceUrl: PAGE, coupons: [{ code: 'A' }] }) },
    });
    fireEvent.change(within(box).getByRole('textbox', { name: '그림 주소' }), {
      target: { value: PICTURE },
    });
    fireEvent.change(within(box).getByRole('textbox', { name: '그림이 있는 공식 페이지 주소' }), {
      target: { value: PAGE },
    });
    fireEvent.click(within(box).getByRole('button', { name: '그림 받기' }));

    await waitFor(() =>
      expect(
        JSON.parse(
          (within(box).getByRole('textbox', { name: '쿠폰 초안(JSON)' }) as HTMLTextAreaElement)
            .value,
        ),
      ).toEqual({
        sourceUrl: PAGE,
        coupons: [{ code: 'A', pictureKey: KEY, pictureSourceUrl: PAGE }],
      }),
    );
    expect(server.sent.find((r) => r.method === 'POST')?.body).toEqual({
      kind: 'coupon',
      pictureUrl: PICTURE,
      pageUrl: PAGE,
    });
    expect(within(box).getByText(KEY)).toBeTruthy();
    expect(within(box).getByText('완료')).toBeTruthy();
  });

  /** Types the coupon draft and a picture request into the coupon box, then presses 그림 받기. */
  function askCoupon(box: HTMLElement, draft: object) {
    fireEvent.change(within(box).getByRole('textbox', { name: '쿠폰 초안(JSON)' }), {
      target: { value: JSON.stringify(draft) },
    });
    fireEvent.change(within(box).getByRole('textbox', { name: '그림 주소' }), {
      target: { value: PICTURE },
    });
    fireEvent.change(within(box).getByRole('textbox', { name: '그림이 있는 공식 페이지 주소' }), {
      target: { value: PAGE },
    });
    fireEvent.click(within(box).getByRole('button', { name: '그림 받기' }));
  }
  const draftOf = (box: HTMLElement) =>
    JSON.parse(
      (within(box).getByRole('textbox', { name: '쿠폰 초안(JSON)' }) as HTMLTextAreaElement).value,
    );

  it('keeps polling through fetching and puts the key in once it is done', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const states = ['waiting', 'fetching', 'fetching', 'fetched', 'done'];
      let polls = -1;
      serve({
        'GET /api/v1/admin/official-pictures': () => {
          if (polls < 0) return Response.json({ requests: [], hostStops: [] });
          const state = states[Math.min(polls++, states.length - 1)];
          const done = state === 'done';
          return Response.json({
            requests: [request({ state, storageKey: done ? KEY : null })],
            hostStops: [],
          });
        },
        'POST /api/v1/admin/official-pictures': () => {
          polls = 0;
          return Response.json(request(), { status: 201 });
        },
      });
      render(<App />);
      await screen.findByRole('heading', { level: 1, name: '확정 일정' });
      const box = couponBox();
      askCoupon(box, { sourceUrl: PAGE, coupons: [{ code: 'A' }] });
      await within(box).findByText('기다리는 중');
      await vi.advanceTimersByTimeAsync(3000);
      await within(box).findByText('받는 중');
      for (let i = 0; i < 4; i++) await vi.advanceTimersByTimeAsync(3000);
      await waitFor(() => expect(draftOf(box).coupons[0].pictureKey).toBe(KEY));
    } finally {
      vi.useRealTimers();
    }
  });

  it('puts the key only into the draft of the notice it was asked for', async () => {
    let list: OfficialPictureRequest[] = [];
    serve({
      'GET /api/v1/admin/official-pictures': () => Response.json({ requests: list, hostStops: [] }),
      'POST /api/v1/admin/official-pictures': () => {
        list = [request()];
        return Response.json(request(), { status: 201 });
      },
    });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '확정 일정' });
    const box = couponBox();
    askCoupon(box, { sourceUrl: PAGE, coupons: [{ code: 'A' }] });
    await within(box).findByText('기다리는 중');
    const other = { sourceUrl: `${PAGE}0`, coupons: [{ code: 'B' }] };
    fireEvent.change(within(box).getByRole('textbox', { name: '쿠폰 초안(JSON)' }), {
      target: { value: JSON.stringify(other) },
    });
    // The next poll (3 seconds) sees it done.
    list = [request({ state: 'done', storageKey: KEY })];
    await within(box).findByText(new RegExp(`다른 공지의 초안이라.*${KEY}`), undefined, {
      timeout: 5000,
    });
    expect(draftOf(box)).toEqual(other);
  });

  it('sees its own request done even when newer ones push it out of the list shown', async () => {
    let list: OfficialPictureRequest[] = [];
    serve({
      'GET /api/v1/admin/official-pictures': () => Response.json({ requests: list, hostStops: [] }),
      'POST /api/v1/admin/official-pictures': () => {
        list = [
          ...[7, 6, 5, 4, 3, 2].map((id) => request({ id, state: 'failed', reason: 'timeout' })),
          request({ state: 'done', storageKey: KEY }),
        ];
        return Response.json(request(), { status: 201 });
      },
    });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '확정 일정' });
    const box = couponBox();
    askCoupon(box, { sourceUrl: PAGE, coupons: [{ code: 'A' }] });
    await waitFor(() => expect(draftOf(box).coupons[0].pictureKey).toBe(KEY));
  });

  it('keeps its request through a failed list and fills the draft once it is done', async () => {
    let gets = 0;
    let posted = false;
    serve({
      'GET /api/v1/admin/official-pictures': () => {
        if (!posted) return Response.json({ requests: [], hostStops: [] });
        gets++;
        if (gets === 1) return new Response(null, { status: 500 });
        return Response.json({
          requests: [request({ state: 'done', storageKey: KEY })],
          hostStops: [],
        });
      },
      'POST /api/v1/admin/official-pictures': () => {
        posted = true;
        return Response.json(request(), { status: 201 });
      },
    });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '확정 일정' });
    const box = couponBox();
    askCoupon(box, { sourceUrl: PAGE, coupons: [{ code: 'A' }] });
    await waitFor(() => expect(draftOf(box).coupons[0].pictureKey).toBe(KEY), { timeout: 5000 });
  });

  it('takes a list answer slower than the polling', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let posted = false;
      serve({
        'GET /api/v1/admin/official-pictures': async () => {
          if (!posted) return Response.json({ requests: [], hostStops: [] });
          // Every answer takes 4 seconds, longer than the 3 between polls.
          await new Promise((done) => setTimeout(done, 4000));
          return Response.json({
            requests: [request({ state: 'done', storageKey: KEY })],
            hostStops: [],
          });
        },
        'POST /api/v1/admin/official-pictures': () => {
          posted = true;
          return Response.json(request(), { status: 201 });
        },
      });
      render(<App />);
      await screen.findByRole('heading', { level: 1, name: '확정 일정' });
      const box = couponBox();
      askCoupon(box, { sourceUrl: PAGE, coupons: [{ code: 'A' }] });
      await within(box).findByText('기다리는 중');
      for (let i = 0; i < 6; i++) await vi.advanceTimersByTimeAsync(2000);
      await waitFor(() => expect(draftOf(box).coupons[0].pictureKey).toBe(KEY));
    } finally {
      vi.useRealTimers();
    }
  });

  it('puts the key into a draft pasted after the request, of the notice the picture is on', async () => {
    let list: OfficialPictureRequest[] = [];
    serve({
      'GET /api/v1/admin/official-pictures': () => Response.json({ requests: list, hostStops: [] }),
      'POST /api/v1/admin/official-pictures': () => {
        list = [request()];
        return Response.json(request(), { status: 201 });
      },
    });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '확정 일정' });
    const box = couponBox();
    fireEvent.change(within(box).getByRole('textbox', { name: '그림 주소' }), {
      target: { value: PICTURE },
    });
    fireEvent.change(within(box).getByRole('textbox', { name: '그림이 있는 공식 페이지 주소' }), {
      target: { value: PAGE },
    });
    fireEvent.click(within(box).getByRole('button', { name: '그림 받기' }));
    await within(box).findByText('기다리는 중');
    fireEvent.change(within(box).getByRole('textbox', { name: '쿠폰 초안(JSON)' }), {
      target: { value: JSON.stringify({ sourceUrl: PAGE, coupons: [{ code: 'A' }] }) },
    });
    list = [request({ state: 'done', storageKey: KEY })];
    await waitFor(() => expect(draftOf(box).coupons[0].pictureKey).toBe(KEY), { timeout: 5000 });
  });

  it('says a second key for the same draft was not put in', async () => {
    const second = 'coupons/picture/fedcba987654.webp';
    let list: OfficialPictureRequest[] = [];
    let posts = 0;
    serve({
      'GET /api/v1/admin/official-pictures': () => Response.json({ requests: list, hostStops: [] }),
      'POST /api/v1/admin/official-pictures': () => {
        posts++;
        const saved = request({ id: posts });
        list = [saved, ...list];
        return Response.json(saved, { status: 201 });
      },
    });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '확정 일정' });
    const box = couponBox();
    askCoupon(box, { sourceUrl: PAGE, coupons: [{ code: 'A' }] });
    await within(box).findByText('기다리는 중');
    fireEvent.change(within(box).getByRole('textbox', { name: '그림 주소' }), {
      target: { value: PICTURE },
    });
    fireEvent.click(within(box).getByRole('button', { name: '그림 받기' }));
    await waitFor(() => expect(within(box).getAllByText('기다리는 중')).toHaveLength(2));
    list = [request({ id: 2 }), request({ id: 1, state: 'done', storageKey: KEY })];
    await waitFor(() => expect(draftOf(box).coupons[0].pictureKey).toBe(KEY), { timeout: 5000 });
    list = [request({ id: 2, state: 'done', storageKey: second }), list[1]];
    await within(box).findByText(new RegExp(`넣지 않았어요.*${second}`), undefined, {
      timeout: 5000,
    });
  }, 15000);

  it('a host cleared in one box is gone from the other too', async () => {
    let stops = [{ host: 'pbs.twimg.com', status: 429, stoppedAt: '2026-01-01T00:00:00Z' }];
    serve({
      'GET /api/v1/admin/official-pictures': () =>
        Response.json({ requests: [], hostStops: stops }),
      'DELETE /api/v1/admin/official-pictures/host-stops?host=pbs.twimg.com': () => {
        stops = [];
        return new Response(null, { status: 204 });
      },
    });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '확정 일정' });
    await within(scheduleBox()).findByText(/pbs.twimg.com/);
    await within(couponBox()).findByText(/pbs.twimg.com/);
    fireEvent.click(within(couponBox()).getByRole('button', { name: '다시 받기 허용' }));
    await waitFor(() => expect(within(scheduleBox()).queryByText(/pbs.twimg.com/)).toBeNull());
  });

  it('says a refusal and a failed request in our words, and clears a stopped host', async () => {
    let stops = [
      { host: 'pbs.twimg.com', status: 429, stoppedAt: '2026-01-01T00:00:00Z' },
      { host: 'dszw1qtcnsa5e.cloudfront.net', status: 403, stoppedAt: '2026-01-01T00:00:00Z' },
    ];
    const server = serve({
      'GET /api/v1/admin/official-pictures': () =>
        Response.json({
          requests: [
            request({ id: 2, kind: 'key_art', target: '801', state: 'failed', reason: 'redirect' }),
          ],
          hostStops: stops,
        }),
      'POST /api/v1/admin/official-pictures': () =>
        new Response(
          JSON.stringify({
            title: 'Bad Request',
            status: 400,
            detail: 'x',
            code: 'officialPictureRejected',
            errors: [{ reason: 'pageNotOfficial', path: '/pageUrl' }],
          }),
          { status: 400, headers: { 'Content-Type': 'application/problem+json' } },
        ),
      'DELETE /api/v1/admin/official-pictures/host-stops?*': () => {
        stops = [];
        return new Response(null, { status: 204 });
      },
    });
    render(<App />);
    await screen.findByRole('heading', { level: 1, name: '확정 일정' });
    const box = scheduleBox();
    expect(await within(box).findByText('다른 주소로 넘기는 응답이라 받지 않았어요.')).toBeTruthy();
    // A 403 may be a wrong path too: the user-approved words send the admin to the address first.
    expect(
      within(box).getByText(
        'dszw1qtcnsa5e.cloudfront.net: 이미지 서버가 요청을 거절했어요. 주소가 틀려도 이렇게 나올 수 있으니 주소를 먼저 확인해 주세요.',
      ),
    ).toBeTruthy();
    fireEvent.change(within(box).getByRole('textbox', { name: '이벤트 번호' }), {
      target: { value: '801' },
    });
    fireEvent.click(within(box).getByRole('button', { name: '그림 받기' }));
    expect((await within(box).findByRole('alert')).textContent).toBe(
      '공식 공지·게시글·영상 주소가 아니에요.',
    );

    fireEvent.click(within(box).getAllByRole('button', { name: '다시 받기 허용' })[0]);
    await waitFor(() => expect(within(box).queryByText(/pbs.twimg.com/)).toBeNull());
    expect(within(box).queryAllByRole('button', { name: '다시 받기 허용' })).toHaveLength(0);
    expect(server.requests()).toContain(
      'DELETE /api/v1/admin/official-pictures/host-stops?host=pbs.twimg.com',
    );
  });
});
