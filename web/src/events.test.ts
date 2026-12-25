import { describe, expect, it } from 'vitest';
import type { EventItem, ForecastItem } from './api';
import {
  bonusLabel,
  bonusRows,
  bonusStudents,
  currencySource,
  currencyTitle,
  drawnCurrencies,
  eventCards,
  eventTitle,
  fullPeriodLabel,
  periodLabel,
} from './events';

// 이벤트 스토리's rules (direction.md 90.1–90.3, 90.5), on made-up events.

const NOW = new Date('2026-12-10T03:00:00Z');

function event(
  eventId: number,
  runs: EventItem['runs'],
  name = `가짜 이벤트 ${eventId}`,
): EventItem {
  return { eventId, name, runs };
}

const span = (startsAt: string, endsAt: string | null = null) => ({ startsAt, endsAt });

function forecastEvent(eventId: number, startsAt: string, jpStartsAt: string): ForecastItem {
  return {
    kind: 'event',
    state: 'forecast',
    group: 'upcoming',
    startsAt,
    endsAt: '2027-01-21T02:00:00Z',
    jpStartsAt,
    event: { eventId, runType: 'first', name: null },
    afterMaintenance: false,
    late: false,
    pickups: [],
    students: [],
    timeAttacks: [],
    welfareStudents: [],
  };
}

describe('eventCards (90.1)', () => {
  it('puts each run in its section by the Korean dates, one card per run', () => {
    const events = [
      event(1, [
        { runType: 'first', global: span('2026-12-03T02:00:00Z', '2026-12-17T02:00:00Z') },
      ]),
      // A past first run and a coming rerun: a card in each section.
      event(2, [
        { runType: 'first', global: span('2025-06-01T02:00:00Z', '2025-06-15T02:00:00Z') },
        { runType: 'rerun', global: span('2026-12-24T02:00:00Z', '2027-01-07T02:00:00Z') },
      ]),
      event(3, [
        { runType: 'first', global: span('2026-01-01T02:00:00Z', '2026-01-15T02:00:00Z') },
      ]),
      // Not yet in Korea: 예정 with its Japan dates.
      event(4, [{ runType: 'first', global: null, jp: span('2026-10-01T02:00:00Z') }]),
      // Neither period: left out.
      event(5, [{ runType: 'first', global: null, jp: null }]),
    ];
    const cards = eventCards(events, [], NOW);
    const ids = (list: typeof cards.now) =>
      list.map((card) => `${card.event.eventId}-${card.run.runType}`);
    expect(ids(cards.now)).toEqual(['1-first']);
    // Soonest first: the Korean start, else the Japan one.
    expect(ids(cards.soon)).toEqual(['4-first', '2-rerun']);
    // Newest first.
    expect(ids(cards.past)).toEqual(['3-first', '2-first']);
  });

  it("gives a Japan-only run the 미래시's predicted Korean period of the same Japan start", () => {
    const events = [
      event(4, [{ runType: 'first', global: null, jp: span('2026-10-01T02:00:00Z') }]),
    ];
    const forecast = [
      forecastEvent(4, '2027-01-01T02:00:00Z', '2026-09-01T02:00:00Z'),
      forecastEvent(4, '2027-01-07T02:00:00Z', '2026-10-01T02:00:00Z'),
    ];
    expect(eventCards(events, forecast, NOW).soon[0]?.predicted).toEqual({
      startsAt: '2027-01-07T02:00:00Z',
      endsAt: '2027-01-21T02:00:00Z',
    });
    expect(eventCards(events, [], NOW).soon[0]?.predicted).toBeNull();
  });

  it('keeps a run with no end running', () => {
    const events = [event(6, [{ runType: 'permanent', global: span('2025-01-01T02:00:00Z') }])];
    expect(eventCards(events, [], NOW).now).toHaveLength(1);
  });
});

describe('the words', () => {
  it('writes the periods of the list and the event page (90.1, 90.2)', () => {
    expect(periodLabel(span('2026-12-09T02:00:00Z', '2026-12-23T02:00:00Z'), 2026)).toBe(
      '12월 9일 ~ 12월 23일',
    );
    expect(periodLabel(span('2026-12-20T02:00:00Z', '2027-01-03T02:00:00Z'), 2026)).toBe(
      '12월 20일 ~ 2027년 1월 3일',
    );
    expect(periodLabel(span('2026-10-01T02:00:00Z'), 2026)).toBe('10월 1일부터');
    expect(fullPeriodLabel(span('2024-03-05T02:00:00Z', '2024-03-19T02:00:00Z'))).toBe(
      '2024년 3월 5일 ~ 3월 19일',
    );
  });

  it('writes the bonus as whole % or one decimal digit (90.3)', () => {
    expect(bonusLabel(2000)).toBe('+20%');
    expect(bonusLabel(1250)).toBe('+12.5%');
    expect(bonusLabel(1504)).toBe('+15%');
  });

  it('names a currency by its name, else "재화 n" (90.5), and an event without a name', () => {
    expect(currencyTitle({ name: '가짜 재화', order: 2 })).toBe('가짜 재화');
    expect(currencyTitle({ name: null, order: 2 })).toBe('재화 2');
    expect(eventTitle({ eventId: 7, name: null })).toBe('이벤트 7');
    expect(currencySource({ region: 'global' })).toBe('SchaleDB 자료, 한국 서버 기준');
    expect(currencySource({ region: 'jp' })).toBe('SchaleDB 자료, 일본 서버 목록 기준');
  });
});

describe('the bonus lists (90.3)', () => {
  it('sorts by bonus high to low, then by name, and names an unknown student by ID', () => {
    const students = bonusStudents(
      {
        students: [
          { studentId: 1, bonusBp: 1000 },
          { studentId: 2, bonusBp: 2000 },
          { studentId: 3, bonusBp: 1000 },
          { studentId: 9, bonusBp: 500 },
        ],
      },
      [
        { id: 1, name: '하나' },
        { id: 2, name: '두리' },
        { id: 3, name: '가람', imageUrl: '/face/3.webp' },
      ],
    );
    expect(students.map((each) => each.name)).toEqual(['두리', '가람', '하나', '학생 9']);
    expect(students[1]?.imageUrl).toBe('/face/3.webp');
  });

  it('draws only currencies with students, in item ID order', () => {
    const currency = (itemId: number, order: number, count: number) => ({
      itemId,
      order,
      name: null,
      region: 'jp' as const,
      list: 'first' as const,
      students: Array.from({ length: count }, (_, index) => ({ studentId: index, bonusBp: 100 })),
    });
    expect(
      drawnCurrencies([currency(30, 3, 1), currency(10, 1, 2), currency(20, 2, 0)]).map(
        (each) => each.itemId,
      ),
    ).toEqual([10, 30]);
  });
});

describe('owned first (90.3, from 2026-12-24)', () => {
  // Already in the page's order: bonus high to low, then by name.
  const list = bonusStudents(
    {
      students: [
        { studentId: 1, bonusBp: 2000 },
        { studentId: 2, bonusBp: 1500 },
        { studentId: 3, bonusBp: 1500 },
        { studentId: 4, bonusBp: 1000 },
      ],
    },
    [
      { id: 1, name: '가람' },
      { id: 2, name: '나래' },
      { id: 3, name: '다솜' },
      { id: 4, name: '라온' },
    ],
  );
  const view = (rows: ReturnType<typeof bonusRows>) =>
    rows.map((row) => `${row.breakBefore ? '| ' : ''}${row.name}${row.missing ? ' 미보유' : ''}`);

  it('puts the owned first, each run by bonus then name, with the break before the first not owned', () => {
    expect(
      view(
        bonusRows(
          list,
          new Map([
            [4, {}],
            [3, {}],
          ]),
        ),
      ),
    ).toEqual(['다솜', '라온', '| 가람 미보유', '나래 미보유']);
  });

  it('draws no break when every student is owned or none is', () => {
    expect(view(bonusRows(list, new Map([1, 2, 3, 4].map((id) => [id, {}]))))).toEqual([
      '가람',
      '나래',
      '다솜',
      '라온',
    ]);
    expect(view(bonusRows(list, new Map([[99, {}]])))).toEqual([
      '가람 미보유',
      '나래 미보유',
      '다솜 미보유',
      '라온 미보유',
    ]);
  });

  it('keeps everyone in colour, by bonus only, for a guest and for an empty 내 학생', () => {
    const plain = ['가람', '나래', '다솜', '라온'];
    expect(view(bonusRows(list, null))).toEqual(plain);
    expect(view(bonusRows(list, new Map()))).toEqual(plain);
  });
});
