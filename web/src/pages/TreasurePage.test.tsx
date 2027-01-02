import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TreasurePreset } from '../treasurePresets';
import { TreasurePage } from './TreasurePage';

/**
 * Made-up presets (direction.md 92.6): a 1 × 3 board with a named 2×1 treasure in rounds 1 and 3
 * and an unnamed 1×1 from round 2 on; a board nothing fits on; a 2 × 3 board for turning.
 */
const PRESETS: TreasurePreset[] = [
  {
    eventId: 901,
    startsOn: '2026-02-01',
    source: 'made up',
    checkedOn: '2026-02-01',
    rows: 1,
    cols: 3,
    names: { '2x1': '가짜 탕후루' },
    namesSource: 'made up',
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
  {
    eventId: 903,
    startsOn: '2026-01-01',
    source: 'made up',
    checkedOn: '2026-01-01',
    rows: 2,
    cols: 3,
    groups: [{ rounds: [1], orLater: true, items: [{ w: 2, h: 1, count: 1 }] }],
  },
];

type Treasure = { width: number; height: number; boardUrl: string | null; iconUrl: string | null };

function stubEvent(name: string | 'fail' = '가짜 이벤트', treasures: Treasure[] = []) {
  const fetch = vi.fn(async (url: string) => {
    if (name === 'fail') return new Response(null, { status: 500 });
    if (String(url) === '/api/v1/events')
      return Response.json({ events: [{ eventId: 861, name: '가짜 바다', runs: [] }] });
    const id = Number(String(url).split('/').at(-1));
    return Response.json({ eventId: id, name, runs: [], currencies: [], treasures });
  });
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

function renderPage(preset = PRESETS[0]) {
  const router = createMemoryRouter([{ path: '/', element: <TreasurePage preset={preset} /> }]);
  return render(<RouterProvider router={router} />);
}

const cell = (name: string | RegExp) => screen.getByRole('button', { name });
const status = () => document.querySelector('.tr-status-line')?.textContent;

function pickRound(label: string) {
  fireEvent.click(screen.getByRole('combobox', { name: '회차' }));
  fireEvent.click(screen.getByRole('option', { name: label }));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('TreasurePage', () => {
  it('opens on round 1 with the event picked by its name, asking for the event and the list', async () => {
    const fetch = stubEvent();
    renderPage();
    const event = screen.getByRole('combobox', { name: '이벤트' });
    // Before the answer, the event reads by its ID.
    expect(event.textContent).toContain('이벤트 901');
    await waitFor(() => expect(event.textContent).toContain('가짜 이벤트'));
    expect(fetch.mock.calls.map((c) => String(c[0])).sort()).toEqual([
      '/api/v1/events',
      '/api/v1/events/901',
    ]);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('보물찾기 시뮬레이터');
    expect(screen.getByRole('combobox', { name: '회차' }).textContent).toContain('1회차');
    expect(cell('1줄 2칸, 100%, 가장 높은 칸')).toBeTruthy();
    expect(screen.queryByRole('group', { name: '회차' })).toBeNull();
  });

  it('lists one round each, the last 「… 이후」; a pick and 「다음 회차」 empty the board', () => {
    stubEvent();
    renderPage();
    fireEvent.click(cell('1줄 1칸, 50%'));
    expect(cell('1줄 1칸, 빈 칸')).toBeTruthy();
    fireEvent.click(screen.getByRole('combobox', { name: '회차' }));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      '1회차',
      '2회차',
      '3회차 이후',
    ]);
    fireEvent.click(screen.getByRole('option', { name: '2회차' }));
    // Round 2 is the 1×1 board, and the mark is gone.
    expect(cell('1줄 1칸, 33%, 가장 높은 칸')).toBeTruthy();
    fireEvent.click(cell('1줄 1칸, 33%, 가장 높은 칸'));
    fireEvent.click(screen.getByRole('button', { name: '다음 회차 ›' }));
    expect(screen.getByRole('combobox', { name: '회차' }).textContent).toContain('3회차 이후');
    expect(cell('1줄 1칸, 50%')).toBeTruthy();
    // On the last round it starts the same board again.
    fireEvent.click(cell('1줄 1칸, 50%'));
    fireEvent.click(screen.getByRole('button', { name: '다음 회차 ›' }));
    expect(screen.getByRole('combobox', { name: '회차' }).textContent).toContain('3회차 이후');
    expect(cell('1줄 1칸, 50%')).toBeTruthy();
  });

  it('marks 빈 칸 with no treasure chosen and clears it on a second press; 처음부터 keeps the round', () => {
    stubEvent();
    renderPage();
    expect(status()).toBe('남은 보물 1개, 남은 칸 3개');
    fireEvent.click(cell('1줄 1칸, 50%'));
    expect(cell('1줄 1칸, 빈 칸')).toBeTruthy();
    expect(cell('1줄 3칸, 100%, 가장 높은 칸')).toBeTruthy();
    expect(status()).toBe('남은 보물 1개, 남은 칸 2개');
    fireEvent.click(cell('1줄 1칸, 빈 칸'));
    expect(cell('1줄 1칸, 50%')).toBeTruthy();
    pickRound('2회차');
    fireEvent.click(cell(/^1줄 1칸/));
    fireEvent.click(screen.getByRole('button', { name: '처음부터' }));
    expect(screen.getByRole('combobox', { name: '회차' }).textContent).toContain('2회차');
    expect(screen.queryByRole('button', { name: /빈 칸$/ })).toBeNull();
  });

  it('places a chosen treasure by its shape, refuses a place it does not fit, and takes it off', () => {
    stubEvent();
    renderPage();
    const tile = screen.getByRole('button', { name: '가짜 탕후루 2×1 · 남은 1/1개' });
    fireEvent.click(tile);
    expect(tile.getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('.tr-hint')?.textContent).toContain(
      '가짜 탕후루를 놓을 곳을 누르세요.',
    );
    // From the last cell the 2×1 runs off the board: nothing happens.
    fireEvent.click(cell('1줄 3칸, 50%'));
    expect(document.querySelectorAll('.tr-placed')).toHaveLength(0);
    fireEvent.click(cell('1줄 2칸, 100%, 가장 높은 칸'));
    expect(document.querySelectorAll('.tr-placed')).toHaveLength(1);
    expect(cell('1줄 3칸, 가짜 탕후루, 2칸, 1줄 2칸부터 가로')).toBeTruthy();
    expect(status()).toBe('남은 보물 0개, 남은 칸 1개');
    expect(screen.getByRole('button', { name: '가짜 탕후루 2×1 · 남은 0/1개' })).toBeTruthy();
    // All placed: a press on an open cell does nothing.
    fireEvent.click(cell(/^1줄 1칸/));
    expect(document.querySelectorAll('.tr-placed')).toHaveLength(1);
    // A press on the placed treasure takes it off, in any state.
    fireEvent.click(cell(/^1줄 2칸, 가짜 탕후루/));
    expect(document.querySelectorAll('.tr-placed')).toHaveLength(0);
    expect(status()).toBe('남은 보물 1개, 남은 칸 3개');
  });

  it('turns the chosen treasure by R or ↻, and Escape lets it go', () => {
    stubEvent();
    renderPage(PRESETS[2]);
    const tile = screen.getByRole('button', { name: '2×1 보물 남은 1/1개' });
    fireEvent.click(tile);
    // By its key too: with a Korean input source the letter is ㄱ. The live line says the way.
    fireEvent.keyDown(window, { key: 'ㄱ', code: 'KeyR' });
    expect(screen.getByRole('status').textContent).toContain('2×1 보물, 세로');
    // Standing, it does not fit from the last row: nothing is placed, and the line says so.
    fireEvent.click(cell(/^2줄 3칸/));
    expect(screen.getByRole('status').textContent).toContain('2줄 3칸에는 놓을 수 없습니다');
    // The same refusal again writes the line anew, so a screen reader says it again.
    const said = screen.getByRole('status').firstChild;
    fireEvent.click(cell(/^2줄 3칸/));
    expect(screen.getByRole('status').textContent).toContain('2줄 3칸에는 놓을 수 없습니다');
    expect(screen.getByRole('status').firstChild).not.toBe(said);
    fireEvent.click(cell(/^1줄 3칸/));
    expect(cell('2줄 3칸, 2×1 보물, 2칸, 1줄 3칸부터 세로')).toBeTruthy();
    expect(screen.getByRole('status').textContent).not.toContain('놓을 수 없습니다');
    fireEvent.click(cell(/^1줄 3칸/));
    // ↻ turns it back: now it lies flat from 1줄 2칸.
    fireEvent.click(screen.getByRole('button', { name: '2×1 보물 돌리기' }));
    fireEvent.click(cell(/^1줄 2칸/));
    expect(cell('1줄 3칸, 2×1 보물, 2칸, 1줄 2칸부터 가로')).toBeTruthy();
    // Escape lets it go from anywhere, the tile included.
    fireEvent.click(tile);
    fireEvent.click(tile);
    expect(tile.getAttribute('aria-pressed')).toBe('true');
    fireEvent.keyDown(tile, { key: 'Escape' });
    expect(tile.getAttribute('aria-pressed')).toBe('false');
  });

  it('leaves R and Escape to others: a dialog, a key taken first, a held R, a letter of another layout', () => {
    stubEvent();
    renderPage(PRESETS[2]);
    const tile = screen.getByRole('button', { name: '2×1 보물 남은 1/1개' });
    const live = () => screen.getByRole('status').textContent;
    fireEvent.click(tile);
    fireEvent.keyDown(window, { key: 'r', repeat: true });
    fireEvent.keyDown(window, { key: 'p', code: 'KeyR' });
    const taken = new KeyboardEvent('keydown', { key: 'r', bubbles: true, cancelable: true });
    taken.preventDefault();
    window.dispatchEvent(taken);
    const dialog = document.createElement('dialog');
    const inside = document.createElement('button');
    dialog.append(inside);
    document.body.append(dialog);
    fireEvent.keyDown(inside, { key: 'r' });
    fireEvent.keyDown(inside, { key: 'Escape' });
    // An open dialog takes the keys also when the focus is on the page behind it (body).
    dialog.setAttribute('open', '');
    fireEvent.keyDown(document.body, { key: 'r' });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    // Two broken guards would turn it twice, back to 가로: neither word may be said.
    expect(live()).not.toMatch(/가로|세로/);
    expect(tile.getAttribute('aria-pressed')).toBe('true');
    dialog.remove();
    // The same words after a new choice are said again: the choice clears the note.
    fireEvent.keyDown(window, { key: 'r' });
    expect(live()).toContain('2×1 보물, 세로');
    fireEvent.click(tile);
    expect(live()).not.toContain('세로');
  });

  it('marks 「모양 모름」 cells as ?', () => {
    stubEvent();
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: /모양 모름/ }));
    fireEvent.click(cell('1줄 1칸, 50%'));
    expect(cell('1줄 1칸, 보물 (모양 모름)')).toBeTruthy();
    // A hit on the first cell: the 2×1 lies on cells 1 and 2.
    expect(cell('1줄 2칸, 100%, 가장 높은 칸')).toBeTruthy();
    expect(cell('1줄 3칸, 0%')).toBeTruthy();
    // The treasure found there goes over the ?, which it replaces.
    fireEvent.click(screen.getByRole('button', { name: /^가짜 탕후루 2×1/ }));
    fireEvent.click(cell('1줄 1칸, 보물 (모양 모름)'));
    expect(cell('1줄 1칸, 가짜 탕후루, 2칸, 1줄 1칸부터 가로')).toBeTruthy();
    expect(status()).toBe('남은 보물 0개, 남은 칸 1개');
  });

  it('marks every tied highest cell and names them in the live line', () => {
    stubEvent();
    renderPage();
    pickRound('2회차');
    expect(document.querySelectorAll('.tr-cell.is-best')).toHaveLength(3);
    expect(screen.getByRole('status').textContent).toBe(
      '남은 보물 1개, 남은 칸 3개. 가장 높은 칸 3곳: 1줄 1칸, 1줄 2칸, 1줄 3칸 (33%)',
    );
  });

  it("shows the treasures' pictures from the event, and the letter where one is missing", async () => {
    stubEvent('가짜 이벤트', [
      { width: 2, height: 1, boardUrl: '/images/board.webp', iconUrl: '/images/icon.webp' },
    ]);
    const { container } = renderPage();
    await waitFor(() =>
      expect(
        (
          container.querySelector('.tr-tile-face .tr-pic') as HTMLElement | null
        )?.style.getPropertyValue('--pic'),
      ).toBe('url("/images/icon.webp")'),
    );
    fireEvent.click(screen.getByRole('button', { name: /^가짜 탕후루 2×1/ }));
    fireEvent.click(cell('1줄 1칸, 50%'));
    expect(
      (container.querySelector('.tr-placed .tr-pic') as HTMLElement | null)?.style.getPropertyValue(
        '--pic',
      ),
    ).toBe('url("/images/board.webp")');
    // Round 2's 1×1 has neither a name nor a picture: 「1×1 보물」 over 「남은 1/1개」, the letter as
    // its picture.
    pickRound('2회차');
    const tile = screen.getByRole('button', { name: '1×1 보물 남은 1/1개' });
    expect(tile.querySelector('.tr-tile-name')?.textContent).toBe('1×1 보물');
    expect(tile.querySelector('.tr-tile-meta')?.textContent).toBe('남은 1/1개');
    expect(tile.querySelector('.tr-tile-face')?.textContent).toBe('A');
  });

  it('keeps the ID name and the letters when the event does not answer', async () => {
    const fetch = stubEvent('fail');
    renderPage();
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    expect(screen.getByRole('combobox', { name: '이벤트' }).textContent).toContain('이벤트 901');
    expect(document.querySelector('.tr-tile-face')?.textContent).toBe('A');
  });

  it('gives the too-many line, never a number, for a board past the limit', () => {
    stubEvent();
    renderPage({
      ...PRESETS[0],
      rows: 9,
      cols: 9,
      groups: [{ rounds: [1], orLater: true, items: [{ w: 1, h: 1, count: 40 }] }],
    });
    expect(screen.getByText('칸이나 보물이 너무 많아 계산할 수 없습니다.')).toBeTruthy();
    expect(document.querySelector('.tr-pct')).toBeNull();
  });

  it('says so when nothing fits on the board', () => {
    stubEvent();
    renderPage(PRESETS[1]);
    expect(screen.getByText('배치할 수 없습니다. 입력을 확인해 주세요.')).toBeTruthy();
  });

  it('counts tickets down per opened cell, down to 0', () => {
    stubEvent();
    renderPage();
    fireEvent.change(screen.getByRole('textbox', { name: '티켓' }), { target: { value: '1' } });
    fireEvent.click(cell(/^1줄 1칸/));
    expect(status()).toBe('남은 보물 1개, 남은 칸 2개, 남은 티켓 0장');
  });
});
