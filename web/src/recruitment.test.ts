import { describe, expect, it } from 'vitest';
import type { RecruitmentPeriodRecords, Student } from './api';
import {
  addCopy,
  type BannerType,
  backOnSaved,
  bannerLabel,
  bannerStack,
  digitsOnly,
  eventGroups,
  eventLine,
  exchangeSpots,
  exchangeTiles,
  filterPeriods,
  formOf,
  groupCopies,
  manualReasonText,
  moveCopy,
  movedForm,
  oneFormPerStudent,
  periodGemsText,
  periodText,
  rekind,
  removeCopy,
  requestOf,
  resultTags,
  resultTiles,
  savedText,
  stackDistance,
  star3Of,
  storedCount,
  switchUnnamed,
  TYPE_LABELS,
  validate,
  warningText,
} from './recruitment';
import { matchStudent } from './tactic/studentSearch';
import { banner, record } from './testing/recruitmentFixtures';

type RecruitmentPeriodGems = NonNullable<RecruitmentPeriodRecords['gems']>;

describe('dates', () => {
  it('writes a period and a saved day in Korean time', () => {
    expect(periodText('2026-12-08T02:00:00Z', '2026-12-22T01:59:00Z')).toBe('2026.12.08 ~ 12.22');
    // 16:00 UTC is the next day in Korea.
    expect(savedText('2026-12-15T16:00:00Z')).toBe('2026.12.16 기록');
  });
});

describe('the banner', () => {
  it('has a stack from 2026-11-10, its end only across that day, none before or without a scope', () => {
    expect(bannerStack(banner())).toBe('full');
    expect(
      bannerStack(banner({ startsAt: '2026-11-03T02:00:00Z', endsAt: '2026-11-17T01:59:00Z' })),
    ).toBe('endOnly');
    expect(
      bannerStack(banner({ startsAt: '2026-10-14T02:00:00Z', endsAt: '2026-10-28T01:59:00Z' })),
    ).toBe('before');
    expect(bannerStack(banner({ stackScope: 'none' }))).toBe('none');
  });

  it('names its event as "{event} 픽업", and nothing with no event or no event name', () => {
    expect(eventLine(banner({ event: { id: 5, name: 'DIVE into OCEAN!' } }))).toBe(
      'DIVE into OCEAN! 픽업',
    );
    expect(eventLine(banner())).toBeNull();
    expect(eventLine(banner({ event: { id: 5, name: null } }))).toBeNull();
  });

  it('names the banner kinds 통상, 한정 and 페스, with no 픽업 after them (user 2026-12-22)', () => {
    expect(TYPE_LABELS).toEqual({
      pickup: '통상',
      special_pickup: '한정',
      fes: '페스',
      recollect: '리콜렉트',
      encore: '앙코르',
    });
  });

  it('is called by its students and type', () => {
    expect(bannerLabel(banner())).toBe('학생가(수영복) 픽업');
    expect(
      bannerLabel(
        banner({
          type: 'special_pickup',
          pickups: [
            { id: 1, name: '가' },
            { id: 2, name: '나' },
          ],
        }),
      ),
    ).toBe('가 & 나 한정 픽업');
  });
});

describe('the record card', () => {
  it('gives each pickup its tag, then the 반천장 실패 count', () => {
    expect(resultTags(record())).toEqual([{ kind: 'half', text: '반천장 성공' }]);
    expect(
      resultTags(
        record({
          halfFailures: 1,
          students: [
            { studentId: 101, kind: 'pickup', pityTag: 'ceiling', tagSource: 'auto', isNew: false },
            { studentId: 102, kind: 'other', tagSource: 'auto', isNew: false },
            { studentId: 101, kind: 'pickup', pityTag: 'natural', tagSource: 'auto', isNew: false },
          ],
        }),
      ),
    ).toEqual([
      { kind: 'ceiling', text: '천장' },
      { kind: 'natural', text: '그냥 나옴' },
      { kind: 'halfFail', text: '반천장 실패 1' },
    ]);
  });

  it('drops 그냥 나옴 before 2026-11-10, where every pickup is one, and keeps 픽업 못 얻음 (85.2)', () => {
    const OCTOBER = { startsAt: '2026-10-27T02:00:00Z', endsAt: '2026-11-10T02:00:00Z' };
    const natural = {
      studentId: 101,
      kind: 'pickup' as const,
      pityTag: 'natural' as const,
      tagSource: 'auto' as const,
      isNew: false,
    };
    expect(resultTags(record({ banner: banner(OCTOBER), students: [natural] }))).toEqual([]);
    expect(
      resultTags(record({ banner: banner(OCTOBER), students: [] })).map((tag) => tag.text),
    ).toEqual(['픽업 못 얻음']);
  });

  it('says "픽업 못 얻음" with no copy of the pickup, but not when the students are not named', () => {
    const none = record({
      halfFailures: 1,
      students: [{ studentId: 102, kind: 'otherPickup', tagSource: 'auto', isNew: false }],
    });
    expect(resultTags(none).map((tag) => tag.text)).toEqual(['픽업 못 얻음', '반천장 실패 1']);
    expect(resultTags(record({ studentsUnnamed: true, students: [], halfFailures: 0 }))).toEqual(
      [],
    );
  });
});

describe('the stack', () => {
  it('counts to 반천장 below 100 and to 천장 from 100', () => {
    expect(stackDistance(37)).toBe('반천장까지 63');
    expect(stackDistance(100)).toBe('천장까지 100');
    expect(stackDistance(128)).toBe('천장까지 72');
  });
});

describe('the periods', () => {
  const period = (over: Partial<RecruitmentPeriodRecords>): RecruitmentPeriodRecords => ({
    id: 10,
    startsAt: '2026-12-08T02:00:00Z',
    endsAt: '2026-12-22T01:59:00Z',
    pulls: 1000,
    mileageTickets: 4,
    records: [],
    ...over,
  });

  const gems = (over: Partial<RecruitmentPeriodGems> = {}): RecruitmentPeriodGems => ({
    carriedIn: 0,
    carriedOut: 0,
    freePulls: 0,
    gems: 19200,
    leftTickets: 0,
    mileageEarned: 200,
    otherTicketPulls: 0,
    override: null,
    overrideMismatch: false,
    paidBelowZero: false,
    paidPulls: 160,
    ticketsUsed: 4,
    ...over,
  });

  it('give the total, the 청휘석 and no tickets left from 2026-11-10 only (78.2 C)', () => {
    expect(periodGemsText(period({ pulls: 200, gems: gems() }))).toEqual({
      pulls: '기록한 모집 200회',
      gems: '청휘석 19,200개',
      typed: false,
      left: null,
    });
    expect(periodGemsText(period({ gems: null }))).toBeNull();
    expect(periodGemsText(period({}))).toBeNull();
  });

  it('add the tickets left only when the last period carries one out (plan P3)', () => {
    const last = gems({ carriedOut: 1, leftTickets: 1 });
    expect(periodGemsText(period({ pulls: 175, gems: last }))?.left).toBe('남은 티켓 1장');
    const carried = gems({ carriedOut: 1, leftTickets: 0 });
    expect(periodGemsText(period({ pulls: 200, gems: carried }))?.left).toBeNull();
  });

  it('give the typed 청휘석 of an override and the tickets left the server sends (78.2 C, plan 5.7 P2)', () => {
    const typed = gems({
      gems: 7200,
      carriedIn: 1,
      mileageEarned: 2,
      leftTickets: 1,
      override: { gemPulls: 60, ticketPulls: 25, freePulls: 10 },
    });
    expect(periodGemsText(period({ pulls: 110, gems: typed }))).toEqual({
      pulls: '기록한 모집 110회',
      gems: '청휘석 7,200개',
      typed: true,
      left: '남은 티켓 1장',
    });
    // The server's n, not worked out again here.
    expect(periodGemsText(period({ gems: { ...typed, leftTickets: 0 } }))?.left).toBeNull();
  });

  it('keep the records whose student or event matches, spaces and case aside, and drop empty periods', () => {
    const ocean = record({
      banner: banner({ id: 1, event: { id: 5, name: 'DIVE into OCEAN!' } }),
    });
    const other = record({ banner: banner({ id: 2, pickups: [{ id: 7, name: '코토네' }] }) });
    const periods = [period({ records: [ocean, other] }), period({ id: 9, records: [other] })];
    expect(filterPeriods(periods, '')).toBe(periods);
    expect(filterPeriods(periods, 'diveinto').map((p) => p.records.length)).toEqual([1]);
    expect(filterPeriods(periods, ' 코토 ').map((p) => p.records.length)).toEqual([1, 1]);
    expect(filterPeriods(periods, '수영복')[0].records[0]).toBe(ocean);
  });
});

describe('the exchanges (old-rule plan 12.1)', () => {
  it('gives 초회 once per student, to a pulled copy first, and New on the first exchange only', () => {
    const pulled = record({
      students: [
        { studentId: 101, kind: 'pickup', pityTag: 'natural', tagSource: 'auto', isNew: false },
      ],
    });
    const other = record({
      students: [{ studentId: 7, kind: 'other', pityTag: null, tagSource: 'auto', isNew: false }],
    });
    const exchanges = {
      students: [
        { id: 7, isNew: true },
        { id: 101, isNew: false },
        { id: 7, isNew: true },
      ],
    };
    expect(exchangeTiles({ records: [pulled, other], exchanges })).toEqual([
      // A copy of 7 pulled as no pickup does not hold 초회.
      { id: 7, isNew: true, isFirst: true },
      { id: 101, isNew: false, isFirst: false },
      { id: 7, isNew: false, isFirst: false },
    ]);
  });
});

describe('the 천장 교환 cards (85.3b)', () => {
  const A = { id: 5, name: '가 이벤트' };
  const B = { id: 6, name: '나 이벤트' };
  const groupsOf = (...events: ({ id: number; name: string } | null)[]) =>
    eventGroups(events.map((event, i) => record({ banner: banner({ id: 30 + i, event }) })));
  const spots = (map: ReturnType<typeof exchangeSpots<{ id: number; eventId?: number | null }>>) =>
    [...map].map(([key, spot]) => [key, spot.tiles.map((tile) => tile.id), spot.button]);

  it('puts each student under its event, the rest at the top first, the button on the first card', () => {
    const whole = groupsOf(A, B, null);
    const tiles = [
      { id: 1, eventId: 6 },
      { id: 2, eventId: null },
      { id: 3, eventId: 5 },
      // An event with no group in the period goes to the top.
      { id: 4, eventId: 99 },
      { id: 5, eventId: 6 },
    ];
    expect(spots(exchangeSpots(tiles, whole, whole, true))).toEqual([
      [null, [2, 4], true],
      [5, [3], false],
      [6, [1, 5], false],
    ]);
    expect(spots(exchangeSpots(tiles.slice(0, 1), whole, whole, true))).toEqual([[6, [1], true]]);
    expect(spots(exchangeSpots(tiles.slice(0, 1), whole, whole, false))).toEqual([[6, [1], false]]);
  });

  it('judges the groups on the whole period: a search hides a card, never moves it to the top', () => {
    const whole = groupsOf(A, B);
    const tiles = [
      { id: 1, eventId: 5 },
      { id: 2, eventId: 6 },
    ];
    expect(spots(exchangeSpots(tiles, whole, groupsOf(B), true))).toEqual([[6, [2], true]]);
    // With every card hidden, the button stands alone at the top.
    expect(spots(exchangeSpots(tiles.slice(0, 1), whole, groupsOf(B), true))).toEqual([
      [null, [], true],
    ]);
  });

  it('with no exchange puts the button alone under the one event head, else at the top', () => {
    expect(spots(exchangeSpots([], groupsOf(A), groupsOf(A), true))).toEqual([[5, [], true]]);
    expect(spots(exchangeSpots([], groupsOf(A, null), groupsOf(A, null), true))).toEqual([
      [null, [], true],
    ]);
    expect(spots(exchangeSpots([], groupsOf(null), groupsOf(null), true))).toEqual([
      [null, [], true],
    ]);
    expect(spots(exchangeSpots([], groupsOf(A), groupsOf(A), false))).toEqual([]);
  });
});

describe('the warnings', () => {
  const ctx = {
    scopeLabel: '통상 스택',
    startStack: 45,
    names: (id: number) => (id === 7 ? '코토네 픽업' : null),
  };

  it('say each code with what to check', () => {
    expect(warningText({ code: 'endStackRange', value: 69 }, ctx)).toEqual([
      '끝 스택은 0에서 69 사이일 거예요.',
      '픽업이 나온 뒤 남은 모집 수보다 클 수 없어요.',
    ]);
    expect(warningText({ code: 'startStackDiffers', bannerId: 7, value: 37 }, ctx)).toEqual([
      '시작 스택 45가 지난 기록 코토네 픽업의 끝 스택 37과 달라요.',
      '이 사이에 통상 스택 배너에서 기록하지 않은 모집이 있었나요?',
    ]);
    expect(warningText({ code: 'missingRecord', bannerId: 8 }, ctx)).toEqual([
      '기록하지 않은 배너가 있어요.',
      '그 배너에서도 모집했나요?',
    ]);
    expect(warningText({ code: 'otherScopeEnd', bannerId: 7, value: 28 }, ctx)).toEqual([
      '끝 스택이 한정 스택의 숫자와 같아요.',
      '다른 색 숫자를 읽지 않았나요?',
    ]);
    expect(warningText({ code: 'exchangesBeyondPoints', value: 1 }, ctx)).toEqual([
      '모집 포인트로는 1번까지 교환할 수 있어요.',
      '빠진 모집 기록이 있나요?',
    ]);
  });

  it('read the stack numbers with the right particle', () => {
    expect(
      warningText(
        { code: 'startStackDiffers', bannerId: 7, value: 45 },
        { ...ctx, startStack: 2 },
      )[0],
    ).toBe('시작 스택 2가 지난 기록 코토네 픽업의 끝 스택 45와 달라요.');
  });

  it('end the copula as the number is read', () => {
    expect(warningText({ code: 'endStackNoPickup', value: 45 }, ctx)[0]).toBe(
      '픽업이 안 나왔다면 끝 스택은 45여야 해요.',
    );
    expect(warningText({ code: 'endStackNoPickup', value: 37 }, ctx)[0]).toBe(
      '픽업이 안 나왔다면 끝 스택은 37이어야 해요.',
    );
  });

  it('give the reason a record is manual', () => {
    expect(manualReasonText('twoPickups')).toBe('픽업 학생이 둘인 배너예요.');
    expect(manualReasonText('ownChoice')).toBe('직접 고른 천장 결과예요.');
  });
});

describe('the form', () => {
  it('opens a saved record as it was, and a new one with the start stack prefilled', () => {
    const saved = formOf(record({ memo: '메모' }), { value: 0 });
    expect(saved).toMatchObject({
      gemPulls: '50',
      // Named students: the count is theirs, nothing typed (old-rule plan 6.1).
      star3Count: '',
      startStack: '37',
      endStack: '7',
      memo: '메모',
      // The rule's tag and count stay the rule's, to follow what is typed.
      halfFailures: '',
    });
    expect(saved.students).toEqual([
      { studentId: 101, kind: 'pickup', pityTag: null, isNew: false },
    ]);
    // The member's own tag stays as saved; a named record's count is counted, never typed (94.3).
    const own = formOf(
      record({
        halfFailures: 2,
        derivedHalfFailures: 0,
        students: [
          { studentId: 101, kind: 'pickup', pityTag: 'ceiling', tagSource: 'manual', isNew: false },
        ],
      }),
      { value: 0 },
    );
    expect(own.halfFailures).toBe('');
    expect(own.students[0].pityTag).toBe('ceiling');
    // With the students unnamed the typed count stays as saved.
    const unnamed = formOf(
      record({ studentsUnnamed: true, students: [], halfFailures: 2, derivedHalfFailures: 0 }),
      { value: 0 },
    );
    expect(unnamed.halfFailures).toBe('2');
    const fresh = formOf(null, { value: 37, fromBannerId: 7 });
    expect(fresh).toMatchObject({ gemPulls: '', startStack: '37', endStack: '', students: [] });
    expect(formOf(null, { value: null }).startStack).toBe('');
  });

  it('takes digits only', () => {
    expect(digitsOnly('-1２a3')).toBe('13');
  });

  it('refuses no banner, numbers past their limits and more ★3 than pulls, in the form order', () => {
    const form = {
      ...formOf(null, { value: null }),
      studentsUnnamed: true,
      gemPulls: '10000',
      star3Count: '3',
      endStack: '200',
    };
    expect(validate(form, null).map((error) => error.field)).toEqual(['banner']);
    expect(validate(form, 'full')).toEqual([
      { field: 'gemPulls', text: '0에서 9999 사이로 적어 주세요.' },
      { field: 'endStack', text: '0에서 199 사이로 적어 주세요.' },
    ]);
    expect(validate({ ...form, gemPulls: '2' }, 'full')).toEqual([
      { field: 'star3Count', text: '★3 수는 모집 수보다 클 수 없어요.' },
      { field: 'endStack', text: '0에서 199 사이로 적어 주세요.' },
    ]);
    // Named picks past the pulls (review FIX 2).
    const three = [101, 7, 8].map((studentId) => ({
      studentId,
      kind: 'other' as const,
      pityTag: null,
      isNew: false,
    }));
    expect(
      validate(
        { ...form, gemPulls: '2', studentsUnnamed: false, endStack: '', students: three },
        'full',
      ),
    ).toEqual([{ field: 'students', text: '고른 ★3 학생은 모집 수보다 많을 수 없어요.' }]);
    // With students named the count is theirs: nothing to refuse.
    expect(validate({ ...form, gemPulls: '2', studentsUnnamed: false }, 'full')).toEqual([
      { field: 'endStack', text: '0에서 199 사이로 적어 주세요.' },
    ]);
    // A banner with no stack ignores its stack fields.
    expect(validate({ ...form, gemPulls: '5' }, 'none')).toEqual([]);
  });

  it('sends empty counts as 0, the stacks the banner has, and tags only when manual', () => {
    const form = {
      ...formOf(record(), { value: 0 }),
      ticketPulls: '',
      memo: '',
    };
    expect(requestOf(form, 'full', false)).toEqual({
      gemPulls: 50,
      ticketPulls: 0,
      freePulls: 10,
      studentsUnnamed: false,
      students: [{ studentId: 101, pityTag: null, isNew: false }],
      startStack: 37,
      endStack: 7,
      manualHalfFailures: null,
      memo: null,
      ownChoice: false,
    });
    const manual = requestOf(
      {
        ...form,
        startStack: '',
        halfFailures: '2',
        students: [{ studentId: 101, kind: 'pickup', pityTag: 'half', isNew: true }],
      },
      'endOnly',
      true,
    );
    expect(manual).toMatchObject({
      students: [{ studentId: 101, pityTag: 'half', isNew: true }],
      startStack: null,
      endStack: 7,
      // Named: the server counts it (94.3), so no count goes.
      manualHalfFailures: null,
    });
    expect(
      requestOf({ ...form, studentsUnnamed: true, halfFailures: '2' }, 'full', true),
    ).toMatchObject({ manualHalfFailures: 2 });
    expect(
      requestOf({ ...form, studentsUnnamed: true, star3Count: '2' }, 'none', true),
    ).toMatchObject({
      star3Count: 2,
      students: [],
      startStack: null,
      endStack: null,
    });
  });
});

describe('a banner change', () => {
  it('works each chip out again against the new pickups and clears its tag', () => {
    expect(
      rekind(
        [
          { studentId: 7, kind: 'pickup', pityTag: 'half', isNew: true },
          { studentId: 101, kind: 'other', pityTag: null, isNew: false },
        ],
        [101],
      ),
    ).toEqual([
      { studentId: 7, kind: 'other', pityTag: null, isNew: true },
      { studentId: 101, kind: 'pickup', pityTag: null, isNew: false },
    ]);
  });

  // A saved record (plan 4.4): pinned, a 반천장 실패 count typed, start stack 40.
  const saved = {
    ...formOf(null, { value: null }),
    gemPulls: '100',
    students: [
      { studentId: 101, kind: 'pickup' as const, pityTag: 'ceiling' as const, isNew: true },
      { studentId: 7, kind: 'other' as const, pityTag: null, isNew: false },
    ],
    startStack: '40',
    halfFailures: '2',
    ownChoice: true,
  };

  it('drops 직접 고르기 and a typed 반천장 실패 count of a saved record on another banner', () => {
    expect(movedForm(saved)).toEqual({ ...saved, ownChoice: false, halfFailures: '' });
  });

  it('brings the saved tags, pin, count and start stack back, a tag only to a copy still there', () => {
    // On another banner 101 was taken out and 8 added; the pulls changed.
    const typed = {
      ...movedForm(saved),
      gemPulls: '120',
      startStack: '7',
      students: [
        { studentId: 7, kind: 'other' as const, pityTag: null, isNew: false },
        { studentId: 8, kind: 'other' as const, pityTag: null, isNew: true },
      ],
    };
    expect(backOnSaved(typed, saved)).toEqual({
      ...typed,
      startStack: '40',
      halfFailures: '2',
      ownChoice: true,
    });
    // With 101 still there, two copies: the saved tag goes back to the first.
    const kept = {
      ...typed,
      students: [
        { studentId: 101, kind: 'pickup' as const, pityTag: null, isNew: true },
        { studentId: 101, kind: 'pickup' as const, pityTag: null, isNew: true },
      ],
    };
    expect(backOnSaved(kept, saved).students.map((each) => each.pityTag)).toEqual([
      'ceiling',
      null,
    ]);
  });
});

describe('oneFormPerStudent', () => {
  // Made-up students: 1 and 2 are two linked 폼, 3 has one.
  const student = (id: number, over: Partial<Student> = {}): Student => ({
    id,
    name: `학생${id}`,
    aliases: [`별칭${id}`],
    attackType: 'explosion',
    defenseType: 'light',
    exTags: [],
    hasUniqueItem: false,
    releasedGlobal: true,
    releasedJp: true,
    role: 'striker',
    tacticRole: 'dealer',
    starGrade: 3,
    ...over,
  });
  const ids = (students: Student[]) => students.map((each) => each.id);

  it('keeps the 폼 a started banner names, found by the other 폼’s name and aliases too', () => {
    const kept = oneFormPerStudent([
      student(1, { linkedStudentId: 2 }),
      student(2, { linkedStudentId: 1, releasedOn: '2026-01-01' }),
      student(3),
    ]);
    expect(ids(kept)).toEqual([2, 3]);
    expect(kept[0].aliases).toEqual(['별칭2', '학생1', '별칭1']);
    // Two 폼 of one name add no second copy of it.
    const sameName = oneFormPerStudent([
      student(1, { name: '무장가', linkedStudentId: 2 }),
      student(2, { name: '무장가', linkedStudentId: 1, releasedOn: '2026-01-01' }),
    ]);
    expect(sameName[0].aliases).toEqual(['별칭2', '별칭1']);
  });

  it('keeps the lower ID when banners name both 폼 or neither, and a link on one 폼 is enough', () => {
    const both = [
      student(1, { linkedStudentId: 2, releasedOn: '2026-02-01' }),
      student(2, { linkedStudentId: 1, releasedOn: '2026-01-01' }),
    ];
    expect(ids(oneFormPerStudent(both))).toEqual([1]);
    expect(ids(oneFormPerStudent([student(2, { linkedStudentId: 1 }), student(1)]))).toEqual([1]);
  });

  it('finds the kept entry by the other 폼’s name with its costume first, too', () => {
    const kept = oneFormPerStudent([
      student(1, { name: '변신전(수영복)', linkedStudentId: 2, releasedOn: '2026-01-01' }),
      student(2, { name: '변신후(수영복)', linkedStudentId: 1 }),
    ]);
    expect(matchStudent(kept[0], '변신후')).not.toBeNull();
    expect(matchStudent(kept[0], '수영복 변신후')).not.toBeNull();
  });
});

describe('the ★3 picks (direction.md 72.2, 72.3; old-rule plan 6, 6.1, 7.3)', () => {
  const pick = (studentId: number, isNew = false) => ({
    studentId,
    kind: 'other' as const,
    pityTag: null,
    isNew,
  });

  it('groups the copies of a student into one tile, in the order first added', () => {
    expect(groupCopies([pick(5, true), pick(7), pick(5, true)])).toEqual([
      { studentId: 5, count: 2, isNew: true, kind: 'other' },
      { studentId: 7, count: 1, isNew: false, kind: 'other' },
    ]);
  });

  it('adds a copy with the tile New it has, and takes the last copy out, New going with the last', () => {
    const one = addCopy([], 5, 'other', true);
    expect(one).toEqual([pick(5, true)]);
    // The member had turned New off: a second copy keeps it off.
    const two = addCopy([pick(5, false)], 5, 'other', true);
    expect(groupCopies(two)).toEqual([{ studentId: 5, count: 2, isNew: false, kind: 'other' }]);
    expect(removeCopy(two, 5)).toEqual([pick(5, false)]);
    expect(removeCopy(removeCopy(two, 5), 5)).toEqual([]);
  });

  it('counts the picked copies, or the typed count with the students unnamed', () => {
    const form = { ...formOf(null, { value: null }), students: [pick(5), pick(5), pick(7)] };
    expect(star3Of(form)).toBe(3);
    expect(star3Of({ ...form, studentsUnnamed: true, star3Count: '1' })).toBe(1);
  });

  it('prefills the typed count on switching on, drops it on switching off, and keeps the students', () => {
    const form = { ...formOf(null, { value: null }), students: [pick(5), pick(7)] };
    const on = switchUnnamed(form, true);
    expect(on).toMatchObject({ studentsUnnamed: true, star3Count: '2' });
    expect(on.students).toHaveLength(2);
    const off = switchUnnamed({ ...on, star3Count: '9' }, false);
    expect(off).toMatchObject({ studentsUnnamed: false, star3Count: '' });
    expect(off.students).toHaveLength(2);
  });

  it('sends no ★3 count with named students, and the New mark of each', () => {
    const form = {
      ...formOf(null, { value: null }),
      gemPulls: '10',
      star3Count: '4',
      students: [pick(5, true), pick(5, true)],
    };
    const named = requestOf(form, 'none', false);
    expect('star3Count' in named).toBe(false);
    expect(named.students).toEqual([
      { studentId: 5, pityTag: null, isNew: true },
      { studentId: 5, pityTag: null, isNew: true },
    ]);
  });

  it('opens New per student from any copy, and shows a stored count that differs until changed', () => {
    const saved = record({
      star3Count: 3,
      students: [
        { studentId: 101, kind: 'pickup', pityTag: null, tagSource: 'auto', isNew: true },
        { studentId: 101, kind: 'pickup', pityTag: null, tagSource: 'auto', isNew: false },
      ],
    });
    const form = formOf(saved, { value: 0 });
    expect(form.students.map((each) => each.isNew)).toEqual([true, true]);
    expect(storedCount(saved, form)).toBe(3);
    expect(storedCount(saved, { ...form, students: removeCopy(form.students, 101) })).toBeNull();
    expect(
      storedCount(record({ star3Count: 1 }), formOf(record({ star3Count: 1 }), { value: 0 })),
    ).toBeNull();
  });
  // A drag changes the order, not the picks (94.1, 2026-12-28): the stored count stays.
  it('keeps the stored count through a reorder, the same students with the same copies', () => {
    const saved = record({
      star3Count: 4,
      students: [
        { studentId: 101, kind: 'pickup', pityTag: null, tagSource: 'auto', isNew: true },
        { studentId: 102, kind: 'other', pityTag: null, tagSource: 'auto', isNew: false },
        { studentId: 101, kind: 'pickup', pityTag: null, tagSource: 'auto', isNew: true },
      ],
    });
    const form = formOf(saved, { value: 0 });
    const moved = moveCopy(form.students, 1, 0);
    expect(moved.map((each) => each.studentId)).toEqual([102, 101, 101]);
    expect(storedCount(saved, { ...form, students: moved })).toBe(4);
    const swapped = [...form.students.slice(0, 2), { ...form.students[1] }];
    expect(storedCount(saved, { ...form, students: swapped })).toBeNull();
  });
});

describe('the record card (63.4, 2026-12-22 rework)', () => {
  it("groups a period's records by event, in the order they come, no event as its own group", () => {
    const a = record({ banner: banner({ id: 1, event: { id: 5, name: '가 이벤트' } }) });
    const b = record({ banner: banner({ id: 2, event: null }) });
    const c = record({ banner: banner({ id: 3, event: { id: 5, name: '가 이벤트' } }) });
    const d = record({ banner: banner({ id: 4, event: { id: 6, name: '나 이벤트' } }) });
    const groups = eventGroups([a, b, c, d]);
    expect(groups.map((group) => group.event?.name ?? null)).toEqual([
      '가 이벤트',
      null,
      '나 이벤트',
    ]);
    expect(groups.map((group) => group.records.map((each) => each.banner.id))).toEqual([
      [1, 3],
      [2],
      [4],
    ]);
  });

  it('lists every ★3 copy in the saved order, New on a student’s first copy only (85.3)', () => {
    const copy = (studentId: number, kind: 'pickup' | 'otherPickup' | 'other', isNew = false) => ({
      studentId,
      kind,
      pityTag: null,
      tagSource: 'auto' as const,
      isNew,
    });
    const tiles = resultTiles(
      record({
        students: [
          copy(7, 'other'),
          copy(8, 'otherPickup', true),
          copy(101, 'pickup', true),
          copy(7, 'other'),
          copy(101, 'pickup', true),
        ],
      }),
    );
    expect(tiles).toEqual([
      { studentId: 7, kind: 'other', isNew: false, isFirst: false },
      { studentId: 8, kind: 'otherPickup', isNew: true, isFirst: false },
      { studentId: 101, kind: 'pickup', isNew: true, isFirst: true },
      { studentId: 7, kind: 'other', isNew: false, isFirst: false },
      { studentId: 101, kind: 'pickup', isNew: false, isFirst: false },
    ]);
  });

  it('marks 초회 on the first copy of each pickup, on every banner kind (spec 11.1)', () => {
    const copy = (studentId: number, kind: 'pickup' | 'other') => ({
      studentId,
      kind,
      pityTag: null,
      tagSource: 'auto' as const,
      isNew: false,
    });
    const students = [
      copy(7, 'other'),
      copy(101, 'pickup'),
      copy(102, 'pickup'),
      copy(101, 'pickup'),
    ];
    const firsts = (type: BannerType) =>
      resultTiles(record({ banner: banner({ type }), students })).map((tile) => tile.isFirst);
    for (const type of ['pickup', 'special_pickup', 'fes', 'recollect', 'encore'] as const) {
      expect(firsts(type), type).toEqual([false, true, true, false]);
    }
  });
});

describe('the tags a manual record with named students sends (direction.md 94.3)', () => {
  const pickup = { studentId: 101, kind: 'pickup' as const, isNew: false };
  const base = {
    ...formOf(null, { value: null }),
    gemPulls: '10',
    startStack: '10',
    endStack: '0',
    ownChoice: true,
  };

  it('sends the tag the form shows for a copy without its own: a pin, a copy out, a copy in', () => {
    // Pinned [천장, 반천장]; the first copy goes and one is added. The form shows the rule's tag on
    // the new copy, so that tag goes, not the pin's frozen tag at that place (review m4).
    const form = {
      ...base,
      students: [
        { ...pickup, pityTag: 'half' as const },
        { ...pickup, pityTag: null },
      ],
    };
    const derived = { tags: ['natural', 'natural'] as const, halfFailures: 0 };
    expect(
      requestOf(form, 'full', true, { tags: [...derived.tags], halfFailures: 0 }).students.map(
        (student) => student.pityTag,
      ),
    ).toEqual(['half', 'natural']);
    // Auto sends no tag at all.
    expect(
      requestOf(form, 'full', false, { tags: [...derived.tags], halfFailures: 0 }).students.map(
        (student) => student.pityTag,
      ),
    ).toEqual([null, null]);
  });
});
