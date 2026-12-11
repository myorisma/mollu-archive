import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { Forecast } from '../api';
import { notLoggedIn, openAt } from '../testing/fakeServer';
import { sampleForecast } from '../testing/forecastFixtures';

type Answer = () => Response | Promise<Response>;

function stubFetch(forecast: Answer) {
  const answers: Record<string, Answer> = {
    '/api/v1/me': notLoggedIn,
    '/api/v1/forecast': forecast,
  };
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const answer = answers[String(input)];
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

  it('draws the three groups, each row read as date, kind, name, state, then its pickups', async () => {
    stubFetch(json(sampleForecast()));
    render(<App />);
    await screen.findByRole('region', { name: '진행 중' });

    expect(rows('진행 중')).toEqual([
      '12월 8일까지이벤트시험 이벤트 하나 · 복각확정픽업이벤트와 같이 시작시험학생가복각시험학생나(아르바이트)복각',
      '12월 8일까지제약해제결전시험보스가야외경장갑확정',
      '11월 24일부터메인 스토리Vol.5 3장확정',
    ]);
    expect(rows('다가오는 일정')).toEqual([
      '12월 1일예상보다 늦어지고 있습니다~12월 8일일본 9월 2일총력전시험보스나시가지예상',
      '12월 8일 (화)점검 후~12월 22일이벤트시험 이벤트 둘확정픽업~12월 15일시험학생다학생 91004',
      '12월 8일 (화)점검 후~12월 22일픽업시험학생라복각확정',
      '12월 10일 (목)점검 후~12월 24일대결전시험보스다시가지경장갑중장갑확정',
      '12월 18일~2027년 1월 1일일본 9월 23일이벤트이벤트 9003예상픽업이벤트와 같이 시작시험학생마한국 서버의 픽업 구성은 다를 수 있습니다.',
      '2027년 1월 5일~2027년 1월 19일일본 9월 30일픽업시험학생바예상한국 서버의 픽업 구성은 다를 수 있습니다.',
      '종합전술시험: 일정 확인 중',
    ]);
    expect(rows('날짜 미정')).toEqual([
      '일본 11월 12일종합전술시험호위실내특수장갑예상',
      '일본에만 공개종합전술시험사격야외중장갑예상',
      '픽업시험학생사시험학생아예상',
    ]);
    expect(
      screen.getByText(
        '일본에만 나온 것이라 한국 날짜를 아직 계산하지 못했습니다. 순서는 알 수 없습니다.',
      ),
    ).toBeTruthy();
  });

  it('tells 확정 from 예상 in words, and writes dates as <time datetime>', async () => {
    stubFetch(json(sampleForecast()));
    const { container } = render(<App />);
    await screen.findByRole('region', { name: '진행 중' });

    const states = [...container.querySelectorAll('.future-state')];
    expect(states.filter((each) => each.textContent === '확정')).toHaveLength(6);
    expect(states.filter((each) => each.classList.contains('is-forecast'))).toHaveLength(6);
    expect(container.querySelector('.future-date time')?.getAttribute('datetime')).toBe(
      '2026-12-08T02:00:00Z',
    );
  });

  it('draws the banner alone, and the round picture only in the card of a missing banner', async () => {
    stubFetch(json(sampleForecast()));
    const { container } = render(<App />);
    await screen.findByRole('region', { name: '진행 중' });

    const arts = [...container.querySelectorAll('.future-art')];
    // Only event rows carry pictures, and the event of no ID none.
    expect(arts).toHaveLength(3);
    const [first, second, third] = arts;
    // A banner: the banner alone, no round picture over it, no circle.
    expect(first.querySelector('.future-banner')?.getAttribute('src')).toBe(
      '/images/events/banner/9001.webp',
    );
    expect(first.querySelector('.future-round')).toBeNull();
    expect(first.querySelector('.future-banner-fallback')).toBeNull();
    // Neither picture: the card alone, no circle of any kind.
    expect(second.querySelector('.future-banner-fallback')?.textContent).toBe('시험 이벤트 둘');
    expect(second.querySelector('.future-banner-fallback.has-round')).toBeNull();
    expect(second.querySelector('.future-round')).toBeNull();
    expect(second.querySelectorAll('.future-art > *')).toHaveLength(1);
    // No banner, a round picture: the round picture inside the card.
    const card = third.querySelector('.future-banner-fallback.has-round');
    expect(card?.textContent).toBe('이벤트 9003');
    expect(card?.querySelector('.future-round')?.getAttribute('src')).toBe(
      '/images/events/enter/9003.webp',
    );
    expect(card?.querySelector('.future-round')?.getAttribute('alt')).toBe('');

    // A banner that fails: the card, with the event's round picture in it.
    fireEvent.error(first.querySelector('.future-banner') as HTMLImageElement);
    expect(first.querySelector('.future-banner')).toBeNull();
    expect(first.querySelector('.future-banner-fallback')?.textContent).toBe('시험 이벤트 하나');
    expect(first.querySelector('.future-banner-fallback .future-round')?.getAttribute('src')).toBe(
      '/images/events/enter/9001.webp',
    );

    // A round picture that fails: the card alone, as with neither picture.
    fireEvent.error(third.querySelector('.future-round') as HTMLImageElement);
    expect(third.querySelector('.future-round')).toBeNull();
    expect(third.querySelector('.future-banner-fallback.has-round')).toBeNull();
    expect(third.querySelector('.future-banner-fallback')?.textContent).toBe('이벤트 9003');
  });

  it('lets the keyboard reach "날짜 미정", which a wide screen scrolls inside', async () => {
    stubFetch(json(sampleForecast()));
    render(<App />);

    const undated = await screen.findByRole('region', { name: '날짜 미정' });
    expect(undated.tabIndex).toBe(0);
  });

  it("marks the Japan-only students' row as one with no date", async () => {
    stubFetch(json(sampleForecast()));
    const { container } = render(<App />);
    await screen.findByRole('region', { name: '날짜 미정' });

    const noDate = [...container.querySelectorAll('.future-row.no-date')];
    expect(noDate).toHaveLength(1);
    expect(noDate[0].textContent).toContain('시험학생사');
  });

  it('says "아직 보여 줄 일정이 없습니다." with nothing to show, and draws no group', async () => {
    stubFetch(json(sampleForecast({ items: [], hiddenKinds: [] })));
    render(<App />);

    expect(await screen.findByText('아직 보여 줄 일정이 없습니다.')).toBeTruthy();
    expect(screen.queryAllByRole('heading', { level: 2 })).toHaveLength(0);
  });

  it('draws 다가오는 일정 for its hidden-kind lines alone', async () => {
    stubFetch(json(sampleForecast({ items: [], lastImportAt: null })));
    render(<App />);

    expect(await screen.findByRole('heading', { level: 2, name: '다가오는 일정' })).toBeTruthy();
    expect(rows('다가오는 일정')).toEqual(['종합전술시험: 일정 확인 중']);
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
