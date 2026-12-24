import { describe, expect, it } from 'vitest';
import type { RaidRow } from './raids';
import { newestFirst, raidRows, seasonDates, spanText } from './raids';
import { boss, forecastItem, run, season } from './testing/raidFixtures';

// Each season row's Japan and Korean dates (direction.md 88.6): the Korean run is 예정 when it is
// a confirmed run ahead (the state Tag), 예상 when it is the 미래시's forecast (the word after the
// date), neither once it has started.

const NOW = new Date('2026-12-18T03:00:00Z');
const bosses = [boss('a')];
const at = Date.parse;

// 예정 is a confirmed run ahead (the state Tag), 예상 a forecast (the word after the date).
const pick = (row: RaidRow) => [row.season.id, row.state, seasonDates(row).kr.kind];

describe('the Korean run: 예정, 예상 or neither', () => {
  it('marks a Korean run ahead 예정, from the season list or a confirmed schedule entry', () => {
    const rows = raidRows(
      [
        season(1, {
          jp: run('80', '2026-09-01T02:00:00Z'),
          global: run('77', '2027-01-05T02:00:00Z'),
        }),
        season(2, { jp: run('81', '2026-10-01T02:00:00Z') }),
      ],
      bosses,
      NOW,
      [forecastItem('confirmed', '2027-01-12T02:00:00Z', { season: 78 })],
    );
    expect(rows.map(pick)).toEqual([
      [1, 'soon', 'confirmed'],
      [2, 'soon', 'confirmed'],
    ]);
  });

  it('marks the 미래시 forecast 예상, also once its predicted start has passed', () => {
    const rows = raidRows(
      [
        season(1, { jp: run('81', '2026-10-01T02:00:00Z') }),
        season(2, { jp: run('82', '2026-09-01T02:00:00Z') }),
      ],
      bosses,
      NOW,
      [
        forecastItem('forecast', '2027-01-09T02:00:00Z', { jpStart: '2026-10-01T02:00:00Z' }),
        forecastItem('forecast', '2026-12-15T02:00:00Z', { jpStart: '2026-09-01T02:00:00Z' }),
      ],
    );
    expect(rows.map(pick)).toEqual([
      [1, 'soon', 'forecast'],
      [2, 'soon', 'forecast'],
    ]);
  });

  it('marks nothing on a run that is open or over', () => {
    const rows = raidRows(
      [
        season(1, { global: run('89', '2026-12-15T02:00:00Z') }),
        season(2, { global: run('77', '2026-11-09T02:00:00Z') }),
      ],
      bosses,
      NOW,
      [],
    );
    expect(rows.map(pick)).toEqual([
      [1, 'now', 'confirmed'],
      [2, 'past', 'confirmed'],
    ]);
  });

  it('gives no Korean date to a Japan-only season the 미래시 has nothing for', () => {
    expect(
      raidRows([season(1, { jp: run('81', '2026-10-01T02:00:00Z') })], bosses, NOW, []),
    ).toEqual([]);
  });
});

describe('seasonDates', () => {
  const rows = raidRows(
    [
      season(1, {
        jp: run('80', '2026-09-01T02:00:00Z'),
        global: run('77', '2026-12-30T02:00:00Z'),
      }),
      season(2, { global: run('76', '2026-11-09T02:00:00Z') }),
      season(3, { jp: run('81', '2026-10-01T02:00:00Z') }),
    ],
    bosses,
    NOW,
    [forecastItem('forecast', '2027-01-09T02:00:00Z', { jpStart: '2026-10-01T02:00:00Z' })],
  );

  it('gives the Japan run from the season list and the Korean run, confirmed or forecast', () => {
    expect(rows.map(seasonDates)).toEqual([
      {
        jp: { startsAt: at('2026-09-01T02:00:00Z'), endsAt: at('2026-09-07T02:00:00Z') },
        kr: {
          startsAt: at('2026-12-30T02:00:00Z'),
          endsAt: at('2027-01-05T02:00:00Z'),
          kind: 'confirmed',
        },
      },
      {
        jp: null,
        kr: {
          startsAt: at('2026-11-09T02:00:00Z'),
          endsAt: at('2026-11-15T02:00:00Z'),
          kind: 'confirmed',
        },
      },
      {
        jp: { startsAt: at('2026-10-01T02:00:00Z'), endsAt: at('2026-10-07T02:00:00Z') },
        kr: {
          startsAt: at('2027-01-09T02:00:00Z'),
          endsAt: at('2027-01-15T02:00:00Z'),
          kind: 'forecast',
        },
      },
    ]);
  });
});

describe('newestFirst', () => {
  it("orders the boss page's seasons by Korean start, newest first, a forecast's counting", () => {
    const rows = raidRows(
      [
        season(1, { global: run('77', '2026-11-09T02:00:00Z') }),
        season(2, { jp: run('81', '2026-10-01T02:00:00Z') }),
        season(3, { global: run('89', '2026-12-15T02:00:00Z') }),
        season(4, { global: run('90', '2027-01-05T02:00:00Z') }),
      ],
      bosses,
      NOW,
      [forecastItem('forecast', '2027-01-20T02:00:00Z', { jpStart: '2026-10-01T02:00:00Z' })],
    );
    expect(newestFirst(rows).map((row) => row.season.id)).toEqual([2, 4, 3, 1]);
  });
});

describe('spanText with the full year (the boss page, 88.6)', () => {
  it("writes the start's year always, the end's only when it crosses a year", () => {
    expect(spanText(at('2026-09-01T02:00:00Z'), at('2026-09-07T02:00:00Z'), NOW, true)).toBe(
      '2026.09.01 ~ 09.07',
    );
    expect(spanText(at('2026-12-30T02:00:00Z'), at('2027-01-05T02:00:00Z'), NOW, true)).toBe(
      '2026.12.30 ~ 2027.01.05',
    );
    expect(spanText(at('2026-12-15T02:00:00Z'), null, NOW, true)).toBe('2026.12.15 ~');
  });
});
