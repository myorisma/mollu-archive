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

function stubEvents(names: Record<number, string> | 'fail' = { 901: '가짜 이벤트' }) {
  const fetch = vi.fn(async (_url: string) =>
    names === 'fail'
      ? new Response(null, { status: 500 })
      : Response.json({
          events: Object.entries(names).map(([id, name]) => ({ eventId: Number(id), name })),
        }),
  );
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

function renderPage(presets = PRESETS) {
  const router = createMemoryRouter([{ path: '/', element: <TreasurePage presets={presets} /> }]);
  return render(<RouterProvider router={router} />);
}

const eventBox = () => screen.getByRole('combobox', { name: '이벤트' });

function pickEvent(name: string) {
  fireEvent.click(eventBox());
  fireEvent.click(screen.getByRole('option', { name }));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('TreasurePage', () => {
  it("opens on the newest event's first round group, named from the event list", async () => {
    const fetch = stubEvents();
    renderPage();
    // Before the list answers, the event reads by its ID.
    expect(eventBox().textContent).toBe('이벤트 901');
    await waitFor(() => expect(eventBox().textContent).toBe('가짜 이벤트'));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(String(fetch.mock.calls[0]?.[0])).toContain('/api/v1/events');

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
    expect(screen.getByText('2×1, 1개')).toBeTruthy();
    expect(screen.getByRole('button', { name: '1줄 2칸, 100%, 추천' })).toBeTruthy();
    // Nothing to type: no board size, no item rows, no rotation box.
    expect(screen.queryByRole('textbox', { name: '가로' })).toBeNull();
    expect(screen.queryByRole('button', { name: '+ 보물 추가' })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('keeps the ID names when the event list fails', async () => {
    const fetch = stubEvents('fail');
    renderPage();
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(eventBox().textContent).toBe('이벤트 901');
    fireEvent.click(eventBox());
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      '고르지 않음',
      '이벤트 901',
      '이벤트 902',
    ]);
  });

  it('counts the board, marks a cell, moves by arrows and starts over', () => {
    stubEvents();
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
    stubEvents();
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

  it('loads another event at its first group, and says so when nothing fits', () => {
    stubEvents();
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: '2회차부터' }));
    pickEvent('이벤트 902');
    expect(screen.getByRole('button', { name: '1회차부터' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(screen.getAllByText('배치할 수 없습니다. 입력을 확인해 주세요.').length).toBeGreaterThan(
      0,
    );
  });

  it('shows the empty board with no event picked', () => {
    stubEvents();
    renderPage();
    pickEvent('고르지 않음');
    expect(screen.getByText('이벤트를 고르면 여기에 판이 나타납니다.')).toBeTruthy();
    expect(screen.queryByRole('group', { name: '회차' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^1줄 1칸/ })).toBeNull();
  });

  it('counts tickets down per opened cell, down to 0', () => {
    stubEvents();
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
    stubEvents();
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
