import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { notLoggedIn, openAt } from '../testing/fakeServer';
import { sampleForecast } from '../testing/forecastFixtures';

// The bundled entries as they ship (no mock): the first one, a notice with headed groups.
const TITLE = '몰루 아카이브에서 할 수 있는 것';

function stubFetch() {
  const answers: Record<string, () => Response> = {
    '/api/v1/me': notLoggedIn,
    '/api/v1/forecast': () => Response.json(sampleForecast({ items: [] })),
    '/api/v1/home': () =>
      Response.json({
        birthdays: [],
        updateNotes: [],
        updateNews: { kr: [], jp: [] },
        mainStory: { kr: null, jp: null },
        campaigns: [],
      }),
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => answers[String(input)]()),
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the first 몰루 아카이브 소식 entry (2026-12-23)', () => {
  it('draws its three groups on /news as headings over their lines, in order', async () => {
    stubFetch();
    openAt('/news');
    render(<App />);
    const entry = await screen.findByRole('region', { name: TITLE });
    expect(
      within(entry)
        .getAllByRole('heading', { level: 3 })
        .map((each) => each.textContent),
    ).toEqual(['둘러보기', '로그인하면', '준비 중이에요']);
    const lists = within(entry).getAllByRole('list');
    expect(lists.map((list) => within(list).getAllByRole('listitem').length)).toEqual([4, 3, 1]);
    expect(within(lists[0]).getAllByRole('listitem')[1].textContent).toMatch(/^미래시: /);
    expect(within(lists[2]).getByRole('listitem').textContent).toBe(
      '시즌·보스 정보, 메인 스토리, 이벤트 스토리, 쿠폰',
    );
    expect(within(entry).getByText('공지')).toBeTruthy();
    expect(within(entry).getByText('2026년 12월 23일')).toBeTruthy();
  });

  it('shows its title on the home 소식 line', async () => {
    stubFetch();
    openAt('/');
    render(<App />);
    const block = await screen.findByRole('region', { name: '몰루 아카이브 소식' });
    expect(within(block).getByRole('link', { name: TITLE }).getAttribute('href')).toBe(
      '/news#2026-12-23-guide',
    );
    // The fixture answers as `GET /home` does, so 캠페인 is not left on 불러오는 중.
    const campaigns = screen.getByRole('region', { name: '캠페인' });
    expect(await within(campaigns).findByText('일정 없음')).toBeTruthy();
  });
});
