// Test support for the 미래시 tests: made-up rows of `GET /forecast`. Not part of the app.
import type { Forecast, ForecastItem, ForecastPickup, ForecastStudent } from '../api';

const CENTER = { x: 50, y: 50, scale: 1 };

export function student(
  id: number,
  name: string | null,
  changes: Partial<ForecastStudent> = {},
): ForecastStudent {
  return { id, name, runType: 'first', collectionUrl: null, imageUrl: null, ...changes };
}

export function item(changes: Partial<ForecastItem>): ForecastItem {
  return {
    group: 'upcoming',
    state: 'confirmed',
    kind: 'other',
    startsAt: null,
    endsAt: null,
    afterMaintenance: false,
    jpStartsAt: null,
    late: false,
    label: null,
    students: [],
    pickups: [],
    startsBy: null,
    timeAttacks: [],
    welfareStudents: [],
    ...changes,
  };
}

export function pickup(changes: Partial<ForecastPickup>): ForecastPickup {
  return {
    state: 'confirmed',
    startsAt: '2026-12-08T02:00:00Z',
    endsAt: '2026-12-22T02:00:00Z',
    afterMaintenance: true,
    jpStartsAt: null,
    late: false,
    students: [],
    ...changes,
  };
}

/**
 * One of each case of direction.md 5.14, as the server would group and order them on 2026-12-04:
 * an event with its pickup and a 제약해제결전 open now, a main story with no end; a late forecast,
 * a confirmed event after maintenance whose pickup ends early, a pickup of its own on the same day,
 * a forecast event across the year with its forecast pickup, a forecast pickup row; the two
 * fallback lines of the items with no Japan date (drills and students). The names are made up.
 */
export function sampleForecast(changes: Partial<Forecast> = {}): Forecast {
  return {
    lastImportAt: '2026-12-03T21:10:00Z',
    collectingSince: '2026-11-30',
    hiddenKinds: ['time_attack'],
    items: [
      item({
        group: 'ongoing',
        kind: 'event',
        startsAt: '2026-11-24T02:00:00Z',
        endsAt: '2026-12-08T02:00:00Z',
        event: {
          eventId: 9001,
          runType: 'rerun',
          name: '시험 이벤트 하나',
          bannerUrl: '/images/events/banner/9001.webp',
          enterUrl: '/images/events/enter/9001.webp',
        },
        pickups: [
          pickup({
            startsAt: '2026-11-24T02:00:00Z',
            endsAt: '2026-12-08T02:00:00Z',
            students: [
              student(91001, '시험학생가', {
                runType: 'rerun',
                collectionUrl: '/images/students/collection/91001.webp',
              }),
              student(91002, '시험학생나(아르바이트)', {
                runType: 'rerun',
                kind: 'limited',
                imageUrl: '/images/students/icon/91002.webp',
              }),
            ],
          }),
        ],
      }),
      item({
        group: 'ongoing',
        kind: 'multi_floor_raid',
        startsAt: '2026-12-01T02:00:00Z',
        endsAt: '2026-12-08T02:00:00Z',
        multiFloorRaid: {
          multiFloorRaidId: 5,
          bossName: '시험보스가',
          bossKey: 'floor',
          terrain: 'outdoor',
          armorTypes: ['light'],
          portraitFace: CENTER,
        },
      }),
      item({
        group: 'ongoing',
        kind: 'main_story',
        startsAt: '2026-11-24T02:00:00Z',
        mainStory: { part: 1, volume: 'Vol.5', chapter: 3 },
      }),
      item({
        group: 'upcoming',
        state: 'forecast',
        kind: 'total_assault',
        startsAt: '2026-12-01T02:00:00Z',
        endsAt: '2026-12-08T02:00:00Z',
        jpStartsAt: '2026-09-02T02:00:00Z',
        late: true,
        assault: {
          bossKey: 'test',
          bossName: '시험보스나',
          terrain: 'street',
          armorTypes: ['special', 'light'],
          portraitUrl: '/images/bosses/banner/test.png',
          lobbyBgUrl: '/images/bosses/lobby-bg/test/street.png',
          portraitFace: { x: 40, y: 30, scale: 1 },
        },
      }),
      item({
        group: 'upcoming',
        kind: 'event',
        startsAt: '2026-12-08T02:00:00Z',
        endsAt: '2026-12-22T02:00:00Z',
        afterMaintenance: true,
        event: {
          eventId: 9002,
          runType: 'first',
          name: '시험 이벤트 둘',
          bannerUrl: null,
          enterUrl: null,
        },
        pickups: [
          pickup({
            endsAt: '2026-12-15T02:00:00Z',
            students: [student(91003, '시험학생다', { kind: 'archive' }), student(91004, null)],
          }),
        ],
      }),
      item({
        group: 'upcoming',
        kind: 'pickup',
        startsAt: '2026-12-08T02:00:00Z',
        endsAt: '2026-12-22T02:00:00Z',
        afterMaintenance: true,
        students: [student(91005, '시험학생라', { runType: 'rerun' })],
      }),
      item({
        group: 'upcoming',
        kind: 'grand_assault',
        startsAt: '2026-12-10T02:00:00Z',
        endsAt: '2026-12-24T02:00:00Z',
        afterMaintenance: true,
        assault: {
          bossKey: 'test2',
          bossName: '시험보스다',
          terrain: 'street',
          armorTypes: ['light', 'heavy'],
          portraitFace: CENTER,
        },
      }),
      item({
        group: 'upcoming',
        state: 'forecast',
        kind: 'event',
        startsAt: '2026-12-18T02:00:00Z',
        endsAt: '2027-01-01T02:00:00Z',
        jpStartsAt: '2026-09-23T02:00:00Z',
        event: {
          eventId: 9003,
          runType: 'first',
          name: null,
          bannerUrl: null,
          enterUrl: '/images/events/enter/9003.webp',
        },
        pickups: [
          pickup({
            state: 'forecast',
            startsAt: '2026-12-18T02:00:00Z',
            endsAt: '2027-01-01T02:00:00Z',
            afterMaintenance: false,
            jpStartsAt: '2026-09-23T02:00:00Z',
            students: [student(91006, '시험학생마')],
          }),
        ],
      }),
      item({
        group: 'upcoming',
        state: 'forecast',
        kind: 'pickup',
        startsAt: '2027-01-05T02:00:00Z',
        endsAt: '2027-01-19T02:00:00Z',
        jpStartsAt: '2026-09-30T02:00:00Z',
        students: [student(91007, '시험학생바')],
      }),
      // The fallback lines of the items with no Japan date (plan 4.3): by 1월 21일.
      item({
        state: 'forecast',
        kind: 'time_attack',
        startsBy: '2027-01-20T15:00:00Z',
        timeAttacks: [
          {
            timeAttackId: 41,
            dungeonType: 'escort',
            terrain: 'indoor',
            armorTypes: ['special'],
            rules: [],
          },
          {
            timeAttackId: 42,
            dungeonType: 'shooting',
            terrain: 'outdoor',
            armorTypes: ['heavy'],
            rules: [],
          },
        ],
      }),
      item({
        state: 'forecast',
        kind: 'pickup',
        startsBy: '2027-01-20T15:00:00Z',
        students: [student(91008, '시험학생사'), student(91009, '시험학생아')],
      }),
    ],
    ...changes,
  };
}
