import { describe, expect, it } from 'vitest';
import {
  difficultyRows,
  groupRows,
  raidFilterQuery,
  raidRows,
  readRaidFilter,
  seasonTacticsHref,
  secondsText,
  spanText,
} from './raids';
import { boss, forecastItem, run, season } from './testing/raidFixtures';

const NOW = new Date('2026-12-18T03:00:00Z');

describe('raidRows', () => {
  const bosses = [boss('a')];

  it('marks a Korean run now, soon or past, and takes a Japan-only run from the 미래시', () => {
    const rows = raidRows(
      [
        season(1, {
          jp: run('80', '2026-08-01T02:00:00Z'),
          global: run('77', '2026-11-09T02:00:00Z'),
        }),
        season(3, { global: run('89', '2026-12-15T02:00:00Z') }),
        season(4, { global: run('90', '2027-01-05T02:00:00Z') }),
        season(5, { jp: run('82', '2026-10-01T02:00:00Z') }),
        // A boss GET /bosses does not return.
        season(8, { bossKey: 'zz', global: run('91', '2026-12-15T02:00:00Z') }),
      ],
      bosses,
      NOW,
      [forecastItem('forecast', '2027-01-09T02:00:00Z', { jpStart: '2026-10-01T02:00:00Z' })],
    );
    expect(rows.map((row) => [row.season.id, row.state, row.forecast, row.display])).toEqual([
      [1, 'past', false, '77'],
      [3, 'now', false, '89'],
      [4, 'soon', false, '90'],
      [5, 'soon', true, null],
    ]);
    expect(rows[3]?.startsAt).toBe(Date.parse('2027-01-09T02:00:00Z'));
  });

  it('shows a confirmed Korean entry the season list lacks as confirmed, not 예상', () => {
    const rows = raidRows(
      [
        season(1, { content: 'grand_assault', jp: run('37', '2026-09-16T02:00:00Z') }),
        season(2, { content: 'grand_assault', global: run('36', '2026-12-01T02:00:00Z') }),
      ],
      bosses,
      NOW,
      [
        forecastItem('confirmed', '2026-12-29T02:00:00Z', { kind: 'grand_assault', season: 37 }),
        // The entry on season 2's Korean run is that row, not a second one.
        forecastItem('confirmed', '2026-12-01T02:00:00Z', { kind: 'grand_assault', season: 36 }),
      ],
    );
    expect(rows.map((row) => [row.season.id, row.state, row.forecast, row.display])).toEqual([
      [1, 'soon', false, '37'],
      [2, 'past', false, '36'],
    ]);
  });

  it('keeps the first confirmed entry for a season, over a later one and a forecast', () => {
    const [row] = raidRows([season(1, { jp: run('82', '2026-10-01T02:00:00Z') })], bosses, NOW, [
      forecastItem('forecast', '2027-01-09T02:00:00Z', { jpStart: '2026-10-01T02:00:00Z' }),
      forecastItem('confirmed', '2027-01-05T02:00:00Z', { season: 90 }),
      forecastItem('confirmed', '2027-02-05T02:00:00Z', { season: 91 }),
    ]);
    expect([row?.forecast, row?.display, row?.startsAt]).toEqual([
      false,
      '90',
      Date.parse('2027-01-05T02:00:00Z'),
    ]);
  });

  it('leaves out a Japan-only season the 미래시 does not forecast (Korea skipped it)', () => {
    // The server forecasts only Japan rounds after the latest pair: Japan S94, before it, has none.
    const rows = raidRows(
      [
        season(1, { jp: run('94', '2026-06-01T02:00:00Z') }),
        season(2, {
          jp: run('96', '2026-07-01T02:00:00Z'),
          global: run('93', '2026-11-01T02:00:00Z'),
        }),
        season(3, { jp: run('97', '2026-08-01T02:00:00Z') }),
      ],
      bosses,
      NOW,
      [forecastItem('forecast', '2027-01-01T02:00:00Z', { jpStart: '2026-08-01T02:00:00Z' })],
    );
    expect(rows.map((row) => row.season.id)).toEqual([2, 3]);
  });

  it("keeps a forecast on another kind's borrowed lag, and a late one 예정 until its end", () => {
    // No 대결전 pair: the 미래시 borrows the event lag, so its item is used as it is.
    const rows = raidRows(
      [season(1, { content: 'grand_assault', jp: run('40', '2026-09-01T02:00:00Z') })],
      bosses,
      NOW,
      [
        forecastItem('forecast', '2026-12-15T02:00:00Z', {
          kind: 'grand_assault',
          jpStart: '2026-09-01T02:00:00Z',
        }),
      ],
    );
    // Its predicted start has passed and its end is ahead: still 예정 (88.1).
    expect(rows.map((row) => [row.season.id, row.state, row.forecast])).toEqual([
      [1, 'soon', true],
    ]);
  });

  it('puts a Korean run that ends right now in 지난 시즌', () => {
    const [row] = raidRows(
      [
        season(1, {
          global: { display: '1', startsAt: '2026-12-11T03:00:00Z', endsAt: NOW.toISOString() },
        }),
      ],
      bosses,
      NOW,
      [],
    );
    expect(row?.state).toBe('past');
  });

  it('groups 진행 중 and 예정 soonest first, 지난 시즌 newest first', () => {
    const rows = raidRows(
      [
        season(1, { global: run('1', '2026-01-01T02:00:00Z') }),
        season(2, { global: run('2', '2026-06-01T02:00:00Z') }),
        season(3, { global: run('4', '2027-02-01T02:00:00Z') }),
        season(4, { global: run('3', '2027-01-01T02:00:00Z') }),
      ],
      bosses,
      NOW,
      [],
    );
    const groups = groupRows(rows);
    expect(groups.now).toEqual([]);
    expect(groups.soon.map((row) => row.display)).toEqual(['3', '4']);
    expect(groups.past.map((row) => row.display)).toEqual(['2', '1']);
  });
});

describe('spanText', () => {
  it('writes Korean days, with the year off this year and on an end in another year', () => {
    const at = (text: string) => Date.parse(text);
    expect(spanText(at('2026-12-09T02:00:00Z'), at('2026-12-16T19:00:00Z'), NOW)).toBe(
      '12.09 ~ 12.17',
    );
    expect(spanText(at('2026-12-29T02:00:00Z'), at('2027-01-04T19:00:00Z'), NOW)).toBe(
      '12.29 ~ 2027.01.05',
    );
    expect(spanText(at('2027-01-12T02:00:00Z'), at('2027-01-18T10:00:00Z'), NOW)).toBe(
      '2027.01.12 ~ 01.18',
    );
    expect(spanText(at('2026-12-09T02:00:00Z'), null, NOW)).toBe('12.09 ~');
  });
});

describe('seasonTacticsHref', () => {
  it('sends boss, content and terrain, and a 총력전 its boss armors', () => {
    const [total, grand] = raidRows(
      [
        season(1, { terrain: 'indoor', global: run('1', '2026-01-01T02:00:00Z') }),
        season(2, {
          content: 'grand_assault',
          terrain: 'outdoor',
          armorTypes: [{ armorType: 'light', openDifficulty: 'torment' }],
          global: run('2', '2026-02-01T02:00:00Z'),
        }),
      ],
      [boss('a', { armorType: 'special', subArmorType: 'light' })],
      NOW,
      [],
    );
    expect(total && seasonTacticsHref(total)).toBe(
      '/tactics?boss=a&content=total_assault&terrain=indoor&armorType=special&armorType=light',
    );
    expect(grand && seasonTacticsHref(grand)).toBe(
      '/tactics?boss=a&content=grand_assault&terrain=outdoor',
    );
  });
});

describe('difficultyRows', () => {
  it('goes to the higher maximum, switches the attack type at 인세인, and marks Korea', () => {
    const rows = difficultyRows(
      boss('a', {
        maxDifficultyJp: 'lunatic',
        maxDifficultyGlobal: 'insane',
        battleSeconds: [180, 180, 180, 180, 180, 240, 270, 270],
      }),
    );
    expect(rows).toHaveLength(8);
    expect(rows.map((row) => row.attackType)).toEqual([
      ...Array(5).fill('normal'),
      ...Array(3).fill('pierce'),
    ]);
    expect(rows.map((row) => row.openInKorea)).toEqual([...Array(6).fill(true), false, false]);
    expect(rows[6]?.seconds).toBe(270);
  });

  it('has no row for a boss out nowhere, and no time without battleSeconds', () => {
    expect(difficultyRows(boss('a', { maxDifficultyJp: null, maxDifficultyGlobal: null }))).toEqual(
      [],
    );
    const rows = difficultyRows(boss('a', { maxDifficultyJp: 'hard', maxDifficultyGlobal: null }));
    expect(rows.map((row) => [row.seconds, row.openInKorea])).toEqual([
      [null, false],
      [null, false],
    ]);
  });
});

describe('secondsText', () => {
  it('writes minutes and seconds', () => {
    expect([180, 240, 270, 45].map(secondsText)).toEqual(['3분', '4분', '4분 30초', '45초']);
  });
});

describe('the filter in the address', () => {
  it('reads known values only and writes nothing for none', () => {
    expect(readRaidFilter('?content=grand_assault&boss=binah')).toEqual({
      content: 'grand_assault',
      boss: 'binah',
    });
    expect(readRaidFilter('?content=x')).toEqual({ content: null, boss: null });
    expect(raidFilterQuery({ content: null, boss: null })).toBe('');
    expect(raidFilterQuery({ content: 'total_assault', boss: 'a' })).toBe(
      '?content=total_assault&boss=a',
    );
  });
});
