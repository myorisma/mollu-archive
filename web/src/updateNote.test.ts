import { describe, expect, it } from 'vitest';
import { noteBody, type UpdateNewsItem } from './updateNote';

// 업데이트 소식's open notice (direction.md 71.6). Made-up names only.

type Entry = UpdateNewsItem['entries'][number];

function notice(entries: Entry[]): UpdateNewsItem {
  return {
    title: '가짜 공지',
    noticeDate: '2026-12-21',
    sourceUrl: 'https://example.com/kr/1',
    entries,
    names: {
      students: [{ id: 1, name: '가짜학생' }],
      bosses: [],
      events: [{ id: 801, name: '가짜 이벤트' }],
      multiFloorRaids: [],
    },
    faces: [],
  };
}

describe('noteBody (direction.md 71.6)', () => {
  it('draws every 점검 window, as the count counts each', () => {
    const body = noteBody(
      notice([
        {
          kind: 'maintenance',
          startsAt: '2026-12-22T11:00+09:00',
          endsAt: '2026-12-22T15:00+09:00',
        },
        {
          kind: 'maintenance',
          startsAt: '2026-12-29T11:00+09:00',
          endsAt: '2026-12-30T01:00+09:00',
        },
        {
          kind: 'maintenance',
          startsAt: '2026-12-31T23:00+09:00',
          endsAt: '2027-01-01T05:00+09:00',
        },
        { kind: 'maintenance', startsAt: '2027-01-08T11:00+09:00' },
      ]),
    );
    // The two sides apart, each one piece: a narrow line breaks only after "~" (direction.md 102).
    expect(body.maintenance).toEqual([
      { start: '2026.12.22 11:00', end: '15:00' },
      { start: '2026.12.29 11:00', end: '12.30 01:00' },
      { start: '2026.12.31 23:00', end: '2027.01.01 05:00' },
      { start: '2027.01.08 11:00', end: null },
    ]);
  });

  it('puts the 점검 후 group first when a timed group starts at the same instant', () => {
    const at = '2026-12-22T15:00+09:00';
    const body = noteBody(
      notice([
        { kind: 'other', startsAt: at, label: '시각으로 여는 항목' },
        { kind: 'other', startsAt: at, afterMaintenance: true, label: '점검 뒤 항목' },
      ]),
    );
    expect(body.groups.map((group) => group.heading)).toEqual([
      '2026.12.22 점검 후부터',
      '2026.12.22 15:00부터',
    ]);
  });

  it('tags a first-run pickup 신규 and leaves a first-run event untagged (design pick, as the 미래시)', () => {
    const start = '2026-12-22T15:00+09:00';
    const body = noteBody(
      notice([
        { kind: 'event', startsAt: start, eventId: 801, runType: 'first' },
        { kind: 'pickup', startsAt: start, studentIds: [1], runType: 'first' },
      ]),
    );
    expect(body.groups[0].rows.map((row) => [row.word, row.run])).toEqual([
      ['이벤트', null],
      ['픽업', '신규'],
    ]);
  });

  it('names a 리콜렉트·앙코르 run by its mode, its candidates as faces, after the pickups', () => {
    const start = '2026-12-30T11:00+09:00';
    const body = noteBody(
      notice([
        {
          kind: 'recollect',
          startsAt: start,
          endsAt: '2027-01-06T10:59+09:00',
          mode: 'recollect',
          studentIds: [2, 1],
        },
        { kind: 'pickup', startsAt: start, studentIds: [1], runType: 'rerun' },
      ]),
    );
    expect(
      body.groups[0].rows.map((row) => [
        row.word,
        row.run,
        row.name,
        row.students.map((each) => each.name),
      ]),
    ).toEqual([
      ['픽업', '복각', null, ['가짜학생']],
      ['리콜렉트·앙코르', null, '리콜렉트', ['학생 2', '가짜학생']],
    ]);
  });

  it('names a campaign by its areas and multiplier, after the other kinds but 기타', () => {
    const start = '2026-12-22T04:00+09:00';
    const body = noteBody(
      notice([
        { kind: 'other', startsAt: start, endsAt: null, label: '가짜 행사' },
        {
          kind: 'campaign',
          startsAt: start,
          endsAt: '2026-12-29T03:59+09:00',
          areas: ['bounty', 'scrimmage'],
          multiplier: 2,
        },
        { kind: 'event', startsAt: start, eventId: 801, runType: 'first' },
      ]),
    );
    expect(body.groups[0].rows.map((row) => [row.word, row.name, row.sub])).toEqual([
      ['이벤트', '가짜 이벤트', null],
      ['캠페인', '현상수배 / 학원교류회', '2배'],
      ['기타', '가짜 행사', null],
    ]);
  });
});
