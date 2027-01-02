import { describe, expect, it } from 'vitest';
import type { EventItem, ForecastItem } from './api';
import {
  bonusLabel,
  bonusRows,
  bonusStudents,
  chanceText,
  currencyTitle,
  drawnCurrencies,
  eventCards,
  eventTitle,
  fullPeriodLabel,
  pickupPanels,
  rewardAmount,
  stageEnemies,
  stageNumberName,
  stageStartRun,
  stageTab,
} from './events';
import { isNewPickup, pickupBand } from './forecast';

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
  const ids = (list: { event: EventItem }[]) => list.map((card) => card.event.eventId);
  const tags = (list: { tag: string | null }[]) => list.map((card) => card.tag);

  it('gives each event one card: 예정 first, then those that ran, by their latest Korean start', () => {
    const events = [
      // A first run open now: the newest that ran.
      event(1, [
        { runType: 'first', global: span('2026-12-03T02:00:00Z', '2026-12-17T02:00:00Z') },
      ]),
      // A past first run and a coming rerun: one card, by the first run (user, 2027-01-03).
      event(2, [
        { runType: 'first', global: span('2025-06-01T02:00:00Z', '2025-06-15T02:00:00Z') },
        { runType: 'rerun', global: span('2026-12-24T02:00:00Z', '2027-01-07T02:00:00Z') },
      ]),
      // A past first run and a rerun open now: one card, by the rerun.
      event(3, [
        { runType: 'first', global: span('2025-01-01T02:00:00Z', '2025-01-15T02:00:00Z') },
        { runType: 'rerun', global: span('2026-12-01T02:00:00Z', '2026-12-15T02:00:00Z') },
      ]),
      // Not yet in Korea: 예정.
      event(4, [{ runType: 'first', global: null, jp: span('2026-10-01T02:00:00Z') }]),
      // Two past runs: one card, by the later.
      event(5, [
        { runType: 'first', global: span('2024-01-01T02:00:00Z', '2024-01-15T02:00:00Z') },
        { runType: 'rerun', global: span('2025-03-01T02:00:00Z', '2025-03-15T02:00:00Z') },
      ]),
      // Neither period: left out.
      event(6, [{ runType: 'first', global: null, jp: null }]),
    ];
    const cards = eventCards(events, [], NOW);
    expect(ids(cards)).toEqual([4, 1, 3, 2, 5]);
    expect(tags(cards)).toEqual(['soon', null, null, null, null]);
  });

  it('puts 예정 and those that ran each newest first, by the run that placed the card', () => {
    const events = [
      // 예정 by the Korean start, else the predicted Korean start, else the Japan start.
      event(11, [{ runType: 'first', global: span('2027-02-01T02:00:00Z') }]),
      event(12, [{ runType: 'first', global: null, jp: span('2026-10-01T02:00:00Z') }]),
      event(13, [{ runType: 'first', global: null, jp: span('2026-11-01T02:00:00Z') }]),
      // Those that ran by the latest first run or rerun: the 2025-09 rerun beats event 15's 2025-06.
      event(14, [
        { runType: 'first', global: span('2024-01-01T02:00:00Z', '2024-01-15T02:00:00Z') },
        { runType: 'rerun', global: span('2025-09-01T02:00:00Z', '2025-09-15T02:00:00Z') },
      ]),
      event(15, [
        { runType: 'first', global: span('2025-06-01T02:00:00Z', '2025-06-15T02:00:00Z') },
      ]),
    ];
    // Event 12's predicted Korean start, 2027-03-01, is later than event 11's Korean one.
    const forecast = [forecastEvent(12, '2027-03-01T02:00:00Z', '2026-10-01T02:00:00Z')];
    const cards = eventCards(events, forecast, NOW);
    expect(ids(cards)).toEqual([12, 11, 13, 14, 15]);
    // Without the 미래시, event 12 sorts by its Japan start.
    expect(ids(eventCards(events, [], NOW))).toEqual([11, 13, 12, 14, 15]);
  });

  it('sorts a permanently open event with 상시 개방 by its last run, not the opening', () => {
    const events = [
      event(21, [
        { runType: 'first', global: span('2024-05-01T02:00:00Z', '2024-05-15T02:00:00Z') },
        { runType: 'permanent', global: span('2026-11-01T02:00:00Z') },
      ]),
      event(22, [
        { runType: 'first', global: span('2025-05-01T02:00:00Z', '2025-05-15T02:00:00Z') },
      ]),
    ];
    const cards = eventCards(events, [], NOW);
    expect(ids(cards)).toEqual([22, 21]);
    expect(tags(cards)).toEqual([null, 'permanent']);
  });

  it('tags 상시 개방 on a card open now whose permanent run is open', () => {
    const events = [
      event(41, [
        { runType: 'rerun', global: span('2026-12-01T02:00:00Z', '2026-12-15T02:00:00Z') },
        { runType: 'permanent', global: span('2026-11-01T02:00:00Z') },
      ]),
    ];
    const cards = eventCards(events, [], NOW);
    expect(ids(cards)).toEqual([41]);
    expect(tags(cards)).toEqual(['permanent']);
  });

  it('dates a permanent-only event by its opening: past among those that ran, ahead in 예정', () => {
    const events = [
      event(51, [{ runType: 'permanent', global: span('2025-01-01T02:00:00Z') }]),
      event(52, [{ runType: 'permanent', global: span('2027-01-01T02:00:00Z') }]),
      // A Korean start that does not parse is left out.
      event(53, [{ runType: 'permanent', global: span('not a date') }]),
    ];
    const cards = eventCards(events, [], NOW);
    expect(ids(cards)).toEqual([52, 51]);
    expect(tags(cards)).toEqual(['soon', 'permanent']);
  });

  it('gives no 예정 to an event whose rerun has run only in Japan after a past Korean run', () => {
    const events = [
      event(61, [
        { runType: 'first', global: span('2025-01-01T02:00:00Z', '2025-01-15T02:00:00Z') },
        { runType: 'rerun', global: null, jp: span('2026-11-01T02:00:00Z') },
      ]),
    ];
    const cards = eventCards(events, [], NOW);
    expect(ids(cards)).toEqual([61]);
    expect(tags(cards)).toEqual([null]);
  });

  // User, 2027-01-03: "이벤트 스토리 예정에는 복각으로 나오는 이벤트는 넣지말고 지난 이벤트에 최신 순으로 넣어".
  it('keeps 예정 for events never run in Korea; one that ran sorts by its last run, a rerun ahead or not', () => {
    const events = [
      // Never run in Korea: 예정.
      event(71, [{ runType: 'first', global: span('2027-01-20T02:00:00Z') }]),
      // Ran in 2024, a Korean rerun ahead: no 예정, sorted by 2024-03, not the rerun.
      event(72, [
        { runType: 'first', global: span('2024-03-01T02:00:00Z', '2024-03-15T02:00:00Z') },
        { runType: 'rerun', global: span('2027-02-01T02:00:00Z', '2027-02-15T02:00:00Z') },
      ]),
      // Ran twice, the last in 2025-08, a rerun seen only in Japan: no 예정, by 2025-08.
      event(73, [
        { runType: 'first', global: span('2023-05-01T02:00:00Z', '2023-05-15T02:00:00Z') },
        { runType: 'rerun', global: span('2025-08-01T02:00:00Z', '2025-08-15T02:00:00Z') },
        { runType: 'rerun', global: null, jp: span('2026-11-10T02:00:00Z') },
      ]),
      // A past run only: between the two above.
      event(74, [
        { runType: 'first', global: span('2025-01-01T02:00:00Z', '2025-01-15T02:00:00Z') },
      ]),
      // A rerun open now: no tag, the first after 예정.
      event(75, [
        { runType: 'first', global: span('2024-06-01T02:00:00Z', '2024-06-15T02:00:00Z') },
        { runType: 'rerun', global: span('2026-12-08T02:00:00Z', '2026-12-22T02:00:00Z') },
      ]),
      // A rerun ahead with no Korean run stored: nothing dates a past card, so 예정 (PR pick).
      event(76, [{ runType: 'rerun', global: span('2027-01-10T02:00:00Z') }]),
    ];
    const cards = eventCards(events, [], NOW);
    expect(ids(cards)).toEqual([71, 76, 75, 73, 74, 72]);
    expect(tags(cards)).toEqual(['soon', 'soon', null, null, null, null]);
  });

  it('tags 예정 only where nothing opened in Korea: a started permanent opening counts as a run', () => {
    const events = [
      // Opened for good in Korea, its first run seen only in Japan: 상시 개방, by the opening.
      event(31, [
        { runType: 'first', global: null, jp: span('2026-11-01T02:00:00Z') },
        { runType: 'permanent', global: span('2026-11-01T02:00:00Z') },
      ]),
      event(32, [{ runType: 'first', global: null, jp: span('2026-10-01T02:00:00Z') }]),
      event(33, [
        { runType: 'rerun', global: span('2026-12-01T02:00:00Z', '2026-12-15T02:00:00Z') },
      ]),
      // Opened for good in 2025-02, a Korean first run ahead: no 예정, by the opening.
      event(35, [
        { runType: 'first', global: span('2027-01-20T02:00:00Z') },
        { runType: 'permanent', global: span('2025-02-01T02:00:00Z') },
      ]),
      // A permanent opening that has ended: no tag.
      event(34, [
        { runType: 'first', global: span('2024-05-01T02:00:00Z', '2024-05-15T02:00:00Z') },
        { runType: 'permanent', global: span('2025-01-01T02:00:00Z', '2025-06-01T02:00:00Z') },
      ]),
    ];
    const cards = eventCards(events, [], NOW);
    expect(ids(cards)).toEqual([32, 33, 31, 35, 34]);
    expect(tags(cards)).toEqual(['soon', null, 'permanent', 'permanent', null]);
  });

  it('places a run with the reviewed end among those that ran (the 854 shape, the server fills the end)', () => {
    const events = [
      event(40, [
        {
          runType: 'first',
          global: span('2026-05-26T02:00:00Z', '2026-06-09T01:59:00Z'),
          jp: span('2026-01-20T02:00:00Z', '2026-01-29T01:59:00Z'),
        },
      ]),
    ];
    const cards = eventCards(events, [], NOW);
    expect(ids(cards)).toEqual([40]);
  });
});

describe('the words', () => {
  it('writes the periods of the event page (90.2)', () => {
    expect(fullPeriodLabel(span('2024-03-05T02:00:00Z', '2024-03-19T02:00:00Z'))).toBe(
      '2024.03.05 ~ 03.19',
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

describe('stageNumberName (spec 11.1, 90.8)', () => {
  it('uses the kind word for an Ex stage and 「필드 n」 for a field stage', () => {
    expect(stageNumberName({ kind: 'challenge', mark: 'ex', number: 4 })).toBe('챌린지 Ex');
    expect(stageNumberName({ kind: 'quest', mark: 'ex', number: 13 })).toBe('퀘스트 Ex');
    expect(stageNumberName({ kind: 'challenge', mark: 'field', number: 2 })).toBe('필드 2');
    expect(stageNumberName({ kind: 'quest', mark: null, number: 3 })).toBe('퀘스트 3');
  });
});

describe('stageTab: 퀘스트 | 챌린지 (90.9, 2027-01-03)', () => {
  const query = (search: string) => new URLSearchParams(search);
  const both = { quests: 12, challenges: 4 };

  it('opens on 챌린지 when a challenge has a guide, else on 퀘스트', () => {
    expect(stageTab(query(''), both, true)).toBe('challenge');
    expect(stageTab(query(''), both, false)).toBe('quest');
  });

  it('follows ?stage over the default, and ignores an unknown value', () => {
    expect(stageTab(query('?stage=quest'), both, true)).toBe('quest');
    expect(stageTab(query('?stage=challenge'), both, false)).toBe('challenge');
    expect(stageTab(query('?stage=boss'), both, true)).toBe('challenge');
    expect(stageTab(query('?stage=boss'), both, false)).toBe('quest');
  });

  it('has no tabs when the event has only one kind of stage', () => {
    expect(stageTab(query('?stage=challenge'), { quests: 12, challenges: 0 }, false)).toBeNull();
    expect(stageTab(query('?stage=quest'), { quests: 0, challenges: 4 }, true)).toBeNull();
    expect(stageTab(query(''), { quests: 0, challenges: 0 }, false)).toBeNull();
  });
});

describe('the stage details (90.9)', () => {
  it('opens on the latest run started in Korea, and on 원본 when none has', () => {
    const run = (runType: 'first' | 'rerun' | 'permanent', startsAt: string | null) => ({
      runType,
      global: startsAt ? span(startsAt) : null,
    });
    expect(
      stageStartRun(
        { runs: [run('first', '2024-03-05T02:00:00Z'), run('rerun', '2025-08-01T02:00:00Z')] },
        NOW,
      ),
    ).toBe('rerun');
    // A rerun only in Japan, and a later 상시 run, do not move it off 원본.
    expect(
      stageStartRun(
        {
          runs: [
            run('first', '2024-03-05T02:00:00Z'),
            run('permanent', '2026-01-01T02:00:00Z'),
            run('rerun', null),
          ],
        },
        NOW,
      ),
    ).toBe('first');
    expect(stageStartRun({ runs: [run('first', null)] }, NOW)).toBe('first');
    // A rerun dated in Korea but not started yet keeps 원본 (review r1).
    expect(
      stageStartRun(
        { runs: [run('first', '2024-03-05T02:00:00Z'), run('rerun', '2027-01-05T02:00:00Z')] },
        NOW,
      ),
    ).toBe('first');
  });

  it('writes an amount or a range, and a chance per 10,000 as a percent', () => {
    expect(rewardAmount({ amount: 1200 })).toBe('1,200');
    expect(rewardAmount({ amount: 3, amountMin: 3, amountMax: 5 })).toBe('3~\u200b5');
    expect(rewardAmount({ amount: 4, amountMin: 4, amountMax: 4 })).toBe('4');
    expect(chanceText(3000)).toBe('30%');
    expect(chanceText(1250)).toBe('12.5%');
    expect(chanceText(5)).toBe('0.05%');
  });

  it('keeps one of each enemy, level and ★ in formation order', () => {
    const enemy = (enemyId: number, level = 10, grade = 1) => ({
      enemyId,
      formation: 0,
      level,
      grade,
    });
    expect(
      stageEnemies([enemy(1), enemy(2), enemy(1), enemy(1, 12), enemy(2, 10, 2)]).map(
        (each) => `${each.enemyId}-${each.level}-${each.grade}`,
      ),
    ).toEqual(['1-10-1', '2-10-1', '1-12-1', '2-10-2']);
  });
});

describe('pickupPanels: each student has its own run (90.8, docs PR 746)', () => {
  const runs = [
    {
      runType: 'first' as const,
      global: span('2026-06-01T02:00:00Z'),
      jp: span('2025-06-01T02:00:00Z'),
    },
    {
      runType: 'rerun' as const,
      global: span('2026-11-10T02:00:00Z'),
      jp: span('2026-06-01T02:00:00Z'),
    },
  ];
  const known = [1, 2, 3].map((id) => ({ id, name: `학생${id}`, recruitKind: 'limited' as const }));
  const bands = (panel: ReturnType<typeof pickupPanels>[number]) =>
    panel.students.map((student) => [student.id, pickupBand(student), isNewPickup(student)]);

  it('a first run (the 860 shape): a debut is 신규, a 복각 student 복각, a launch-day first only its kind', () => {
    const panels = pickupPanels(
      {
        runs,
        pickups: [
          {
            runType: 'first',
            state: 'confirmed',
            students: [
              { id: 1, runType: 'first', isNew: true },
              { id: 2, runType: 'rerun', isNew: false },
              { id: 3, runType: 'first', isNew: false },
            ],
          },
        ],
      },
      known,
    );
    expect(panels.map(bands)).toEqual([
      [
        [1, '신규 한정', true],
        [2, '복각 한정', false],
        [3, '한정', false],
      ],
    ]);
  });

  it('a rerun run (the 848 shape) with a debut: the student is 신규, the line still 복각', () => {
    const panels = pickupPanels(
      {
        runs,
        pickups: [
          {
            runType: 'first',
            state: 'confirmed',
            students: [{ id: 1, runType: 'first', isNew: true }],
          },
          {
            runType: 'rerun',
            state: 'confirmed',
            students: [{ id: 2, runType: 'first', isNew: true }],
          },
        ],
      },
      known,
    );
    expect(panels.map((panel) => panel.line?.runType)).toEqual(['first', 'rerun']);
    expect(panels.map(bands)).toEqual([[[1, '신규 한정', true]], [[2, '신규 한정', true]]]);
  });

  it('joined runs: first and New when any run gives them', () => {
    const panels = pickupPanels(
      {
        runs,
        pickups: [
          {
            runType: 'first',
            state: 'confirmed',
            students: [
              { id: 1, runType: 'rerun', isNew: false },
              { id: 2, runType: 'first', isNew: false },
            ],
          },
          {
            runType: 'rerun',
            state: 'confirmed',
            students: [
              { id: 2, runType: 'rerun', isNew: false },
              { id: 1, runType: 'first', isNew: true },
            ],
          },
        ],
      },
      known,
    );
    expect(panels.map(bands)).toEqual([
      [
        [1, '신규 한정', true],
        [2, '한정', false],
      ],
    ]);
  });
});
