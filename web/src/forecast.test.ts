import { describe, expect, it } from 'vitest';
import type { ForecastItem } from './api';
import {
  dateCell,
  dayLabel,
  eventName,
  groupForecast,
  kindOnly,
  pickupHeadLine,
  seoulYear,
  statusLine,
  studentName,
} from './forecast';
import { item, pickup, sampleForecast } from './testing/forecastFixtures';

/** A date cell as text: the first line, then the small ones, "|" between. */
function cellText(row: ForecastItem, year = 2026): string {
  const cell = dateCell(row, year);
  const text = (part: { before?: string; text: string; after?: string }) =>
    `${part.before ?? ''}${part.text}${part.after ?? ''}`;
  return [cell.main ? text(cell.main) : '(none)', ...cell.lines.map(text)].join('|');
}

describe('dayLabel', () => {
  it('writes the Korean day, the year only when it is not this year', () => {
    // 15:00 UTC is already the next day in Korea.
    expect(dayLabel('2026-12-07T15:00:00Z', 2026)).toBe('12월 8일');
    expect(dayLabel('2027-01-01T02:00:00Z', 2026)).toBe('2027년 1월 1일');
    expect(dayLabel('2025-12-31T02:00:00Z', 2026)).toBe('2025년 12월 31일');
  });

  it('adds the weekday when asked, and reads a date as a Korean day', () => {
    expect(dayLabel('2026-12-08T02:00:00Z', 2026, { weekday: true })).toBe('12월 8일 (화)');
    expect(dayLabel('2026-11-30', 2026)).toBe('11월 30일');
    expect(dayLabel('2026-11-30', 2027)).toBe('2026년 11월 30일');
  });

  it('knows the year in Korea', () => {
    expect(seoulYear(new Date('2026-12-31T15:30:00Z'))).toBe(2027);
  });
});

describe('dateCell', () => {
  it('in 진행 중: until the end, or from the start for an item with no end', () => {
    const [event, , story] = groupForecast(sampleForecast()).ongoing;
    expect(cellText(event)).toBe('12월 8일까지');
    expect(cellText(story)).toBe('11월 24일부터');
  });

  it('a confirmed start: the weekday, 점검 후, the end', () => {
    const row = item({
      startsAt: '2026-12-08T02:00:00Z',
      endsAt: '2026-12-22T02:00:00Z',
      afterMaintenance: true,
    });
    expect(cellText(row)).toBe('12월 8일 (화)|점검 후|~12월 22일');
  });

  it('a forecast: no weekday, no 점검 후, the Japan start; a late one says so first', () => {
    const late = groupForecast(sampleForecast()).upcoming[0];
    expect(cellText(late)).toBe('12월 1일|예상보다 늦어지고 있습니다|~12월 8일|일본 9월 2일');
    const across = item({
      state: 'forecast',
      startsAt: '2026-12-18T02:00:00Z',
      endsAt: '2027-01-01T02:00:00Z',
      afterMaintenance: true,
      jpStartsAt: '2026-09-23T02:00:00Z',
    });
    expect(cellText(across)).toBe('12월 18일|~2027년 1월 1일|일본 9월 23일');
  });

  it('a main story with no end has no end line', () => {
    expect(cellText(item({ startsAt: '2027-01-05T02:00:00Z' }))).toBe('2027년 1월 5일 (화)');
  });

  it('in 날짜 예상 전: the Japan start, "일본에만 공개", or nothing for the students', () => {
    const [recorded, never, students] = groupForecast(sampleForecast()).undated;
    expect(cellText(recorded)).toBe('일본 11월 12일');
    expect(cellText(never)).toBe('(none)|일본에만 공개');
    expect(dateCell(students, 2026)).toEqual({ main: null, lines: [] });
  });

  it('marks every date with its time for <time datetime>', () => {
    const cell = dateCell(groupForecast(sampleForecast()).upcoming[0], 2026);
    expect(cell.main?.time).toBe('2026-12-01T02:00:00Z');
    expect(cell.lines.map((part) => part.time ?? null)).toEqual([
      null,
      '2026-12-08T02:00:00Z',
      '2026-09-02T02:00:00Z',
    ]);
  });
});

describe('pickupHeadLine', () => {
  const event = item({
    kind: 'event',
    startsAt: '2026-12-08T02:00:00Z',
    endsAt: '2026-12-22T02:00:00Z',
  });

  it('says "이벤트와 같이 시작" when the days are the event\'s', () => {
    // Another hour of the same Korean day is the same day.
    expect(pickupHeadLine(event, pickup({ startsAt: '2026-12-08T03:00:00Z' }), 2026)).toBe(
      '이벤트와 같이 시작',
    );
  });

  it('says its own dates when they differ', () => {
    expect(pickupHeadLine(event, pickup({ endsAt: '2026-12-15T02:00:00Z' }), 2026)).toBe(
      '~12월 15일',
    );
    expect(pickupHeadLine(event, pickup({ startsAt: '2026-12-10T02:00:00Z' }), 2026)).toBe(
      '12월 10일부터',
    );
    expect(
      pickupHeadLine(
        event,
        pickup({ startsAt: '2026-12-10T02:00:00Z', endsAt: '2027-01-02T02:00:00Z' }),
        2026,
      ),
    ).toBe('12월 10일 ~ 2027년 1월 2일');
  });

  it('ends with " · 예상" when its state differs from the event\'s', () => {
    expect(pickupHeadLine(event, pickup({ state: 'forecast' }), 2026)).toBe(
      '이벤트와 같이 시작 · 예상',
    );
    expect(
      pickupHeadLine(event, pickup({ state: 'forecast', endsAt: '2026-12-15T02:00:00Z' }), 2026),
    ).toBe('~12월 15일 · 예상');
  });
});

describe('statusLine', () => {
  it('says when the last import was, and that the records are being collected', () => {
    expect(statusLine(sampleForecast(), 2026)).toBe(
      '마지막 갱신 12월 4일 06:10 · 일본 기록을 모으는 중(11월 30일부터)',
    );
    expect(statusLine(sampleForecast({ collectingSince: null }), 2026)).toBe(
      '마지막 갱신 12월 4일 06:10',
    );
  });

  it('is not drawn before any import applied the schedule', () => {
    expect(statusLine(sampleForecast({ lastImportAt: null }), 2026)).toBeNull();
  });
});

describe('groupForecast', () => {
  it('keeps the server order in each group and writes the hidden kinds', () => {
    const groups = groupForecast(sampleForecast({ hiddenKinds: ['time_attack', 'pickup'] }));
    expect(groups.ongoing.map((row) => row.kind)).toEqual([
      'event',
      'multi_floor_raid',
      'main_story',
    ]);
    expect(groups.upcoming.map((row) => row.kind)).toEqual([
      'total_assault',
      'event',
      'pickup',
      'grand_assault',
      'event',
      'pickup',
    ]);
    expect(groups.undated.map((row) => row.kind)).toEqual(['time_attack', 'time_attack', 'pickup']);
    expect(groups.pending).toEqual(['종합전술시험: 일정 확인 중', '픽업: 일정 확인 중']);
  });
});

describe('the name line', () => {
  it('names an event, its run, and one without a name by number', () => {
    const base = { eventId: 9001, bannerUrl: null, enterUrl: null };
    expect(eventName({ ...base, runType: 'first', name: '이름' })).toBe('이름');
    expect(eventName({ ...base, runType: 'rerun', name: '이름' })).toBe('이름 · 복각');
    expect(eventName({ ...base, runType: 'permanent', name: '이름' })).toBe('이름 · 상시 개방');
    expect(eventName({ ...base, runType: 'first', name: null })).toBe('이벤트 9001');
  });

  it('shows the kind tag alone for a confirmed item without its detail ID', () => {
    expect(
      kindOnly(
        item({
          kind: 'event',
          event: { eventId: null, runType: 'first', name: null, bannerUrl: null, enterUrl: null },
        }),
      ),
    ).toBe(true);
    const drill: NonNullable<ForecastItem['timeAttack']> = {
      timeAttackId: null,
      dungeonType: 'escort',
      terrain: 'indoor',
      armorTypes: ['light'],
    };
    expect(kindOnly(item({ kind: 'time_attack', timeAttack: drill }))).toBe(true);
    expect(kindOnly(item({ kind: 'time_attack', state: 'forecast', timeAttack: drill }))).toBe(
      false,
    );
    expect(
      kindOnly(
        item({
          kind: 'multi_floor_raid',
          multiFloorRaid: { bossName: null, terrain: 'outdoor', armorTypes: ['light'] },
        }),
      ),
    ).toBe(true);
    expect(kindOnly(item({ kind: 'main_story', mainStory: { volume: 1, chapter: 2 } }))).toBe(
      false,
    );
  });

  it('names a student the base data does not know by number', () => {
    expect(studentName({ id: 91004, name: null })).toBe('학생 91004');
    expect(studentName({ id: 91003, name: '시험학생다' })).toBe('시험학생다');
  });
});
