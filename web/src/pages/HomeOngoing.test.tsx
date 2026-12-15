import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import type { ForecastItem, HomeUpdateNote } from '../api';
import { notLoggedIn, openAt } from '../testing/fakeServer';
import { item, sampleForecast, student } from '../testing/forecastFixtures';

function stubFetch(items: ForecastItem[], notes: HomeUpdateNote[] = []) {
  const answers: Record<string, () => Response> = {
    '/api/v1/me': notLoggedIn,
    '/api/v1/forecast': () => Response.json(sampleForecast({ items })),
    '/api/v1/home': () => Response.json({ birthdays: [], updateNotes: notes }),
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const answer = answers[String(input)];
      if (!answer) throw new TypeError(`Unexpected fetch: ${String(input)}`);
      return answer();
    }),
  );
}

/** The text a screen reader reads: without what is aria-hidden. */
function readText(node: Node): string {
  if (node instanceof Element && node.getAttribute('aria-hidden') === 'true') return '';
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
  return [...node.childNodes].map(readText).join('');
}

const assault = {
  bossKey: 'test',
  bossName: '시험보스',
  terrain: 'indoor' as const,
  armorTypes: ['light' as const, 'heavy' as const],
  portraitUrl: null,
  lobbyBgUrl: null,
  portraitFace: { x: 50, y: 50, scale: 1 },
};

// 12월 22일 04:00 in Korea.
const END = '2026-12-21T19:00:00Z';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-16T03:00:00Z'));
  openAt('/');
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the home 지금 진행 중 (direction.md 50)', () => {
  it('links the 총력전 and 대결전 rows to their filtered tactic list, named by the row', async () => {
    stubFetch([
      item({
        group: 'ongoing',
        kind: 'total_assault',
        startsAt: '2026-12-15T02:00:00Z',
        endsAt: END,
        assault,
      }),
      item({
        group: 'ongoing',
        kind: 'grand_assault',
        startsAt: '2026-12-15T02:00:00Z',
        endsAt: END,
        assault,
      }),
    ]);
    render(<App />);

    const block = await screen.findByRole('region', { name: /지금 진행 중/ });
    expect(within(block).getByRole('heading', { level: 2 }).textContent).toBe(
      '지금 진행 중 12월 16일 기준',
    );
    const [total, grand] = within(block).getAllByRole('link');
    expect(total.getAttribute('href')).toBe(
      '/tactics?boss=test&content=total_assault&terrain=indoor&armorType=light&armorType=heavy',
    );
    expect(grand.getAttribute('href')).toBe(
      '/tactics?boss=test&content=grand_assault&terrain=indoor',
    );
    const name = readText(total).replace(/\s+/g, ' ').trim();
    expect(name).toMatch(/^12월 22일 04:00까지 6일 남음 총력전 시험보스/);
    expect(name).toMatch(/택틱 보기$/);
  });

  it('leaves out forecasts and kinds the home does not draw, and draws nothing when nothing is open', async () => {
    stubFetch([
      item({ group: 'ongoing', kind: 'total_assault', state: 'forecast', endsAt: END, assault }),
      item({ group: 'ongoing', kind: 'main_story', endsAt: END }),
      item({ group: 'upcoming', kind: 'grand_assault', startsAt: END, assault }),
    ]);
    render(<App />);

    await screen.findByRole('heading', { level: 1, name: '몰루 아카이브' });
    // Let the answers arrive.
    await vi.waitFor(() =>
      expect(vi.mocked(fetch)).toHaveBeenCalledWith('/api/v1/forecast', expect.anything()),
    );
    await Promise.resolve();
    expect(screen.queryByRole('region', { name: /지금 진행 중/ })).toBeNull();
  });

  it('draws the event with its banner, or as the text card without one, and its pickups', async () => {
    const event = (bannerUrl: string | null, name: string) =>
      item({
        group: 'ongoing',
        kind: 'event',
        startsAt: '2026-12-08T02:00:00Z',
        endsAt: END,
        event: { eventId: 900, name, runType: 'first', bannerUrl, enterUrl: null },
        welfareStudents: [student(1, '시험학생')],
      });
    stubFetch([
      event('/images/events/banner/900.png', '시험이벤트가'),
      event(null, '시험이벤트나'),
    ]);
    const { container } = render(<App />);

    const block = await screen.findByRole('region', { name: /지금 진행 중/ });
    const [first, second] = within(block).getAllByRole('article');
    expect(within(first).getByRole('heading', { level: 3 }).textContent).toBe('시험이벤트가');
    expect(first.querySelector('.home-event-banner img')?.getAttribute('src')).toBe(
      '/images/events/banner/900.png',
    );
    expect(within(first).getByText('12월 22일까지')).toBeTruthy();
    expect(within(first).getByText('6일 남음')).toBeTruthy();
    expect(first.textContent).toContain('시험학생');
    expect(second.querySelector('.home-event-banner')).toBeNull();
    expect(container.querySelectorAll('.home-event').length).toBe(2);
  });

  it('puts the maintenance line first, with its notice link', async () => {
    stubFetch(
      [
        item({
          kind: 'maintenance',
          startsAt: '2026-12-17T18:00:00Z',
          endsAt: '2026-12-17T23:00:00Z',
        }),
      ],
      [
        {
          sourceUrl: 'https://forum.nexon.com/bluearchive/board_view?thread=9',
          noticeDate: '2026-12-15',
          entries: [
            {
              kind: 'maintenance',
              startsAt: '2026-12-18T03:00+09:00',
              endsAt: '2026-12-18T08:00+09:00',
              afterMaintenance: false,
            },
          ],
          names: { students: [], bosses: [], events: [], multiFloorRaids: [] },
        },
      ],
    );
    render(<App />);

    const block = await screen.findByRole('region', { name: /지금 진행 중/ });
    const line = block.querySelector('.home-maintenance');
    expect(line && readText(line).replace(/\s+/g, ' ').trim()).toBe(
      '점검 D-2 12월 18일 03:00 ~ 08:00 게임에 접속할 수 없습니다 공식 공지 ↗ (새 탭)',
    );
    expect(
      within(block)
        .getByRole('link', { name: /공식 공지/ })
        .getAttribute('href'),
    ).toBe('https://forum.nexon.com/bluearchive/board_view?thread=9');
  });
});
