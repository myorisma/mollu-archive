import { cleanup, fireEvent, render, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { RankingSeason } from '../../api';
import type { Curve } from '../../rankingCurve';
import { ScoreGraph } from './ScoreGraph';

// One graph of 보스 통계's 점수 분포 (direction.md 88.13, moved by 88.17), drawn alone on a made-up
// 총력전 season: 표로 보기, the zoom, the value line, the names on 전체 and the views there are.

afterEach(cleanup);

const ranking = (seasonId: number, changes: Partial<RankingSeason> = {}): RankingSeason => ({
  seasonId,
  content: 'total_assault',
  source: 'plana',
  runs: 284_374,
  teamRuns: 20_000,
  teamsCompleteToRank: 20_000,
  platinumRank: 20_000,
  cut: 39_366_880,
  difficulties: [
    band('torment', 1, 21_069, 37_210_000, 40_180_000),
    band('insane', 21_070, 284_374, 0, 30_000_000),
  ],
  importedAt: '2026-12-10T00:00:00Z',
  armorCuts: [],
  platinumTeamClears: [],
  top1000TeamClears: [],
  ...changes,
});

function band(
  difficulty: 'torment' | 'insane',
  rankFrom: number,
  rankTo: number,
  from: number,
  to: number,
) {
  return {
    armorType: null,
    difficulty,
    runs: rankTo - rankFrom + 1,
    teamClears: 0,
    rankFrom,
    rankTo,
    scoreFrom: from,
    scoreTo: to,
  };
}

const CURVE = [
  [1, 52_873_152],
  [20_000, 39_366_880],
  [21_069, 37_210_000],
  [21_070, 30_000_000],
  [284_374, 0],
];

/** Made-up score bars for 284,374 runs: 1위 in 5,287만, the cut's bar 3,936만. */
const BARS = {
  width: 10_000,
  bars: [
    [29_990_000, 263_305],
    [37_210_000, 500],
    [38_000_000, 800],
    [39_360_000, 15_000],
    [40_000_000, 3_000],
    [52_870_000, 1_769],
  ],
};

function draw(
  season: RankingSeason,
  scoreBars: typeof BARS | null = BARS,
  curve: readonly (readonly number[])[] = CURVE,
) {
  render(
    <ScoreGraph
      season={season}
      curve={curve as unknown as Curve}
      scoreBars={scoreBars as never}
      name="일본 시즌 93"
      helpLabel="일본 서버 순위"
      title={<h3>점수 분포</h3>}
    />,
  );
}

const card = () => document.querySelector('.stat-graph') as HTMLElement;

describe('ScoreGraph', () => {
  it('reads every band in 표로 보기, the cut marked by a line and not by colour alone', async () => {
    draw(ranking(11));
    fireEvent.click(within(card()).getByRole('button', { name: '표로 보기' }));

    const rows = [...card().querySelectorAll('.rank-table tbody tr')];
    expect(rows.map((row) => [...row.children].map((cell) => cell.textContent))).toEqual([
      ['TORMENT토먼트플래티넘 컷 20,000위1~21,069위', '1~21,069', '3,721만~4,018만'],
      ['INSANE인세인21,070~284,374위', '21,070~284,374', '0~3,000만'],
    ]);
    expect(rows.map((row) => row.className)).toEqual(['is-cut', '']);
    expect(within(card()).queryByRole('group', { name: '그래프 범위' })).toBeNull();
    fireEvent.click(within(card()).getByRole('button', { name: '그래프로 보기' }));
    expect(within(card()).getByRole('group', { name: '그래프 범위' })).toBeTruthy();
  });

  it('comes back to the whole view with as many 「−」 as 「+」, in both views', async () => {
    draw(ranking(11));
    const button = (name: string) => within(card()).getByRole('button', { name });
    const on = (name: string) => button(name).getAttribute('aria-disabled') === null;

    for (const view of ['플래티넘 구간', '전체']) {
      for (let n = 1; n <= 10; n++) {
        fireEvent.click(button(view));
        let zooms = 0;
        for (; zooms < n && on('확대'); zooms++) fireEvent.click(button('확대'));
        for (let step = 1; step <= zooms; step++) {
          expect(on('축소'), `${view} n=${n}, before 「−」 ${step}`).toBe(true);
          fireEvent.click(button('축소'));
        }
        expect(on('축소'), `${view} n=${n}, after ${zooms} 「−」`).toBe(false);
        expect(within(card()).queryByRole('button', { name: '처음으로' })).toBeNull();
      }
    }
  });

  it('reads a bar two difficulties share as the higher one, with its exact rank and score', async () => {
    // INSANE's top and TORMENT's lowest score fall in the same 1만 bar, 3,721만.
    const shared = ranking(11, {
      difficulties: [
        band('torment', 1, 21_069, 37_210_000, 40_180_000),
        band('insane', 21_070, 284_374, 0, 37_215_000),
      ],
    });
    const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get: () => 600,
    });
    try {
      draw(shared);
      const plot = within(card()).getByRole('group', { name: /점수 분포/ });
      // The first stop is INSANE's 2,999만 bar; the next is the shared one.
      fireEvent.keyDown(plot, { key: 'Home' });
      fireEvent.keyDown(plot, { key: 'ArrowRight' });
      expect(card().querySelector('.rank-read-box')?.textContent).toBe(
        '21,069위3,721만 점 · TORMENT',
      );
      expect(card().querySelector('p[aria-live]')?.textContent).toBe('3,721만 점은 21,069위예요.');
    } finally {
      if (width) Object.defineProperty(HTMLElement.prototype, 'clientWidth', width);
    }
  });

  it('halos a difficulty name on 전체 placed inside the fill, and not one over the line', async () => {
    // TORMENT runs flat just under 1위, with no room over it under the rank row: inside the fill.
    // INSANE slopes down low on the plot, with room over the line.
    const flatTop = [
      [1, 52_873_152],
      [20_000, 52_500_000],
      [21_069, 52_400_000],
      [21_070, 30_000_000],
      [284_374, 0],
    ];
    const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get: () => 2000,
    });
    try {
      draw(ranking(11), BARS, flatTop);
      fireEvent.click(within(card()).getByRole('button', { name: '전체' }));
      const name = (word: string) =>
        [...card().querySelectorAll('svg text')].find((text) => text.textContent === word);
      expect(name('TORMENT')?.getAttribute('class')).toBe('rank-label is-cut is-inside');
      expect(name('INSANE')?.getAttribute('class')).toBe('rank-label is-cut');
    } finally {
      if (width) Object.defineProperty(HTMLElement.prototype, 'clientWidth', width);
    }
  });

  it('keeps the keyboard focus on the switch when it changes the view', async () => {
    draw(ranking(11));
    const button = (name: string) => within(card()).getByRole('button', { name });
    for (const view of ['전체', '플래티넘 구간']) {
      button(view).focus();
      fireEvent.click(button(view));
      expect(document.activeElement, view).toBe(button(view));
    }
  });

  it('opens a season without score bars on 전체, with no switch', async () => {
    draw(ranking(11), null);
    const button = (name: string) => within(card()).getByRole('button', { name });
    expect(within(card()).getByRole('group', { name: /^일본 시즌 93 순위별 점수/ })).toBeTruthy();
    fireEvent.click(within(card()).getByRole('button', { name: '일본 서버 순위 도움말' }));
    expect(within(card()).getByRole('note').textContent).toContain('가로는 순위, 세로는 점수예요.');
    // Nothing to switch to.
    expect(within(card()).queryByRole('button', { name: '플래티넘 구간' })).toBeNull();
    fireEvent.click(button('표로 보기'));
    expect(card().querySelector('.rank-table')).not.toBeNull();
  });

  it('shows a season with score bars and no cut as the score curve alone, with no switch', async () => {
    draw(ranking(11, { cut: null, runs: 12_000 }));
    expect(within(card()).queryByRole('group', { name: '그래프 범위' })).toBeNull();
    expect(within(card()).getByRole('group', { name: '일본 시즌 93 점수 분포' })).toBeTruthy();
  });

  it('shows a season with neither a cut nor score bars as the rank curve alone, with no switch', async () => {
    draw(ranking(11, { cut: null, runs: 12_000 }), null);
    expect(within(card()).queryByRole('group', { name: '그래프 범위' })).toBeNull();
    expect(within(card()).getByRole('group', { name: /^일본 시즌 93 순위별 점수/ })).toBeTruthy();
  });
});
