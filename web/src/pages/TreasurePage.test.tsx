import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TreasurePreset } from '../treasurePresets';
import { TreasurePage } from './TreasurePage';

/** Made-up presets: a 1 × 3 board with two round groups, and a board nothing fits on. */
const PRESETS: TreasurePreset[] = [
  {
    eventId: 901,
    startsOn: '2026-02-01',
    source: 'made up',
    checkedOn: '2026-02-01',
    rows: 1,
    cols: 3,
    groups: [
      { rounds: [1, 3], items: [{ w: 2, h: 1, count: 1 }] },
      { rounds: [2], orLater: true, items: [{ w: 1, h: 1, count: 1 }] },
    ],
  },
  {
    eventId: 902,
    startsOn: '2026-01-01',
    source: 'made up',
    checkedOn: '2026-01-01',
    rows: 1,
    cols: 1,
    groups: [{ rounds: [1], orLater: true, items: [{ w: 2, h: 1, count: 1 }] }],
  },
];

function stubEvent(name: string | 'fail' = '가짜 이벤트') {
  const fetch = vi.fn(async (_url: string) =>
    name === 'fail'
      ? new Response(null, { status: 500 })
      : Response.json({ eventId: 901, name, runs: [], currencies: [] }),
  );
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

function renderPage(preset = PRESETS[0]) {
  const router = createMemoryRouter([{ path: '/', element: <TreasurePage preset={preset} /> }]);
  return render(<RouterProvider router={router} />);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('TreasurePage', () => {
  it("opens on the event's first round group, its name under the h1 from the event's own answer", async () => {
    const fetch = stubEvent();
    renderPage();
    const name = () => document.querySelector('.tr-event')?.textContent;
    // Before the answer, the event reads by its ID.
    expect(name()).toBe('이벤트 901');
    await waitFor(() => expect(name()).toBe('가짜 이벤트'));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(String(fetch.mock.calls[0]?.[0])).toBe('/api/v1/events/901');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('보물찾기 시뮬레이터');

    // The round groups are the one picker: no event box, nothing to type, no rotation box.
    const rounds = screen.getByRole('group', { name: '회차' });
    expect(
      [...rounds.querySelectorAll('button')].map((b) => [
        b.textContent,
        b.getAttribute('aria-pressed'),
      ]),
    ).toEqual([
      ['1, 3회차', 'true'],
      ['2회차부터', 'false'],
    ]);
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByText('고르지 않음')).toBeNull();
    expect(screen.getByText('2×1, 1개')).toBeTruthy();
    expect(screen.getByRole('button', { name: '1줄 2칸, 100%, 추천' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: '가로' })).toBeNull();
    expect(screen.queryByRole('button', { name: '+ 보물 추가' })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('keeps the ID name when the event does not answer', async () => {
    const fetch = stubEvent('fail');
    renderPage();
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(document.querySelector('.tr-event')?.textContent).toBe('이벤트 901');
  });

  it('counts the board, marks a cell, moves by arrows and starts over', () => {
    stubEvent();
    renderPage();
    expect(screen.getByRole('button', { name: '1줄 1칸, 50%' })).toBeTruthy();
    expect(screen.getAllByText('남은 보물 1개, 남은 칸 3개').length).toBeGreaterThan(0);

    const first = screen.getByRole('button', { name: '1줄 1칸, 50%' });
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(document.activeElement?.getAttribute('aria-label')).toBe('1줄 2칸, 100%, 추천');
    fireEvent.click(first);
    expect(screen.getByRole('menuitem', { name: '지우기' }).getAttribute('aria-disabled')).toBe(
      'true',
    );
    fireEvent.click(screen.getByRole('menuitem', { name: '빈 칸' }));
    expect(screen.getByRole('button', { name: '1줄 1칸, 빈 칸' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '1줄 3칸, 100%' })).toBeTruthy();
    expect(screen.getAllByText('남은 보물 1개, 남은 칸 2개').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: '처음부터' }));
    expect(screen.getByRole('button', { name: '1줄 1칸, 50%' })).toBeTruthy();
  });

  it('loads another round group and clears the marks', () => {
    stubEvent();
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /^1줄 1칸/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: '빈 칸' }));
    fireEvent.click(screen.getByRole('button', { name: '2회차부터' }));
    expect(screen.getByRole('button', { name: '2회차부터' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(screen.getByText('1×1, 1개')).toBeTruthy();
    // A 1×1 item on three cells: a third each, and no cell is marked any more.
    expect(screen.getByRole('button', { name: '1줄 1칸, 33%, 추천' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /빈 칸$/ })).toBeNull();
  });

  it('keeps the marks when the round group already on is pressed again', () => {
    stubEvent();
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /^1줄 1칸/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: '빈 칸' }));
    fireEvent.click(screen.getByRole('button', { name: '1, 3회차' }));
    expect(screen.getByRole('button', { name: '1줄 1칸, 빈 칸' })).toBeTruthy();
  });

  it('gives the too-many line, never a number, for a board past the limit', () => {
    stubEvent();
    renderPage({
      ...PRESETS[0],
      rows: 9,
      cols: 9,
      groups: [{ rounds: [1], orLater: true, items: [{ w: 1, h: 1, count: 40 }] }],
    });
    expect(
      screen.getAllByText('칸이나 보물이 너무 많아 계산할 수 없습니다.').length,
    ).toBeGreaterThan(0);
    expect(document.querySelector('.tr-pct')).toBeNull();
  });

  it('says so when nothing fits on the board', () => {
    stubEvent();
    renderPage(PRESETS[1]);
    expect(screen.getByRole('button', { name: '1회차부터' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(screen.getAllByText('배치할 수 없습니다. 입력을 확인해 주세요.').length).toBeGreaterThan(
      0,
    );
  });

  it('counts tickets down per opened cell, down to 0', () => {
    stubEvent();
    renderPage();
    fireEvent.change(screen.getByRole('textbox', { name: '티켓 (선택)' }), {
      target: { value: '1' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^1줄 1칸/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: '빈 칸' }));
    expect(screen.getAllByText('남은 보물 1개, 남은 칸 2개, 남은 티켓 0장').length).toBeGreaterThan(
      0,
    );
  });

  it("lists a certain open cell as the item's best cell, reads the status out, and shows 추천 in the legend", () => {
    stubEvent();
    const { container } = renderPage();
    const best = container.querySelector('.tr-best li');
    expect(best?.textContent).toContain('1줄 2칸');
    expect(best?.textContent).toContain('100%');
    expect(screen.getByRole('status').textContent).toBe('남은 보물 1개, 남은 칸 3개');
    const legend = container.querySelector('.tr-board-sec .tr-legend');
    expect(legend?.textContent).toContain('보물 A 2×1');
    const top = [...(legend?.querySelectorAll('li') ?? [])].find((li) =>
      li.querySelector('.tr-top-sample'),
    );
    expect(top?.textContent?.trim()).toBe('추천');
  });
});
