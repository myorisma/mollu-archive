import { describe, expect, it } from 'vitest';
import {
  asOfLabel,
  homePickups,
  homeSlots,
  homeTactical,
  homeTacticQuery,
  LATE_LINE,
  mainStoryLines,
  maintenanceLine,
  pickupRunLine,
  slotFromLabel,
  slotTbd,
  slotUntilLabel,
  timeLeft,
  untilLabel,
} from './forecast';
import { item, pickup, student } from './testing/forecastFixtures';

const assault = {
  bossKey: 'test',
  bossName: '시험보스',
  terrain: 'indoor' as const,
  armorTypes: ['light' as const, 'heavy' as const],
  portraitUrl: null,
  lobbyBgUrl: null,
  portraitFace: { x: 50, y: 50, scale: 1 },
};

describe('the home panels (direction.md 62, home plan 2)', () => {
  const now = new Date('2026-12-16T03:00:00Z');

  it('fills the four battle slots with the running item, else the next one, else none', () => {
    const total = item({ group: 'ongoing', kind: 'total_assault' });
    const grandNext = item({ group: 'upcoming', kind: 'grand_assault', state: 'forecast' });
    const grandLater = item({ group: 'upcoming', kind: 'grand_assault' });
    const drill = item({ group: 'ongoing', kind: 'time_attack' });
    const tactical = item({ group: 'ongoing', kind: 'tactical_challenge' });
    expect(homeSlots([tactical, drill, grandNext, grandLater, total])).toEqual([
      { kind: 'total_assault', item: total },
      { kind: 'grand_assault', item: grandNext },
      { kind: 'time_attack', item: drill },
      { kind: 'multi_floor_raid', item: null },
    ]);
  });

  it('takes the running 전술 대회 season only, never the next one (design 81.2)', () => {
    const running = item({ group: 'ongoing', kind: 'tactical_challenge' });
    const next = item({ group: 'upcoming', kind: 'tactical_challenge' });
    expect(homeTactical([next, running])).toBe(running);
    expect(homeTactical([next])).toBeNull();
  });

  it('splits the pickups into the running groups and the next one, each with its event', () => {
    const event = item({
      group: 'ongoing',
      kind: 'event',
      event: { eventId: 900, name: '시험이벤트', runType: 'first' },
      pickups: [
        {
          startsAt: '2026-12-08T02:00:00Z',
          endsAt: '2026-12-21T19:00:00Z',
          state: 'confirmed',
          afterMaintenance: false,
          late: false,
          students: [student(1, '가나')],
        },
        {
          startsAt: '2026-12-22T02:00:00Z',
          endsAt: '2026-12-28T19:00:00Z',
          state: 'forecast',
          afterMaintenance: false,
          late: false,
          students: [student(2, '다라')],
        },
      ],
    });
    const alone = item({
      group: 'ongoing',
      kind: 'pickup',
      startsAt: '2026-12-15T02:00:00Z',
      endsAt: '2026-12-17T02:00:00Z',
      students: [student(3, '마바')],
    });
    const { current, next } = homePickups([event, alone], now);
    // By end: the stand-alone pickup ends first (12-17, then 12-22 KST).
    expect(current.map((group) => [group.eventName, group.students[0].id])).toEqual([
      [null, 3],
      ['시험이벤트', 1],
    ]);
    expect(next.map((group) => [group.eventName, group.state])).toEqual([
      ['시험이벤트', 'forecast'],
    ]);
    expect(pickupRunLine(current[1], now)).toBe('2026.12.08 ~ 12.22 · 6일 남음');
    expect(pickupRunLine(current[0], now)).toBe('2026.12.15 ~ 12.17 · 1일 남음');
    expect(pickupRunLine(next[0], now)).toBe('2026.12.22부터 · D-6');
  });

  // The 미래시's kind order (an event's pickups before a stand-alone one, plan 5) is not the
  // home's (spec 4.1): 현재 픽업 goes by end, soonest first, then no end, newest start first.
  it('orders 현재 픽업 by end, whatever order the forecast gives', () => {
    const event = item({
      group: 'ongoing',
      kind: 'event',
      event: { eventId: 900, name: '시험이벤트', runType: 'first' },
      pickups: [
        pickup({
          startsAt: '2026-12-10T02:00:00Z',
          endsAt: '2026-12-31T02:00:00Z',
          students: [student(1, '가나')],
        }),
      ],
    });
    const alone = (id: number, startsAt: string, endsAt: string | null) =>
      item({ group: 'ongoing', kind: 'pickup', startsAt, endsAt, students: [student(id, '다라')] });
    const { current } = homePickups(
      [
        event,
        alone(2, '2026-12-01T02:00:00Z', null),
        alone(3, '2026-12-12T02:00:00Z', null),
        alone(4, '2026-12-14T02:00:00Z', '2026-12-24T02:00:00Z'),
      ],
      now,
    );
    expect(current.map((group) => group.students[0].id)).toEqual([4, 1, 3, 2]);
  });

  // Plan 4.8 and design's 리콜렉트 sheet: a run is its own pickup group, titled from its mode.
  it('makes a 리콜렉트 run its own pickup group, running or next', () => {
    const run = (group: 'ongoing' | 'upcoming', startsAt: string) =>
      item({
        group,
        kind: 'recollect',
        startsAt,
        endsAt: '2026-12-30T02:00:00Z',
        recollect: { mode: 'encore' },
        students: [student(7, '후보')],
      });
    const { current, next } = homePickups(
      [run('ongoing', '2026-12-15T02:00:00Z'), run('upcoming', '2026-12-20T02:00:00Z')],
      now,
    );
    expect(
      current.map((group) => [group.recollect, group.eventName, group.students[0].id]),
    ).toEqual([['encore', null, 7]]);
    expect(next.map((group) => [group.recollect, group.startsAt])).toEqual([
      ['encore', '2026-12-20T02:00:00Z'],
    ]);
  });

  it('keeps a late forecast pickup out of 현재 픽업: next, with the late line and no count', () => {
    // The server keeps a forecast whose predicted start has passed as upcoming and late.
    const late = item({
      group: 'upcoming',
      kind: 'pickup',
      state: 'forecast',
      late: true,
      startsAt: '2026-12-10T02:00:00Z',
      endsAt: '2026-12-24T02:00:00Z',
      students: [student(4, '사아')],
    });
    const { current, next } = homePickups([late], now);
    expect(current).toEqual([]);
    expect(next.map((group) => group.students[0].id)).toEqual([4]);
    expect(pickupRunLine(next[0], now)).toBe(LATE_LINE);
    // It stays next before a later forecast (plan 5: late forecasts come first).
    const dated = item({
      group: 'upcoming',
      kind: 'pickup',
      state: 'forecast',
      startsAt: '2026-12-22T02:00:00Z',
      students: [student(5, '자차')],
    });
    expect(homePickups([late, dated], now).next.map((group) => group.students[0].id)).toEqual([4]);
  });

  it('shows a confirmed upcoming pickup before a late forecast that never came', () => {
    // Korea announced another pickup; the predicted one stays late on the server for days.
    const late = item({
      group: 'upcoming',
      kind: 'pickup',
      state: 'forecast',
      late: true,
      startsAt: '2026-12-10T02:00:00Z',
      endsAt: '2026-12-24T02:00:00Z',
      students: [student(4, '사아')],
    });
    const confirmed = item({
      group: 'upcoming',
      kind: 'pickup',
      startsAt: '2026-12-18T02:00:00Z',
      endsAt: '2027-01-01T02:00:00Z',
      students: [student(5, '자차')],
    });
    const { next } = homePickups([late, confirmed], now);
    expect(next.map((group) => group.students[0].id)).toEqual([5]);
    expect(pickupRunLine(next[0], now)).toBe('2026.12.18부터 · D-2');
  });

  // The update day: the forecast rerun and its pickup were due at 11:00, maintenance ran until
  // 15:00, and no Korean notice was in yet. The next month's event must not take its place.
  it.each([
    ['a minute after the forecast start', '2026-12-22T02:01:00Z'],
    ['inside the maintenance', '2026-12-22T05:00:00Z'],
  ])('keeps a late forecast event pickup as 다음 모집 예정 %s', (_, at) => {
    const now = new Date(at);
    const rerun = item({
      group: 'upcoming',
      kind: 'event',
      state: 'forecast',
      late: true,
      startsAt: '2026-12-22T02:00:00Z',
      endsAt: '2027-01-05T02:00:00Z',
      event: { eventId: 900, name: '시험이벤트', runType: 'rerun' },
      pickups: [
        pickup({
          state: 'forecast',
          late: true,
          startsAt: '2026-12-22T02:00:00Z',
          endsAt: '2027-01-05T02:00:00Z',
          students: [student(6, '카타')],
        }),
      ],
    });
    const following = item({
      group: 'upcoming',
      kind: 'event',
      state: 'forecast',
      startsAt: '2027-01-05T02:00:00Z',
      endsAt: '2027-01-19T02:00:00Z',
      event: { eventId: 901, name: '다음이벤트', runType: 'first' },
      pickups: [
        pickup({
          state: 'forecast',
          startsAt: '2027-01-05T02:00:00Z',
          endsAt: '2027-01-19T02:00:00Z',
          students: [student(7, '파하')],
        }),
      ],
    });
    const { current, next } = homePickups([rerun, following], now);
    expect(current).toEqual([]);
    expect(next.map((group) => [group.eventName, group.eventRun, group.state, group.late])).toEqual(
      [['시험이벤트', 'rerun', 'forecast', true]],
    );
    // No countdown into the past: the late line, never "D-day" or a negative count.
    expect(pickupRunLine(next[0], now)).toBe(LATE_LINE);
  });

  it('keeps a late forecast as its 전투 콘텐츠 slot ahead of the later round', () => {
    // The server puts late forecasts first in upcoming (plan 5).
    const late = item({
      group: 'upcoming',
      kind: 'grand_assault',
      state: 'forecast',
      late: true,
      startsAt: '2026-12-22T02:00:00Z',
    });
    const later = item({
      group: 'upcoming',
      kind: 'grand_assault',
      startsAt: '2027-01-12T02:00:00Z',
    });
    expect(homeSlots([late, later])[1]).toEqual({ kind: 'grand_assault', item: late });
  });

  it('says what a slot with no card knows and what it misses (62.7 "An item with no card")', () => {
    const drill = (dungeonType: 'shooting' | 'defense') => ({
      dungeonType,
      terrain: 'indoor' as const,
      armorTypes: [],
      rules: [],
      timeAttackId: null,
    });
    // The 종합전술시험 fallback with no Korean date: its drills, joined as on the 미래시.
    expect(
      slotTbd(
        item({
          kind: 'time_attack',
          state: 'forecast',
          startsBy: '2026-12-30T02:00:00Z',
          timeAttacks: [drill('shooting'), drill('defense')],
        }),
      ),
    ).toEqual({ name: '사격 시험 · 방어 시험', missing: '종목 미정', noDate: true });
    // A confirmed 제약해제결전 with its boss name but no ID, dated: the name alone.
    expect(
      slotTbd(
        item({
          kind: 'multi_floor_raid',
          startsAt: '2026-12-22T02:00:00Z',
          multiFloorRaid: {
            multiFloorRaidId: null,
            bossName: '시험보스',
            terrain: 'indoor',
            armorTypes: [],
            portraitFace: { x: 50, y: 50, scale: 1 },
          },
        }),
      ),
    ).toMatchObject({ name: '시험보스', noDate: false });
    // A confirmed 종합전술시험 with its drill but no ID.
    expect(
      slotTbd(
        item({
          kind: 'time_attack',
          startsAt: '2026-12-22T02:00:00Z',
          timeAttack: drill('defense'),
        }),
      ).name,
    ).toBe('방어 시험');
    // No name: the missing part by kind, and the date note only with no Korean date.
    expect(slotTbd(item({ kind: 'total_assault', startsAt: '2026-12-22T02:00:00Z' }))).toEqual({
      name: null,
      missing: '보스 미정',
      noDate: false,
    });
    expect(slotTbd(item({ kind: 'grand_assault' }))).toEqual({
      name: null,
      missing: '보스 미정',
      noDate: true,
    });
    expect(slotTbd(item({ kind: 'tactical_challenge' })).missing).toBe('시즌 정보 미정');
  });

  it('counts the time left in hours on the last day, and writes a start with its day', () => {
    expect(timeLeft('2026-12-21T19:00:00Z', now)).toBe('6일 남음');
    // 12월 16일 17:00 in Korea, five hours after 12:00.
    expect(timeLeft('2026-12-16T08:00:00Z', now)).toBe('5시간 남음');
    expect(slotFromLabel('2026-12-28T15:00:00Z')).toBe('2026.12.29부터');
    expect(slotFromLabel('2027-01-12T02:00:00Z')).toBe('2027.01.12부터');
  });

  it('writes the latest main story per region, one line when both are the same chapter', () => {
    const kr = { part: 2, volume: 'Vol.4 시험 편', chapter: 3, startsAt: '2026-12-09T02:00:00Z' };
    const jp = {
      part: 2,
      volume: 'Vol.4 시험 편',
      chapter: 4,
      half: 'first' as const,
      chapterTitle: '가짜 제목',
      volumeOriginal: '仮の編',
      chapterTitleOriginal: '仮の題',
      startsAt: '2026-11-25T02:00:00Z',
    };
    expect(mainStoryLines({ kr, jp }, now)).toEqual([
      {
        region: '한국',
        name: '2부 Vol.4 시험 편 3장',
        title: null,
        original: null,
        date: '2026.12.09 업데이트',
        ago: '7일 전',
      },
      {
        region: '일본',
        name: '2부 Vol.4 시험 편 4장 전반',
        title: '가짜 제목',
        original: '仮の編 第4章「仮の題」',
        date: '2026.11.25 업데이트',
        ago: '21일 전',
      },
    ]);
    const same = { ...jp, chapter: 3, half: null };
    expect(mainStoryLines({ kr, jp: same }, now)).toEqual([
      {
        region: '한국 · 일본',
        name: '2부 Vol.4 시험 편 3장',
        title: null,
        original: null,
        date: '2026.12.09 업데이트',
        ago: '7일 전',
      },
    ]);
    // Another part or half is another chapter (spec 6.2 v1.219).
    expect(mainStoryLines({ kr, jp: { ...same, part: 1 } }, now)).toHaveLength(2);
    expect(mainStoryLines({ kr, jp: { ...same, half: 'second' } }, now)).toHaveLength(2);
    expect(mainStoryLines({ kr: null, jp }, now).map((line) => line.region)).toEqual(['일본']);
    expect(mainStoryLines({ kr: null, jp: null }, now)).toEqual([]);
  });

  it('writes the date and the ends in Korean time', () => {
    const now = new Date('2026-12-16T03:00:00Z');
    expect(asOfLabel(now)).toBe('2026.12.16 기준');
    expect(slotUntilLabel('2026-12-21T19:00:00Z')).toBe('2026.12.22 04:00까지');
    // Every date writes its year (102).
    expect(slotUntilLabel('2027-01-04T19:00:00Z')).toBe('2027.01.05 04:00까지');
    expect(untilLabel('2026-12-21T19:00:00Z')).toBe('2026.12.22까지');
    expect(untilLabel('2027-01-04T19:00:00Z')).toBe('2027.01.05까지');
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
      when: '2026.12.18 03:00 ~ 08:00',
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
      '2026.12.18 03:00 ~ 12.19 03:00',
    );
    // During it no start is shown, so an end on another day writes its year (102).
    expect(maintenanceLine([long], new Date('2026-12-18T00:00:00Z'))?.when).toBe(
      '2026.12.19 03:00까지',
    );
    expect(
      maintenanceLine([{ ...window, state: 'forecast' }], new Date('2026-12-17T00:00:00Z')),
    ).toBeNull();
  });
});
