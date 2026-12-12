import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { Forecast } from '../api';
import { notLoggedIn, openAt } from '../testing/fakeServer';
import { sampleForecast } from '../testing/forecastFixtures';

type Answer = () => Response | Promise<Response>;

function stubFetch(forecast: Answer, more: Record<string, Answer> = {}) {
  const answers: Record<string, Answer> = {
    '/api/v1/me': notLoggedIn,
    '/api/v1/forecast': forecast,
    ...more,
  };
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const answer = answers[String(input)];
    // The tactic counts of the assault rows: unknown unless a test gives them.
    if (!answer && String(input).startsWith('/api/v1/tactics?'))
      return new Response('', { status: 500 });
    if (!answer) throw new TypeError(`Unexpected fetch: ${String(input)}`);
    return answer();
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const json = (forecast: Forecast) => () => Response.json(forecast);

beforeEach(() => {
  // The dates are written against this year (direction.md 5.14).
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-04T03:00:00Z'));
  openAt('/future');
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  openAt('/');
});

/** The text of [node] a screen reader reads: without what is aria-hidden. */
function readText(node: Node): string {
  if (node instanceof Element && node.getAttribute('aria-hidden') === 'true') return '';
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
  return [...node.childNodes].map(readText).join('');
}

/** Each row of a group as the screen reader reads it, one string a row. */
function rows(name: string): string[] {
  const section = screen.getByRole('region', { name });
  return within(section)
    .getAllByRole('listitem')
    .filter((each) => each.parentElement?.classList.contains('future-list'))
    .map((each) => readText(each).replace(/\s+/g, ' ').trim());
}

describe('the 미래시 screen (direction.md 5.14)', () => {
  it('has its title, intro and status lines, open to everyone', async () => {
    stubFetch(json(sampleForecast()));
    render(<App />);

    const main = screen.getByRole('main');
    expect(within(main).getByRole('heading', { level: 1 }).textContent).toBe('미래시');
    expect(
      within(main).getByText(
        '한국 서버에 올 일정입니다. "확정"은 공지나 게임에 이미 나온 일정이고, "예상"은 일본 일정으로 계산한 날짜라 1~3주 어긋날 수 있습니다.',
      ),
    ).toBeTruthy();
    expect(
      await within(main).findByText(
        '마지막 갱신 12월 4일 06:10 · 일본 기록을 모으는 중(11월 30일부터)',
      ),
    ).toBeTruthy();
    expect(document.title).toBe('미래시 · 몰루 아카이브');
    // The menu item is the page's own now, not the 준비 중 page.
    expect(within(main).queryByText('이 화면은 준비 중입니다.')).toBeNull();
  });

  it('draws 진행 중 and the month heads, each row read as date, kind, state, name, pickups, note', async () => {
    stubFetch(json(sampleForecast()));
    render(<App />);
    await screen.findByRole('region', { name: '진행 중' });

    expect(screen.getAllByRole('heading', { level: 2 }).map((each) => each.textContent)).toEqual([
      '진행 중',
      '2026년 12월',
      '2027년 1월',
      '지금과 다음',
    ]);
    expect(rows('진행 중')).toEqual([
      '11/24 ~ 12/84일 남음이벤트확정시험 이벤트 하나 · 복각시험학생가복각시험학생나(아르바이트)복각',
      '12/1 ~ 12/84일 남음제약해제결전확정시험보스가야외경장갑',
      '11/24부터메인 스토리확정Vol.5 3장',
    ]);
    expect(rows('2026년 12월')).toEqual([
      '12/1 ~ 12/8예상보다 늦어지고 있습니다일본 9/2총력전예상시험보스나시가지',
      '12/8 ~ 12/22D-4점검 후이벤트확정시험 이벤트 둘픽업 ~12월 15일시험학생다학생 91004',
      '12/8 ~ 12/22D-4점검 후픽업확정시험학생라복각',
      '12/10 ~ 12/24D-6점검 후대결전확정시험보스다시가지경장갑중장갑',
      '12/18 ~ 1/1D-14일본 9/23이벤트예상이벤트 9003시험학생마한국 서버의 픽업 구성은 다를 수 있습니다.',
    ]);
    expect(rows('2027년 1월')).toEqual([
      '1/5 ~ 1/19D-32일본 9/30픽업예상시험학생바한국 서버의 픽업 구성은 다를 수 있습니다.',
      '2027년 1월 21일까지종합전술시험예상호위 · 사격일본에만 나와 한국 날짜를 아직 계산하지 못했습니다.',
      '2027년 1월 21일까지픽업예상시험학생사시험학생아일본에만 나와 한국 날짜를 아직 계산하지 못했습니다.',
    ]);
    expect(screen.getByText('종합전술시험: 일정 확인 중')).toBeTruthy();
    // No 날짜 미정 group any more (plan 4.3).
    expect(screen.queryByRole('region', { name: '날짜 미정' })).toBeNull();
  });

  it('marks only confirmed rows with the 확정 badge; a forecast says 예상 in hidden text', async () => {
    stubFetch(json(sampleForecast()));
    const { container } = render(<App />);
    await screen.findByRole('region', { name: '진행 중' });

    expect(container.querySelectorAll('.future-confirmed')).toHaveLength(6);
    const forecasts = [...container.querySelectorAll('.future-row.is-forecast')];
    expect(forecasts).toHaveLength(5);
    for (const row of forecasts) {
      expect(row.querySelector('.future-kind .visually-hidden')?.textContent).toBe('예상');
      expect(row.querySelector('.future-confirmed')).toBeNull();
    }
    expect(container.querySelector('.future-date time')?.getAttribute('datetime')).toBe(
      '2026-11-24T02:00:00Z',
    );
  });

  it('draws a small banner only for an event that has one, and drops it when it fails', async () => {
    stubFetch(json(sampleForecast()));
    const { container } = render(<App />);
    await screen.findByRole('region', { name: '진행 중' });

    const banners = [...container.querySelectorAll('.future-banner')];
    expect(banners.map((each) => each.getAttribute('src'))).toEqual([
      '/images/events/banner/9001.webp',
    ]);
    expect(banners[0].getAttribute('alt')).toBe('');
    fireEvent.error(banners[0]);
    expect(container.querySelector('.future-banner')).toBeNull();
  });

  it('links each assault to its boss tactics with the count, or to a first tactic', async () => {
    stubFetch(json(sampleForecast()), {
      '/api/v1/tactics?boss=test&content=total_assault': () =>
        Response.json({ items: [], page: 1, totalCount: 27, totalPages: 3 }),
      '/api/v1/tactics?boss=test2&content=grand_assault': () =>
        Response.json({ items: [], page: 1, totalCount: 0, totalPages: 0 }),
    });
    render(<App />);

    const many = await screen.findByRole('link', { name: '이 보스 택틱 27개' });
    // The count and the link ask for the row's own content: a 대결전 row is not a 총력전 count.
    expect(many.getAttribute('href')).toBe('/tactics?boss=test&content=total_assault');
    const none = await screen.findByRole('link', { name: '아직 택틱 없음 · 첫 택틱 쓰기' });
    expect(none.getAttribute('href')).toBe('/tactics/new');
  });

  it('draws the panel: what is open now, then the next Total and Grand Assault (43.2)', async () => {
    stubFetch(json(sampleForecast()));
    render(<App />);

    const panel = await screen.findByRole('complementary', { name: '지금과 다음' });
    // A keyboard stop: the panel scrolls inside itself where the window is short.
    expect(panel.tabIndex).toBe(0);
    expect(
      within(panel)
        .getAllByRole('listitem')
        .map((each) => each.textContent),
    ).toEqual([
      '이벤트시험 이벤트 하나 · 복각4일 남음',
      '제약해제결전시험보스가4일 남음',
      '메인 스토리Vol.5 3장',
      '총력전시험보스나늦어지는 중',
      '대결전시험보스다D-6',
    ]);
    // The 12 weeks there carry no text and are not read.
    expect(panel.querySelector('.future-vtl')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('draws the band: the next assaults in one line and the 12 weeks, a keyboard stop (43.3)', async () => {
    stubFetch(json(sampleForecast()));
    const { container } = render(<App />);

    const band = await screen.findByRole('region', { name: '12주 일정' });
    expect(band.tabIndex).toBe(0);
    expect(
      [...container.querySelectorAll('.future-band-head > span')].map((each) => each.textContent),
    ).toEqual(['다음 총력전 늦어지는 중 시험보스나 ', '다음 대결전 D-6 시험보스다 ']);
    // Each bar says its kind and dates in text, so the colour is not the only carrier.
    const bars = [...band.querySelectorAll('.future-bar')];
    expect(bars.length).toBeGreaterThan(0);
    for (const bar of bars) {
      expect(bar.textContent).toMatch(/\([^,()]+, \d+\/\d+( ~ \d+\/\d+|부터)\)$/);
    }
    expect(bars[0].textContent).toBe('시험 이벤트 하나 · 복각 (이벤트, 11/24 ~ 12/8)');
  });

  it('says "아직 보여 줄 일정이 없습니다." with nothing to show, and draws no group', async () => {
    stubFetch(json(sampleForecast({ items: [], hiddenKinds: [] })));
    render(<App />);

    expect(await screen.findByText('아직 보여 줄 일정이 없습니다.')).toBeTruthy();
    expect(screen.queryAllByRole('heading', { level: 2 })).toHaveLength(0);
  });

  it('draws the hidden-kind lines alone', async () => {
    stubFetch(json(sampleForecast({ items: [], lastImportAt: null })));
    render(<App />);

    expect(await screen.findByText('종합전술시험: 일정 확인 중')).toBeTruthy();
    // No import applied the schedule yet: no status line.
    expect(screen.queryByText(/마지막 갱신/)).toBeNull();
  });

  it('says it is loading, then on a failure says so and loads again on request', async () => {
    let fail = true;
    const fetchMock = stubFetch(() =>
      fail ? new Response('', { status: 500 }) : Response.json(sampleForecast()),
    );
    render(<App />);

    expect(within(screen.getByRole('main')).getByRole('status').textContent).toBe(
      '불러오는 중입니다.',
    );
    expect((await screen.findByRole('alert')).textContent).toBe(
      '미래시를 불러오지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
    );
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: '다시 불러오기' }));

    expect(await screen.findByRole('region', { name: '진행 중' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(
      fetchMock.mock.calls.filter(([input]) => String(input) === '/api/v1/forecast'),
    ).toHaveLength(2);
  });
});
