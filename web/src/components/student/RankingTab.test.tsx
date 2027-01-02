import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeServer, problem, settle } from '../../testing/fakeServer';
import { RankingTab } from './RankingTab';

// The tab 「총력전·대결전」 (direction.md 106.6) on made-up answers.

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-01-02T03:00:00Z'));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const SEASON = {
  id: 1,
  content: 'grand_assault',
  bossKey: 'b',
  terrain: 'street',
  armorTypes: [],
  jp: { display: '40', startsAt: '2026-12-16T02:00:00Z', endsAt: '2026-12-23T10:00:00Z' },
};
const RANKING = {
  seasonId: 1,
  content: 'grand_assault',
  armorCuts: [],
  difficulties: [{ armorType: 'light', difficulty: 'torment', teamClears: 100, runs: 100 }],
  importedAt: '2027-01-01T00:00:00Z',
  platinumRank: 20_000,
  platinumTeamClears: [],
  top1000TeamClears: [],
  runs: 100,
  source: 'test',
  teamRuns: 100,
  teamsCompleteToRank: 20_000,
};
const ANSWER = {
  studentId: 7,
  jpReleasedOn: '2024-01-01',
  seasons: [
    {
      seasonId: 1,
      content: 'grand_assault',
      armorType: 'light',
      difficulty: 'torment',
      clears: 10,
      ownClears: 10,
      assistClears: 0,
      teamClears: 100,
      ownBuilds: { star5: 10 },
      assistBuilds: {},
    },
  ],
  rankGroups: [],
};

function serve(student: () => Response = () => Response.json(ANSWER)) {
  return fakeServer({
    'GET /api/v1/ranking-stats/students/7': student,
    'GET /api/v1/ranking-stats/seasons': () => Response.json({ seasons: [RANKING] }),
    'GET /api/v1/seasons': () => Response.json({ seasons: [SEASON] }),
    'GET /api/v1/bosses': () => Response.json({ bosses: [{ key: 'b', name: '가나' }] }),
  });
}

async function open() {
  render(<RankingTab studentId={7} />);
  await act(() => settle());
}

/** What a screen reader reads: the text less what is hidden from it. */
function spoken(element: HTMLElement): string {
  const copy = element.cloneNode(true) as HTMLElement;
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove();
  return (copy.textContent ?? '').replace(/\s+/g, ' ').trim();
}

describe('RankingTab', () => {
  it('keeps the load error and its focused 다시 불러오기 while it asks again', async () => {
    let calls = 0;
    serve(() => {
      calls += 1;
      return problem(500);
    });
    await open();
    const button = screen.getByRole('button', { name: '다시 불러오기' });
    button.focus();
    fireEvent.click(button);
    expect(document.activeElement).toBe(button);
    await act(() => settle());
    expect(calls).toBe(2);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '다시 불러오기' }));
  });

  it('says the difficulty words in Korean and 「—」 as 없음', async () => {
    serve();
    await open();
    const head = screen.getAllByRole('columnheader');
    expect(head.map(spoken)).toContain('토먼트 이상');
    expect(head.map(spoken)).toContain('루나틱');
    const row = screen.getAllByRole('row')[1] as HTMLElement;
    // A 대결전 has no LUNATIC: 「—」, read 없음.
    expect(spoken(row)).toContain('없음');
    expect(spoken(row)).not.toContain('자료 없음');
  });

  it('names the day in the empty box, and not a day still to come', async () => {
    serve(() => Response.json({ ...ANSWER, jpReleasedOn: '2026-12-30', seasons: [] }));
    await open();
    expect(
      screen.getByText(
        '2026.12.30부터 편성 자료가 있는 시즌이 없습니다. 시즌이 저장되면 여기에 나옵니다.',
      ),
    ).toBeTruthy();
    cleanup();
    serve(() => Response.json({ ...ANSWER, jpReleasedOn: '2027-01-20', seasons: [] }));
    await open();
    expect(screen.getByText('아직 일본 총력전·대결전 자료가 없습니다.')).toBeTruthy();
    expect(screen.queryByText(/편성 자료가 있는 시즌이 없습니다/)).toBeNull();
  });
});
