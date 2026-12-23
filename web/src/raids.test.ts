import { describe, expect, it } from 'vitest';
import {
  difficultyRows,
  groupRows,
  lagsOf,
  raidFilterQuery,
  raidRows,
  readRaidFilter,
  seasonTacticsHref,
  secondsText,
  spanText,
} from './raids';
import { boss, run, season } from './testing/raidFixtures';

const DAY = 86_400_000;

const NOW = new Date('2026-12-18T03:00:00Z');

describe('raidRows', () => {
  // A pair of each content gives the lag: Korea 100 days after Japan for 총력전.
  const paired = season(1, {
    jp: run('80', '2026-08-01T02:00:00Z'),
    global: run('77', '2026-11-09T02:00:00Z'),
  });
  const bosses = [boss('a')];

  it('takes the lag of the latest Korean start per content', () => {
    const older = season(2, {
      jp: run('70', '2026-01-01T02:00:00Z'),
      global: run('67', '2026-03-01T02:00:00Z'),
    });
    expect(lagsOf([older, paired])).toEqual({ total_assault: 100 * DAY });
  });

  it('marks a Korean run now, soon or past, and forecasts a Japan-only run by the lag', () => {
    const rows = raidRows(
      [
        paired,
        season(3, { global: run('89', '2026-12-15T02:00:00Z') }),
        season(4, { global: run('90', '2027-01-05T02:00:00Z') }),
        season(5, { jp: run('82', '2026-10-01T02:00:00Z') }),
        // Its predicted Korean end (09-01 + 100 days + 6) has passed: not listed.
        season(6, { jp: run('81', '2026-09-01T02:00:00Z') }),
        // No lag for 대결전: a Japan-only one is not listed.
        season(7, { content: 'grand_assault', jp: run('40', '2026-11-01T02:00:00Z') }),
        // A boss GET /bosses does not return.
        season(8, { bossKey: 'zz', global: run('91', '2026-12-15T02:00:00Z') }),
      ],
      bosses,
      NOW,
    );
    expect(rows.map((row) => [row.season.id, row.state, row.forecast, row.display])).toEqual([
      [1, 'past', false, '77'],
      [3, 'now', false, '89'],
      [4, 'soon', false, '90'],
      [5, 'soon', true, null],
    ]);
    expect(rows[3]?.startsAt).toBe(Date.parse('2026-10-01T02:00:00Z') + 100 * DAY);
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
