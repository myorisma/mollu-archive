import { describe, expect, it } from 'vitest';
import type { ForecastItem } from './api';
import {
  barLabel,
  byMonth,
  dateCell,
  dayLabel,
  eventName,
  groupForecast,
  homeEvents,
  isNewPickup,
  kindOnly,
  markLabel,
  pickupBand,
  pickupHeadLine,
  pickupOrder,
  placeInRows,
  placeMarks,
  raidCard,
  rimOf,
  shortName,
  splitEventName,
  statusLine,
  studentName,
  timeline,
} from './forecast';
import { item, pickup, sampleForecast, student } from './testing/forecastFixtures';

/** 2026-12-04 12:00 in Korea, the "now" of the sample. */
const NOW = new Date('2026-12-04T03:00:00Z');

/** A date cell as text: the first line ("~" between its parts), then the small ones, "|" between. */
function cellText(row: ForecastItem, now = NOW): string {
  const cell = dateCell(row, now);
  const text = (part: { before?: string; text: string; after?: string }) =>
    `${part.before ?? ''}${part.text}${part.after ?? ''}`;
  return [cell.main.map(text).join(' ~ ') || '(none)', ...cell.lines.map(text)].join('|');
}

describe('dayLabel', () => {
  it('writes the Korean day, the year only when it is not this year', () => {
    // 15:00 UTC is already the next day in Korea.
    expect(dayLabel('2026-12-07T15:00:00Z', 2026)).toBe('12월 8일');
    expect(dayLabel('2027-01-01T02:00:00Z', 2026)).toBe('2027년 1월 1일');
    expect(dayLabel('2025-12-31T02:00:00Z', 2026)).toBe('2025년 12월 31일');
  });

  it('reads a date as a Korean day', () => {
    expect(dayLabel('2026-11-30', 2026)).toBe('11월 30일');
    expect(dayLabel('2026-11-30', 2027)).toBe('2026년 11월 30일');
  });
});

describe('dateCell (43.1)', () => {
  it('in 진행 중: the period and the days left, or from the start for an item with no end', () => {
    const [event, , story] = groupForecast(sampleForecast()).ongoing;
    expect(cellText(event)).toBe('2026.11.24 ~ 12.08|4일 남음');
    expect(cellText(event, new Date('2026-12-07T16:00:00Z'))).toBe('2026.11.24 ~ 12.08|오늘까지');
    expect(cellText(story)).toBe('2026.11.24부터');
  });

  it('writes one day for a row that starts and ends on the same Korean day (102)', () => {
    const row = item({ startsAt: '2026-12-22T02:00:00Z', endsAt: '2026-12-22T14:00:00Z' });
    expect(dateCell(row, NOW).main.map((part) => part.text)).toEqual(['12.22']);
    expect(cellText({ ...row, group: 'ongoing' })).toBe('2026.12.22|18일 남음');
  });

  it('a confirmed start: the period, D-N in Korean days, 점검 후', () => {
    const row = item({
      startsAt: '2026-12-08T02:00:00Z',
      endsAt: '2026-12-22T02:00:00Z',
      afterMaintenance: true,
    });
    expect(cellText(row)).toBe('12.08 ~ 12.22|D-4|점검 후');
    // 15:00 UTC on 12-07 is already 12-08 in Korea.
    expect(cellText(row, new Date('2026-12-07T15:00:00Z'))).toBe('12.08 ~ 12.22|D-day|점검 후');
  });

  it('a forecast: no 점검 후, the Japan start; a late one says so instead of D-N', () => {
    const late = groupForecast(sampleForecast()).upcoming[0];
    expect(cellText(late)).toBe('12.01 ~ 12.08|예상보다 늦어지고 있습니다|일본 09.02');
    const across = item({
      state: 'forecast',
      startsAt: '2026-12-18T02:00:00Z',
      endsAt: '2027-01-01T02:00:00Z',
      afterMaintenance: true,
      jpStartsAt: '2026-09-23T02:00:00Z',
    });
    expect(cellText(across)).toBe('12.18 ~ 2027.01.01|D-14|일본 09.23');
  });

  it('a fallback line: "MM.DD까지" under its month head, or once passed the date over "예상이 지났음" (43.4)', () => {
    const line = item({ state: 'forecast', kind: 'pickup', startsBy: '2027-01-20T15:00:00Z' });
    expect(cellText(line)).toBe('01.21까지');
    expect(cellText({ ...line, late: true }, new Date('2027-01-22T03:00:00Z'))).toBe(
      '01.21|예상이 지났음',
    );
    expect(dateCell(line, NOW).main[0].time).toBe('2027-01-20T15:00:00Z');
  });

  it('marks every date with its time for <time datetime>', () => {
    const cell = dateCell(groupForecast(sampleForecast()).upcoming[0], NOW);
    expect(cell.main.map((part) => part.time)).toEqual([
      '2026-12-01T02:00:00Z',
      '2026-12-08T02:00:00Z',
    ]);
    expect(cell.lines.map((part) => part.time ?? null)).toEqual([null, '2026-09-02T02:00:00Z']);
  });
});

describe('byMonth (43.1)', () => {
  it('groups runs of rows by the Korean month of the start, a fallback line by its bound', () => {
    const months = byMonth(groupForecast(sampleForecast()).upcoming);
    expect(months.map((month) => [month.head, month.items.length])).toEqual([
      ['2026년 12월', 5],
      ['2027년 1월', 3],
    ]);
  });
});

describe('homeEvents', () => {
  it('leaves a permanent event out of the hero', () => {
    const running = (eventId: number, runType: 'first' | 'rerun' | 'permanent') =>
      item({
        kind: 'event',
        group: 'ongoing',
        event: { eventId, runType, name: `이벤트 ${eventId}` },
      });
    const shown = homeEvents([running(1, 'first'), running(2, 'permanent'), running(3, 'rerun')]);
    expect(shown.map((each) => each.event?.eventId)).toEqual([1, 3]);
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
    expect(pickupHeadLine(event, pickup({ startsAt: '2026-12-08T03:00:00Z' }), false)).toBe(
      '이벤트와 같이 시작',
    );
  });

  it('says its own dates when they differ', () => {
    expect(pickupHeadLine(event, pickup({ endsAt: '2026-12-15T02:00:00Z' }), false)).toBe('~12.15');
    expect(pickupHeadLine(event, pickup({ startsAt: '2026-12-10T02:00:00Z' }), false)).toBe(
      '12.10부터',
    );
    expect(
      pickupHeadLine(
        event,
        pickup({ startsAt: '2026-12-10T02:00:00Z', endsAt: '2027-01-02T02:00:00Z' }),
        false,
      ),
    ).toBe('12.10 ~ 2027.01.02');
    // Both days differ and the pickup starts in the next year: the start writes its year.
    const late = item({
      kind: 'event',
      startsAt: '2026-12-29T02:00:00Z',
      endsAt: '2027-01-12T02:00:00Z',
    });
    expect(
      pickupHeadLine(
        late,
        pickup({ startsAt: '2027-01-05T02:00:00Z', endsAt: '2027-01-19T02:00:00Z' }),
        false,
      ),
    ).toBe('2027.01.05 ~ 01.19');
    // An end in the next year says its year under a December head.
    expect(pickupHeadLine(event, pickup({ endsAt: '2027-01-05T02:00:00Z' }), false)).toBe(
      '~2027.01.05',
    );
    // A 진행 중 row has no month head: the year is written (102).
    expect(pickupHeadLine(event, pickup({ startsAt: '2026-12-10T02:00:00Z' }), true)).toBe(
      '2026.12.10부터',
    );
  });

  it('ends with " · 예상" when its state differs from the event\'s', () => {
    expect(pickupHeadLine(event, pickup({ state: 'forecast' }), false)).toBe(
      '이벤트와 같이 시작 · 예상',
    );
    expect(
      pickupHeadLine(event, pickup({ state: 'forecast', endsAt: '2026-12-15T02:00:00Z' }), false),
    ).toBe('~12.15 · 예상');
  });
});

describe('statusLine', () => {
  it('says when the last import was, and that the records are being collected', () => {
    expect(statusLine(sampleForecast())).toBe(
      '마지막 갱신 2026년 12월 4일 06:10 · 일본 기록을 모으는 중(2026년 11월 30일부터)',
    );
    expect(statusLine(sampleForecast({ collectingSince: null }))).toBe(
      '마지막 갱신 2026년 12월 4일 06:10',
    );
  });

  it('is not drawn before any import applied the schedule', () => {
    expect(statusLine(sampleForecast({ lastImportAt: null }))).toBeNull();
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
      'time_attack',
      'pickup',
    ]);
    expect(groups.pending).toEqual(['종합전술시험: 일정 확인 중', '픽업: 일정 확인 중']);
  });
});

describe('the name line', () => {
  // direction.md 77: the run is a tag beside the kind, no longer in the name.
  it('names an event without its run, and one without a name by number', () => {
    const base = { eventId: 9001, bannerUrl: null, enterUrl: null };
    expect(eventName({ ...base, runType: 'first', name: '이름' })).toBe('이름');
    expect(eventName({ ...base, runType: 'rerun', name: '이름' })).toBe('이름');
    expect(eventName({ ...base, runType: 'permanent', name: '이름' })).toBe('이름');
    expect(eventName({ ...base, runType: 'first', name: null })).toBe('이벤트 9001');
  });

  // direction.md 77: the subtitle is the last " ~…~" (or " ～…～") part at the very end.
  it('splits off the subtitle that closes the name, with either tilde', () => {
    expect(splitEventName('시험 이벤트 ~가짜의 부제~')).toEqual({
      main: '시험 이벤트',
      subtitle: '~가짜의 부제~',
    });
    expect(splitEventName('It’s our Test! ～가짜 부제!～')).toEqual({
      main: 'It’s our Test!',
      subtitle: '～가짜 부제!～',
    });
    // The last such part when there are two.
    expect(splitEventName('앞 ~하나~ ~둘~')).toEqual({ main: '앞 ~하나~', subtitle: '~둘~' });
  });

  // Names from the base data can put an ideographic space (U+3000) before the subtitle.
  it('takes an ideographic space before the subtitle as a space', () => {
    for (const subtitle of ['~가짜의 부제~', '～가짜의 부제～']) {
      expect(splitEventName(`TEST!\u3000${subtitle}`)).toEqual({ main: 'TEST!', subtitle });
    }
    expect(splitEventName('\u3000~부제만~')).toEqual({
      main: '\u3000~부제만~',
      subtitle: null,
    });
  });

  it('keeps one line when the marks differ, a tilde is inside, or nothing is left before it', () => {
    const one = (name: string) => ({ main: name, subtitle: null });
    expect(splitEventName('시험 이벤트 ~부제～')).toEqual(one('시험 이벤트 ~부제～'));
    expect(splitEventName('시험 ~ 이벤트')).toEqual(one('시험 ~ 이벤트'));
    expect(splitEventName('시험~부제~')).toEqual(one('시험~부제~'));
    expect(splitEventName('~부제만~')).toEqual(one('~부제만~'));
    expect(splitEventName('2부 Vol.2 시험 편 1장 후반')).toEqual(one('2부 Vol.2 시험 편 1장 후반'));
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
      rules: [],
    };
    expect(kindOnly(item({ kind: 'time_attack', timeAttack: drill }))).toBe(true);
    expect(kindOnly(item({ kind: 'time_attack', state: 'forecast', timeAttack: drill }))).toBe(
      false,
    );
    expect(
      kindOnly(
        item({
          kind: 'multi_floor_raid',
          multiFloorRaid: {
            bossName: null,
            terrain: 'outdoor',
            armorTypes: ['light'],
            portraitFace: { x: 50, y: 50, scale: 1 },
          },
        }),
      ),
    ).toBe(true);
    expect(
      kindOnly(item({ kind: 'main_story', mainStory: { part: 1, volume: 'Vol.1', chapter: 2 } })),
    ).toBe(false);
  });

  it('names a 리콜렉트·앙코르 run by its mode, the kind alone without one (plan 4.8)', () => {
    const run = item({
      kind: 'recollect',
      recollect: { mode: 'encore' },
      students: [student(1, '가')],
    });
    expect(kindOnly(run)).toBe(false);
    expect(shortName(run)).toBe('앙코르 모집');
    expect(kindOnly(item({ kind: 'recollect' }))).toBe(true);
    expect(shortName(item({ kind: 'recollect' }))).toBe('리콜렉트·앙코르');
  });

  it('names a student the base data does not know by number', () => {
    expect(studentName({ id: 91004, name: null })).toBe('학생 91004');
    expect(studentName({ id: 91003, name: '시험학생다' })).toBe('시험학생다');
  });
});

describe('timeline: a permanent event with no end (43.6, user 2027-01-02)', () => {
  const event = (eventId: number, startsAt: string, changes: Partial<ForecastItem> = {}) =>
    item({
      kind: 'event',
      startsAt,
      event: {
        eventId,
        runType: 'permanent',
        name: `시험 상시 ${eventId}`,
        bannerUrl: null,
        enterUrl: null,
      },
      ...changes,
    });
  const bars = (items: ForecastItem[]) => timeline(items, NOW).lanes[0];

  it('runs to the span end when nothing follows in its sub-row', () => {
    // The span is 11-30 ~ 01-24; 12-08 is day 8.
    const {
      bars: [open],
      rows,
    } = bars([event(1, '2026-12-08T02:00:00Z')]);
    expect(open.open).toBe(true);
    expect(open.from).toBeCloseTo(8 / 56);
    expect(open.to).toBe(1);
    expect(rows).toBe(1);
  });

  it('counts 14 days for the sub-rows and stops at the next bar of its row', () => {
    const inside = item({
      kind: 'event',
      startsAt: '2026-12-15T02:00:00Z',
      endsAt: '2026-12-29T02:00:00Z',
    });
    const after = item({
      kind: 'event',
      startsAt: '2026-12-22T02:00:00Z',
      endsAt: '2027-01-05T02:00:00Z',
    });
    const { bars: drawn, rows } = bars([event(1, '2026-12-08T02:00:00Z'), inside, after]);
    // 12-15 is within the 14 days: a second row. 12-22 is the 14th day: it shares the first row.
    expect(rows).toBe(2);
    const open = drawn.find((bar) => bar.open);
    expect(open?.row).toBe(0);
    expect(open?.to).toBeCloseTo(22 / 56);
    expect(drawn.find((bar) => bar.item === after)?.row).toBe(0);
    expect(drawn.find((bar) => bar.item === inside)?.row).toBe(1);
  });

  it('shows one opened before the span only while that was fewer than 14 days before', () => {
    const {
      bars: [early],
    } = bars([event(1, '2026-11-20T02:00:00Z')]);
    expect([early.from, early.to, early.before]).toEqual([0, 1, true]);
    expect(bars([event(2, '2026-11-16T02:00:00Z')]).bars).toEqual([]);
  });

  it('keeps an event with an end an ordinary bar', () => {
    const {
      bars: [ended],
    } = bars([event(1, '2026-12-08T02:00:00Z', { endsAt: '2026-12-22T02:00:00Z' })]);
    expect(ended.open).toBeUndefined();
    expect(ended.to).toBeCloseTo(22 / 56);
  });

  it('is read as 상시 개방 from its day, and 예상 for a forecast', () => {
    expect(barLabel(event(1, '2026-12-29T02:00:00Z'))).toBe(
      '이벤트 상시 개방, 2026년 12월 29일부터',
    );
    expect(barLabel(event(1, '2027-02-02T02:00:00Z', { state: 'forecast' }))).toBe(
      '이벤트 상시 개방, 2027년 2월 2일부터 예상',
    );
  });
});

describe('timeline (43.5 item 5)', () => {
  it('is 8 weeks from this Monday in Korea: each Monday, the month at its first week, the span', () => {
    // 2026-12-04 is a Friday; its Monday is 11-30.
    const { weeks, span } = timeline([], NOW);
    expect(weeks.map((week) => week.month)).toEqual([
      '11월',
      '12월',
      null,
      null,
      null,
      '2027년',
      null,
      null,
    ]);
    expect(weeks.map((week) => week.monday)).toEqual([
      '11.30',
      '12.07',
      '12.14',
      '12.21',
      '12.28',
      '01.04',
      '01.11',
      '01.18',
    ]);
    expect(span).toBe('2026.11.30 ~ 2027.01.24');
  });

  it('lays the bars in six lanes, clipped to the weeks; a fallback line has none', () => {
    const { lanes } = timeline(sampleForecast().items, NOW);
    expect(lanes.map((lane) => [lane.label, lane.bars.map((bar) => bar.item.kind)])).toEqual([
      ['이벤트', ['event', 'event', 'event']],
      ['모집', []],
      // The sample's main story came out on 11-24, before the span: no mark (2026-12-22).
      ['메인 스토리', []],
      ['총력전·대결전', ['total_assault', 'grand_assault']],
      ['종합전술시험', []],
      ['제약해제결전', ['multi_floor_raid']],
    ]);
    // Open since 11-24, so it starts at the left edge; it ends 12-08, eight days in.
    const [open] = lanes[0].bars;
    expect(open.from).toBe(0);
    expect(open.to).toBeCloseTo(8 / 56);
    expect(open.before).toBe(true);
    expect(open.after).toBe(false);
    expect(lanes.flatMap((lane) => lane.bars).some((bar) => bar.item.startsBy)).toBe(false);
  });

  it("keeps the user's lane order and no 기타 lane: a 종합전술시험 in its own (2026-12-23)", () => {
    const { lanes } = timeline(
      [
        item({
          kind: 'time_attack',
          startsAt: '2026-12-15T02:00:00Z',
          endsAt: '2026-12-22T02:00:00Z',
        }),
        item({
          kind: 'other',
          label: '시험 일정',
          startsAt: '2026-12-15T02:00:00Z',
          endsAt: '2026-12-22T02:00:00Z',
        }),
      ],
      NOW,
    );
    expect(lanes.map((lane) => lane.label)).toEqual([
      '이벤트',
      '모집',
      '메인 스토리',
      '총력전·대결전',
      '종합전술시험',
      '제약해제결전',
    ]);
    expect(lanes.map((lane) => lane.bars.map((bar) => bar.item.kind))).toEqual([
      [],
      [],
      [],
      [],
      ['time_attack'],
      [],
    ]);
  });

  it('draws no pickup bar: a pickup stays in the list only (2026-12-22)', () => {
    const forecast = sampleForecast();
    expect(forecast.items.some((each) => each.kind === 'pickup' && each.startsAt)).toBe(true);
    const { lanes } = timeline(forecast.items, NOW);
    expect(lanes.flatMap((lane) => lane.bars).some((bar) => bar.item.kind === 'pickup')).toBe(
      false,
    );
  });

  it('draws a 리콜렉트·앙코르 run as one bar in the 모집 lane under 이벤트 (user 2026-12-25 "「모집」 줄 추가")', () => {
    const run = item({
      kind: 'recollect',
      recollect: { mode: 'recollect' },
      startsAt: '2026-12-08T02:00:00Z',
      endsAt: '2026-12-15T01:59:00Z',
      students: [student(1, '가')],
    });
    const pickup = item({
      kind: 'pickup',
      startsAt: '2026-12-08T02:00:00Z',
      endsAt: '2026-12-15T01:59:00Z',
      students: [student(2, '나')],
    });
    const { lanes } = timeline([run, pickup], NOW);
    expect(lanes.map((lane) => lane.label)).toEqual([
      '이벤트',
      '모집',
      '메인 스토리',
      '총력전·대결전',
      '종합전술시험',
      '제약해제결전',
    ]);
    expect(lanes[1].bars.map((bar) => bar.item)).toEqual([run]);
    expect(lanes.flatMap((lane) => lane.bars)).toHaveLength(1);
    expect(timeline([pickup], NOW).lanes[1].bars).toEqual([]);
  });

  it('stacks a 총력전 and a 대결전 that run at once in two sub-rows of their one lane', () => {
    const { lanes } = timeline(
      [
        item({
          kind: 'total_assault',
          startsAt: '2026-12-08T02:00:00Z',
          endsAt: '2026-12-15T02:00:00Z',
        }),
        item({
          kind: 'grand_assault',
          startsAt: '2026-12-10T02:00:00Z',
          endsAt: '2026-12-17T02:00:00Z',
        }),
        // After both ended: back in the first sub-row.
        item({
          kind: 'grand_assault',
          startsAt: '2026-12-22T02:00:00Z',
          endsAt: '2026-12-29T02:00:00Z',
        }),
      ],
      NOW,
    );
    const raids = lanes.find((lane) => lane.label === '총력전·대결전');
    expect(raids?.rows).toBe(2);
    expect(raids?.bars.map((bar) => [bar.item.kind, bar.row])).toEqual([
      ['total_assault', 0],
      ['grand_assault', 1],
      ['grand_assault', 0],
    ]);
  });

  describe('a main story is a mark on its release day, not a bar (2026-12-22)', () => {
    const story = (startsAt: string) =>
      item({
        kind: 'main_story',
        startsAt,
        mainStory: { part: 2, volume: 'Vol.1', chapter: 4 },
      });
    // The 메인 스토리 lane has no bars (2026-12-23); placeMarks still keeps a name off any bar.
    const beside = (bars: [number, number][]) =>
      placeMarks(
        placeInRows(
          bars.map(([from, to]) => ({
            item: item({ kind: 'other', label: '시험 일정' }),
            from,
            to,
          })),
        ),
        [{ item: story('2026-12-15T02:00:00Z'), at: 15 / 56, span: 0.1 }],
      );
    // [span]: the mark's measured width (tick and name) as a share of the 8 weeks.
    const other = (items: ForecastItem[], span = 0.1) =>
      timeline(items, NOW, () => span).lanes.find((lane) => lane.label === '메인 스토리');

    it('marks the day in the 메인 스토리 lane, the name to its right', () => {
      const lane = other([story('2026-12-15T02:00:00Z')]);
      expect(lane?.bars).toEqual([]);
      expect(lane?.marks).toHaveLength(1);
      // 12-15 is 15 days after 11-30.
      expect(lane?.marks[0].at).toBeCloseTo(15 / 56);
      expect(lane?.marks[0]).toMatchObject({ flip: false, row: 0 });
      expect(lane?.marks[0].room).toBeCloseTo(41 / 56);
    });

    it('puts the name left of the mark where the right side lacks room', () => {
      // 1-20 is 51 days in: 5/56 of room on the right, under the 0.2 the name needs.
      const [mark] = other([story('2027-01-20T02:00:00Z')], 0.2)?.marks ?? [];
      expect(mark).toMatchObject({ flip: true, row: 0 });
      expect(mark.room).toBeCloseTo(51 / 56);
    });

    it('flips beside a bar that would cover the name, before taking a new sub-row', () => {
      const lane = beside([[16 / 56, 30 / 56]]);
      expect(lane.rows).toBe(1);
      expect(lane.marks[0]).toMatchObject({ flip: true, row: 0 });
    });

    it('takes a sub-row of its own when neither side is free', () => {
      const lane = beside([
        [10 / 56, 14 / 56],
        [16 / 56, 30 / 56],
      ]);
      expect(lane.rows).toBe(2);
      expect(lane.marks[0]).toMatchObject({ flip: false, row: 1 });
    });

    it('takes the wider side when the name fits neither (it is cut with "…" there)', () => {
      const [mark] = other([story('2027-01-20T02:00:00Z')], 1.2)?.marks ?? [];
      expect(mark).toMatchObject({ flip: true });
      expect(mark.room).toBeCloseTo(51 / 56);
    });

    it('leaves out one released before the span, or after it', () => {
      expect(other([story('2026-11-24T02:00:00Z'), story('2027-01-25T02:00:00Z')])?.marks).toEqual(
        [],
      );
    });

    it('is read as the whole name, the day in 년, 월 and 일, and 공개', () => {
      expect(markLabel(story('2027-01-08T02:00:00Z'))).toBe('2부 Vol.1 4장, 2027년 1월 8일 공개');
    });

    // direction.md 77: the bar shows no run word, so the read-aloud text keeps it.
    it("reads an event's run, which the bar no longer shows", () => {
      const event = (runType: 'first' | 'rerun' | 'permanent') =>
        item({
          kind: 'event',
          startsAt: '2026-12-08T02:00:00Z',
          endsAt: '2026-12-22T02:00:00Z',
          event: { eventId: 9001, runType, name: '시험 이벤트', bannerUrl: null, enterUrl: null },
        });
      expect(markLabel(event('rerun'))).toBe('시험 이벤트 복각, 2026년 12월 8일 공개');
      expect(markLabel(event('permanent'))).toBe('시험 이벤트 상시 개방, 2026년 12월 8일 공개');
      expect(markLabel(event('first'))).toBe('시험 이벤트, 2026년 12월 8일 공개');
      expect(barLabel(event('rerun'))).toBe('이벤트 복각, 2026년 12월 8일 ~ 12월 22일');
      expect(barLabel(event('permanent'))).toBe('이벤트 상시 개방, 2026년 12월 8일 ~ 12월 22일');
      expect(barLabel(event('first'))).toBe('이벤트, 2026년 12월 8일 ~ 12월 22일');
    });

    it('is read as 공개 예상 when it is a forecast (direction.md 43.6)', () => {
      const forecast = { ...story('2027-01-08T02:00:00Z'), state: 'forecast' as const };
      expect(markLabel(forecast)).toBe('2부 Vol.1 4장, 2027년 1월 8일 공개 예상');
    });

    it('puts two marks of one day in one sub-row, one name each side of the day', () => {
      const lane = other([story('2026-12-15T02:00:00Z'), story('2026-12-15T05:00:00Z')]);
      expect(lane?.rows).toBe(1);
      expect(lane?.marks.map((mark) => [mark.row, mark.flip])).toEqual([
        [0, false],
        [0, true],
      ]);
    });

    it('takes a sub-row for a third mark of the same day', () => {
      const lane = other([
        story('2026-12-15T02:00:00Z'),
        story('2026-12-15T05:00:00Z'),
        story('2026-12-15T08:00:00Z'),
      ]);
      expect(lane?.rows).toBe(2);
      expect(lane?.marks.map((mark) => [mark.row, mark.flip])).toEqual([
        [0, false],
        [0, true],
        [1, false],
      ]);
    });
  });

  it('keeps a forecast whose start just passed in the list and the band, with no countdown', () => {
    // The update day: due at 11:00, now 11:01 with no Korean notice; a later round follows.
    const now = new Date('2026-12-22T02:01:00Z');
    const late = item({
      kind: 'event',
      state: 'forecast',
      late: true,
      startsAt: '2026-12-22T02:00:00Z',
      endsAt: '2027-01-05T02:00:00Z',
      event: { eventId: 900, name: '시험이벤트', runType: 'rerun' },
    });
    const following = item({
      kind: 'event',
      state: 'forecast',
      startsAt: '2027-01-05T02:00:00Z',
      endsAt: '2027-01-19T02:00:00Z',
      event: { eventId: 901, name: '다음이벤트', runType: 'first' },
    });
    const forecast = sampleForecast({ items: [late, following], hiddenKinds: [] });
    expect(groupForecast(forecast).upcoming).toEqual([late, following]);
    expect(cellText(late, now)).toBe('12.22 ~ 2027.01.05|예상보다 늦어지고 있습니다');
    const bars = timeline(forecast.items, now).lanes.flatMap((lane) => lane.bars);
    expect(bars.map((bar) => bar.item)).toEqual([late, following]);
  });
});

describe('placeInRows (43.3 sub-rows)', () => {
  const bar = (name: string, from: number, to: number) => ({
    item: { kind: name } as never,
    from,
    to,
  });
  const rowsOf = (bars: ReturnType<typeof bar>[]) =>
    placeInRows(bars).bars.map((placed) => placed.row);

  it('puts overlapping bars in two rows', () => {
    expect(placeInRows([bar('a', 0.1, 0.4), bar('b', 0.3, 0.6)])).toMatchObject({ rows: 2 });
    expect(rowsOf([bar('a', 0.1, 0.4), bar('b', 0.3, 0.6)])).toEqual([0, 1]);
  });

  it('shares a row when one starts the day another ends', () => {
    const result = placeInRows([bar('a', 0.1, 0.3), bar('b', 0.3, 0.5)]);
    expect(result.rows).toBe(1);
    expect(result.bars.map((placed) => placed.row)).toEqual([0, 0]);
  });

  it('takes the first free row, in the order given (start, then end)', () => {
    // a, b overlap; c starts after a ended: row 0 again; d overlaps b and c: a third row.
    expect(
      rowsOf([bar('a', 0, 0.2), bar('b', 0.1, 0.5), bar('c', 0.25, 0.4), bar('d', 0.3, 0.6)]),
    ).toEqual([0, 1, 0, 2]);
  });

  it('keeps the list order for bars with the same start and end', () => {
    const { lanes } = timeline(
      [
        item({
          kind: 'total_assault',
          startsAt: '2026-12-10T02:00:00Z',
          endsAt: '2026-12-17T02:00:00Z',
          assault: {
            bossKey: 'x',
            bossName: '먼저',
            terrain: 'street',
            armorTypes: [],
            portraitFace: { x: 50, y: 50, scale: 1 },
          },
        }),
        item({
          kind: 'total_assault',
          startsAt: '2026-12-10T02:00:00Z',
          endsAt: '2026-12-17T02:00:00Z',
          assault: {
            bossKey: 'y',
            bossName: '나중',
            terrain: 'street',
            armorTypes: [],
            portraitFace: { x: 50, y: 50, scale: 1 },
          },
        }),
      ],
      NOW,
    );
    const total = lanes.find((lane) => lane.key === 'raid');
    expect(total?.bars.map((each) => [each.item.assault?.bossName, each.row])).toEqual([
      ['먼저', 0],
      ['나중', 1],
    ]);
  });

  it('shares a row for two same-kind items where one starts the Seoul day the other ends', () => {
    const { lanes } = timeline(
      [
        item({
          kind: 'total_assault',
          startsAt: '2026-12-10T02:00:00Z',
          endsAt: '2026-12-17T02:00:00Z',
        }),
        // 2026-12-17 23:30 in Seoul is still the 17th, though 14:30Z of the same date.
        item({
          kind: 'total_assault',
          startsAt: '2026-12-17T14:30:00Z',
          endsAt: '2026-12-24T02:00:00Z',
        }),
      ],
      NOW,
    );
    const total = lanes.find((lane) => lane.key === 'raid');
    expect(total?.rows).toBe(1);
  });

  it('has one row with no bars, and timeline sorts by start then end', () => {
    expect(placeInRows([]).rows).toBe(1);
    const { lanes } = timeline(sampleForecast().items, NOW);
    for (const lane of lanes)
      for (const [index, each] of lane.bars.slice(1).entries()) {
        const before = lane.bars[index];
        expect(each.from > before.from || (each.from === before.from && each.to >= before.to)).toBe(
          true,
        );
        expect(each.row).toBeLessThan(lane.rows);
      }
    // The two overlapping events of the sample sit in two rows.
    expect(lanes[0].rows).toBeGreaterThan(1);
  });
});

// 43.5 item 6: the run, then the kind; 아카이브 alone; the run alone without a kind.
describe('pickupBand', () => {
  it.each([
    ['first', 'limited', '신규 한정'],
    ['rerun', 'welfare', '복각 배포'],
    ['first', 'regular', '신규 통상'],
    ['first', 'fes', '신규 페스'],
    ['rerun', 'archive', '아카이브'],
    ['first', null, '신규'],
    ['rerun', undefined, '복각'],
  ] as const)('%s %s → %s', (runType, kind, band) => {
    expect(pickupBand(student(1, '학생', { runType, kind }))).toBe(band);
  });

  it('gives a 리콜렉트·앙코르 candidate the kind alone, and none without a kind (plan 4.8)', () => {
    expect(pickupBand(student(1, '학생', { runType: 'rerun', kind: 'limited' }), true)).toBe(
      '한정',
    );
    expect(pickupBand(student(1, '학생', { runType: 'rerun', kind: 'archive' }), true)).toBe(
      '아카이브',
    );
    expect(pickupBand(student(1, '학생', { runType: 'rerun', kind: null }), true)).toBe('');
  });
});

// 101: the rim follows the student's 모집 유형; 배포 and unknown keep the default rim.
describe('rimOf', () => {
  it.each([
    ['regular', 'regular'],
    ['limited', 'limited'],
    ['fes', 'fes'],
    ['archive', 'archive'],
    ['welfare', null],
    [null, null],
    [undefined, null],
  ] as const)('%s → %s', (kind, rim) => {
    expect(rimOf(kind)).toBe(rim);
  });
});

// Design standard 55.4: 신규 students first in the zone, the others after them in their order.
describe('pickupOrder', () => {
  it('puts the 신규 students first and keeps the order within each part', () => {
    const students = [
      student(1, '복각가', { runType: 'rerun', kind: 'limited' }),
      student(2, '신규가', { runType: 'first', kind: 'limited' }),
      student(3, '아카이브가', { runType: 'first', kind: 'archive' }),
      student(4, '신규나'),
      student(5, '복각나', { runType: 'rerun' }),
    ];
    expect(pickupOrder(students).map((each) => each.id)).toEqual([2, 4, 1, 3, 5]);
    expect(students.map((each) => each.id)).toEqual([1, 2, 3, 4, 5]);
  });

  it('says which students are 신규, by the band', () => {
    expect(isNewPickup(student(1, '가', { runType: 'first', kind: 'welfare' }))).toBe(true);
    expect(isNewPickup(student(2, '나', { runType: 'rerun', kind: 'limited' }))).toBe(false);
    expect(isNewPickup(student(3, '다', { runType: 'first', kind: 'archive' }))).toBe(false);
  });
});

describe('raidCard (direction.md 52)', () => {
  const face = { x: 40, y: 30, scale: 1.25 };

  it('draws a 총력전 with its boss pictures, season and both types', () => {
    const card = raidCard(
      item({
        kind: 'total_assault',
        assault: {
          bossKey: 'crab',
          bossName: '가짜 게',
          terrain: 'street',
          armorTypes: ['special', 'light'],
          season: 88,
          portraitUrl: '/p.png',
          lobbyBgUrl: '/bg.png',
          portraitFace: face,
          attackType: 'pierce',
        },
      }),
    );
    expect(card).toEqual({
      tone: 'boss',
      name: '가짜 게',
      season: 88,
      armorTypes: ['special', 'light'],
      subArmor: true,
      attackType: 'pierce',
      attackHint: '인세인 이상',
      terrain: 'street',
      ground: 'street',
      boss: { name: '가짜 게', portraitUrl: '/p.png', lobbyBgUrl: '/bg.png', portraitFace: face },
      rules: [],
    });
  });

  it('draws a 제약해제결전 with its own pictures, and no chip without a season', () => {
    const card = raidCard(
      item({
        kind: 'multi_floor_raid',
        multiFloorRaid: {
          multiFloorRaidId: 3,
          bossName: '가짜 층보스',
          bossKey: 'floor',
          terrain: 'indoor',
          armorTypes: ['elastic'],
          season: null,
          portraitUrl: '/floor.png',
          lobbyBgUrl: '/mfr-bg.webp',
          portraitFace: face,
        },
      }),
    );
    expect(card?.season).toBeNull();
    expect(card?.boss).toEqual({
      name: '가짜 층보스',
      portraitUrl: '/floor.png',
      lobbyBgUrl: '/mfr-bg.webp',
      portraitFace: face,
    });
    // Only 세트의 분노's square art is placed as the drills' (52.3).
    expect(card?.squareArt).toBeUndefined();
  });

  it('places 세트의 분노 as the square art, by the face point the forecast sends', () => {
    const card = raidCard(
      item({
        kind: 'multi_floor_raid',
        multiFloorRaid: {
          multiFloorRaidId: 4,
          bossName: '세트의 분노',
          bossKey: 'set',
          terrain: 'outdoor',
          armorTypes: ['light'],
          season: 32,
          portraitUrl: '/set.png',
          lobbyBgUrl: '/mfr-bg.webp',
          portraitFace: { x: 52, y: 22, scale: 1 },
        },
      }),
    );
    expect(card?.squareArt).toEqual({ fx: 52, fy: 22, k: 1 });
    expect(card?.drillGround).toBeUndefined();
  });

  it('draws a drill with its enemy art at the centre, the drill ground and its rules', () => {
    const rules = [{ name: '가짜 규칙', iconUrl: '/rule.png' }];
    const card = raidCard(
      item({
        kind: 'time_attack',
        timeAttack: {
          timeAttackId: 55,
          dungeonType: 'shooting',
          terrain: 'outdoor',
          armorTypes: ['heavy'],
          season: 55,
          artUrl: '/enemy.png',
          groundUrl: '/ground.jpg',
          rules,
        },
      }),
    );
    expect(card).toMatchObject({
      tone: 'drill',
      name: '사격 시험',
      season: 55,
      ground: 'outdoor',
      boss: { name: '사격 시험', portraitUrl: '/enemy.png', lobbyBgUrl: null },
      rules,
    });
    expect(card?.boss?.portraitFace).toEqual({ x: 50, y: 50, scale: 1 });
    // 52.3: the square art by each type's face point and scale, on the shared drill ground.
    expect(card?.squareArt).toEqual({ fx: 59, fy: 30, k: 1 });
    expect(card?.drillGround).toBe('/ground.jpg');
  });

  it('places each drill enemy by its own face point, and draws the gradient without a ground', () => {
    const faces = (['shooting', 'escort', 'defense', 'destruction'] as const).map((dungeonType) =>
      raidCard(
        item({
          kind: 'time_attack',
          timeAttack: {
            timeAttackId: 55,
            dungeonType,
            terrain: 'outdoor',
            armorTypes: ['heavy'],
            season: 55,
            artUrl: '/enemy.png',
            groundUrl: null,
            rules: [],
          },
        }),
      ),
    );
    expect(faces.map((card) => card?.squareArt)).toEqual([
      { fx: 59, fy: 30, k: 1 },
      { fx: 50, fy: 36, k: 1 },
      { fx: 42, fy: 64, k: 1.2 },
      { fx: 52, fy: 39, k: 1.1 },
    ]);
    expect(faces.map((card) => card?.drillGround)).toEqual([null, null, null, null]);
  });

  it('draws a 전술 대회 on its map, the terrain alone, and the street ground without a key', () => {
    const arena = (mapKey: string | null, terrain: 'indoor' | null) =>
      raidCard(
        item({
          kind: 'tactical_challenge',
          tacticalChallenge: {
            season: 12,
            mapKey,
            terrain,
            mapUrl: '/map.png',
            endForecast: false,
          },
        }),
      );
    expect(arena('Indoor_02', 'indoor')).toEqual({
      tone: 'arena',
      name: '전술 대회',
      season: 12,
      armorTypes: [],
      terrain: 'indoor',
      ground: 'indoor',
      boss: null,
      background: '/map.png',
      rules: [],
    });
    expect(arena(null, null)).toMatchObject({ terrain: null, ground: 'street' });
  });

  // Design 81.2 "Map not known: the terrain only": three cases of the home card.
  it('draws an entered terrain on its ground with no map, keeps the 「?」 map without one, and a map key wins', () => {
    const arena = (mapKey: string | null, terrain: 'outdoor' | 'street' | null, mapUrl: string) =>
      raidCard(
        item({
          kind: 'tactical_challenge',
          tacticalChallenge: { season: 11, mapKey, terrain, mapUrl, endForecast: false },
        }),
        { home: true },
      );
    expect(arena(null, 'outdoor', '/obscured.png')).toMatchObject({
      terrain: 'outdoor',
      ground: 'outdoor',
      background: null,
    });
    expect(arena(null, null, '/obscured.png')).toMatchObject({
      terrain: null,
      ground: 'street',
      background: '/obscured.png',
    });
    expect(arena('Street_02', 'street', '/street_02.png')).toMatchObject({
      terrain: 'street',
      ground: 'street',
      background: '/street_02.png',
    });
  });

  // 81.2 is the home card only: the 미래시 card keeps its 「?」 map with a terrain and no map key.
  it('keeps the 「?」 map off the home with a terrain and no map key', () => {
    const card = raidCard(
      item({
        kind: 'tactical_challenge',
        tacticalChallenge: {
          season: 11,
          mapKey: null,
          terrain: 'outdoor',
          mapUrl: '/obscured.png',
          endForecast: false,
        },
      }),
    );
    expect(card).toMatchObject({
      terrain: 'outdoor',
      ground: 'outdoor',
      background: '/obscured.png',
    });
  });

  it('draws no card for the other kinds, a kind tag alone, or a drill fallback line', () => {
    expect(raidCard(item({ kind: 'event' }))).toBeNull();
    expect(raidCard(item({ kind: 'total_assault' }))).toBeNull();
    expect(
      raidCard(
        item({
          kind: 'time_attack',
          startsBy: '2026-12-20',
          timeAttacks: [
            {
              dungeonType: 'escort',
              terrain: 'street',
              armorTypes: [],
              rules: [],
            },
          ],
        }),
      ),
    ).toBeNull();
  });
});
