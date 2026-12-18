import { describe, expect, it } from 'vitest';
import { asOfLabel, homeOngoing, homeTacticQuery, maintenanceLine, untilLabel } from './forecast';
import { item } from './testing/forecastFixtures';

const assault = {
  bossKey: 'test',
  bossName: '시험보스',
  terrain: 'indoor' as const,
  armorTypes: ['light' as const, 'heavy' as const],
  portraitUrl: null,
  lobbyBgUrl: null,
  portraitFace: { x: 50, y: 50, scale: 1 },
};

describe('the home 진행 중 (direction.md 50, home plan 2)', () => {
  it('keeps confirmed open items of the home kinds: the events, then the raids, then the pickups', () => {
    const event = item({ group: 'ongoing', kind: 'event' });
    const pickup = item({ group: 'ongoing', kind: 'pickup' });
    const grand = item({ group: 'ongoing', kind: 'grand_assault' });
    const total = item({ group: 'ongoing', kind: 'total_assault' });
    const story = item({ group: 'ongoing', kind: 'main_story' });
    const guessed = item({ group: 'ongoing', kind: 'total_assault', state: 'forecast' });
    const later = item({ group: 'upcoming', kind: 'time_attack' });
    expect(homeOngoing([pickup, grand, event, story, guessed, total, later])).toEqual({
      events: [event],
      rows: [total, grand, pickup],
    });
  });

  it('orders the rows as the user listed them: 총력전·대결전, 전술대항전, 종합전술시험, 제약해제결전, 픽업', () => {
    const kinds = [
      'pickup',
      'multi_floor_raid',
      'time_attack',
      'tactical_challenge',
      'grand_assault',
      'total_assault',
    ] as const;
    const rows = homeOngoing(kinds.map((kind) => item({ group: 'ongoing', kind }))).rows;
    expect(rows.map((row) => row.kind)).toEqual([
      'total_assault',
      'grand_assault',
      'tactical_challenge',
      'time_attack',
      'multi_floor_raid',
      'pickup',
    ]);
  });

  it('writes the date and the ends in Korean time', () => {
    const now = new Date('2026-12-16T03:00:00Z');
    expect(asOfLabel(now)).toBe('12월 16일 기준');
    expect(untilLabel('2026-12-21T19:00:00Z', now, true)).toBe('12월 22일 04:00까지');
    expect(untilLabel('2026-12-21T19:00:00Z', now, false)).toBe('12월 22일까지');
  });

  it('links a 총력전 with every type, a 대결전 without', () => {
    expect(homeTacticQuery(item({ kind: 'total_assault', assault }))).toBe(
      'boss=test&content=total_assault&terrain=indoor&armorType=light&armorType=heavy',
    );
    expect(homeTacticQuery(item({ kind: 'grand_assault', assault }))).toBe(
      'boss=test&content=grand_assault&terrain=indoor',
    );
    expect(homeTacticQuery(item({ kind: 'multi_floor_raid' }))).toBeNull();
  });
});

describe('the maintenance line (direction.md 50.2)', () => {
  // 12월 18일 03:00 ~ 08:00 in Korea.
  const window = item({
    kind: 'maintenance',
    startsAt: '2026-12-17T18:00:00Z',
    endsAt: '2026-12-17T23:00:00Z',
  });
  const at = (iso: string) => maintenanceLine([window], new Date(iso));

  it('shows from 3 Korean days before the start', () => {
    // 12월 14일 23:59 KST: 4 days before.
    expect(at('2026-12-14T14:59:00Z')).toBeNull();
    // 12월 15일 00:00 KST: 3 days before.
    expect(at('2026-12-14T15:00:00Z')).toMatchObject({
      head: '점검 D-3',
      when: '12월 18일 03:00 ~ 08:00',
      during: false,
    });
    expect(at('2026-12-17T17:59:00Z')?.head).toBe('점검 D-day');
  });

  it('says 점검 중 until the end, then nothing', () => {
    expect(at('2026-12-17T18:00:00Z')).toMatchObject({
      head: '점검 중',
      when: '08:00까지',
      during: true,
    });
    expect(at('2026-12-17T23:00:00Z')).toBeNull();
  });

  it('keeps the end day when it is not the start day, and skips a guess', () => {
    const long = item({
      kind: 'maintenance',
      startsAt: '2026-12-17T18:00:00Z',
      endsAt: '2026-12-18T18:00:00Z',
    });
    expect(maintenanceLine([long], new Date('2026-12-16T00:00:00Z'))?.when).toBe(
      '12월 18일 03:00 ~ 12월 19일 03:00',
    );
    expect(
      maintenanceLine([{ ...window, state: 'forecast' }], new Date('2026-12-17T00:00:00Z')),
    ).toBeNull();
  });
});
